import { withQueryCost } from '@hyperdx/common-utils/dist/clickhouse/node';
import { getMetadata } from '@hyperdx/common-utils/dist/core/metadata';
import { getSourceTableFilters } from '@hyperdx/common-utils/dist/core/searchChartConfig';
import {
  convertGranularityToSeconds,
  getFirstTimestampValueExpression,
  type Granularity,
  splitAndTrimWithBracket,
} from '@hyperdx/common-utils/dist/core/utils';
import type { TemplateMiner } from '@hyperdx/common-utils/dist/drain';
import {
  buildPatternPredicate,
  DATE_MASK,
  MAX_PREDICATE_TEMPLATE_LENGTH,
  minePatterns,
} from '@hyperdx/common-utils/dist/drain';
import type {
  ChartConfigWithDateRange,
  ChartVariable,
} from '@hyperdx/common-utils/dist/types';
import {
  DisplayType,
  getSampleWeightExpression,
  sampleWeightSql,
  SourceKind,
} from '@hyperdx/common-utils/dist/types';
import { trace } from '@opentelemetry/api';

import type { ClickhouseClient } from '@/clickhouse';
import type { McpContext } from '@/mcp/tools/types';
import {
  getMcpClickhouseClient,
  McpConnectionNotFoundError,
} from '@/mcp/utils/clickhouse';
import {
  type McpErrorResult,
  mcpServerError,
  mcpUserError,
} from '@/mcp/utils/errors';
import { getMcpSource } from '@/mcp/utils/sources';
import { MCP_QUERY_MAX_EXECUTION_SEC } from '@/mcp/utils/timeout';
import { getCounter } from '@/utils/instrumentation';
import logger from '@/utils/logger';
import { type Reduction, trimToolResponse } from '@/utils/trimToolResponse';

import {
  clickHouseErrorResult,
  normalizeBodyExpression,
  resolveBodyExpression,
} from './helpers';
import {
  andSql,
  PATTERN_MATCH_SEMANTICS,
  userWhereAsSql,
} from './patternDrilldown';

const drilldownWhereFailedCounter = getCounter(
  'hyperdx.mcp.event_patterns.drilldown_where_failed',
  {
    description:
      'Count of event pattern requests whose where filter could not be rendered as SQL for the drill-down.',
  },
);

// ─── Reusable window mining ──────────────────────────────────────────────────

// Shared by runEventPatterns (single window) and emerging_signals (two-window
// diff). Each returns either an error result (MCP shape) or the data.

type WindowOptions = {
  where?: string;
  whereLanguage?: 'lucene' | 'sql';
  bodyExpression?: string;
  /** Mine only the first maxBodyChars characters of each body. */
  maxBodyChars?: number;
  sampleSize?: number;
  trendBuckets?: number;
  abortSignal?: AbortSignal;
  /** Dashboard variables and their selected values. Omitted outside a dashboard context. */
  variables?: ChartVariable[];
  /** Also render every row filter as one SQL condition for drill-down. */
  includeDrilldownWhere?: boolean;
  /** Shared Drain miner, so cluster ids are comparable across windows. */
  miner?: TemplateMiner;
  /** Exclude rows at exactly endDate (half-open window), so two adjacent windows don't share a row. */
  endExclusive?: boolean;
};

/**
 * Row filters as one SQL condition ('' when there are none). Undefined when
 * not requested. The source table filter is always included; the caller
 * filter only when `includesUserFilter` is true (it could not be rendered as
 * SQL otherwise).
 */
type Drilldown = { where: string; includesUserFilter: boolean };

/** Sample-row column holding the events the row stands for (sampled trace sources). */
export const SAMPLE_WEIGHT_COLUMN = '__hdx_sample_weight';

/** Events a fetched row stands for: its sample weight column, or 1 when unsampled. */
export function sampleRowWeight(row: Record<string, unknown>): number {
  const w = Number(row[SAMPLE_WEIGHT_COLUMN]);
  return Number.isFinite(w) && w > 0 ? w : 1;
}

/**
 * Select list and total for one window. On a sampled trace source each row
 * also selects its weight, and the total is the weighted (estimated) count.
 */
