import {
  filterSupportsAllValue,
  getDashboardVariableDeclarations,
  getDashboardVariableFilters,
  getFilterVariableName,
  isDataSourceFilter,
  isFilterVariableEnabled,
  isStaticListFilter,
} from '@hyperdx/common-utils/dist/filters';
import { getSavedConfigAllowedSourceKinds } from '@hyperdx/common-utils/dist/guards';
import {
  buildReferenceChartVariables,
  getReferenceVariableFilters,
  getStringField,
  isSourceOfferedByVariable,
  parseVariableReference,
  type ReferenceVariableConnection,
  type ReferenceVariableSource,
} from '@hyperdx/common-utils/dist/referenceVariables';
import {
  type ChartVariable,
  DashboardFilterSchema,
  type SavedChartConfig,
  SourceKind,
} from '@hyperdx/common-utils/dist/types';
import {
  filterReferencedVariables,
  isFilterSingleSelect,
} from '@hyperdx/common-utils/dist/variables';
import { expandAllSelections } from '@hyperdx/common-utils/dist/variableSelection';
import { omit } from 'lodash';
import { z } from 'zod/v3';

import type { McpContext } from '@/mcp/tools/types';
import { getMcpConnections } from '@/mcp/utils/connections';
import { getMcpSources } from '@/mcp/utils/sources';
import type { ISource } from '@/models/source';
import {
  convertToInternalTileConfig,
  type ExternalDashboard,
  isConfigTile,
  isRawSqlExternalTileConfig,
} from '@/routers/external-api/v2/utils/dashboards';
import type {
  ExternalDashboardFilter,
  ExternalDashboardFilterWithId,
  ExternalDashboardTileWithId,
} from '@/utils/zod';

type ExternalFilters =
  | (ExternalDashboardFilter | ExternalDashboardFilterWithId)[]
  | undefined;

/** Names of the data source and connection variables a dashboard declares. */
function getReferenceVariableNames(filters: ExternalFilters): Set<string> {
  return new Set(getReferenceVariableFilters(filters).map(({ name }) => name));
}

/** Optional per-variable selection for a tile run. */
export const mcpVariableValuesParam = z
  .array(
    z.object({
      name: z
        .string()
        .describe(
          "Variable name, as declared by a filter's variableName. Get the " +
            'list from clickstack_get_dashboard.',
        ),
      values: z
        .array(z.string())
        .describe(
          'Values to treat as selected. An empty array means nothing is selected for this variable. ' +
            "For a STATIC_LIST filter's variable, every value must be one of the filter's declared options. " +
            'For a DATA_SOURCE or CONNECTION variable, pass one source or connection ID; it ' +
            "overrides the dashboard's saved selection.",
        ),
      all: z
        .literal(true)
        .optional()
        .describe(
          'Set true to simulate "All" on a filter that sets allowAll; ' +
            '`values` is then ignored (pass []).',
        ),
    }),
  )
  .describe(
    'Optional simulated dashboard variable selection for this run. Every ' +
      'variable the dashboard declares defaults to EMPTY, which is the state a ' +
      'freshly-opened dashboard is in. Supply values here to check that a tile narrows ' +
      'as expected once the user picks something. Variables not listed stay empty.',
  );

export type McpVariableValues = z.infer<typeof mcpVariableValuesParam>;

/**
 * The value variables a dashboard tile runs with.
 *
 * The declarations come from the dashboard's variable-enabled filters, with
 * every selection empty by default.
 *
 * An unknown name in `variableValues` is an error rather than a silent no-op:
 * it is the agent's own input, and a typo would otherwise run the query with
 * the variable still empty and look like a data problem.
 */
