import { trace } from '@opentelemetry/api';
import mongoose from 'mongoose';

import { mcpUserError } from '@/mcp/utils/errors';
import Alert, { AlertSource, type IAlert } from '@/models/alert';
import type {
  TileAlertLossReason,
  TileLosingAlerts,
} from '@/routers/external-api/v2/utils/dashboards';
import { getCounter } from '@/utils/instrumentation';

const tileAlertRefusals = getCounter(
  'hyperdx.mcp.dashboard.tile_alert_refusals',
  {
    description:
      'Dashboard writes through MCP refused because they would delete tile alerts.',
  },
);

export type McpTileAlert = ReturnType<typeof toMcpTileAlert>;

export type AlertAtRisk = { alert: McpTileAlert; reason: TileAlertLossReason };

function toMcpTileAlert(
  alert: Pick<
    IAlert,
    | 'tileId'
    | 'name'
    | 'threshold'
    | 'thresholdMax'
    | 'thresholdType'
    | 'interval'
    | 'state'
    | 'channel'
  > & { _id: mongoose.Types.ObjectId },
) {
  return {
    id: alert._id.toString(),
    tileId: alert.tileId ?? undefined,
    name: alert.name ?? undefined,
    threshold: alert.threshold,
    thresholdMax: alert.thresholdMax ?? undefined,
    thresholdType: alert.thresholdType,
    interval: alert.interval,
    state: alert.state,
    channel: alert.channel,
  };
}

/** Tile alerts on a dashboard, optionally limited to some tiles. */
export async function findTileAlerts({
  teamId,
  dashboardId,
  tileIds,
}: {
  teamId: string;
  dashboardId: string;
  tileIds?: string[];
}): Promise<McpTileAlert[]> {
  const alerts = await Alert.find({
    dashboard: dashboardId,
    team: teamId,
    source: AlertSource.TILE,
    ...(tileIds && { tileId: { $in: tileIds } }),
  }).lean();
  return alerts.map(toMcpTileAlert);
}

/** The existing alerts a save would delete, with the reason for each. */
export async function findAlertsAtRisk({
  teamId,
  dashboardId,
  tilesLosingAlerts,
}: {
  teamId: string;
  dashboardId: string;
  tilesLosingAlerts: TileLosingAlerts[];
}): Promise<AlertAtRisk[]> {
  if (tilesLosingAlerts.length === 0) return [];
  const reasonByTile = new Map(
    tilesLosingAlerts.map(t => [t.tileId, t.reason]),
  );
  const alerts = await findTileAlerts({
    teamId,
    dashboardId,
    tileIds: [...reasonByTile.keys()],
  });
  return alerts.flatMap(alert => {
    const reason = alert.tileId && reasonByTile.get(alert.tileId);
    return reason ? [{ alert, reason }] : [];
  });
}

function describeReason(reason: TileAlertLossReason): string {
  switch (reason) {
    case 'type-cannot-alert':
      return 'the tile config cannot carry an alert (e.g. its display type is not line, stacked_line, stacked_bar, or number)';
    case 'tile-removed':
      return 'the tile is not in the new tiles list';
    case 'references-variable':
      return 'the tile config depends on a data source or connection variable';
    default:
      return reason satisfies never;
  }
}

/**
 * Refuses a write that would delete alerts, listing them and how to proceed.
 * Returns null when nothing is at risk.
 */
export function getAlertsAtRiskError(alertsAtRisk: AlertAtRisk[]) {
  if (alertsAtRisk.length === 0) return null;
  trace
    .getActiveSpan()
    ?.setAttribute('mcp.dashboard.tile_alerts.at_risk', alertsAtRisk.length);
  tileAlertRefusals.add(1);

  const lines = alertsAtRisk.map(
    ({ alert, reason }) =>
      `- "${alert.name ?? '(unnamed)'}" (id ${alert.id}, tile ${alert.tileId}): ` +
      `${alert.thresholdType} ${alert.threshold}` +
      `${alert.thresholdMax != null ? `-${alert.thresholdMax}` : ''} every ${alert.interval}, ` +
      `channel ${JSON.stringify(alert.channel)}. ` +
      `It would be deleted because ${describeReason(reason)}.`,
  );
  return mcpUserError(
    `Nothing was saved: this change would delete ${alertsAtRisk.length} alert(s):\n` +
      `${lines.join('\n')}\n` +
      'Tell the user, then either:\n' +
      '(a) keep the alert: read it with clickstack_get_alert, then detach it with ' +
      'clickstack_save_alert, passing its id, source "inline", the tile\'s `config` ' +
      'from clickstack_get_dashboard_tile as chartConfig, and every other field ' +
      'you want to keep (updates replace the alert). If the tile depends on a ' +
      'data source or connection variable, give chartConfig a concrete source ' +
      'instead; or\n' +
      '(b) once the user confirms the alert can go, delete it with ' +
      'clickstack_delete_alert.\n' +
      'Then retry this call.',
  );
}
