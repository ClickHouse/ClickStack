import { type AlertInterval } from '@hyperdx/common-utils/dist/types';
import { trace } from '@opentelemetry/api';
import { ObjectId } from 'mongodb';
import mongoose from 'mongoose';
import ms from 'ms';
import { z } from 'zod/v3';

import * as config from '@/config';
import { ALERT_HISTORY_MAX_SPAN_MS } from '@/controllers/alertHistory';
import { getAlertById } from '@/controllers/alerts';
import { READ_ONLY_TOOL } from '@/mcp/tools/annotations';
import { parseTimeRange } from '@/mcp/tools/query/helpers';
import type { ToolRegistrar } from '@/mcp/tools/types';
import { mcpUserError, validateObjectId } from '@/mcp/utils/errors';
import Alert from '@/models/alert';
import type { IDashboard } from '@/models/dashboard';
import type { ISavedSearch } from '@/models/savedSearch';
import { translateAlertDocumentToExternalAlertWithChartConfig } from '@/routers/external-api/v2/utils/alertChartConfig';
import { resolveAlertDisplayFields } from '@/utils/alerts';

import { type AlertHistoryRange, getFiringSummaries } from './alertFirings';
import {
  getAlertRangeHistory,
  getRecentEvaluations,
} from './alertHistorySummary';

const DEFAULT_RANGE_LOOKBACK_MS = ms('24h');

const jsonResult = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }],
});

