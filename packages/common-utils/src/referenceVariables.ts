import { castArray, isString, uniq } from 'lodash';

import {
  FilterForVariableDeclaration,
  getAdhocFilterSourceKinds,
  getDashboardVariableDeclarations,
  isConnectionFilter,
  isDataSourceFilter,
  isReferenceVariableFilter,
  pairWithVariableNames,
  QUERY_EXPRESSION_FILTER_SOURCE_KINDS,
  SQL_QUERY_FILTER_SOURCE_KINDS,
} from '@/filters';
import {
  ChartReferenceField,
  ChartVariable,
  ConnectionDashboardFilter,
  DASHBOARD_VARIABLE_NAME_PATTERN_ANCHORED,
  DashboardFilter,
  DataSourceDashboardFilter,
  MetricsDataType,
  NON_PROMQL_SOURCE_KINDS,
  SourceKind,
  TLogSource,
  TMetricSource,
  TSource,
  TTraceSource,
} from '@/types';

/**
 * The variable name a field references, if it holds a `$name` reference
 * rather than an ID. The whole field is the token.
 */
export function parseVariableReference(
  value: string | undefined | null,
): string | undefined {
  if (!value?.startsWith('$')) return undefined;
  const name = value.slice(1);
  return DASHBOARD_VARIABLE_NAME_PATTERN_ANCHORED.test(name) ? name : undefined;
}

export function toVariableReference(name: string): string {
  return `$${name}`;
}

/** A field's value when it is a string; undefined when absent or not a string. */
export function getStringField(
  object: object,
  field: string,
): string | undefined {
  const value: unknown = Reflect.get(object, field);
  return typeof value === 'string' ? value : undefined;
}

/**
 * An object's name, or the reference itself for a variable reference.
 * Undefined when no object has the ID.
 */
export function getObjectName(
  id: string,
  objects: readonly { id: string; name: string }[] | undefined,
): string | undefined {
  if (parseVariableReference(id) != null) return id;
  return objects?.find(object => object.id === id)?.name;
}

/** Selected ID per reference variable name; undefined when unselected. */
export type ReferenceVariableValues = ReadonlyMap<string, string | undefined>;

/** The parts of a source that text references to a data source variable read. */
export type ReferenceVariableSource = Pick<
  TSource,
  'id' | 'name' | 'from' | 'kind'
> &
  Partial<Pick<TMetricSource, 'metricTables'>> &
  Partial<Pick<TLogSource | TTraceSource, 'defaultTableSelectExpression'>>;

/** The source kinds with a default select, which `${src.select}` reads. */
const DEFAULT_SELECT_SOURCE_KINDS: readonly SourceKind[] = [
  SourceKind.Log,
  SourceKind.Trace,
];

/** What text references to a connection variable read from its selected connection. */
export type ReferenceVariableConnection = { id: string; name: string };

/** A filter that may declare a reference variable, and the source kinds it allows. */
export type ReferenceVariableFilter = FilterForVariableDeclaration & {
  allowedSourceKinds?: SourceKind[];
};

/** The `${src.table.<field>}` field naming each metric table. */
const METRIC_TABLE_FIELDS = Object.values(MetricsDataType).map(
  type => [type.replace(/ /g, '_'), type] as const,
);

const identifierField = (parts: string[] | undefined): ChartReferenceField => ({
  type: 'identifier',
  parts,
});

/**
 * The fields of a data source variable. Metric table fields are declared when
 * the variable can select a metric source. A metric source never renders
 * `$src` or `${src.table}`: picking its only table would silently change what
 * a tile queries once the source gains another, so the table must be named.
 * A variable that can only select metric sources doesn't declare them at all.
 * `${src.select}` is declared when the variable can select a log or trace
 * source, and can't render for a selected source without a default select.
 */
