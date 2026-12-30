import { useEffect, useMemo, useRef } from 'react';
import {
  ClickHouseQueryError,
  ResponseJSON,
} from '@hyperdx/common-utils/dist/clickhouse';
import { Metadata } from '@hyperdx/common-utils/dist/core/metadata';
import {
  isKvItemsScopeError,
  RenderChartConfigOptions,
  renderSourceFiltersToSql,
} from '@hyperdx/common-utils/dist/core/renderChartConfig';
import {
  getSqlFilters,
  getSqlQueryFilterSourceTables,
  isSqlQueryFilterValuesCutOff,
  renderSqlQueryFilterValuesQuery,
  SQL_QUERY_FILTER_VALUES_SETTINGS,
  toSqlQueryFilterValues,
} from '@hyperdx/common-utils/dist/filters';
import { hasMacro } from '@hyperdx/common-utils/dist/macros';
import {
  BroadcastFilter,
  ChartVariable,
  Filter,
  SqlQueryDashboardFilter,
  TSource,
} from '@hyperdx/common-utils/dist/types';
import {
  keepPreviousData,
  useQueries,
  UseQueryResult,
} from '@tanstack/react-query';

import { getClickhouseClient } from '@/clickhouse';
import { useMetadataQueryAttribution } from '@/queryAttribution';
import { useSources } from '@/source';
import { mapKeyBy } from '@/utils';

import { useMetadataWithSettings } from './useMetadata';

/** First element of every values query key, followed by the connection. */
export const SQL_QUERY_FILTER_VALUES_QUERY_KEY =
  'dashboard-filter-sql-query-values';

type RenderedValuesQuery = ReturnType<typeof renderSqlQueryFilterValuesQuery>;

type ValuesCall = RenderedValuesQuery & {
  filterId: string;
  connection: string;
  sqlTemplate: string;
  source?: TSource;
  /** The broadcast conditions `$__filters` expands to, when the SQL uses it. */
  broadcastFilters: Filter[];
};

/** A values query's result. */
type QueriedValues = {
  values: string[];
  /** The query was cut off at its time limit, so `values` may be incomplete. */
  isCutOff: boolean;
};

export type DashboardState = {
  dateRange: [Date, Date];
  /** The dashboard's variables and their current selections, if any */
  variables?: ChartVariable[];
  /** The dashboard filter selections that broadcast to the given source */
  getDashboardFilters?: (sourceId: string) => BroadcastFilter[];
};

/**
 * A filter's values query with every macro but `$__filters` expanded, since
 * that one needs the source's metadata. `{ error }` when the filter can't
 * run, and undefined while its source loads.
 */