export function registerGetAlert({
  context,
  registerTool,
}: ToolRegistrar): void {
  const { teamId } = context;
  const frontendUrl = config.FRONTEND_URL;

  registerTool(
    'clickstack_get_alert',
    {
      title: 'Get Alert(s)',
      annotations: READ_ONLY_TOOL,
      description:
        'Without an ID: list all alerts as a high-level summary ' +
        '(id, name, displayName, tags, state, source, interval). Optionally ' +
        'filter by current state (e.g. state="ALERT" for alerts firing now). ' +
        'With an ID: get full alert detail including configuration, ' +
        'displayName, tags, and recent evaluation history. ' +
        'For questions about a time window ("which alerts fired between X ' +
        'and Y", "when did it fire and clear"), pass that window as ' +
        'startTime/endTime: list mode then adds firedInRange, firingCount, ' +
        'firstFiredAt and lastClearedAt per alert, and detail mode adds ' +
        'firings[] (firedAt, clearedAt, peakValue) over the whole window. ' +
        'Without a window, history covers only the newest 20 evaluations. ' +
        'History is kept for 30 days. Evaluation state is the alert ' +
        "condition's state; a failed notification is reported as " +
        'notificationError and never changes the state or ends a firing.',
      inputSchema: z.object({
        id: z
          .string()
          .optional()
          .describe(
            'Alert ID from a previous list call or clickstack_save_alert. ' +
              'Omit to list all alerts, provide to get full detail.',
          ),
        state: z
          .enum(['ALERT', 'OK', 'DISABLED', 'INSUFFICIENT_DATA'])
          .optional()
          .describe(
            'List only alerts currently in this state; ignored when id is ' +
              'provided. Use ALERT to find alerts that are firing now. To ' +
              'find alerts that fired in a past window, use startTime/endTime ' +
              'instead.',
          ),
        startTime: z
          .string()
          .optional()
          .describe(
            'Start of the history window as ISO 8601. Pass the window the ' +
              'question asks about. Default when only endTime is set: 24 ' +
              'hours before endTime. Clamped to 31 days before endTime.',
          ),
        endTime: z
          .string()
          .optional()
          .describe(
            'End of the history window as ISO 8601. Default when only ' +
              'startTime is set: now.',
          ),
      }),
    },
    async ({ id, state, startTime, endTime }) => {
      const span = trace.getActiveSpan();
      span?.setAttribute('mcp.get_alert.mode', id ? 'detail' : 'list');

      let range: AlertHistoryRange | undefined;
      let rangeClamped = false;
      if (startTime != null || endTime != null) {
        const parsed = parseTimeRange(
          startTime,
          endTime,
          DEFAULT_RANGE_LOOKBACK_MS,
        );
        if ('error' in parsed) {
          return mcpUserError(parsed.error);
        }
        const minStartMs = parsed.endDate.getTime() - ALERT_HISTORY_MAX_SPAN_MS;
        rangeClamped = parsed.startDate.getTime() < minStartMs;
        range = {
          startTime: rangeClamped ? new Date(minStartMs) : parsed.startDate,
          endTime: parsed.endDate,
        };
        span?.setAttributes({
          'mcp.get_alert.range.start': range.startTime.toISOString(),
          'mcp.get_alert.range.end': range.endTime.toISOString(),
          'mcp.get_alert.range.duration_ms':
            range.endTime.getTime() - range.startTime.getTime(),
          'mcp.get_alert.range.clamped': rangeClamped,
        });
      }
      const rangeEcho = range && {
        startTime: range.startTime.toISOString(),
        endTime: range.endTime.toISOString(),
        ...(rangeClamped && {
          clamped: true,
          note: 'startTime was moved forward: alert history is kept for 30 days.',
        }),
      };

      // ── List all alerts (slim summary) ──
      if (!id) {
        const query: Record<string, unknown> = {
          team: new mongoose.Types.ObjectId(teamId),
        };
        if (state) {
          query.state = state;
        }
        const alerts = await Alert.find(query).populate<{
          savedSearch: ISavedSearch | null;
          dashboard: IDashboard | null;
        }>(['savedSearch', 'dashboard']);

        const summaries = range
          ? await getFiringSummaries(
              alerts.map(alert => ({
                alertId: new ObjectId(alert._id),
                interval: alert.interval as AlertInterval,
              })),
              range,
            )
          : undefined;

        const output = alerts.map(alert => {
          const { displayName, tags } = resolveAlertDisplayFields(alert, {
            savedSearch: alert.savedSearch,
            dashboard: alert.dashboard,
          });
          return {
            id: alert._id.toString(),
            name: alert.name,
            displayName,
            tags,
            state: alert.state,
            source: alert.source,
            interval: alert.interval,
            ...summaries?.get(alert._id.toString()),
            ...(frontendUrl ? { url: `${frontendUrl}/alerts` } : {}),
          };
        });

        span?.setAttribute('mcp.get_alert.alert_count', alerts.length);
        if (summaries) {
          span?.setAttribute(
            'mcp.get_alert.alerts_fired_count',
            [...summaries.values()].filter(s => s.firedInRange).length,
          );
        }

        return jsonResult(
          rangeEcho ? { range: rangeEcho, alerts: output } : output,
        );
      }

      // ── Get single alert (full detail) ──
      const idError = validateObjectId(id, 'alert ID');
      if (idError) return idError;
      span?.setAttribute('mcp.alert.id', id);

      const alert = await getAlertById(id, teamId);
      if (!alert) {
        return mcpUserError('Alert not found');
      }

      // Populate the refs the display name/tags derive from, so alerts written
      // before those fields existed still resolve to something meaningful.
      const populated = await alert.populate<{
        savedSearch: ISavedSearch | null;
        dashboard: IDashboard | null;
      }>(['savedSearch', 'dashboard']);

      const external =
        translateAlertDocumentToExternalAlertWithChartConfig(populated);

      const target = {
        alertId: new ObjectId(alert._id),
        interval: alert.interval as AlertInterval,
        thresholdType: alert.thresholdType,
      };
      const url = frontendUrl ? { url: `${frontendUrl}/alerts` } : {};

      if (!range) {
        const history = await getRecentEvaluations(target);
        return jsonResult({ ...external, history, ...url });
      }

      const { output, stats } = await getAlertRangeHistory(target, range);
      span?.setAttributes({
        'mcp.get_alert.firing_count': stats.firingCount,
        'mcp.get_alert.evaluation_pages': stats.pages,
        'mcp.get_alert.evaluations_scanned': stats.evaluationsScanned,
        'mcp.get_alert.evaluations_truncated': stats.evaluationsTruncated,
        'mcp.get_alert.notification_error_count': stats.notificationErrorCount,
        'mcp.get_alert.evaluation_error_count': stats.evaluationErrorCount,
      });

      return jsonResult({ ...external, range: rangeEcho, ...output, ...url });
    },
  );
}
