import { z } from 'zod/v3';

import { READ_ONLY_TOOL } from '@/mcp/tools/annotations';
import { parseTimeRange, runConfigTile } from '@/mcp/tools/query/helpers';
import type { ToolRegistrar } from '@/mcp/tools/types';
import { mcpUserError } from '@/mcp/utils/errors';
import { isPromqlEnabled } from '@/mcp/utils/promql';
import Dashboard from '@/models/dashboard';
import { convertToExternalDashboard } from '@/routers/external-api/v2/utils/dashboards';
import { objectIdSchema } from '@/utils/zod';

import {
  expandSqlQueryAllVariables,
  getTileAllMessages,
} from './sqlQueryAllValues';
import {
  getRawSqlTileMacroWarnings,
  getTileVariableWarnings,
} from './validation';
import {
  getReferenceTargets,
  mcpVariableValuesParam,
  resolveDashboardVariables,
  resolveTileVariableReferences,
} from './variables';

export function registerQueryTile({
  context,
  registerTool,
}: ToolRegistrar): void {
  const { teamId } = context;

  registerTool(
    'clickstack_query_tile',
    {
      title: 'Query a Dashboard Tile',
      annotations: READ_ONLY_TOOL,
      description:
        'Execute the query for a specific tile on an existing dashboard. ' +
        'Useful for validating that a tile returns data or for spot-checking results ' +
        'without rebuilding the query from scratch. ' +
        'Returns JSON with `result` (the query output rows), plus `note` when the ' +
        'result was trimmed for size, `hints` when no data matched, and `warnings` ' +
        'for missing raw SQL macros or dashboard-variable reference problems. Event-pattern tiles ' +
        'return pattern-mining output like clickstack_event_patterns; markdown tiles ' +
        'return a plain "no query" message. Query failures come back as tool errors. ' +
        'Use clickstack_get_dashboard with an ID to find tile IDs.',
      inputSchema: z.object({
        dashboardId: objectIdSchema.describe(
          'Dashboard ID, from clickstack_get_dashboard (no id lists dashboards) ' +
            'or clickstack_search_dashboards.',
        ),
        tileId: z
          .string()
          .describe(
            'Tile ID within the dashboard. ' +
              'Obtain from clickstack_get_dashboard.',
          ),
        startTime: z
          .string()
          .optional()
          .describe(
            'Start of the query window as ISO 8601. Default: 15 minutes ago. ' +
              'If results are empty, try a wider range (e.g. 24 hours).',
          ),
        endTime: z
          .string()
          .optional()
          .describe('End of the query window as ISO 8601. Default: now.'),
        variableValues: mcpVariableValuesParam.optional(),
      }),
    },
    async ({ dashboardId, tileId, startTime, endTime, variableValues }) => {
      const timeRange = parseTimeRange(startTime, endTime);
      if ('error' in timeRange) {
        return mcpUserError(timeRange.error);
      }
      const { startDate, endDate } = timeRange;

      const dashboard = await Dashboard.findOne({
        _id: dashboardId,
        team: teamId,
      });
      if (!dashboard) {
        return mcpUserError('Dashboard not found');
      }

      const externalDashboard = convertToExternalDashboard(dashboard, {
        hidePromql: !isPromqlEnabled(context),
      });
      const storedTile = externalDashboard.tiles.find(t => t.id === tileId);
      if (!storedTile) {
        return mcpUserError(
          `Tile not found: ${tileId}. Available tile IDs: ${externalDashboard.tiles.map(t => t.id).join(', ')}`,
        );
      }

      const referenceTargets = await getReferenceTargets(context);
      const resolvedVariables = resolveDashboardVariables(
        externalDashboard,
        variableValues,
        referenceTargets,
      );
      if ('error' in resolvedVariables) {
        return mcpUserError(resolvedVariables.error);
      }
      const expandedVariables = await expandSqlQueryAllVariables(
        context,
        externalDashboard,
        {
          variables: resolvedVariables.variables,
          variableValues,
          dateRange: [startDate, endDate],
        },
      );
      if ('error' in expandedVariables) {
        return mcpUserError(expandedVariables.error);
      }

      const resolvedTile = resolveTileVariableReferences(
        storedTile,
        externalDashboard.filters,
        variableValues,
        externalDashboard.savedFilterValues,
        referenceTargets,
      );
      if ('error' in resolvedTile) {
        return mcpUserError(resolvedTile.error);
      }
      const { tile } = resolvedTile;
      const unavailable = getTileAllMessages(
        tile,
        expandedVariables.variables,
        expandedVariables.unavailable,
      );
      if (unavailable.length > 0) {
        return mcpUserError(unavailable.join(' '));
      }

      const result = await runConfigTile(context, tile, startDate, endDate, {
        variables: expandedVariables.variables,
      });

      // Surface non-blocking missing macro and variable warnings alongside
      // the successful result so the agent can spot a tile that runs but
      // ignores dashboard controls.
      const warnings = [
        ...getRawSqlTileMacroWarnings([tile]),
        ...getTileVariableWarnings([tile], externalDashboard.filters),
        ...getTileAllMessages(
          tile,
          expandedVariables.variables,
          expandedVariables.warnings,
        ),
      ];
      if (
        warnings.length > 0 &&
        !('isError' in result && result.isError) &&
        result.content?.[0]?.type === 'text'
      ) {
        try {
          const parsed = JSON.parse(result.content[0].text);
          parsed.warnings = warnings;
          result.content[0].text = JSON.stringify(parsed, null, 2);
        } catch {
          // leave result unmodified
        }
      }

      return result;
    },
  );
}