export function resolveValuesCall(
  filter: SqlQueryDashboardFilter,
  {
    sourcesById,
    isLoadingSources,
    dateRange,
    variables,
    getDashboardFilters,
  }: DashboardState & {
    sourcesById: ReturnType<typeof mapKeyBy<TSource>>;
    isLoadingSources: boolean;
  },
): { call: ValuesCall } | { error: string } | undefined {
  const source = filter.source ? sourcesById.get(filter.source) : undefined;
  if (filter.source && !source) {
    // Every source looks missing until the list arrives.
    return isLoadingSources
      ? undefined
      : { error: `Source ${filter.source} not found` };
  }
  // Variables can pair a source with a connection it isn't on.
  if (source && source.connection !== filter.connection) {
    return {
      error: `Source ${source.name} is not on the filter's connection`,
    };
  }
  try {
    const rendered = renderSqlQueryFilterValuesQuery({
      sqlTemplate: filter.sqlTemplate,
      variables,
      dateRange,
      sourceTables: source ? getSqlQueryFilterSourceTables(source) : undefined,
    });
    return {
      call: {
        filterId: filter.id,
        connection: filter.connection,
        sqlTemplate: filter.sqlTemplate,
        ...rendered,
        source,
        broadcastFilters:
          source && hasMacro(filter.sqlTemplate, 'filters')
            ? getSqlFilters(getDashboardFilters?.(source.id) ?? [])
            : [],
      },
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** The values query as it runs, with `$__filters` expanded too. */
export async function renderValuesCall(
  call: ValuesCall,
  {
    metadata,
    variables,
    dateRange,
    options,
  }: Pick<DashboardState, 'variables' | 'dateRange'> & {
    metadata: Metadata;
    options?: RenderChartConfigOptions;
  },
): Promise<RenderedValuesQuery> {
  if (!call.source || call.broadcastFilters.length === 0) {
    return call;
  }
  const filtersSQL = await renderSourceFiltersToSql({
    source: call.source,
    filters: call.broadcastFilters,
    metadata,
    options,
  });
  return renderSqlQueryFilterValuesQuery({
    sqlTemplate: call.sqlTemplate,
    variables,
    dateRange,
    sourceTables: getSqlQueryFilterSourceTables(call.source),
    filtersSQL,
  });
}

/** The values query key, without the leading key name. */
export const valuesCallKey = (call: ValuesCall) => [
  call.connection,
  call.sql,
  call.params,
  call.source?.id,
  call.broadcastFilters,
];

export function useSourcesById() {
  const { data: sources, isLoading: isLoadingSources } = useSources();
  const sourcesById = useMemo(() => mapKeyBy(sources ?? [], 'id'), [sources]);
  return { sourcesById, isLoadingSources };
}

export function useSqlQueryFilterValues({
  filters,
  dateRange,
  variables,
  getDashboardFilters,
  refreshKey,
}: DashboardState & {
  filters: SqlQueryDashboardFilter[];
  /**
   * When this changes, every query refetches, including one whose key didn't
   * change because its SQL ignores the time range. A request already in
   * flight is reused rather than repeated.
   */
  refreshKey?: string;
}) {
  const { sourcesById, isLoadingSources } = useSourcesById();
  const metadata = useMetadataWithSettings();

  // Expanded here so react-query keys on the SQL that actually runs, which
  // changes with other filters' selections. `$__filters` is expanded in the
  // query function instead, since that needs the source's metadata.
  const { calls, templateErrors } = useMemo(() => {
    const resolved: ValuesCall[] = [];
    const errors = new Map<string, string>();
    for (const filter of filters) {
      const result = resolveValuesCall(filter, {
        sourcesById,
        isLoadingSources,
        dateRange,
        variables,
        getDashboardFilters,
      });
      if (result && 'error' in result) {
        errors.set(filter.id, result.error);
      } else if (result) {
        resolved.push(result.call);
      }
    }
    return { calls: resolved, templateErrors: errors };
  }, [
    filters,
    variables,
    dateRange,
    sourcesById,
    isLoadingSources,
    getDashboardFilters,
  ]);

  const attribution = useMetadataQueryAttribution();

  const results: UseQueryResult<QueriedValues>[] = useQueries({
    queries: calls.map(call => ({
      queryKey: [SQL_QUERY_FILTER_VALUES_QUERY_KEY, ...valuesCallKey(call)],
      // Keep the last values while a new range or selection loads, rather than
      // blanking the dropdown.
      placeholderData: keepPreviousData,
      staleTime: 1000 * 60 * 5,
      retry: (failureCount: number, error: Error) =>
        !(error instanceof ClickHouseQueryError) && failureCount < 1,
      refetchOnWindowFocus: false,
      queryFn: async ({ signal }) => {
        // Reset by each attempt, so a cut-off reflects the query that answered.
        let startedAt = Date.now();
        const run = async (options?: RenderChartConfigOptions) => {
          const { sql, params } = await renderValuesCall(call, {
            metadata,
            variables,
            dateRange,
            options,
          });
          startedAt = Date.now();
          return getClickhouseClient({ attribution }).query<'JSON'>({
            query: sql,
            query_params: params,
            format: 'JSON',
            abort_signal: signal,
            connectionId: call.connection,
            clickhouse_settings: SQL_QUERY_FILTER_VALUES_SETTINGS,
          });
        };
        let response;
        try {
          response = await run();
        } catch (error) {
          // Same fallback as queryChartConfig: the filter's SQL may place
          // $__filters where the KV items column is out of scope.
          const isScopeError =
            call.source != null &&
            call.broadcastFilters.some(f => f.type === 'sql') &&
            (await isKvItemsScopeError({
              error,
              metadata,
              from: call.source.from,
              connectionId: call.connection,
            }));
          if (!isScopeError) throw error;
          response = await run({ filtersKvItemsRewrite: false });
        }
        const result = (await response.json()) as ResponseJSON<{
          value: string | null;
        }>;
        return {
          values: toSqlQueryFilterValues(result.data ?? []),
          isCutOff: isSqlQueryFilterValuesCutOff(Date.now() - startedAt),
        };
      },
    })),
  });

  // Keep each filter's last refresh while it waits on another filter's options.
  const lastRefreshByFilterRef = useRef(new Map<string, string | undefined>());
  useEffect(() => {
    results.forEach((result, index) => {
      const filterId = calls[index].filterId;
      const seen = lastRefreshByFilterRef.current.has(filterId);
      const previous = lastRefreshByFilterRef.current.get(filterId);
      lastRefreshByFilterRef.current.set(filterId, refreshKey);
      if (seen && previous !== refreshKey) {
        void result.refetch({ cancelRefetch: false });
      }
    });
  }, [refreshKey, results, calls]);

  return useMemo(() => {
    const data = new Map<
      string,
      {
        values: string[];
        isLoading: boolean;
        isCutOff?: boolean;
        isPlaceholder?: boolean;
      }
    >();
    const erroredFilterIds = new Set<string>();
    const filterErrorMessages = new Map<string, string>();

    results.forEach((result, index) => {
      const call = calls[index];
      if (!call) return;
      data.set(call.filterId, {
        values: result.data?.values ?? [],
        isLoading: result.isLoading,
        ...(result.data?.isCutOff ? { isCutOff: true } : {}),
        ...(result.isPlaceholderData ? { isPlaceholder: true } : {}),
      });
      if (result.isError) {
        erroredFilterIds.add(call.filterId);
        if (result.error instanceof Error) {
          filterErrorMessages.set(call.filterId, result.error.message);
        }
      }
    });

    for (const [filterId, message] of templateErrors) {
      data.set(filterId, { values: [], isLoading: false });
      erroredFilterIds.add(filterId);
      filterErrorMessages.set(filterId, message);
    }

    // A filter waiting on its source has no call yet, but is still loading.
    const isWaitingForSources =
      isLoadingSources && filters.some(filter => filter.source);
    for (const filter of filters) {
      if (isWaitingForSources && !data.has(filter.id)) {
        data.set(filter.id, { values: [], isLoading: true });
      }
    }

    return {
      data,
      erroredFilterIds,
      filterErrorMessages,
      isLoading: isWaitingForSources || results.some(r => r.isLoading),
      isFetching: isWaitingForSources || results.some(r => r.isFetching),
      isError: erroredFilterIds.size > 0,
    };
  }, [results, calls, templateErrors, filters, isLoadingSources]);
}