export function sampleSelects(
  source: Parameters<typeof getSampleWeightExpression>[0],
  sampleSelect: string,
): { sampleSelect: string; countSelect: string } {
  const weightExpr = getSampleWeightExpression(source);
  if (!weightExpr) {
    return { sampleSelect, countSelect: 'count() as total' };
  }
  const weight = sampleWeightSql(weightExpr);
  return {
    sampleSelect: `${sampleSelect}, ${weight} as ${SAMPLE_WEIGHT_COLUMN}`,
    countSelect: `sum(${weight}) as total`,
  };
}

type WindowSample = {
  sampleRows: Record<string, unknown>[];
  /** Event count in the window, sample-rate corrected on sampled trace sources. */
  totalCount: number;
  bodyColumn: string;
  startDate: Date;
  endDate: Date;
  drilldown?: Drilldown;
  /** The source is sampled upstream, so counts are corrected by its sample rate. */
  sampleRateCorrected: boolean;
};

type MinedWindow = {
  patterns: ReturnType<typeof minePatterns>['patterns'];
  sampleMultiplier: number;
  /** Drain cluster id of each sampled row, in sampleRows order. */
  rowClusterIds: number[];
  totalCount: number;
  sampledCount: number;
  /** Events the sampled rows stand for (sampledCount when unsampled). */
  sampledWeight: number;
  bodyColumn: string;
  trendGranularity?: Granularity;
  trendBucketStarts: number[];
  drilldown?: Drilldown;
  sampleRateCorrected: boolean;
};

