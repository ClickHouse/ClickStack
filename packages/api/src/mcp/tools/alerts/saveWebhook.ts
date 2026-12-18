import { WebhookService } from '@hyperdx/common-utils/dist/types';
import { trace } from '@opentelemetry/api';
import { z } from 'zod/v3';

import { createWebhook, updateWebhook } from '@/controllers/webhook';
import { OPEN_WORLD_UPSERT_TOOL } from '@/mcp/tools/annotations';
import type { ToolRegistrar } from '@/mcp/tools/types';
import {
  formatZodIssues,
  mcpServerError,
  mcpUserError,
  validateObjectId,
} from '@/mcp/utils/errors';
import { BaseError, isDuplicateKeyError } from '@/utils/errors';
import { WebhookUrlValidationError } from '@/utils/validators';
import { WebhookBodyValidationError } from '@/utils/webhookBodyTemplate';
import { hasMaskedPath } from '@/utils/webhookRedaction';
import { externalWebhookCreateSchema, webhookPatchSchema } from '@/utils/zod';

// The SDK needs a flat object. Validate the create or patch shape in the handler.
//
// String literals (not WebhookService members) so z.enum narrows at the MCP SDK
// boundary; the assertion keeps them in sync with the enum.
const WEBHOOK_SERVICES = ['slack', 'generic', 'incidentio'] as const;
const _assertWebhookServicesMatchEnum: readonly (typeof WEBHOOK_SERVICES)[number][] =
  [WebhookService.Slack, WebhookService.Generic, WebhookService.IncidentIO];
void _assertWebhookServicesMatchEnum;

const mcpSaveWebhookSchema = z.object({
  id: z
    .string()
    .optional()
    .describe(
      'Webhook ID from clickstack_get_webhook. Omit to create a new ' +
        'webhook, provide to update an existing one.',
    ),
  name: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Required on create. Must be unique among the team's " +
        'webhooks of the same service.',
    ),
  service: z
    .enum(WEBHOOK_SERVICES)
    .optional()
    .describe(
      'Required on create. "slack" posts a fixed Block Kit payload and does ' +
        'not support headers/queryParams/body.',
    ),
  url: z
    .string()
    .optional()
    .describe(
      'Supply the full URL on create or service change. Otherwise omit or return ' +
        'the unchanged masked URL to keep the destination. Slack requires a slack.com host. ' +
        'Private/reserved IPs and internal hosts are rejected.',
    ),
  description: z
    .string()
    .nullish()
    .describe(
      'Description shown in settings. Send null to clear it on update.',
    ),
  titleEmoji: z
    .boolean()
    .nullish()
    .describe(
      'Set to false to omit the emoji prefix from notification titles. Send null to restore the default on update.',
    ),
  headers: z
    .record(z.string(), z.string())
    .optional()
    .describe(
      'HTTP headers sent with each request. Not supported for the slack ' +
        'service. On update these are write-only: omitting them PRESERVES the ' +
        'stored values; send an empty object ({}) to clear them. If the ' +
        'destination (url or service) changes, omitted headers are cleared.',
    ),
  queryParams: z
    .record(z.string(), z.string())
    .optional()
    .describe(
      'Query parameters appended to the URL. Not supported for the slack ' +
        'service. Same write-only update semantics as headers.',
    ),
  body: z
    .string()
    .nullish()
    .describe(
      'Handlebars template for the request body. Not supported for the ' +
        'slack service. Rejected if it does not compile or calls a helper ' +
        'other than eq and the Handlebars built-ins. Write string ' +
        'arguments inside {{ }} with plain or single quotes, e.g. ' +
        '{{#if (eq state "ALERT")}}, never \\"ALERT\\". Send null to clear it on update.',
    ),
});

export function registerSaveWebhook({
  context,
  registerTool,
}: ToolRegistrar): void {
  const { teamId } = context;

  registerTool(
    'clickstack_save_webhook',
    {
      title: 'Create or Update Webhook',
      annotations: OPEN_WORLD_UPSERT_TOOL,
      description:
        'Create a new webhook (omit id) or update an existing one (provide ' +
        'id). Use the returned id as the webhookId when creating alerts with ' +
        'clickstack_save_alert. For the slack service the url host must end ' +
        'in slack.com and headers/queryParams/body are not supported. On ' +
        'update, omitted fields are preserved. Send null to clear description, ' +
        'titleEmoji or body, and {} to clear headers or queryParams, even for slack. Changing ' +
        'url or service affects all alerts using this webhook and clears omitted ' +
        'body, headers and queryParams. Returns only id, name and service.',
      inputSchema: mcpSaveWebhookSchema,
    },
    async input => {
      const { id, ...fields } = input;
      try {
        if (id != null) {
          const idError = validateObjectId(id, 'webhook ID');
          if (idError) return idError;
          trace.getActiveSpan()?.setAttribute('mcp.webhook.id', id);
          const patch = webhookPatchSchema.parse(fields);
          if (Object.keys(patch).length === 0) {
            return mcpUserError('Provide at least one field to update');
          }
          const result = await updateWebhook(teamId, id, { patch });
          if (result.status === 'not_found') {
            return mcpUserError('Webhook not found');
          }
          if (result.status === 'conflict') {
            return mcpUserError(
              'Webhook was modified concurrently; please retry with the current state',
            );
          }
          return webhookResult(result.webhook);
        }

        const data = externalWebhookCreateSchema.parse(fields);
        if (hasMaskedPath(data.url)) {
          return mcpUserError('Creating a webhook requires an unmasked URL');
        }
        return webhookResult(await createWebhook(teamId, data));
      } catch (e) {
        if (e instanceof z.ZodError) return mcpUserError(formatZodIssues(e));
        if (e instanceof BaseError) return mcpUserError(e.name);
        if (e instanceof WebhookUrlValidationError) {
          return mcpUserError(e.message);
        }
        // Handlebars errors can quote template contents, and MCP errors are traced.
        if (e instanceof WebhookBodyValidationError) {
          return mcpUserError('Invalid webhook body template');
        }
        if (isDuplicateKeyError(e)) {
          return mcpUserError(
            'A webhook with this service and name already exists',
          );
        }
        // Driver messages and stacks can include webhook credentials.
        trace.getActiveSpan()?.setAttributes({
          'mcp.webhook.operation': id == null ? 'create' : 'update',
          'error.type': e instanceof Error ? e.constructor.name : 'unknown',
          'mcp.webhook.error_code':
            e instanceof Error && 'code' in e && typeof e.code === 'number'
              ? e.code
              : undefined,
        });
        return mcpServerError('Failed to save webhook');
      }
    },
  );
}

function webhookResult(webhook: {
  _id: { toString(): string };
  name: string;
  service: string;
}) {
  trace.getActiveSpan()?.setAttributes({
    'mcp.webhook.id': webhook._id.toString(),
    'mcp.webhook.service': webhook.service,
  });
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          {
            id: webhook._id.toString(),
            name: webhook.name,
            service: webhook.service,
          },
          null,
          2,
        ),
      },
    ],
  };
}
