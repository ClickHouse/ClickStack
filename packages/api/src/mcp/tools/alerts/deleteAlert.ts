import { trace } from '@opentelemetry/api';
import mongoose from 'mongoose';
import { z } from 'zod/v3';

import { deleteAlert } from '@/controllers/alerts';
import { IDEMPOTENT_DESTRUCTIVE_TOOL } from '@/mcp/tools/annotations';
import type { ToolRegistrar } from '@/mcp/tools/types';
import { mcpUserError } from '@/mcp/utils/errors';
import { objectIdSchema } from '@/utils/zod';

export function registerDeleteAlert({
  context,
  registerTool,
}: ToolRegistrar): void {
  const { teamId } = context;

  registerTool(
    'clickstack_delete_alert',
    {
      title: 'Delete Alert',
      annotations: IDEMPOTENT_DESTRUCTIVE_TOOL,
      description:
        'Permanently delete an alert by ID. Works for saved-search and ' +
        'dashboard-tile alerts. Use clickstack_get_alert (without an ID) to ' +
        'list alert IDs.',
      inputSchema: z.object({
        id: objectIdSchema.describe(
          'ID of the alert to delete, from clickstack_get_alert.',
        ),
      }),
    },
    async ({ id: alertId }) => {
      trace.getActiveSpan()?.setAttribute('mcp.alert.id', alertId);

      const { deletedCount } = await deleteAlert(
        alertId,
        new mongoose.Types.ObjectId(teamId),
      );
      if (deletedCount === 0) {
        return mcpUserError('Alert not found');
      }

      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({ deleted: true, id: alertId }, null, 2),
          },
        ],
      };
    },
  );
}