function resolveValueVariables(
  filters:
    | (ExternalDashboardFilter | ExternalDashboardFilterWithId)[]
    | undefined,
  variableValues: McpVariableValues | undefined,
): { variables: ChartVariable[] } | { error: string } {
  // Empty selection for every variable by default
  const variables: ChartVariable[] = getDashboardVariableDeclarations(
    filters,
  ).map(declaration => ({ ...declaration, values: [] }));

  if (!variableValues?.length) return { variables };

  const byName = new Map(variables.map(variable => [variable.name, variable]));
  // Resolved separately, by resolveTileVariableReferences
  const referenceVariableNames = getReferenceVariableNames(filters);
  const unknownVariableValues = variableValues
    .map(({ name }) => name)
    .filter(name => !byName.has(name) && !referenceVariableNames.has(name));
  if (unknownVariableValues.length > 0) {
    const available =
      variables.length > 0
        ? variables.map(variable => variable.name).join(', ')
        : '(none)';
    return {
      error:
        `This dashboard declares no variable(s) named ${unknownVariableValues.join(', ')}. ` +
        `Available variables: ${available}. A variable exists only when a ` +
        'dashboard filter sets isVariableEnabled; check the filters returned ' +
        'by clickstack_get_dashboard.',
    };
  }

  // Only filters that opt in offer "All", so the dashboard can't produce it elsewhere
  const allCapableNames = new Set(
    getDashboardVariableFilters(filters)
      .filter(({ filter }) => filterSupportsAllValue(filter))
      .map(({ name }) => name),
  );
  const allErrors = variableValues
    .filter(({ name, all }) => all && !allCapableNames.has(name))
    .map(
      ({ name }) =>
        `Variable "${name}" belongs to a filter that does not offer "All"; ` +
        'pass specific values, or set allowAll on the filter.',
    );
  if (allErrors.length > 0) {
    return { error: allErrors.join('\n') };
  }
  // `values` is ignored for "All", so it isn't checked below
  const explicitValues = variableValues.filter(({ all }) => !all);

  // A static filter's dropdown can only ever offer its declared options, so a
  // simulated selection outside them can never occur in the UI — reject it as
  // a typo rather than running a query the dashboard cannot produce.
  const staticOptionsByName = buildStaticOptionsByName(filters);
  const optionErrors = explicitValues.flatMap(({ name, values }) => {
    const options = staticOptionsByName.get(name);
    if (!options) return [];
    const invalid = values.filter(value => !options.includes(value));
    if (invalid.length === 0) return [];
    return [
      `Variable "${name}" belongs to a STATIC_LIST filter and only accepts its declared ` +
        `options; value(s) ${invalid.map(value => `"${value}"`).join(', ')} are not among them. ` +
        `Declared options: ${formatOptionsPreview(options)}. See the filter's options via ` +
        'clickstack_get_dashboard, or change them with clickstack_save_dashboard.',
    ];
  });
  if (optionErrors.length > 0) {
    return { error: optionErrors.join('\n') };
  }

  // The dashboard can never hold several values for a single-select variable.
  const singleSelectNames = new Set(
    variables.filter(isFilterSingleSelect).map(variable => variable.name),
  );
  const singleSelectErrors = explicitValues
    .filter(
      ({ name, values }) => values.length > 1 && singleSelectNames.has(name),
    )
    .map(
      ({ name }) =>
        `Variable "${name}" belongs to a single-select filter (maxSelections: 1) ` +
        'and accepts at most one value.',
    );
  if (singleSelectErrors.length > 0) {
    return { error: singleSelectErrors.join('\n') };
  }

  // Override the default empty selection with the given variableValues
  for (const { name, values, all } of variableValues) {
    const variable = byName.get(name);
    if (!variable) continue;
    if (all) {
      variable.all = true;
      variable.values = [];
    } else {
      variable.values = values;
    }
  }

  return { variables: expandAllSelections(variables, staticOptionsByName) };
}

/** The team's sources and connections that a reference variable may select. */
export type ReferenceTargets = {
  sources: (ReferenceVariableSource & {
    kind: SourceKind;
    connection: string;
    disabled?: boolean;
  })[];
  connections: ReferenceVariableConnection[];
};

export async function getReferenceTargets(
  context: McpContext,
): Promise<ReferenceTargets> {
  const [sources, connections] = await Promise.all([
    getMcpSources(context),
    getMcpConnections(context),
  ]);
  return {
    sources: sources.map(document => {
      const source = document.toObject<ISource>();
      return {
        id: source._id.toString(),
        name: source.name,
        from: source.from,
        metricTables:
          source.kind === SourceKind.Metric ? source.metricTables : undefined,
        defaultTableSelectExpression:
          source.kind === SourceKind.Log || source.kind === SourceKind.Trace
            ? source.defaultTableSelectExpression
            : undefined,
        kind: source.kind,
        connection: source.connection.toString(),
        disabled: source.disabled,
      };
    }),
    connections: connections.map(c => ({
      id: c._id.toString(),
      name: c.name,
    })),
  };
}

