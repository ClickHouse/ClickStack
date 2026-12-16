import {
  MapKeyIndexPartSelection,
  type PromqlSourceBackend,
  SourceKind,
  UseTextIndex,
} from '@hyperdx/common-utils/dist/types';

import {
  MV_AGGREGATE_FUNCTIONS,
  MV_GRANULARITY_OPTIONS,
} from '@/utils/materializedViews';

export const DEFAULT_DATABASE = 'default';

export const SOURCE_KIND_LABELS: Record<SourceKind, string> = {
  [SourceKind.Log]: 'Logs',
  [SourceKind.Trace]: 'Traces',
  [SourceKind.Metric]: 'OTel metrics',
  [SourceKind.Session]: 'Sessions',
  [SourceKind.Promql]: 'Time Series / Prometheus',
};

/**
 * The kind label for a source on a known connection. A PromQL source reads a
 * ClickHouse TimeSeries table or an external Prometheus API, depending on the
 * connection, so it is named after which one it uses.
 */
export function getSourceKindLabel(
  kind: SourceKind,
  connection?: { isPrometheusEndpoint?: boolean },
): string {
  if (kind !== SourceKind.Promql || connection == null) {
    return SOURCE_KIND_LABELS[kind];
  }
  return connection.isPrometheusEndpoint ? 'Prometheus' : 'Time Series';
}

export const KNOWN_COLUMNS_EXPRESSION_HELP_TEXT =
  'For Distributed table sources whose target tables have non-matching column sets. Provide a list of columns supported across all target tables; it is used instead of SELECT * when fetching full row data (e.g. the row side panel). Leave blank to select all columns. This should be a comma-separated list of column names - do not include non-column expressions or aliases.';

export const ROW_KEY_EXPRESSION_HELP_TEXT =
  'Comma-separated columns that together identify one row, e.g. the partition key, primary key, _block_number and _block_offset. When set, row details are looked up by these columns only.';

export const SERVICE_VERSION_EXPRESSION_HELP_TEXT =
  "Identifies the running release of a service. Defaults to the OpenTelemetry service.version resource attribute. Point it elsewhere if your release identifier lives in another attribute - under GitOps it is often the container image tag. If services in this table use different attributes, fall back across them: coalesce(nullIf(ResourceAttributes['service.version'], ''), nullIf(ResourceAttributes['container.image.tag'], '')).";

export const SEVERITY_NUMBER_EXPRESSION_HELP_TEXT =
  'Expression for the numeric OpenTelemetry severity (1-24), usually the SeverityNumber column. Leave blank if the table has no such column.';

export const EVENT_NAME_EXPRESSION_HELP_TEXT =
  'Expression for the OpenTelemetry log event name, usually the EventName column. Leave blank if the table has no such column.';

// Placeholder written into from.databaseName / from.tableName when the
// selected connection is Prometheus-only.
export const PROMETHEUS_PLACEHOLDER = 'prometheus';

export const MV_AGGREGATE_FUNCTION_OPTIONS = MV_AGGREGATE_FUNCTIONS.map(fn => ({
  value: fn,
  label: fn,
}));

// TODO: maybe otel clickhouse export migrate the schema?
export const OTEL_CLICKHOUSE_EXPRESSIONS = {
  timestampValueExpression: 'TimeUnix',
  resourceAttributesExpression: 'ResourceAttributes',
};

// Reuses MV_GRANULARITY_OPTIONS since it's already curated to match what
// convertDateRangeToGranularityString can return; '1 second' is excluded
// because that function's own floor is '15 second'.
export const MIN_AUTO_GRANULARITY_OPTIONS = [
  { value: '', label: 'No minimum' },
  ...MV_GRANULARITY_OPTIONS.filter(option => option.value !== '1 second'),
];

export const FILESYSTEM_CACHE_READ_ONLY_MIN_RANGE_OPTIONS = [
  { value: '', label: 'Never' },
  { value: '6 hour', label: 'Longer than 6 hours' },
  { value: '1 day', label: 'Longer than 1 day' },
  { value: '2 day', label: 'Longer than 2 days' },
  { value: '7 day', label: 'Longer than 7 days' },
  { value: '30 day', label: 'Longer than 30 days' },
];

export const PROMQL_BACKEND_OPTIONS: {
  value: PromqlSourceBackend;
  label: string;
}[] = [
  { value: 'auto', label: 'Auto (detect from server)' },
  { value: 'clickhouse-http', label: 'Prometheus HTTP API' },
  { value: 'table-function', label: 'Table functions' },
];

export const USE_TEXT_INDEX_OPTIONS = [
  {
    value: UseTextIndex.Auto,
    label: 'Auto (detect from schema)',
  },
  {
    value: UseTextIndex.Enabled,
    label: 'Force enable',
  },
  {
    value: UseTextIndex.Disabled,
    label: 'Force disable',
  },
];

export const MAP_KEY_INDEX_PART_SELECTION_OPTIONS = [
  { value: MapKeyIndexPartSelection.Median, label: 'Median (default)' },
  { value: MapKeyIndexPartSelection.Smallest, label: 'Smallest' },
  { value: MapKeyIndexPartSelection.Largest, label: 'Largest' },
];