function getSourceFields(
  source: ReferenceVariableSource | undefined,
  allowedSourceKinds: readonly SourceKind[],
): Record<string, ChartReferenceField> {
  const allowsMetricSources = allowedSourceKinds.includes(SourceKind.Metric);
  const allowsOnlyMetricSources =
    allowsMetricSources &&
    allowedSourceKinds.every(kind => kind === SourceKind.Metric);
  const metricTables = new Map(Object.entries(source?.metricTables ?? {}));
  const table =
    source?.kind === SourceKind.Metric ? undefined : source?.from.tableName;
  const database = source?.from.databaseName;
  const allowsDefaultSelect = allowedSourceKinds.some(kind =>
    DEFAULT_SELECT_SOURCE_KINDS.includes(kind),
  );
  // A trailing newline can terminate a SQL line comment.
  const defaultSelect =
    source != null &&
    DEFAULT_SELECT_SOURCE_KINDS.includes(source.kind) &&
    source.defaultTableSelectExpression?.trim()
      ? source.defaultTableSelectExpression
      : undefined;

  return Object.fromEntries([
    ...(allowsOnlyMetricSources
      ? []
      : [
          [
            '',
            identifierField(
              database != null && table != null ? [database, table] : undefined,
            ),
          ],
          ['table', identifierField(table != null ? [table] : undefined)],
        ]),
    ...(allowsMetricSources
      ? METRIC_TABLE_FIELDS.map(([field, type]) => {
          const metricTable = metricTables.get(type);
          return [
            `table.${field}`,
            identifierField(metricTable ? [metricTable] : undefined),
          ];
        })
      : []),
    ['database', identifierField(database != null ? [database] : undefined)],
    ...(allowsDefaultSelect
      ? [['select', { type: 'expression', expression: defaultSelect }]]
      : []),
    ['name', { type: 'text', text: source?.name }],
    ['id', { type: 'text', text: source?.id }],
  ]);
}

function getConnectionFields(
  connection: ReferenceVariableConnection | undefined,
): Record<string, ChartReferenceField> {
  const name: ChartReferenceField = { type: 'text', text: connection?.name };
  return {
    '': name,
    name,
    id: { type: 'text', text: connection?.id },
  };
}

/**
 * The data source and connection variables a dashboard declares, as the
 * variables text references (`$src`, `${src.table}`) expand against. A
 * variable with no selection, or one selecting an ID not in `sources` /
 * `connections`, is unselected and expands to nothing.
 */
export function buildReferenceChartVariables(
  filters: ReferenceVariableFilter[] | undefined,
  {
    values,
    sources,
    connections,
  }: {
    values?: ReferenceVariableValues;
    sources?: readonly ReferenceVariableSource[];
    connections?: readonly ReferenceVariableConnection[];
  } = {},
): ChartVariable[] {
  return getReferenceVariableFilters(filters).map(
    ({ filter, name }): ChartVariable => {
      const id = values?.get(name);
      if (filter.type === 'CONNECTION') {
        const connection = id ? connections?.find(c => c.id === id) : undefined;
        return {
          name,
          values: [],
          reference: {
            noun: 'connection',
            hasSelection: connection != null,
            fields: getConnectionFields(connection),
          },
        };
      }
      const source = id ? sources?.find(s => s.id === id) : undefined;
      return {
        name,
        values: [],
        reference: {
          noun: 'data source',
          hasSelection: source != null,
          fields: getSourceFields(source, filter.allowedSourceKinds ?? []),
        },
      };
    },
  );
}

/**
 * Every variable a dashboard declares, with nothing selected: how templates
 * expand where no selection applies, such as alerts and saved-template checks.
 */
export function getEmptyDashboardVariables(
  filters: ReferenceVariableFilter[] | undefined,
): ChartVariable[] {
  return [
    ...getDashboardVariableDeclarations(filters).map(declaration => ({
      ...declaration,
      values: [],
    })),
    ...buildReferenceChartVariables(filters),
  ];
}

/** A data source variable's identity, as offered by source pickers. */
export type SourceVariableDeclaration = {
  name: string;
  allowedSourceKinds: SourceKind[];
  /** A connection ID or connection variable reference the sources are limited to. */
  connection?: string;
};

/**
 * Whether a field accepting `acceptedKinds` can use a data source variable: at
 * least one kind it can resolve to fits. A selection of another kind is
 * handled where the reference is resolved.
 */
export function isSourceVariableAccepted(
  variable: Pick<SourceVariableDeclaration, 'allowedSourceKinds'>,
  acceptedKinds: readonly SourceKind[],
): boolean {
  return variable.allowedSourceKinds.some(kind => acceptedKinds.includes(kind));
}

/** `isSourceVariableAccepted` for the variable that `source` references. */
export function isSourceVariableReferenceAccepted(
  source: string | undefined,
  declarations: SourceVariableDeclaration[],
  acceptedKinds: readonly SourceKind[],
): boolean {
  const name = parseVariableReference(source);
  const variable = declarations.find(v => v.name === name);
  return variable != null && isSourceVariableAccepted(variable, acceptedKinds);
}

/**
 * Whether a data source variable can select `source`. `connection` is the
 * variable's connection already resolved; a still unresolved reference
 * matches no source.
 */