/** Sample rows and count the total for one window, without mining. */
export async function fetchWindowSample(
  context: McpContext,
  sourceId: string,
  startDate: Date,
  endDate: Date,
  options?: WindowOptions,
): Promise<{ error: McpErrorResult } | WindowSample> {
  const { teamId } = context;
  const sampleSize = options?.sampleSize ?? 10_000;

  const source = await getMcpSource(context, sourceId);
  if (!source) {
    return {
      error: mcpUserError(
        `Source not found: ${sourceId}. Call clickstack_list_sources to discover available source IDs.`,
      ),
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
    return {
      error: mcpUserError(
        `Connection not found for source: ${sourceId}. Call clickstack_list_sources to discover available source IDs.`,
      ),
    };
  }

  // Sanitize caller-supplied bodyExpression: a single column/map reference or
  // JSONExtractString over one. The allowlist rejects injection attempts like
  // "Body) OR (1=1".
  let bodyColumn: string | undefined;
  if (options?.bodyExpression) {
    const parts = splitAndTrimWithBracket(options.bodyExpression);
    const normalized =
      parts.length === 1 ? normalizeBodyExpression(parts[0]) : null;
    if (normalized == null) {
      return {
        error: mcpUserError(
          'bodyExpression must be a single column or map reference ' +
            '(e.g. "Body", "SpanName", "SpanAttributes[\'url.path\']"), or ' +
            'JSONExtractString over one with string-literal keys ' +
            "(e.g. \"JSONExtractString(Body, 'error', 'message')\"). " +
            'Other function calls, multiple expressions, or sub-queries are not allowed.',
        ),
      };
    }
    bodyColumn = normalized;
  } else {
    bodyColumn = resolveBodyExpression(source);
  }
  if (!bodyColumn) {
    return {
      error: mcpUserError(
        'Could not determine body column for pattern mining. ' +
          'This source may not have a body/spanName expression configured. ' +
          'Try specifying bodyExpression explicitly.',
      ),
    };
  }
  // Truncate in the query, so long bodies are not transferred, and in the
  // drill-down predicate, so it matches the prefix the template came from.
  // The tool schemas bound maxBodyChars to an integer from 1 to 1,000,000.
  if (options?.maxBodyChars != null) {
    bodyColumn = `leftUTF8(${bodyColumn}, ${options.maxBodyChars})`;
  }

  const filters = getSourceTableFilters(source);
  const tableFilterSql = andSql(
    ...filters.map(f => ('condition' in f ? f.condition : undefined)),
  );

  const metadata = getMetadata(clickhouseClient);
  const tsExpr = getFirstTimestampValueExpression(
    source.timestampValueExpression,
  );
  const implicitColumn =
    'implicitColumnExpression' in source
      ? source.implicitColumnExpression
      : undefined;
  const bodyExpression =
    source.kind === SourceKind.Log ? source.bodyExpression : undefined;
  const useTextIndexForImplicitColumn =
    'useTextIndexForImplicitColumn' in source
      ? source.useTextIndexForImplicitColumn
      : undefined;

  const selects = sampleSelects(
    source,
    `${bodyColumn} as __hdx_pattern_body, ${tsExpr} as __hdx_pattern_ts`,
  );

  // `variables` rides on both configs so the renderer expands variable
  // references and macros in `where` the same way it does for every other
  // dashboard tile. Undefined (the standalone-tool case) is a no-op there.
  const sampleConfig = {
    displayType: DisplayType.Search,
    source: source._id.toString(),
    select: selects.sampleSelect,
    from: {
      databaseName: source.from.databaseName,
      tableName: source.from.tableName,
    },
    where: options?.where ?? '',
    whereLanguage: options?.whereLanguage ?? ('lucene' as const),
    filters,
    connection: source.connection.toString(),
    timestampValueExpression: source.timestampValueExpression,
    implicitColumnExpression: implicitColumn,
    bodyExpression,
    useTextIndexForImplicitColumn,
    orderBy: [{ ordering: 'DESC' as const, valueExpression: 'rand()' }],
    limit: { limit: sampleSize, offset: 0 },
    dateRange: [startDate, endDate] as [Date, Date],
    ...(options?.endExclusive ? { dateRangeEndInclusive: false } : {}),
    variables: options?.variables,
  } satisfies ChartConfigWithDateRange;

  const countConfig = {
    displayType: DisplayType.Table,
    source: source._id.toString(),
    select: selects.countSelect,
    from: {
      databaseName: source.from.databaseName,
      tableName: source.from.tableName,
    },
    where: options?.where ?? '',
    whereLanguage: options?.whereLanguage ?? ('lucene' as const),
    filters,
    connection: source.connection.toString(),
    timestampValueExpression: source.timestampValueExpression,
    implicitColumnExpression: implicitColumn,
    bodyExpression,
    useTextIndexForImplicitColumn,
    limit: { limit: 1, offset: 0 },
    dateRange: [startDate, endDate] as [Date, Date],
    ...(options?.endExclusive ? { dateRangeEndInclusive: false } : {}),
    variables: options?.variables,
  } satisfies ChartConfigWithDateRange;

  // Drill-down is optional, so a caller filter that cannot be rendered as SQL
  // resolves to null instead of failing the mining. Once the queries fail the
  // client is closed under the rendering, so its failure is not reported.
  let queriesFailed = false;
  const userWherePromise: Promise<string | null | undefined> =
    options?.includeDrilldownWhere
      ? userWhereAsSql({
          where: options.where ?? '',
          whereLanguage: options.whereLanguage ?? 'lucene',
          variables: options.variables,
          metadata,
          databaseName: source.from.databaseName,
          tableName: source.from.tableName,
          connectionId: source.connection.toString(),
          implicitColumnExpression: implicitColumn,
          bodyExpression,
          useTextIndexForImplicitColumn,
        }).catch(err => {
          if (queriesFailed || options.abortSignal?.aborted) return null;
          trace.getActiveSpan()?.setAttributes({
            'mcp.event_patterns.drilldown_where_failed': true,
            'mcp.event_patterns.drilldown_where_error':
              err instanceof Error ? err.message : String(err),
          });
          drilldownWhereFailedCounter.add(1, {
            where_language: options.whereLanguage ?? 'lucene',
          });
          logger.warn(
            { err, teamId, sourceId },
            'event patterns: could not render where as SQL for drill-down',
          );
          return null;
        })
      : Promise.resolve(undefined);

  // The client is constructed fresh per call (not pooled) and serves the two
  // queries below plus the metadata lookups of the drill-down rendering — the
  // Drain mining afterward never touches it. Close it in a finally so the
  // underlying HTTP agent's sockets are released whether the queries succeed
  // or throw, rather than leaking one client per call (emerging_signals opens
  // two per invocation).
  let sampleResult, countResult;
  let userWhereSql: string | null | undefined;
  try {
    [sampleResult, countResult, userWhereSql] = await Promise.all([
      clickhouseClient.queryChartConfig({
        config: sampleConfig,
        metadata,
        querySettings: source.querySettings,
        opts: {
          clickhouse_settings: {
            max_execution_time: MCP_QUERY_MAX_EXECUTION_SEC,
          },
          abort_signal: options?.abortSignal,
        },
      }),
      clickhouseClient.queryChartConfig({
        config: countConfig,
        metadata,
        querySettings: source.querySettings,
        opts: {
          clickhouse_settings: {
            max_execution_time: MCP_QUERY_MAX_EXECUTION_SEC,
          },
          abort_signal: options?.abortSignal,
        },
      }),
      userWherePromise,
    ]);
  } catch (err) {
    queriesFailed = true;
    return { error: clickHouseErrorResult(err) };
  } finally {
    await clickhouseClient.close().catch(() => {});
  }

  const sampleRows = sampleResult.data ?? [];
  const totalCount = Number(countResult.data?.[0]?.total ?? 0);
  const drilldown =
    userWhereSql === undefined
      ? undefined
      : {
          where: andSql(tableFilterSql, userWhereSql ?? undefined),
          includesUserFilter: userWhereSql !== null,
        };
  return {
    sampleRows,
    totalCount,
    bodyColumn,
    startDate,
    endDate,
    drilldown,
    sampleRateCorrected: getSampleWeightExpression(source) != null,
  };
}

/** Drain-mine a fetched window. Synchronous, so callers control the order windows enter a shared miner. */
export function mineWindowSample(
  sample: WindowSample,
  options?: Pick<WindowOptions, 'trendBuckets' | 'miner'>,
): { error: McpErrorResult } | MinedWindow {
  const {
    sampleRows,
    totalCount,
    bodyColumn,
    startDate,
    endDate,
    drilldown,
    sampleRateCorrected,
  } = sample;
  // Return a Drain error as an {error} result instead of throwing, so callers
  // that only inspect the union get a clean MCP error rather than a 500.
  let mined: ReturnType<typeof minePatterns>;
  try {
    mined = minePatterns(sampleRows, {
      totalCount,
      startDate,
      endDate,
      trendBuckets: options?.trendBuckets ?? 0,
      maxSamples: 5,
      miner: options?.miner,
      getBody: row => {
        const raw = row.__hdx_pattern_body;
        return raw != null ? String(raw) : '';
      },
      getTimestamp: row => {
        const tsRaw = row.__hdx_pattern_ts;
        return tsRaw != null ? new Date(String(tsRaw)).getTime() : null;
      },
      getWeight: sampleRowWeight,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { error: mcpServerError(`Pattern mining failed: ${message}`) };
  }

  return {
    totalCount,
    bodyColumn,
    drilldown,
    sampleRateCorrected,
    patterns: mined.patterns,
    sampleMultiplier: mined.sampleMultiplier,
    rowClusterIds: mined.rowClusterIds,
    sampledCount: sampleRows.length,
    sampledWeight: mined.sampledWeight,
    trendGranularity: mined.trendGranularity,
    trendBucketStarts: mined.trendBucketStarts,
  };
}

/**
 * Sample + Drain-mine one time window and return the raw pattern groups
 * (template + counts), without MCP response formatting.
 */
async function mineWindowPatterns(
  context: McpContext,
  sourceId: string,
  startDate: Date,
  endDate: Date,
  options?: WindowOptions,
): Promise<{ error: McpErrorResult } | MinedWindow> {
  const sample = await fetchWindowSample(
    context,
    sourceId,
    startDate,
    endDate,
    options,
  );
  if ('error' in sample) return sample;
  return mineWindowSample(sample, options);
}

// ─── Event pattern mining ────────────────────────────────────────────────────

// Shrink samples, then long text, before the generic trim cuts whole patterns,
// so topN patterns survive when they can. whereSnippet is dropped, never
// shortened: a cut snippet is invalid SQL. Dropping it is the last step, so
// the generic fallback (which shortens strings) never sees one.
export const EVENT_PATTERNS_REDUCTIONS: Reduction[] = [
  { path: 'patterns[].samples', keep: 3 },
  { path: 'patterns[].samples', keep: 1 },
  { path: 'patterns[].samples[]', maxChars: 2000 },
  { path: 'patterns[].pattern', maxChars: 2000 },
  { path: 'patterns[].trend', drop: true },
  { path: 'patterns[].whereSnippet', drop: true },
];

export async function runEventPatterns(
  context: McpContext,
  sourceId: string,
  startDate: Date,
  endDate: Date,
  options?: {
    where?: string;
    whereLanguage?: 'lucene' | 'sql';
    bodyExpression?: string;
    maxBodyChars?: number;
    sampleSize?: number;
    topN?: number;
    trendBuckets?: number;
    abortSignal?: AbortSignal;
    /** Dashboard variables and their selected values. Omitted outside a dashboard context. */
    variables?: ChartVariable[];
  },
) {
  const topN = options?.topN ?? 20;
  // runEventPatterns defaults trendBuckets to 24 (single-window view wants a
  // per-pattern trend sparkline); the shared helper defaults to 0. Thread the
  // resolved value through so the delegated mining uses the same default.
  const trendBuckets = options?.trendBuckets ?? 24;

  // Delegate source/connection/body resolution + sample/count querying + Drain
  // mining to the shared helper. runEventPatterns keeps ONLY its richer
  // single-window response formatting (topN slicing, whereSnippet, trend ISO
  // conversion, sampleMultiplier usage). The helper wraps minePatterns in
  // try/catch and returns an {error} union, so a thrown Drain error surfaces as
  // a clean MCP error here rather than escaping.
  // Its own meter, so a dashboard tile reports only its own queries.
  const { result: mined, cost: statistics } = await withQueryCost(() =>
    mineWindowPatterns(context, sourceId, startDate, endDate, {
      where: options?.where,
      whereLanguage: options?.whereLanguage,
      bodyExpression: options?.bodyExpression,
      maxBodyChars: options?.maxBodyChars,
      sampleSize: options?.sampleSize,
      trendBuckets,
      abortSignal: options?.abortSignal,
      variables: options?.variables,
      includeDrilldownWhere: true,
    }),
  );
  if ('error' in mined) return mined.error;

  const {
    patterns: rawPatterns,
    sampleMultiplier,
    totalCount,
    sampledCount,
    sampledWeight,
    bodyColumn,
    trendGranularity,
    trendBucketStarts,
    drilldown,
    sampleRateCorrected,
  } = mined;

  const timeRange = {
    start: startDate.toISOString(),
    end: endDate.toISOString(),
  };

  if (sampledCount === 0) {
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              summary: {
                totalCount,
                sampledCount: 0,
                sampleMultiplier: 1,
                clusterCount: 0,
                patternsReturned: 0,
                bodyColumn,
                timeRange,
              },
              patterns: [],
              statistics,
              hint: 'No data found in the queried time range. Try setting startTime to a wider window (e.g. 24 hours ago) or check that filters match existing data.',
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  // ── Format response ──
  const slicedPatterns = rawPatterns.slice(0, topN);

  const patterns = slicedPatterns.map((p, i) => {
    const predicate = buildPatternPredicate(bodyColumn, p.pattern, {
      masks: [DATE_MASK],
    });
    const whereSnippet =
      predicate == null ? '' : andSql(drilldown?.where, predicate);

    const shareOfTotal = sampledWeight > 0 ? p.sampleWeight / sampledWeight : 0;

    const formattedTrend =
      trendBuckets > 0
        ? p.trend.map(t => ({
            ts: new Date(t.ts).toISOString(),
            count: t.count,
          }))
        : undefined;

    return {
      rank: i + 1,
      id: p.id,
      pattern: p.pattern,
      estimatedCount: p.estimatedCount,
      sampleCount: p.sampleCount,
      shareOfTotal: Math.round(shareOfTotal * 10000) / 10000,
      whereSnippet,
      whereLanguage: 'sql' as const,
      ...(predicate == null
        ? {
            drilldownUnavailable:
              `Template is longer than ${MAX_PREDICATE_TEMPLATE_LENGTH} characters, so ` +
              'whereSnippet is empty. Do not search with it; it would match every row.',
          }
        : {}),
      ...(formattedTrend ? { trend: formattedTrend } : {}),
      samples: p.samples.map(row => {
        const raw = row.__hdx_pattern_body;
        return raw != null ? String(raw) : '';
      }),
    };
  });

  const trendSummary =
    trendGranularity && trendBucketStarts.length > 0
      ? {
          requestedBuckets: trendBuckets,
          bucketCount: trendBucketStarts.length,
          bucketInterval: trendGranularity,
          firstBucketStart: new Date(trendBucketStarts[0]).toISOString(),
          lastBucketEnd: new Date(
            trendBucketStarts[trendBucketStarts.length - 1] +
              convertGranularityToSeconds(trendGranularity) * 1000,
          ).toISOString(),
        }
      : undefined;

  const output = {
    summary: {
      totalCount,
      sampledCount,
      sampleCoverage:
        totalCount > 0
          ? Math.round(Math.min(sampledWeight / totalCount, 1) * 10000) / 10000
          : 1,
      sampleMultiplier: Math.round(sampleMultiplier * 100) / 100,
      clusterCount: rawPatterns.length,
      patternsReturned: patterns.length,
      bodyColumn,
      timeRange,
      ...(sampleRateCorrected ? { sampleRateCorrected: true } : {}),
      ...(trendSummary ? { trend: trendSummary } : {}),
      drilldown: {
        tool: 'clickstack_search',
        sourceId,
        startTime: timeRange.start,
        endTime: timeRange.end,
        whereLanguage: 'sql',
        includesFilters: drilldown?.includesUserFilter ?? false,
        ...(drilldown?.includesUserFilter
          ? {}
          : {
              warning:
                'The where filter could not be rendered as SQL, so whereSnippet holds only ' +
                'the pattern predicate and the source table filter. AND your filter onto it ' +
                '(in SQL) before searching.',
            }),
        matchSemantics: PATTERN_MATCH_SEMANTICS,
      },
    },
    patterns,
    statistics,
    usage:
      (sampleRateCorrected
        ? "This source is sampled upstream, so every count is corrected by the source's " +
          'sample rate: totalCount is the estimated event count, and each sampled row ' +
          'stands for its sample rate in estimatedCount, shareOfTotal and trend. ' +
          'sampleCount is still the number of sampled rows in the pattern. ' +
          'estimatedCount is an extrapolation, not a count; use clickstack_table for ' +
          'sample-corrected counts. '
        : 'totalCount is exact. sampleCount is the number of sampled rows in the pattern. ' +
          'estimatedCount = sampleCount * sampleMultiplier, an extrapolation, not a count; ' +
          'use clickstack_table for exact counts. shareOfTotal = sampleCount / sampledCount. ') +
      (trendSummary
        ? 'trend.count = round(sampled rows in the bucket * sampleMultiplier). Buckets are ' +
          'summary.trend.bucketInterval wide and aligned to it, so there can be fewer ' +
          'than requested and the first/last can extend past timeRange (partial buckets). ' +
          'A 0 bucket means no SAMPLED row fell in it, not that none occurred: when ' +
          'sampleMultiplier is N, a bucket with fewer than about N real events often ' +
          'shows 0. Compare trends only for patterns with many sampled rows. '
        : '') +
      'To browse raw events of a pattern, call clickstack_search with the sourceId, ' +
      'startTime and endTime from summary.drilldown, where = whereSnippet, and ' +
      'whereLanguage = "sql". whereSnippet already includes the source table filter and, ' +
      'unless summary.drilldown.includesFilters is false, your where filter, so do not ' +
      'add them again. Skip patterns that have drilldownUnavailable.',
  };

  const {
    data: trimmedOutput,
    isTrimmed,
    notes: trimNotes,
  } = trimToolResponse(output, undefined, {
    reductions: EVENT_PATTERNS_REDUCTIONS,
  });

  const snippetsDropped = trimmedOutput.patterns.some(
    p => !('whereSnippet' in p),
  );
  const finalOutput = isTrimmed
    ? {
        ...trimmedOutput,
        note:
          'Result was trimmed for context size. Narrow the time range, add filters, or reduce topN to reduce data.' +
          (snippetsDropped
            ? ' whereSnippet was removed from the patterns to fit, so the usage steps for it do not apply; narrow the time range or filters, or lower topN, to get it back.'
            : ''),
        trimNotes,
      }
    : trimmedOutput;

  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(finalOutput, null, 2),
      },
    ],
  };
}