/**
 * Each variable's selection for a tile run: the caller's variableValues
 * first, then the dashboard's saved selection.
 */
export function getVariableSelections(
  variableValues: McpVariableValues | undefined,
  savedFilterValues: ExternalDashboard['savedFilterValues'] | undefined,
): Map<string, string[]> {
  const selections = new Map<string, string[]>();
  for (const value of savedFilterValues ?? []) {
    if (value.type === 'variable') selections.set(value.name, value.values);
  }
  // resolveDashboardVariables has already rejected unknown names
  for (const { name, values } of variableValues ?? []) {
    selections.set(name, values);
  }
  return selections;
}

/** What a reference resolves to: a source, or a connection. */
type ReferenceKind = 'source' | 'connection';

/**
 * The data source variables a dashboard declares, and whether a variable
 * offers an ID of the kind a reference expects.
 */
function getSourceVariableOffers(
  filters: ExternalFilters,
  selections: ReadonlyMap<string, string[]>,
  targets: ReferenceTargets,
) {
  const referenceVariables = getReferenceVariableFilters(filters);
  const sourceVariables = new Map(
    referenceVariables.flatMap(({ filter, name }) =>
      isDataSourceFilter(filter) ? [[name, filter] as const] : [],
    ),
  );
  const connectionVariableNames = new Set(
    referenceVariables
      .filter(({ filter }) => !isDataSourceFilter(filter))
      .map(({ name }) => name),
  );

  const isSourceOffered = (name: string, id: string) => {
    const variable = sourceVariables.get(name);
    const source = targets.sources.find(source => source.id === id);
    if (variable == null || source == null) return false;
    // An unselected connection variable stays a reference, which matches no source
    const connectionName = parseVariableReference(variable.connectionId);
    const connection =
      connectionName == null
        ? variable.connectionId
        : (selections.get(connectionName)?.[0] ?? variable.connectionId);
    return isSourceOfferedByVariable(source, {
      allowedSourceKinds: variable.allowedSourceKinds,
      connection,
    });
  };

  /** The one check of whether `name` may resolve to `id`, used by every reference. */
  const isOffered = (name: string, id: string, kind: ReferenceKind) =>
    kind === 'source'
      ? isSourceOffered(name, id)
      : connectionVariableNames.has(name) &&
        targets.connections.some(connection => connection.id === id);

  /** The kind of ID a text reference to `name` reads. */
  const getVariableKind = (name: string): ReferenceKind =>
    sourceVariables.has(name) ? 'source' : 'connection';

  return { sourceVariables, isOffered, getVariableKind };
}

/**
 * The data source and connection variables a dashboard declares, as text
 * references (`$src`, `${src.table}`) expand against. Selected the same way
 * `resolveTileVariableReferences` selects them; a selection the dashboard
 * wouldn't offer is treated as no selection, which
 * `resolveTileVariableReferences` rejects for a tile whose text uses it.
 */
function getReferenceChartVariables(
  filters: ExternalFilters,
  variableValues: McpVariableValues | undefined,
  savedFilterValues: ExternalDashboard['savedFilterValues'] | undefined,
  targets: ReferenceTargets,
): ChartVariable[] {
  const selections = getVariableSelections(variableValues, savedFilterValues);
  const { isOffered, getVariableKind } = getSourceVariableOffers(
    filters,
    selections,
    targets,
  );
  const selectedIds = new Map(
    getReferenceVariableFilters(filters).flatMap(({ name }) => {
      const values = selections.get(name) ?? [];
      if (values.length !== 1) return [];
      const [id] = values;
      return isOffered(name, id, getVariableKind(name))
        ? [[name, id] as const]
        : [];
    }),
  );
  return buildReferenceChartVariables(filters, {
    values: selectedIds,
    sources: targets.sources,
    connections: targets.connections,
  });
}

/**
 * Build the variable context a dashboard tile runs with: its value variables,
 * plus the data source and connection variables its text can reference.
 */
export function resolveDashboardVariables(
  dashboard: {
    filters?: ExternalFilters;
    savedFilterValues?: ExternalDashboard['savedFilterValues'];
  },
  variableValues: McpVariableValues | undefined,
  targets: ReferenceTargets,
): { variables: ChartVariable[] } | { error: string } {
  const resolved = resolveValueVariables(dashboard.filters, variableValues);
  if ('error' in resolved) return resolved;
  return {
    variables: [
      ...resolved.variables,
      ...getReferenceChartVariables(
        dashboard.filters,
        variableValues,
        dashboard.savedFilterValues,
        targets,
      ),
    ],
  };
}

