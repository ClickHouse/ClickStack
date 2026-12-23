import { trace } from '@opentelemetry/api';
import mongoose from 'mongoose';
import { z } from 'zod/v3';

import { deleteWebhook } from '@/controllers/webhook';
import { IDEMPOTENT_DESTRUCTIVE_TOOL } from '@/mcp/tools/annotations';
import type { ToolRegistrar } from '@/mcp/tools/types';
import { mcpUserError } from '@/mcp/utils/errors';
import { objectIdSchema } from '@/utils/zod';

export function registerDeleteWebhook({
  context,
  registerTool,
}: ToolRegistrar): void {
  const { teamId } = context;

  registerTool(
    'clickstack_delete_webhook',
    {
      title: 'Delete Webhook',
      annotations: IDEMPOTENT_DESTRUCTIVE_TOOL,
      description:
        'Permanently delete a webhook by ID. Blocked while any alert still ' +
        'references it — first move those alerts to another webhook with ' +
        'clickstack_save_alert or remove them with clickstack_delete_alert. Use ' +
        'clickstack_get_webhook to list available webhook IDs.',
      inputSchema: z.object({
        id: objectIdSchema.describe(
          'ID of the webhook to delete, from clickstack_get_webhook.',
        ),
      }),
    },
    async ({ id: webhookId }) => {
      const span = trace.getActiveSpan();
      span?.setAttribute('mcp.webhook.id', webhookId);
      const result = await deleteWebhook(
        new mongoose.Types.ObjectId(teamId),
        webhookId,
      );

      if (result.status === 'referenced') {
        return mcpUserError(
          `Cannot delete webhook: ${result.alertCount} alert(s) still reference it. ` +
            'Move them to another webhook with clickstack_save_alert or ' +
            'delete them with clickstack_delete_alert, then retry.',
        );
      }
      if (result.status === 'not_found') {
        return mcpUserError('Webhook not found');
      }

      span?.setAttribute('mcp.webhook.service', result.webhook.service);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({ deleted: true, id: webhookId }, null, 2),
          },
        ],
      };
    },
  );
}
