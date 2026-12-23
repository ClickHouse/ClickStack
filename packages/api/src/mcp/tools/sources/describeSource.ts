import {
  convertCHDataTypeToJSType,
  filterColumnMetaByType,
  JSDataType,
} from '@hyperdx/common-utils/dist/clickhouse';
import { getQueryCost } from '@hyperdx/common-utils/dist/clickhouse/node';
import {
  getMetadata,
  quoteIdentifierIfNeeded,
  tcFromSource,
} from '@hyperdx/common-utils/dist/core/metadata';
import { type MetricTable, SourceKind } from '@hyperdx/common-utils/dist/types';
import { trace } from '@opentelemetry/api';
import SqlString from 'sqlstring';
import { z } from 'zod/v3';

import type { ClickhouseClient } from '@/clickhouse';
import { READ_ONLY_TOOL } from '@/mcp/tools/annotations';
import type { McpContext, ToolRegistrar, ToolResult } from '@/mcp/tools/types';
import {
  getMcpClickhouseClient,
  McpConnectionNotFoundError,
} from '@/mcp/utils/clickhouse';
import { mcpServerError, mcpUserError } from '@/mcp/utils/errors';
import { getVisibleMcpSource } from '@/mcp/utils/sources';
import {
  MCP_QUERY_MAX_EXECUTION_SEC,
  MCP_TIMEOUT_GRACE_MS,
  MCP_TOOL_TIMEOUT_MS,
  runWithTimeout,
  type TimeoutOutcome,
} from '@/mcp/utils/timeout';
import { getCounter } from '@/utils/instrumentation';
import logger from '@/utils/logger';
import { trimToolResponse } from '@/utils/trimToolResponse';

import { describePromqlSource } from './describePromqlSource';
import {
  DISCOVERABLE_METRIC_KINDS,
  QUERYABLE_METRIC_KINDS,
  type QueryableMetricKind,
  sanitizeMetricTables,
} from './metricKinds';
import {
  type MetricNameSample,
  sampleMetricNamesWithLookback,
} from './metricNames';
import { extractSourceConfig } from './schemas';

// How far back to look when querying the rollup tables for value samples.
const VALUE_SAMPLE_LOOKBACK_HOURS = 24;
const VALUE_SAMPLE_LOOKBACK_MS = VALUE_SAMPLE_LOOKBACK_HOURS * 60 * 60 * 1000;

// When discovery's signal is aborted; it then returns what it has so far.
export const DESCRIBE_TIMEOUT_MS = MCP_TOOL_TIMEOUT_MS;

// Extra time after the abort before the handler stops waiting, in case a
// ClickHouse call ignores the signal.
export const DESCRIBE_BACKSTOP_MS = MCP_TIMEOUT_GRACE_MS;

// Max sampled values per low-cardinality column / map attribute key.
const MAX_LC_VALUES = 20;
const MAX_MAP_KEY_VALUES = 5;
const MAX_MAP_KEYS_TO_SAMPLE = 10;

type SampledStage = 'lowCardinalityValues' | 'mapAttributeValues';

const samplingWarningsCounter = getCounter(
  'hyperdx.mcp.describe_source.sampling_warnings',
  {
    description:
      'clickstack_describe_source value-sampling stages that finished without returning any values, labeled by stage.',
  },
);

/**
 * Pick the representative metric table to use as the starting point for
 * schema/attribute discovery on a metric source. Prefers gauge → sum →
 * histogram → exponential histogram from the source's populated metricTables
 * map. Returns the ClickHouse table name, or undefined when no queryable metric
 * table is populated.
 */
function pickRepresentativeMetricTable(
  metricTables: MetricTable,
): { kind: QueryableMetricKind; tableName: string } | undefined {
  for (const kind of QUERYABLE_METRIC_KINDS) {
    const tableName = metricTables[kind];
    if (tableName) {
      return { kind, tableName };
    }
  }
  return undefined;
}

type DescribeProgress = {
  /**
   * Set once the column schema has loaded. Renders everything gathered so far,
   * with unfinished stages listed in skippedStages, so the handler can still
   * answer if discovery is stuck past the backstop.
   */
  snapshot?: () => ToolResult;
  /** Set on the final result: whether any stage was cut short. */
  partial?: boolean;
};

