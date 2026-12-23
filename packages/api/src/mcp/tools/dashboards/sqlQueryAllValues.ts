import {
  getFilterVariableName,
  isSqlQueryFilter,
  isSqlQueryFilterValuesCutOff,
  renderSqlQueryFilterValuesQuery,
  SQL_QUERY_FILTER_VALUES_SETTINGS,
  toSqlQueryFilterValues,
} from '@hyperdx/common-utils/dist/filters';
import { parseVariableReference } from '@hyperdx/common-utils/dist/referenceVariables';
import {
  type ChartVariable,
  SourceKind,
} from '@hyperdx/common-utils/dist/types';
import {
  filterReferencedVariables,
  getAllSelectionDependencies,
} from '@hyperdx/common-utils/dist/variables';
import {
  ALL_SELECTION_MAX_OPTIONS,
  cutOffOptionsForAllMessage,
  expandAllSelections,
  getAllOptionsLoopErrors,
  noOptionsForAllMessage,
  tooManyOptionsForAllMessage,
} from '@hyperdx/common-utils/dist/variableSelection';

import {
  MCP_CLICKHOUSE_SETTINGS,
  MCP_REQUEST_TIMEOUT,
  toPlainMetricTables,
} from '@/mcp/tools/query/helpers';
import type { McpContext } from '@/mcp/tools/types';
import {
  getMcpClickhouseClient,
  McpConnectionNotFoundError,
} from '@/mcp/utils/clickhouse';
import { getMcpSource } from '@/mcp/utils/sources';
import {
  convertToInternalTileConfig,
  type ExternalDashboard,
  isConfigTile,
} from '@/routers/external-api/v2/utils/dashboards';
import type {
  ExternalDashboardFilter,
  ExternalDashboardFilterWithId,
  ExternalDashboardTileWithId,
} from '@/utils/zod';

import { getVariableSelections, type McpVariableValues } from './variables';

type ExternalFilter = ExternalDashboardFilter | ExternalDashboardFilterWithId;

type DashboardState = {
  variables: ChartVariable[];
  /** Selected values by variable name, for `$name` connection and source references. */
  selections: ReadonlyMap<string, string[]>;
  dateRange: [Date, Date];
};

/**
 * Expand "All" on SQL query filter variables by running each filter's values
 * query, as the dashboard does. A query that references another "All" runs
 * once that one's options load. "All" on a filter the dashboard disables, for
 * being in or after a loop of filter queries with "All", fails. "All" with no
 * options, and any "All" whose query needs it, is unavailable instead, so
 * only the tiles that use it fail.
 */
export async function expandSqlQueryAllVariables(
  context: McpContext,
  dashboard: Pick<ExternalDashboard, 'filters' | 'savedFilterValues'>,
  {
    variables,
    variableValues,
    dateRange,
  }: {
    /** From `resolveDashboardVariables`. */
    variables: ChartVariable[];
    variableValues: McpVariableValues | undefined;
    dateRange: [Date, Date];
  },
): Promise<
  | {
      variables: ChartVariable[];
      /** For "All" options that may be incomplete, keyed by variable name. */
      warnings: ReadonlyMap<string, string>;
      /** Why tiles can't use an "All" variable, keyed by variable name. */
      unavailable: ReadonlyMap<string, string>;
    }
  | { error: string }
