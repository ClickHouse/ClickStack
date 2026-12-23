import type { ObjectId } from '@/models';
import Alert from '@/models/alert';
import Webhook, {
  type WebhookDocument,
  WebhookService,
} from '@/models/webhook';
import { Api400Error } from '@/utils/errors';
import { validateWebhookConfig } from '@/utils/validators';
import {
  hasMaskedPath,
  isMaskedUrl,
  mapHasRedactedValues,
  mergeRedactedMap,
} from '@/utils/webhookRedaction';
import { unsupportedWebhookFields, type WebhookPatch } from '@/utils/zod';

export interface WebhookInput {
  name: string;
  service: WebhookService;
  url: string;
  description?: string;
  titleEmoji?: boolean;
  queryParams?: Record<string, string>;
  headers?: Record<string, string>;
  body?: string;
}

/**
 * Create a team-scoped webhook. Shared by the internal API, External API v2, and
 * MCP; callers handle their own duplicate-key errors and secret redaction.
 */
export async function createWebhook(
  team: ObjectId | string,
  {
    name,
    service,
    url,
    description,
    titleEmoji,
    queryParams,
    headers,
    body,
  }: WebhookInput,
) {
  validateWebhookConfig({ service, url, body });

  return Webhook.create({
    team,
    name,
    service,
    url,
    description,
    titleEmoji,
    queryParams,
    headers,
    body,
  });
}

export function listWebhooks(team: ObjectId | string) {
  return Webhook.find({ team }, 'name service').lean();
}

export function getWebhook(team: ObjectId | string, webhookId: string) {
  return Webhook.findOne(
    { _id: webhookId, team },
    'name service url description titleEmoji body',
  ).lean();
}

type WebhookUpdateInput =
  | WebhookInput
  | { patch: WebhookPatch }
  | { internal: WebhookInput };

/** Only v2 clears omitted description, titleEmoji and body on an unchanged destination. */
function buildWebhookUpdate(
  existing: WebhookDocument,
  input: WebhookUpdateInput,
) {
  const isPatch = 'patch' in input;
  const isInternal = 'internal' in input;
  const replace = !isPatch && !isInternal;
  const fields = isPatch ? input.patch : isInternal ? input.internal : input;
  const { description, titleEmoji, body } = fields;
  let { url, headers, queryParams } = fields;
  const service = fields.service ?? existing.service;
  const serviceChanged = service !== existing.service;
  if (!replace && url !== undefined && isMaskedUrl(url, existing.url)) {
    url = undefined;
  }
  if (serviceChanged && !replace && (url === undefined || hasMaskedPath(url))) {
    throw new Api400Error('Changing webhook service requires an unmasked URL');
  }
  if (isPatch) {
    if (url !== undefined && hasMaskedPath(url)) {
      throw new Api400Error('Masked URL does not match the stored destination');
    }
    const unsupported = unsupportedWebhookFields(service, fields, 'patch');
    if (unsupported.length > 0) {
      throw new Api400Error(
        `${unsupported.join(', ')} not supported for the slack webhook service`,
      );
    }
  }

  const destinationChanged =
    serviceChanged || (url !== undefined && url !== existing.url);
  if (isInternal) {
    if (
      destinationChanged &&
      (mapHasRedactedValues(headers) || mapHasRedactedValues(queryParams))
    ) {
      throw new Api400Error(
        'Cannot preserve masked secrets when changing the webhook URL or service. Re-enter all secret values.',
      );
    }
    if (!destinationChanged) {
      if (headers !== undefined) {
        headers = mergeRedactedMap(existing.headers, headers);
      }
      if (queryParams !== undefined) {
        queryParams = mergeRedactedMap(existing.queryParams, queryParams);
      }
    }
  }
  validateWebhookConfig({
    service,
    url: url ?? existing.url,
    body: body ?? undefined,
  });

  // Don't write back a snapshot of omitted fields over concurrent edits.
  const setFields: Record<string, unknown> = {};
  const unsetFields: Record<string, 1> = {};
  if (fields.name !== undefined) setFields.name = fields.name;
  if (fields.service !== undefined) setFields.service = fields.service;
  if (url !== undefined) setFields.url = url;

  if (description != null) setFields.description = description;
  else if (replace || description === null) unsetFields.description = 1;

  if (titleEmoji != null) setFields.titleEmoji = titleEmoji;
  else if (replace || titleEmoji === null) unsetFields.titleEmoji = 1;

  // Templates, like headers and query params, may contain credentials.
  if (body != null) setFields.body = body;
  else if (replace || body === null || destinationChanged) unsetFields.body = 1;

  if (headers === undefined) {
    if (destinationChanged) unsetFields.headers = 1;
  } else if (Object.keys(headers).length === 0) {
    unsetFields.headers = 1;
  } else {
    setFields.headers = headers;
  }

  if (queryParams === undefined) {
    if (destinationChanged) unsetFields.queryParams = 1;
  } else if (Object.keys(queryParams).length === 0) {
    unsetFields.queryParams = 1;
  } else {
    setFields.queryParams = queryParams;
  }

  return Object.keys(unsetFields).length > 0
    ? { $set: setFields, $unset: unsetFields }
    : { $set: setFields };
}

export type UpdateWebhookResult =
  | { status: 'ok'; webhook: WebhookDocument }
  | { status: 'not_found' }
  | { status: 'conflict' };

export async function updateWebhook(
  team: ObjectId | string,
  webhookId: string,
  input: WebhookUpdateInput,
): Promise<UpdateWebhookResult> {
  const existing = await Webhook.findOne({ _id: webhookId, team });
  if (existing == null) {
    return { status: 'not_found' };
  }

  const updateOp = buildWebhookUpdate(existing, input);

  // Pin to the snapshotted url/service so a concurrent destination change
  // yields a conflict rather than attaching a secret to the wrong destination.
  const webhook = await Webhook.findOneAndUpdate(
    { _id: webhookId, team, url: existing.url, service: existing.service },
    updateOp,
    { new: true },
  );

  if (webhook == null) {
    const stillExists = await Webhook.exists({ _id: webhookId, team });
    return stillExists != null
      ? { status: 'conflict' }
      : { status: 'not_found' };
  }

  return { status: 'ok', webhook };
}

export type DeleteWebhookResult =
  | { status: 'ok'; webhook: WebhookDocument }
  | { status: 'not_found' }
  | { status: 'referenced'; alertCount: number };

/**
 * Delete a webhook for a team, blocking deletion while alerts still reference it
 * so we never orphan an alert onto a missing destination.
 */
export async function deleteWebhook(
  team: ObjectId | string,
  webhookId: string,
): Promise<DeleteWebhookResult> {
  // Match on webhookId alone (not channel.type) so a legacy/skewed alert that
  // still references this webhook also blocks deletion.
  const alertCount = await Alert.countDocuments({
    'channel.webhookId': webhookId,
    team,
  });
  if (alertCount > 0) {
    return { status: 'referenced', alertCount };
  }

  const deleted = await Webhook.findOneAndDelete({ _id: webhookId, team });
  if (deleted == null) {
    return { status: 'not_found' };
  }

  return { status: 'ok', webhook: deleted };
}