/**
 * Core schema-discovery logic. Stages after the column schema stop when
 * `signal` aborts, and the result is flagged partial.
 */
async function describeSourceSchema(
  context: McpContext,
  sourceId: string,
  metricName: string | undefined,
  signal: AbortSignal,
  progress: DescribeProgress,
): Promise<ToolResult> {
  const source = await getVisibleMcpSource(context, sourceId);
  if (!source) {
    return mcpUserError(
      `Source "${sourceId}" not found. Call clickstack_list_sources to see available source IDs.`,
    );
  }

  // Plain object for common-utils helpers: Mongoose subdocuments (e.g.
  // metadataMaterializedViews) break object-hash cache keys there.
  const sourceObject = source.toObject();
  const meta: Record<string, unknown> = {
    id: source._id.toString(),
    name: source.name,
    kind: source.kind,
    connectionId: source.connection.toString(),
    timestampColumn: source.timestampValueExpression,
    // Round-trippable config for clickstack_save_source (clone / read-modify-
    // write); includes fields the curated summary below omits.
    config: extractSourceConfig(sourceObject),
  };

  if (source.section) {
    meta.section = source.section;
  }

  if (source.kind === SourceKind.Promql) {
    return describePromqlSource({
      context,
      source,
      metricName,
      meta,
      signal,
      progress,
    });
  }

  if (
    'eventAttributesExpression' in source &&
    source.eventAttributesExpression
  ) {
    meta.eventAttributesColumn = source.eventAttributesExpression;
  }
  if (
    'resourceAttributesExpression' in source &&
    source.resourceAttributesExpression
  ) {
    meta.resourceAttributesColumn = source.resourceAttributesExpression;
  }

  // Key columns by source kind
  let representativeMetric:
    | { kind: QueryableMetricKind; tableName: string }
    | undefined;
  if (source.kind === SourceKind.Trace) {
    meta.keyColumns = {
      spanName: source.spanNameExpression,
      duration: source.durationExpression,
      durationPrecision: source.durationPrecision,
      statusCode: source.statusCodeExpression,
      serviceName: source.serviceNameExpression,
      traceId: source.traceIdExpression,
      spanId: source.spanIdExpression,
      ...(source.sampleRateExpression
        ? { sampleRate: source.sampleRateExpression }
        : {}),
    };
  } else if (source.kind === SourceKind.Log) {
    meta.keyColumns = {
      body: source.bodyExpression,
      serviceName: source.serviceNameExpression,
      severityText: source.severityTextExpression,
      severityNumber: source.severityNumberExpression,
      eventName: source.eventNameExpression,
      traceId: source.traceIdExpression,
    };
  } else if (source.kind === SourceKind.Metric) {
    // Filter out implementation-detail keys (e.g. a stray Mongoose `_id`
    // on the metricTables subdoc) so the agent only sees valid metric
    // kinds.
    const tables = sanitizeMetricTables(
      source.metricTables as Record<string, unknown> | undefined,
    );
    if (tables) meta.metricTables = tables;
    representativeMetric = pickRepresentativeMetricTable(source.metricTables);
    if (representativeMetric) {
      meta.discoveryMetricKind = representativeMetric.kind;
    }
  }

  // Resolve the table name we'll use for column / map-key / value
  // discovery. For non-metric sources this is just source.from.tableName.
  // For metric sources we use the representative metric table picked
  // above (gauge → sum → histogram → exponential histogram).
  const discoveryTableName =
    source.from.tableName || representativeMetric?.tableName || '';

  // Only early-return when there is truly no table to discover schema
  // against (e.g. a metric source with no populated metric tables).
  if (!discoveryTableName) {
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              source: meta,
              nextSteps: {
                query: `Use clickstack_timeseries, clickstack_table, or clickstack_search with sourceId "${sourceId}".`,
              },
              statistics: getQueryCost(),
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  let clickhouseClient: ClickhouseClient;
  try {
    clickhouseClient = await getMcpClickhouseClient(
      context,
      source.connection.toString(),
    );
  } catch (e) {
    if (!(e instanceof McpConnectionNotFoundError)) throw e;
    return mcpUserError(`Connection not found for source "${sourceId}".`);
  }
  const metadata = getMetadata(clickhouseClient);
  const databaseName = source.from.databaseName;
  const tableName = discoveryTableName;
  const connectionId = source.connection.toString();

  // Track which sampling stages were skipped due to timeout
  const skippedStages: string[] = [];
  // Stages that ran to completion but came back empty or failed.
  const samplingWarnings: string[] = [];
  const emptyStages = new Set<SampledStage>();
  const warnEmptySample = (stage: SampledStage, error: unknown) => {
    const reason = error instanceof Error ? ` (${error.message})` : '';
    emptyStages.add(stage);
    samplingWarnings.push(
      `${stage}: no values returned for the last ${VALUE_SAMPLE_LOOKBACK_HOURS} hours${reason}`,
    );
    samplingWarningsCounter.add(1, { stage });
  };

  // Shared by stages 2–4 so map-key discovery can use rollup tables
  // instead of falling back to expensive main-table scans.
  const { metadataMVs, mapKeyIndexMaxParts, mapKeyIndexPartSelection } =
    tcFromSource(sourceObject);

  const now = new Date();
  const dateRange: [Date, Date] = [
    new Date(now.getTime() - VALUE_SAMPLE_LOOKBACK_MS),
    now,
  ];

  // ── 1. Column schema ──────────────────────────────────────────────────
  const columns = await metadata.getColumns({
    databaseName,
    tableName,
    connectionId,
  });

  meta.columns = columns.map(c => ({
    name: c.name,
    type: c.type,
    jsType: convertCHDataTypeToJSType(c.type),
    ...(c.default_type && {
      defaultKind: c.default_type,
      defaultExpression: c.default_expression,
    }),
    ...(c.comment && { comment: c.comment }),
  }));
  // Only a map lookup makes a useful example; a DEFAULT can be a constant.
  const storedColumn = columns.find(
    c =>
      c.default_type === 'MATERIALIZED' && /^\w+\[/.test(c.default_expression),
  );
  const materializedColumnsHint =
    storedColumn &&
    'A MATERIALIZED column stores the value of its defaultExpression. In clickstack_sql, read ' +
      `${quoteIdentifierIfNeeded(storedColumn.name)} instead of ${storedColumn.default_expression}: ` +
      'the query then skips reading the whole Map. Builder tools make this swap automatically.';

  const isMetricSource = source.kind === SourceKind.Metric;
  const mapColumns = filterColumnMetaByType(columns, [JSDataType.Map]) ?? [];
  const lcColumns = columns.filter(c => {
    const normalized = c.type.replace(/\s/g, '');
    return (
      normalized.startsWith('LowCardinality(') &&
      (normalized.includes('String') || normalized.includes('string'))
    );
  });
  const metricKinds =
    source.kind === SourceKind.Metric
      ? DISCOVERABLE_METRIC_KINDS.flatMap(kind => {
          const kindTableName = source.metricTables[kind];
          return kindTableName ? [{ kind, kindTableName }] : [];
        })
      : [];
  // Stages with nothing to sample can't be skipped, so the snapshot must not
  // report them as missing.
  const optionalStages = [
    ...(mapColumns.length > 0 ? ['mapAttributeKeys'] : []),
    ...(lcColumns.length > 0 ? ['lowCardinalityValues'] : []),
    ...(mapColumns.length > 0 ? ['mapAttributeValues'] : []),
    ...(metricKinds.length > 0 ? ['metricNames'] : []),
  ];
  const finishedStages = new Set<string>();
  progress.snapshot = () =>
    formatDescribeResult({
      sourceId,
      sourceKind: source.kind,
      meta,
      isMetricSource,
      skippedStages: [
        ...skippedStages,
        ...optionalStages.filter(
          s => !finishedStages.has(s) && !skippedStages.includes(s),
        ),
      ],
      samplingWarnings,
      lcValuesMissing: emptyStages.has('lowCardinalityValues'),
      materializedColumnsHint,
    });

  // ── 2. Map attribute keys ─────────────────────────────────────────────
  // timestampValueExpression is threaded into getMapKeys / getAllKeyValues /
  // sampleMetricNamesForKind below so the no-rollup fallback path (i.e.
  // metric sources, which don't have metadataMaterializedViews configured)
  // can scope its scan to dateRange instead of going unbounded against
  // the raw metric table on cold cache.
  const timestampValueExpression = source.timestampValueExpression;
  const mapKeysResults: Record<string, string[]> = {};

  if (!signal.aborted) {
    await Promise.all(
      mapColumns.map(async col => {
        try {
          const keys = await metadata.getMapKeys({
            databaseName,
            tableName,
            column: col.name,
            maxKeys: 50,
            connectionId,
            metadataMVs,
            mapKeyIndexMaxParts,
            mapKeyIndexPartSelection,
            dateRange,
            timestampValueExpression,
            signal,
          });
          mapKeysResults[col.name] = keys;
          // Visible to the backstop snapshot before the other columns finish.
          meta.mapAttributeKeys = mapKeysResults;
        } catch (e) {
          logger.warn(
            { sourceId, column: col.name, error: e },
            'Failed to fetch map keys for column',
          );
        }
      }),
    );
  }

  // Any column still missing at the abort means the key list is incomplete.
  if (
    signal.aborted &&
    Object.keys(mapKeysResults).length < mapColumns.length
  ) {
    skippedStages.push('mapAttributeKeys');
  }
  finishedStages.add('mapAttributeKeys');
  // No keys and no abort means stage 4 has nothing to sample. No keys because
  // of the abort means it was never sampled, matching the backstop snapshot.
  if (Object.keys(mapKeysResults).length === 0) {
    if (signal.aborted && mapColumns.length > 0) {
      skippedStages.push('mapAttributeValues');
    }
    finishedStages.add('mapAttributeValues');
  }

  // ── 3. Low-cardinality column value sampling ──────────────────────────
  const lowCardinalityValues: Record<string, string[]> = {};
  let lcError: unknown;

  if (lcColumns.length > 0 && !signal.aborted) {
    try {
      const results = await metadata.getAllKeyValues({
        databaseName,
        tableName,
        keyExpressions: lcColumns.map(col => col.name),
        maxValuesPerKey: MAX_LC_VALUES,
        connectionId,
        metadataMVs,
        mapKeyIndexMaxParts,
        mapKeyIndexPartSelection,
        dateRange,
        timestampValueExpression,
        signal,
      });
      for (const { key, value } of results) {
        if (value.length > 0) {
          lowCardinalityValues[key] = value.map(v => v.toString());
        }
      }
    } catch (e) {
      lcError = e;
      logger.warn(
        { sourceId, error: e },
        'Failed to sample low-cardinality column values',
      );
    }
  }

  const lcSampledKeys = Object.keys(lowCardinalityValues).length;
  trace
    .getActiveSpan()
    ?.setAttribute('mcp.describe_source.lc_sampled_keys', lcSampledKeys);
  // getAllKeyValues drops aborted chunks instead of throwing, so any result
  // returned after the abort may be missing keys.
  if (lcColumns.length > 0 && signal.aborted) {
    skippedStages.push('lowCardinalityValues');
  } else if (lcColumns.length > 0 && lcSampledKeys === 0) {
    // getAllKeyValues also swallows per-strategy failures, so an empty result
    // can mean a failed lookup, not an empty table.
    warnEmptySample('lowCardinalityValues', lcError);
  }
  if (lcSampledKeys > 0) {
    meta.lowCardinalityValues = lowCardinalityValues;
  }
  finishedStages.add('lowCardinalityValues');

  // ── 4. Map attribute value sampling (best-effort) ─────────────────────
  if (Object.keys(mapKeysResults).length > 0 && !signal.aborted) {
    const mapAttributeValues: Record<string, string[]> = {};
    let mapValuesError: unknown;

    const keyExprs: string[] = [];
    for (const [colName, keys] of Object.entries(mapKeysResults)) {
      for (const key of keys.slice(0, MAX_MAP_KEYS_TO_SAMPLE)) {
        // Map keys come from ClickHouse data (customer telemetry) so they can
        // contain arbitrary characters, including single quotes. Escape as a
        // SQL string literal — `SqlString.escape` returns a fully-quoted,
        // safely-escaped value — before embedding in the key expression.
        keyExprs.push(`${colName}[${SqlString.escape(key)}]`);
      }
    }

    try {
      const results = await metadata.getAllKeyValues({
        databaseName,
        tableName,
        keyExpressions: keyExprs,
        maxValuesPerKey: MAX_MAP_KEY_VALUES,
        connectionId,
        metadataMVs,
        mapKeyIndexMaxParts,
        mapKeyIndexPartSelection,
        dateRange,
        timestampValueExpression,
        signal,
      });
      for (const { key, value } of results) {
        if (value.length > 0) {
          mapAttributeValues[key] = value.map(v => v.toString());
        }
      }
    } catch (e) {
      mapValuesError = e;
      logger.warn(
        { sourceId, error: e },
        'Failed to sample map attribute values',
      );
    }

    if (signal.aborted) {
      skippedStages.push('mapAttributeValues');
    } else if (
      keyExprs.length > 0 &&
      Object.keys(mapAttributeValues).length === 0
    ) {
      warnEmptySample('mapAttributeValues', mapValuesError);
    }
    if (Object.keys(mapAttributeValues).length > 0) {
      meta.mapAttributeValues = mapAttributeValues;
    }
  } else if (Object.keys(mapKeysResults).length > 0) {
    // Signal was already aborted before we started this stage
    skippedStages.push('mapAttributeValues');
  }
  finishedStages.add('mapAttributeValues');

  // ── 5. Metric name + unit + description sampling ──────────────────────
  // For metric sources, sample distinct MetricName values per discoverable
  // kind (including the non-queryable summary kind, so agents know those
  // metrics exist) so the agent has a starter list without needing a
  // follow-up call to clickstack_list_metrics for the common case
  // (<= 20 metrics/kind).
  // Defensively check for MetricUnit / MetricDescription columns: they
  // exist on the standard OTel Collector schema but a custom metric table
  // may not declare them.
  if (metricKinds.length > 0 && !signal.aborted) {
    const metricNames: Record<string, MetricNameSample[]> = {};
    let sampledKinds = 0;
    await Promise.all(
      metricKinds.map(async ({ kind, kindTableName }) => {
        try {
          const samples = await sampleMetricNamesWithLookback({
            metadata,
            clickhouseClient,
            databaseName,
            tableName: kindTableName,
            connectionId,
            now,
            timestampValueExpression,
            signal,
          });
          // The sampler returns [] rather than throwing when aborted, so an
          // empty result after the abort may just be a cut-short lookback.
          if (samples.length > 0 || !signal.aborted) sampledKinds++;
          if (samples.length > 0) {
            metricNames[kind] = samples;
            meta.metricNames = metricNames;
          }
        } catch (e) {
          logger.warn(
            { sourceId, kind, error: e },
            'Failed to sample metric names for kind',
          );
        }
      }),
    );
    if (signal.aborted && sampledKinds < metricKinds.length) {
      skippedStages.push('metricNames');
    }
  } else if (metricKinds.length > 0) {
    skippedStages.push('metricNames');
  }
  finishedStages.add('metricNames');

  progress.partial = skippedStages.length > 0;
  return formatDescribeResult({
    sourceId,
    sourceKind: source.kind,
    meta,
    isMetricSource,
    skippedStages,
    samplingWarnings,
    lcValuesMissing: emptyStages.has('lowCardinalityValues'),
    materializedColumnsHint,
  });
}

// Agents that never fetch the query_guide prompt still call this tool, so the
// key differences between SDK generations that cause empty results go here.
const OTEL_KEYS_HINTS = new Map<SourceKind, string>([
  [
    SourceKind.Trace,
    'Keys vary by SDK generation: current http.request.method, http.response.status_code, ' +
      'url.full (client) or url.path (server); legacy http.method, http.status_code, ' +
      'http.url, http.target; http.route is unchanged. Check mapAttributeKeys; if both appear, ' +
      "filter on both. Exceptions are span events: has(Events.Name, 'exception') (SQL).",
  ],
  [
    SourceKind.Log,
    'If keyColumns.severityNumber is set, errors are (SeverityNumber >= 17 OR ' +
      "(SeverityNumber = 0 AND match(lower(SeverityText), '^(err|fatal|crit|emerg|alert)'))). " +
      'keyColumns.eventName values: browser.navigation, browser.user_action.click, ' +
      "browser.console, exception. Browser session: LogAttributes['session.id'] " +
      "(legacy: ResourceAttributes['rum.sessionId']); one key per lookup, not an OR.",
  ],
]);

function formatDescribeResult({
  sourceId,
  sourceKind,
  meta,
  isMetricSource,
  skippedStages,
  samplingWarnings,
  lcValuesMissing,
  materializedColumnsHint,
}: {
  sourceId: string;
  sourceKind: SourceKind;
  meta: Record<string, unknown>;
  isMetricSource: boolean;
  skippedStages: string[];
  samplingWarnings: string[];
  lcValuesMissing: boolean;
  materializedColumnsHint: string | undefined;
}): ToolResult {
  // Flag partial results so the LLM knows value samples may be incomplete.
  // Copy rather than mutate: the backstop snapshot renders `meta` while
  // discovery may still be writing to it.
  const source = {
    ...meta,
    ...(skippedStages.length > 0 && { partial: true, skippedStages }),
    ...(samplingWarnings.length > 0 && {
      samplingWarnings: [...samplingWarnings],
    }),
  };

  const lcValuesHint = lcValuesMissing
    ? 'No column values were sampled (see samplingWarnings). Do not guess filter values — ' +
      'check the real values first with clickstack_table (groupBy the column) or clickstack_search.'
    : skippedStages.length > 0
      ? 'Value sampling was partially skipped due to timeout. ' +
        'The values shown may be incomplete — verify with a clickstack_search query if needed.'
      : 'These are the REAL values in your data — use them in filters instead of guessing. ' +
        'Example: where: "SeverityText:error" (if \'error\' appears in the sampled values above).';

  const otelKeysHint = OTEL_KEYS_HINTS.get(sourceKind);

  const queryNextStep = isMetricSource
    ? `Use clickstack_timeseries or clickstack_table with sourceId "${sourceId}" and metricType/metricName from above. ` +
      'Summary metrics (metricTables.summary) are not supported by those tools — ' +
      "query the summary table with clickstack_sql using this source's connectionId."
    : `Use clickstack_timeseries, clickstack_table, or clickstack_search with sourceId "${sourceId}" and the columns/attributes above.`;
  const discoveryNextStep = isMetricSource
    ? `For more metric names than the sample above, call clickstack_list_metrics with sourceId "${sourceId}". For per-metric attribute keys + sampled values, call clickstack_describe_metric with sourceId and metricName.`
    : undefined;

  const {
    data: output,
    isTrimmed,
    notes: trimNotes,
  } = trimToolResponse({
    source,
    usage: {
      topLevelColumns:
        'Use directly in valueExpression/groupBy with PascalCase: Duration, StatusCode, SpanName',
      mapAttributes:
        "Use bracket syntax: SpanAttributes['http.request.method'], ResourceAttributes['service.name']",
      lowCardinalityValues: lcValuesHint,
      ...(otelKeysHint && { otelKeys: otelKeysHint }),
      ...(materializedColumnsHint && {
        materializedColumns: materializedColumnsHint,
      }),
      ...(isMetricSource && {
        metricNames:
          'Each entry maps a metric kind (gauge/sum/histogram/exponential histogram/summary) to a sample of metric names ' +
          'available on that table. Pass metricType + metricName on each select item. ' +
          'EXCEPTION: summary metrics cannot be charted — query them with clickstack_sql ' +
          "against the table in metricTables.summary using this source's connectionId.",
      }),
    },
    nextSteps: {
      query: queryNextStep,
      mapAttributeAccess:
        "Use bracket syntax for map columns: ResourceAttributes['service.name'], SpanAttributes['http.request.method']",
      ...(discoveryNextStep && { discovery: discoveryNextStep }),
    },
    statistics: getQueryCost(),
  });

  const finalOutput = isTrimmed
    ? {
        ...output,
        note: 'Result was trimmed for context size. Some columns or sampled values may be omitted.',
        trimNotes,
      }
    : output;

  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(finalOutput),
      },
    ],
  };
}