> {
  const allNames = new Set(
    variables.filter(variable => variable.all).map(({ name }) => name),
  );
  const allFilters = new Map(
    (dashboard.filters ?? []).filter(isSqlQueryFilter).flatMap(filter => {
      const name = getFilterVariableName(filter);
      return name && allNames.has(name) ? [[name, filter] as const] : [];
    }),
  );
  const loopErrors = getAllOptionsLoopErrors(dashboard.filters ?? []);
  for (const filter of allFilters.values()) {
    const loopError = loopErrors.get(filter);
    if (loopError) return { error: loopError };
  }
  const dependencies = new Map(
    [...allFilters].map(([name, filter]) => [
      name,
      getAllSelectionDependencies(
        filter.sqlTemplate,
        allFilters.keys(),
        'sql',
        allNames,
      ).filter(dependency => dependency !== name),
    ]),
  );
  const selections = getVariableSelections(
    variableValues,
    dashboard.savedFilterValues,
  );
  const optionsByName = new Map<string, string[]>();
  const warnings = new Map<string, string>();
  const unavailable = new Map<string, string>();

  // Each round runs the queries whose dependencies have loaded. Loops were
  // rejected above, so every round runs or blocks at least one.
  let pending = [...allFilters];
  while (pending.length > 0) {
    // Repeated so the mark reaches the end of a chain whatever order the
    // filters are declared in
    let blocked = true;
    while (blocked) {
      blocked = false;
      for (const [name] of pending) {
        if (unavailable.has(name)) continue;
        const message = (dependencies.get(name) ?? [])
          .map(dependency => unavailable.get(dependency))
          .find(message => message != null);
        if (message) {
          unavailable.set(name, message);
          blocked = true;
        }
      }
    }
    pending = pending.filter(([name]) => !unavailable.has(name));

    const ready = pending.filter(([name]) =>
      (dependencies.get(name) ?? []).every(dependency =>
        optionsByName.has(dependency),
      ),
    );
    if (ready.length === 0) break;
    const results = await Promise.all(
      ready.map(async ([name, filter]) => ({
        name,
        filter,
        result: await loadOptions(context, filter, {
          variables: expandAllSelections(variables, optionsByName),
          selections,
          dateRange,
        }),
      })),
    );
    for (const { name, filter, result } of results) {
      if ('error' in result) {
        return {
          error: `Couldn't load the options for "All" on ${filter.name}: ${result.error}`,
        };
      }
      if (result.values.length > ALL_SELECTION_MAX_OPTIONS) {
        return { error: tooManyOptionsForAllMessage(filter.name) };
      }
      if (result.values.length === 0) {
        unavailable.set(
          name,
          noOptionsForAllMessage(filter.name, result.isCutOff),
        );
        continue;
      }
      optionsByName.set(name, result.values);
      if (result.isCutOff) {
        warnings.set(name, cutOffOptionsForAllMessage(filter.name));
      }
    }
    pending = pending.filter(entry => !ready.includes(entry));
  }
  return {
    variables: expandAllSelections(variables, optionsByName),
    warnings,
    unavailable,
  };
}

/**
 * The messages from `expandSqlQueryAllVariables`, its `warnings` or
 * `unavailable`, for the variables a tile uses.
 */
export function getTileAllMessages(
  tile: ExternalDashboardTileWithId,
  variables: ChartVariable[],
  messagesByName: ReadonlyMap<string, string>,
): string[] {
  if (messagesByName.size === 0 || !isConfigTile(tile)) return [];
  try {
    const { config } = convertToInternalTileConfig(tile);
    return filterReferencedVariables(config, variables).flatMap(
      variable => messagesByName.get(variable.name) ?? [],
    );
  } catch {
    // A tile the converter refuses fails when it runs; nothing to add here.
    return [];
  }
}

async function loadOptions(
  context: McpContext,
  filter: Extract<ExternalFilter, { type: 'SQL_QUERY' }>,
  { variables, selections, dateRange }: DashboardState,
): Promise<{ values: string[]; isCutOff: boolean } | { error: string }> {
  const resolve = (value: string | undefined) => {
    const name = parseVariableReference(value);
    return name == null ? value : selections.get(name)?.[0];
  };
  const noSelection = (reference: string) => ({
    error: `${reference} has no selection. Pass one ID for it in variableValues, or save a selection on the dashboard.`,
  });
  const connectionId = resolve(filter.connectionId);
  if (!connectionId) return noSelection(filter.connectionId);
  const sourceId = resolve(filter.sourceId);
  if (filter.sourceId && !sourceId) return noSelection(filter.sourceId);

  const source = sourceId ? await getMcpSource(context, sourceId) : undefined;
  if (sourceId && !source) return { error: `source ${sourceId} not found` };
  if (source && source.connection.toString() !== connectionId) {
    return { error: `source ${source.name} is not on the filter's connection` };
  }

  let rendered: ReturnType<typeof renderSqlQueryFilterValuesQuery>;
  try {
    rendered = renderSqlQueryFilterValuesQuery({
      sqlTemplate: filter.sqlTemplate,
      variables,
      dateRange,
      sourceTables: source
        ? {
            from: source.from,
            metricTables:
              source.kind === SourceKind.Metric
                ? toPlainMetricTables(source.metricTables)
                : undefined,
          }
        : undefined,
    });
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }

  try {
    const client = await getMcpClickhouseClient(context, connectionId, {
      requestTimeout: MCP_REQUEST_TIMEOUT,
    });
    const startedAt = Date.now();
    const response = await client.query<'JSON'>({
      query: rendered.sql,
      query_params: rendered.params,
      format: 'JSON',
      clickhouse_settings: {
        ...MCP_CLICKHOUSE_SETTINGS,
        ...SQL_QUERY_FILTER_VALUES_SETTINGS,
      },
    });
    const result = await response.json<{ value: string | null }>();
    return {
      values: toSqlQueryFilterValues(result.data ?? []),
      isCutOff: isSqlQueryFilterValuesCutOff(Date.now() - startedAt),
    };
  } catch (e) {
    if (e instanceof McpConnectionNotFoundError) {
      return { error: `connection ${connectionId} not found` };
    }
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
