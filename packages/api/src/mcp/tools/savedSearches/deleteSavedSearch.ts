import { trace } from '@opentelemetry/api';
import { z } from 'zod/v3';

import { deleteSavedSearch } from '@/controllers/savedSearch';
import { IDEMPOTENT_DESTRUCTIVE_TOOL } from '@/mcp/tools/annotations';
import type { ToolRegistrar } from '@/mcp/tools/types';
import { mcpUserError } from '@/mcp/utils/errors';
import Alert from '@/models/alert';
import { objectIdSchema } from '@/utils/zod';

export function registerDeleteSavedSearch({
  context,
  registerTool,
}: ToolRegistrar): void {
  const { teamId } = context;

  registerTool(
    'clickstack_delete_saved_search',
    {
      title: 'Delete Saved Search',
      annotations: IDEMPOTENT_DESTRUCTIVE_TOOL,
      description:
        'Permanently delete a saved search by ID. Also deletes every alert ' +
        'attached to the saved search. Use clickstack_get_saved_search ' +
        '(without an ID) to list saved search IDs.',
      inputSchema: z.object({
        id: objectIdSchema.describe(
          'ID of the saved search to delete, from clickstack_get_saved_search.',
        ),
      }),
    },
    async ({ id: savedSearchId }) => {
      const span = trace.getActiveSpan();
      span?.setAttribute('mcp.saved_search.id', savedSearchId);

      // Counted before the delete because the controller's cascade does not
      // report how many alerts it removed.
      const deletedAlertCount = await Alert.countDocuments({
        savedSearch: savedSearchId,
        team: teamId,
      });

      const deleted = await deleteSavedSearch(teamId, savedSearchId);
      if (deleted == null) {
        return mcpUserError('Saved search not found');
      }

      span?.setAttribute(
        'mcp.saved_search.deleted_alert_count',
        deletedAlertCount,
      );

      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(
              { deleted: true, id: savedSearchId, deletedAlertCount },
              null,
              2,
            ),
          },
        ],
      };
    },
  );
}