export function registerDescribeSource({
  context,
  registerTool,
}: ToolRegistrar): void {
  const { teamId } = context;

  registerTool(
    'clickstack_describe_source',
    {
      title: 'Describe Source Schema',
      annotations: READ_ONLY_TOOL,
      description:
        'CALL THIS BEFORE WRITING QUERIES — prevents unknown-column errors.\n\n' +
        'Returns the full column schema, map-attribute keys, and sampled low-cardinality ' +
        'values (e.g. SeverityText, StatusCode, ServiceName) for a single data source.\n\n' +
        'Workflow: call clickstack_list_sources first to get source IDs, then call this tool ' +
        'for each source you plan to query.\n\n' +
        'Returns:\n' +
        '- columns[]: column name, ClickHouse type, JS type, comment, and default kind/expression ' +
        "(a MATERIALIZED column stores a value such as SpanAttributes['http.method'])\n" +
        '- mapAttributeKeys: discovered keys in Map columns (e.g. SpanAttributes, ResourceAttributes)\n' +
        '- lowCardinalityValues: sampled values for LowCardinality(String) columns ' +
        '(SeverityText, StatusCode, ServiceName, etc.) — use these in filters instead of guessing\n' +
        '- mapAttributeValues: sampled top values for the most common map attribute keys ' +
        "(e.g. ResourceAttributes['service.name'] top values)\n\n" +
        `Value sampling stops after ${MCP_QUERY_MAX_EXECUTION_SEC} seconds. If it is cut short, the result still includes ` +
        'the columns and sets partial: true with skippedStages listing what is missing. ' +
        'If sampling finishes but returns nothing, samplingWarnings says so — verify values with a query before filtering on them.\n\n' +
        'Cost: one describe call prevents 3–5 exploratory queries against non-existent columns.',
      inputSchema: z.object({
        sourceId: z
          .string()
          .describe(
            'The source ID to describe. Get this from clickstack_list_sources.',
          ),
        metricName: z
          .string()
          .min(1)
          .optional()
          .describe(
            'PromQL sources only: list the label names of this metric. ' +
              'Without it, a PromQL source on a ClickHouse table lists metric names only.',
          ),
      }),
    },
    async ({ sourceId, metricName }) => {
      const progress: DescribeProgress = {};

      const span = trace.getActiveSpan();
      const recordOutcome = (
        outcome: 'complete' | 'partial' | 'timeout' | 'error',
      ) => {
        span?.setAttribute('mcp.describe_source.outcome', outcome);
        if (outcome === 'partial' || outcome === 'timeout') {
          logger.warn(
            { teamId, sourceId, outcome },
            'clickstack_describe_source hit its deadline',
          );
        }
      };
      const timedOutResult = () => {
        if (progress.snapshot) {
          recordOutcome('partial');
          return progress.snapshot();
        }
        recordOutcome('timeout');
        return mcpServerError(
          'Schema discovery timed out before the column schema loaded. ' +
            'The ClickHouse server may be under load. Try again, or use ' +
            'clickstack_list_sources for basic source info without schema details.',
        );
      };

      // At the deadline, discovery skips its remaining stages and returns
      // what it has. The grace window covers ClickHouse calls that ignore
      // the signal: past it we answer from the latest snapshot instead.
      let outcome: TimeoutOutcome<ToolResult>;
      try {
        outcome = await runWithTimeout(
          signal =>
            describeSourceSchema(
              context,
              sourceId,
              metricName,
              signal,
              progress,
            ),
          { timeoutMs: DESCRIBE_TIMEOUT_MS, graceMs: DESCRIBE_BACKSTOP_MS },
        );
      } catch (e) {
        logger.warn(
          { teamId, sourceId, error: e },
          'Failed to describe source schema',
        );
        throw e;
      }
      if (outcome.timedOut) {
        return timedOutResult();
      }
      const result = outcome.value;
      recordOutcome(
        result.isError ? 'error' : progress.partial ? 'partial' : 'complete',
      );
      return result;
    },
  );
}
