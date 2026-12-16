import { trace } from '@opentelemetry/api';
import mongoose from 'mongoose';
import { z } from 'zod/v3';

import {
  populateAlertDisplayRefs,
  silenceAlert,
  unsilenceAlert,
} from '@/controllers/alerts';
import { IDEMPOTENT_DESTRUCTIVE_TOOL } from '@/mcp/tools/annotations';
import type { ToolRegistrar } from '@/mcp/tools/types';
import { mcpUserError } from '@/mcp/utils/errors';
import { translateAlertDocumentToExternalAlertWithChartConfig } from '@/routers/external-api/v2/utils/alertChartConfig';
import { mutedUntilSchema, objectIdSchema } from '@/utils/zod';

async function alertResult(
  alert: Parameters<typeof populateAlertDisplayRefs>[0] | null,
) {
  if (!alert) {
    return mcpUserError('Alert not found');
  }
  const populated = await populateAlertDisplayRefs(alert);
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          translateAlertDocumentToExternalAlertWithChartConfig(populated),
          null,
          2,
        ),
      },
    ],
  };
}

export function registerSilenceAlert({
  context,
  registerTool,
}: ToolRegistrar): void {
  const { teamId, userId } = context;

  registerTool(
    'clickstack_silence_alert',
    {
      title: 'Silence Alert',
      annotations: IDEMPOTENT_DESTRUCTIVE_TOOL,
      description:
        'Silence an alert until a future time. The alert keeps evaluating ' +
        'but sends no notifications while silenced. Calling again replaces ' +
        'the silence end time. Use clickstack_unsilence_alert to lift it ' +
        "early. The alert's silenced field ({ by, at, until }) shows the " +
        'silence; it stays after expiry, so the alert is silenced only ' +
        'while silenced.until is in the future.',
      inputSchema: z.object({
        id: objectIdSchema.describe(
          'ID of the alert to silence, from clickstack_get_alert.',
        ),
        mutedUntil: mutedUntilSchema.describe(
          'ISO 8601 timestamp in the future, e.g. 2026-01-01T12:00:00Z.',
        ),
      }),
    },
    async ({ id: alertId, mutedUntil }) => {
      trace.getActiveSpan()?.setAttribute('mcp.alert.id', alertId);

      return alertResult(
        await silenceAlert(
          alertId,
          new mongoose.Types.ObjectId(teamId),
          new mongoose.Types.ObjectId(userId),
          new Date(mutedUntil),
        ),
      );
    },
  );
}

export function registerUnsilenceAlert({
  context,
  registerTool,
}: ToolRegistrar): void {
  const { teamId } = context;

  registerTool(
    'clickstack_unsilence_alert',
    {
      title: 'Unsilence Alert',
      annotations: IDEMPOTENT_DESTRUCTIVE_TOOL,
      description:
        'Lift the silence on an alert so it notifies again. Does nothing ' +
        'if the alert is not silenced. Use clickstack_silence_alert to ' +
        'silence an alert.',
      inputSchema: z.object({
        id: objectIdSchema.describe(
          'ID of the alert to unsilence, from clickstack_get_alert.',
        ),
      }),
    },
    async ({ id: alertId }) => {
      trace.getActiveSpan()?.setAttribute('mcp.alert.id', alertId);

      return alertResult(
        await unsilenceAlert(alertId, new mongoose.Types.ObjectId(teamId)),
      );
    },
  );
}