export function isSourceOfferedByVariable(
  source: { kind: SourceKind; connection: string; disabled?: boolean },
  variable: Pick<
    SourceVariableDeclaration,
    'allowedSourceKinds' | 'connection'
  >,
): boolean {
  return (
    !source.disabled &&
    variable.allowedSourceKinds.includes(source.kind) &&
    (!variable.connection || source.connection === variable.connection)
  );
}

/** The data source variables a dashboard declares, in filter order. */
export function getSourceVariableFilters(
  filters: DashboardFilter[] | undefined,
): { filter: DataSourceDashboardFilter; name: string }[] {
  return pairWithVariableNames((filters ?? []).filter(isDataSourceFilter));
}

/** The connection variables a dashboard declares, in filter order. */
export function getConnectionVariableFilters(
  filters: DashboardFilter[] | undefined,
): { filter: ConnectionDashboardFilter; name: string }[] {
  return pairWithVariableNames((filters ?? []).filter(isConnectionFilter));
}

/**
 * The data source and connection variables a dashboard declares, in filter
 * order. Structural so the external API's filter shape fits too.
 */
export function getReferenceVariableFilters<
  T extends {
    type?: DashboardFilter['type'];
    name: string;
    variableName?: string;
  },
>(
  filters: T[] | undefined,
): {
  filter: T & { type: 'DATA_SOURCE' | 'CONNECTION' };
  name: string;
}[] {
  return pairWithVariableNames(
    (filters ?? []).filter(isReferenceVariableFilter),
  );
}

export function getSourceVariableDeclarations(
  filters: DashboardFilter[] | undefined,
): SourceVariableDeclaration[] {
  return getSourceVariableFilters(filters).map(({ filter, name }) => ({
    name,
    allowedSourceKinds: filter.allowedSourceKinds,
    connection: filter.connection,
  }));
}

export function getConnectionVariableNames(
  filters: DashboardFilter[] | undefined,
): string[] {
  return getConnectionVariableFilters(filters).map(({ name }) => name);
}

/**
 * Resolve a field: an ID passes through, a reference resolves to the
 * variable's selection (undefined while unselected).
 */
export function resolveVariableReference(
  value: string | undefined,
  values: ReferenceVariableValues | undefined,
): string | undefined {
  const name = parseVariableReference(value);
  if (name == null) return value;
  return values?.get(name);
}

/**
 * A field that can hold a reference variable reference: what it may reference,
 * and, for a source field, the source kinds it accepts.
 */
export type ReferenceField<K extends string> =
  | { key: K; target: 'source'; acceptedKinds: readonly SourceKind[] }
  | { key: K; target: 'connection' };

/** The chart config fields reference resolution reads, whatever the config type. */
type ReferenceHoldingConfig = {
  source?: string;
  connection?: string;
  configType?: string;
};

/** The fields of a chart config that can hold a reference. */
export function getConfigReferenceFields(
  config: ReferenceHoldingConfig,
): ReferenceField<'source' | 'connection'>[] {
  const isPromql = config.configType === 'promql';
  return [
    {
      key: 'source',
      target: 'source',
      acceptedKinds: isPromql ? [SourceKind.Promql] : NON_PROMQL_SOURCE_KINDS,
    },
    { key: 'connection', target: 'connection' },
  ];
}

/** The fields of a filter that can hold a reference. */
export function getFilterReferenceFields(
  filter: DashboardFilter,
): ReferenceField<
  'source' | 'sources' | 'appliesToSourceIds' | 'connection'
>[] {
  switch (filter.type) {
    case 'QUERY_EXPRESSION':
      return (['source', 'appliesToSourceIds'] as const).map(key => ({
        key,
        target: 'source',
        acceptedKinds: QUERY_EXPRESSION_FILTER_SOURCE_KINDS,
      }));
    case 'PROMETHEUS_LABEL':
      return [
        { key: 'source', target: 'source', acceptedKinds: [SourceKind.Promql] },
      ];
    case 'ADHOC':
      return (['sources', 'appliesToSourceIds'] as const).map(key => ({
        key,
        target: 'source',
        acceptedKinds: getAdhocFilterSourceKinds(filter.sourceType),
      }));
    case 'SQL_QUERY':
      return [
        {
          key: 'source',
          target: 'source',
          acceptedKinds: SQL_QUERY_FILTER_SOURCE_KINDS,
        },
        { key: 'connection', target: 'connection' },
      ];
    case 'DATA_SOURCE':
      return [{ key: 'connection', target: 'connection' }];
    case 'STATIC_LIST':
    case 'CONNECTION':
      return [];
    default:
      filter satisfies never;
      return [];
  }
}

