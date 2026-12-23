import { WebhookService } from '@hyperdx/common-utils/dist/types';
import { trace } from '@opentelemetry/api';
import { z } from 'zod/v3';

import { getWebhook, listWebhooks } from '@/controllers/webhook';
import { READ_ONLY_TOOL } from '@/mcp/tools/annotations';
import type { ToolRegistrar } from '@/mcp/tools/types';
import { mcpUserError } from '@/mcp/utils/errors';
import { maskUrl } from '@/utils/webhookRedaction';
import { objectIdSchema } from '@/utils/zod';

export function registerGetWebhook({
  context,
  registerTool,
}: ToolRegistrar): void {
  const { teamId } = context;

  registerTool(
    'clickstack_get_webhook',
    {
      title: 'Get Webhook(s)',
      annotations: READ_ONLY_TOOL,
      description:
        'List webhook destinations (id, name, service) for clickstack_save_alert, ' +
        'or provide an ID for details including the masked URL and generic ' +
        'webhook body. Headers and query parameters are never returned.',
      inputSchema: z.object({
        id: objectIdSchema
          .optional()
          .describe('Webhook ID. Omit to list destinations.'),
      }),
    },
    async ({ id }) => {
      if (id !== undefined) {
        const span = trace.getActiveSpan();
        span?.setAttribute('mcp.webhook.id', id);
        const wh = await getWebhook(teamId, id);
        if (!wh) return mcpUserError('Webhook not found');
        span?.setAttribute('mcp.webhook.service', wh.service);
        const detail = {
          id: wh._id.toString(),
          name: wh.name,
          service: wh.service,
          description: wh.description,
          titleEmoji: wh.titleEmoji,
          url: maskUrl(wh.url),
          ...(wh.service === WebhookService.Generic ? { body: wh.body } : {}),
        };
        return {
          content: [{ type: 'text', text: JSON.stringify(detail, null, 2) }],
        };
      }

      const webhooks = await listWebhooks(teamId);
      const output = webhooks.map(wh => ({
        id: wh._id.toString(),
        name: wh.name,
        service: wh.service,
      }));
      return {
        content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
      };
    },
  );
}