/**
 * Replace a tile's `$name` sourceId / connectionId with the source or
 * connection its data source or connection variable selects: the caller's
 * variableValues first, then the dashboard's saved selection. A tile with no
 * selection cannot run, as on the dashboard, so that is an error naming the
 * variable. So is a selection the dashboard's picker would not offer, such as
 * a source of another kind or on another connection. The same holds for a
 * variable the tile's text references (`$src`, `${conn.name}`).
 */
export function resolveTileVariableReferences<
  T extends ExternalDashboardTileWithId,
>(
  tile: T,
  filters: ExternalFilters,
  variableValues: McpVariableValues | undefined,
  savedFilterValues: ExternalDashboard['savedFilterValues'] | undefined,
  targets: ReferenceTargets,
): { tile: T } | { error: string } {
  if (!('config' in tile) || tile.config == null) return { tile };
  const selections = getVariableSelections(variableValues, savedFilterValues);
  const { sourceVariables, isOffered, getVariableKind } =
    getSourceVariableOffers(filters, selections, targets);

  const describeOffer = (name: string) => {
    const variable = sourceVariables.get(name);
    if (variable == null) return 'no sources';
    const connectionName = parseVariableReference(variable.connectionId);
    const connection =
      connectionName != null
        ? ` on the connection the $${connectionName} variable selects`
        : variable.connectionId
          ? ` on connection ${variable.connectionId}`
          : '';
    return `enabled ${variable.allowedSourceKinds.join(', ')} sources${connection}`;
  };

  const getSelection = (
    subject: string,
    name: string,
    kind: ReferenceKind,
  ): { id: string } | { error: string } => {
    const values = selections.get(name) ?? [];
    if (values.length !== 1) {
      return {
        error:
          values.length === 0
            ? `${subject}, which has no selection. Pass one ID for it in variableValues, or save a selection on the dashboard.`
            : `${subject}, which accepts exactly one value.`,
      };
    }
    const [id] = values;
    if (isOffered(name, id, kind)) return { id };
    const offer =
      kind === 'source' ? describeOffer(name) : 'connections on this team';
    return {
      error: `${subject}, which selects "${id}" but only offers ${offer}.`,
    };
  };

  let config: object = tile.config;
  for (const [field, kind] of [
    ['sourceId', 'source'],
    ['connectionId', 'connection'],
  ] as const) {
    const name = parseVariableReference(getStringField(config, field));
    if (name == null) continue;
    const selection = getSelection(
      `Tile "${tile.id}" reads its ${field} from the $${name} variable`,
      name,
      kind,
    );
    if ('error' in selection) return selection;
    config = { ...config, [field]: selection.id };
  }

  const resolved = { ...tile, config };

  // Text references to an unselected variable expand to nothing, which would
  // send malformed SQL; the dashboard blocks such tiles instead.
  const unselectedNames = getUnselectedTextReferences(
    resolved,
    getReferenceChartVariables(
      filters,
      variableValues,
      savedFilterValues,
      targets,
    ),
  );
  for (const name of unselectedNames) {
    const selection = getSelection(
      `Tile "${tile.id}" references the $${name} variable in its text`,
      name,
      getVariableKind(name),
    );
    if ('error' in selection) return selection;
  }

  const tileError = getResolvedSourceError(resolved, tile.config, targets);
  return tileError != null ? { error: tileError } : { tile: resolved };
}

/** Reference variables the tile's text uses that have no usable selection. */
function getUnselectedTextReferences(
  tile: ExternalDashboardTileWithId,
  referenceVariables: ChartVariable[],
): string[] {
  const unselected = referenceVariables.filter(
    variable => variable.reference?.hasSelection === false,
  );
  if (unselected.length === 0 || !isConfigTile(tile)) return [];
  // Sends no query, and renders such a reference as nothing
  if (tile.config.displayType === 'markdown') return [];
  let config: SavedChartConfig;
  try {
    config = convertToInternalTileConfig(tile).config;
  } catch {
    // A shape the converter refuses fails when the tile runs
    return [];
  }
  return filterReferencedVariables(config, unselected).map(
    variable => variable.name,
  );
}