/** A field's references and IDs: one for a string field, each entry of a list. */
export function getReferenceFieldValues(object: object, key: string): string[] {
  return castArray<unknown>(Reflect.get(object, key)).filter(isString);
}

/** Each field's value with `resolve` applied, keeping strings and lists as such. */
function mapReferenceFields<T extends object>(
  object: T,
  keys: readonly string[],
  resolve: (value: string) => string,
): T {
  let mapped = object;
  for (const key of keys) {
    const value: unknown = Reflect.get(object, key);
    if (typeof value === 'string') {
      const next = resolve(value);
      if (next !== value) mapped = { ...mapped, [key]: next };
    } else if (Array.isArray(value)) {
      const next = value.map(v => (typeof v === 'string' ? resolve(v) : v));
      if (next.some((v, i) => v !== value.at(i))) {
        mapped = { ...mapped, [key]: next };
      }
    }
  }
  return mapped;
}

/** The variables named by references in the given fields, deduplicated. */
function getReferencedVariables(
  object: object,
  keys: readonly string[],
): string[] {
  return uniq(
    keys
      .flatMap(key => getReferenceFieldValues(object, key))
      .map(parseVariableReference)
      .filter((name): name is string => name != null),
  );
}

/** The reference variables a chart config's `source` and `connection` name. */
export function getConfigReferenceVariables(
  config: ReferenceHoldingConfig,
): string[] {
  return getReferencedVariables(
    config,
    getConfigReferenceFields(config).map(({ key }) => key),
  );
}

/** Whether a chart config's source or connection is a variable reference. */
export function configUsesReferenceVariable(
  config: ReferenceHoldingConfig,
): boolean {
  return getConfigReferenceVariables(config).length > 0;
}

/**
 * Replace the references in a config's `source` and `connection` with the
 * selected IDs. An unselected reference is left as written. Returns `config`
 * itself when nothing changes.
 */
export function resolveConfigReferences<T extends ReferenceHoldingConfig>(
  config: T,
  values: ReferenceVariableValues | undefined,
): T {
  return mapReferenceFields(
    config,
    getConfigReferenceFields(config).map(({ key }) => key),
    value => resolveVariableReference(value, values) || value,
  );
}

/**
 * The inverse of `resolveConfigReferences`: put the references `stored` holds
 * back on a config derived from its resolved form.
 */
export function restoreConfigReferences<T extends ReferenceHoldingConfig>(
  config: T,
  stored: ReferenceHoldingConfig,
): T {
  let restored = config;
  for (const { key } of getConfigReferenceFields(stored)) {
    const value = getStringField(stored, key);
    if (parseVariableReference(value) != null && key in config) {
      restored = { ...restored, [key]: value };
    }
  }
  return restored;
}

/**
 * Replace the references in a filter's source and connection fields with the
 * selected IDs. An unselected reference is left as written, so it matches no
 * tile's source rather than widening a list to every tile, and is reported in
 * `unresolvedVariables`.
 *
 * With `sourceKindById`, a reference that selects a source of a kind its field
 * can't use is treated the same way, and also reported in
 * `incompatibleVariables`.
 */
export function resolveFilterReferences<T extends DashboardFilter>(
  filter: T,
  values: ReferenceVariableValues | undefined,
  sourceKindById?: ReadonlyMap<string, SourceKind>,
): {
  filter: T;
  unresolvedVariables: string[];
  incompatibleVariables: string[];
} {
  const incompatible = new Set<string>();
  let resolved = filter;
  for (const field of getFilterReferenceFields(filter)) {
    resolved = mapReferenceFields(resolved, [field.key], value => {
      const id = resolveVariableReference(value, values);
      if (!id) return value;
      const kind = sourceKindById?.get(id);
      if (
        field.target === 'source' &&
        kind != null &&
        !field.acceptedKinds.includes(kind)
      ) {
        const name = parseVariableReference(value);
        if (name != null) incompatible.add(name);
        return value;
      }
      return id;
    });
  }
  const keys = getFilterReferenceFields(filter).map(({ key }) => key);
  return {
    filter: resolved,
    unresolvedVariables: getReferencedVariables(filter, keys).filter(
      name => !values?.get(name) || incompatible.has(name),
    ),
    incompatibleVariables: [...incompatible],
  };
}