/**
 * Checks a resolved source the variable offers but the tile can't use, which
 * the dashboard shows as an error in place of the tile: a kind the tile's
 * chart type doesn't accept, or, for raw SQL, a source on another connection
 * than the query runs on.
 */
function getResolvedSourceError(
  tile: ExternalDashboardTileWithId,
  storedConfig: object,
  targets: ReferenceTargets,
): string | null {
  if (!isConfigTile(tile)) return null;
  const sourceId = getStringField(tile.config, 'sourceId');
  const source = targets.sources.find(s => s.id === sourceId);
  if (source == null) return null;
  const sourceName = parseVariableReference(
    getStringField(storedConfig, 'sourceId'),
  );
  const connectionName = parseVariableReference(
    getStringField(storedConfig, 'connectionId'),
  );

  if (sourceName != null) {
    let config: SavedChartConfig;
    try {
      config = convertToInternalTileConfig(tile).config;
    } catch {
      // A shape the converter refuses fails when the tile runs
      return null;
    }
    const allowedKinds = getSavedConfigAllowedSourceKinds(config);
    if (!allowedKinds.includes(source.kind)) {
      return (
        `Tile "${tile.id}" reads its sourceId from the $${sourceName} variable, which ` +
        `selects "${source.id}", a ${source.kind} source, but this tile only accepts ` +
        `${allowedKinds.join(', ')} sources.`
      );
    }
  }

  if (
    (sourceName != null || connectionName != null) &&
    isRawSqlExternalTileConfig(tile.config) &&
    source.connection !== tile.config.connectionId
  ) {
    const from = [sourceName, connectionName]
      .filter((name): name is string => name != null)
      .map(name => `$${name}`)
      .join(' and ');
    return (
      `Tile "${tile.id}" resolves source "${source.id}" and connection ` +
      `"${tile.config.connectionId}" from ${from}, but the source is on connection ` +
      `"${source.connection}". Select a source on the connection the query runs on.`
    );
  }
  return null;
}

/** Options of each static filter, keyed by the variable name it answers to. */
function buildStaticOptionsByName(
  filters: ExternalDashboardFilter[] | undefined,
): Map<string, string[]> {
  const optionsByName = new Map<string, string[]>();
  for (const { filter, name } of getDashboardVariableFilters(filters)) {
    if (isStaticListFilter(filter)) optionsByName.set(name, filter.options);
  }
  return optionsByName;
}

const OPTIONS_PREVIEW_LIMIT = 20;

// Options allow up to 1000 entries of 10k characters each; keep the error legible.
function formatOptionsPreview(options: string[]): string {
  const preview = options.slice(0, OPTIONS_PREVIEW_LIMIT).join(', ');
  const remaining = options.length - OPTIONS_PREVIEW_LIMIT;
  return remaining > 0 ? `${preview}, … and ${remaining} more` : preview;
}

/** Set a derived variableName on filters without explicit variable names, so the agent doesn't guess. */
export function withResolvedFilterVariableNames(
  filters: ExternalDashboardFilterWithId[],
): ExternalDashboardFilterWithId[] {
  return filters.map(filter =>
    isFilterVariableEnabled(filter)
      ? { ...filter, variableName: getFilterVariableName(filter) }
      : filter,
  );
}

/**
 * Fields each filter type pins to one value, such as the mode flags of every
 * type but QUERY_EXPRESSION. The MCP filter schemas don't accept them, and
 * saving fills them in. REST responses keep them for existing clients.
 */
const FIXED_FILTER_FIELDS_BY_TYPE = new Map(
  DashboardFilterSchema.options.map(({ shape }) => [
    shape.type.value,
    Object.entries(shape)
      .filter(
        ([key, schema]) => key !== 'type' && schema instanceof z.ZodLiteral,
      )
      .map(([key]) => key),
  ]),
);

/**
 * Filters as MCP tools return them: valid input to clickstack_save_dashboard,
 * with variable names resolved.
 */
export function toMcpOutputFilters(filters: ExternalDashboardFilterWithId[]) {
  // Fixed fields go last: name resolution reads isVariableEnabled.
  return withResolvedFilterVariableNames(filters).map(filter =>
    omit(filter, FIXED_FILTER_FIELDS_BY_TYPE.get(filter.type) ?? []),
  );
}
