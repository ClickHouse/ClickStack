import { SourceKind } from '@hyperdx/common-utils/dist/types';
import { substituteVariables } from '@hyperdx/common-utils/dist/variables';
import { fromAny } from '@total-typescript/shoehorn';
import mongoose from 'mongoose';

import {
  type McpVariableValues,
  type ReferenceTargets,
  resolveDashboardVariables,
  resolveTileVariableReferences,
  toMcpOutputFilters,
  withResolvedFilterVariableNames,
} from '@/mcp/tools/dashboards/variables';
import type { ExternalDashboard } from '@/routers/external-api/v2/utils/dashboards';
import type {
  ExternalDashboardFilterWithId,
  ExternalDashboardTileWithId,
} from '@/utils/zod';

const sourceId = new mongoose.Types.ObjectId().toString();

const NO_TARGETS: ReferenceTargets = { sources: [], connections: [] };

function filter(
  overrides: Partial<ExternalDashboardFilterWithId> = {},
): ExternalDashboardFilterWithId {
  return fromAny({
    id: new mongoose.Types.ObjectId().toString(),
    type: 'QUERY_EXPRESSION',
    name: 'Service',
    expression: 'ServiceName',
    sourceId,
    whereLanguage: 'sql',
    ...overrides,
  });
}

const variableFilter = filter({
  isBroadcastEnabled: false,
  isVariableEnabled: true,
  variableName: 'service',
});

function staticFilter(
  overrides: Partial<
    Extract<ExternalDashboardFilterWithId, { type: 'STATIC_LIST' }>
  > = {},
): ExternalDashboardFilterWithId {
  return {
    id: new mongoose.Types.ObjectId().toString(),
    type: 'STATIC_LIST',
    name: 'Environment',
    options: ['prod', 'staging', 'dev'],
    isBroadcastEnabled: false,
    isVariableEnabled: true,
    variableName: 'env',
    ...overrides,
  };
}

describe('resolveDashboardVariables', () => {
  it('returns an empty array for a dashboard with no filters', () => {
    // Empty, not undefined: an empty array still registers $__filter and
    // $__conditionalAll as macros, so a tile using one against a dashboard
    // that declares nothing fails with a message about the variable rather
    // than leaking macro text into ClickHouse.
    expect(resolveDashboardVariables({}, undefined, NO_TARGETS)).toEqual({
      variables: [],
    });
    expect(
      resolveDashboardVariables({ filters: [] }, undefined, NO_TARGETS),
    ).toEqual({
      variables: [],
    });
  });

  it('declares nothing for a broadcast-only filter', () => {
    expect(
      resolveDashboardVariables({ filters: [filter()] }, undefined, NO_TARGETS),
    ).toEqual({
      variables: [],
    });
  });

  it('defaults every declared variable to an empty selection', () => {
    expect(
      resolveDashboardVariables(
        { filters: [variableFilter] },
        undefined,
        NO_TARGETS,
      ),
    ).toEqual({
      variables: [{ name: 'service', expression: 'ServiceName', values: [] }],
    });
  });

  it('applies a supplied selection', () => {
    expect(
      resolveDashboardVariables(
        { filters: [variableFilter] },
        [{ name: 'service', values: ['checkout'] }],
        NO_TARGETS,
      ),
    ).toEqual({
      variables: [
        { name: 'service', expression: 'ServiceName', values: ['checkout'] },
      ],
    });
  });

  it('leaves variables the caller did not mention empty', () => {
    const env = filter({
      name: 'Environment',
      expression: 'Env',
      isBroadcastEnabled: false,
      isVariableEnabled: true,
      variableName: 'env',
    });

    const resolved = resolveDashboardVariables(
      { filters: [variableFilter, env] },
      [{ name: 'service', values: ['checkout'] }],
      NO_TARGETS,
    );

    expect(resolved).toEqual({
      variables: [
        { name: 'service', expression: 'ServiceName', values: ['checkout'] },
        { name: 'env', expression: 'Env', values: [] },
      ],
    });
  });

  it('rejects a name the dashboard does not declare', () => {
    const resolved = resolveDashboardVariables(
      { filters: [variableFilter] },
      [{ name: 'tenant', values: ['acme'] }],
      NO_TARGETS,
    );

    expect(resolved).toHaveProperty('error');
    if (!('error' in resolved)) throw new Error('expected an error');
    expect(resolved.error).toContain('tenant');
    expect(resolved.error).toContain('Available variables: service');
  });

  it('lists (none) when the dashboard declares no variables at all', () => {
    const resolved = resolveDashboardVariables(
      { filters: [filter()] },
      [{ name: 'service', values: ['checkout'] }],
      NO_TARGETS,
    );

    if (!('error' in resolved)) throw new Error('expected an error');
    expect(resolved.error).toContain('Available variables: (none)');
  });

  it('rejects several values for a single-select variable', () => {
    const resolved = resolveDashboardVariables(
      { filters: [staticFilter({ maxSelections: 1 })] },
      [{ name: 'env', values: ['prod', 'staging'] }],
      NO_TARGETS,
    );

    if (!('error' in resolved)) throw new Error('expected an error');
    expect(resolved.error).toContain('"env"');
    expect(resolved.error).toContain('single-select');
  });

  it('applies one value to a single-select variable', () => {
    expect(
      resolveDashboardVariables(
        { filters: [staticFilter({ maxSelections: 1 })] },
        [{ name: 'env', values: ['prod'] }],
        NO_TARGETS,
      ),
    ).toEqual({
      variables: [
        {
          name: 'env',
          expression: undefined,
          values: ['prod'],
          maxSelections: 1,
        },
      ],
    });
  });

  it('declares a variable for a static filter', () => {
    expect(
      resolveDashboardVariables(
        { filters: [staticFilter()] },
        undefined,
        NO_TARGETS,
      ),
    ).toEqual({
      variables: [{ name: 'env', expression: undefined, values: [] }],
    });
  });

  it('applies a selection within a static filter options', () => {
    expect(
      resolveDashboardVariables(
        { filters: [staticFilter()] },
        [{ name: 'env', values: ['prod', 'dev'] }],
        NO_TARGETS,
      ),
    ).toEqual({
      variables: [
        { name: 'env', expression: undefined, values: ['prod', 'dev'] },
      ],
    });
  });

  it('accepts an empty selection for a static filter', () => {
    expect(
      resolveDashboardVariables(
        { filters: [staticFilter()] },
        [{ name: 'env', values: [] }],
        NO_TARGETS,
      ),
    ).toEqual({
      variables: [{ name: 'env', expression: undefined, values: [] }],
    });
  });

  it('expands a simulated "All" to every option of a static filter', () => {
    expect(
      resolveDashboardVariables(
        { filters: [staticFilter({ allowAll: true })] },
        [{ name: 'env', values: [], all: true }],
        NO_TARGETS,
      ),
    ).toEqual({
      variables: [
        {
          name: 'env',
          expression: undefined,
          values: ['dev', 'prod', 'staging'],
          all: true,
        },
      ],
    });
  });

  it('rejects a simulated "All" on a filter that does not offer it', () => {
    const resolved = resolveDashboardVariables(
      { filters: [staticFilter()] },
      [{ name: 'env', values: [], all: true }],
      NO_TARGETS,
    );

    if (!('error' in resolved)) throw new Error('expected an error');
    expect(resolved.error).toContain('does not offer "All"');
  });

  it('rejects a value outside a static filter options', () => {
    const resolved = resolveDashboardVariables(
      { filters: [staticFilter()] },
      [{ name: 'env', values: ['prod', 'prod-2'] }],
      NO_TARGETS,
    );

    if (!('error' in resolved)) throw new Error('expected an error');
    expect(resolved.error).toContain('"env"');
    expect(resolved.error).toContain('"prod-2"');
    expect(resolved.error).not.toContain('"prod"');
    expect(resolved.error).toContain('prod, staging, dev');
  });

  it('collects every offending variable into one error', () => {
    const tier = staticFilter({
      name: 'Tier',
      options: ['free', 'paid'],
      variableName: 'tier',
    });

    const resolved = resolveDashboardVariables(
      { filters: [staticFilter(), tier] },
      [
        { name: 'env', values: ['nope'] },
        { name: 'tier', values: ['enterprise'] },
      ],
      NO_TARGETS,
    );

    if (!('error' in resolved)) throw new Error('expected an error');
    expect(resolved.error).toContain('"env"');
    expect(resolved.error).toContain('"tier"');
  });

  it('leaves query-expression variables unconstrained', () => {
    expect(
      resolveDashboardVariables(
        { filters: [variableFilter] },
        [{ name: 'service', values: ['anything-at-all'] }],
        NO_TARGETS,
      ),
    ).toEqual({
      variables: [
        {
          name: 'service',
          expression: 'ServiceName',
          values: ['anything-at-all'],
        },
      ],
    });
  });

  it('truncates the options preview in the error', () => {
    const options = Array.from({ length: 25 }, (_, i) => `opt${i}`);
    const resolved = resolveDashboardVariables(
      { filters: [staticFilter({ options })] },
      [{ name: 'env', values: ['nope'] }],
      NO_TARGETS,
    );

    if (!('error' in resolved)) throw new Error('expected an error');
    expect(resolved.error).toContain('… and 5 more');
    expect(resolved.error).not.toContain('opt24');
  });

  it('polices the options of the filter that owns a duplicated name', () => {
    const shadowed = staticFilter({ variableName: 'service' });
    expect(
      resolveDashboardVariables(
        { filters: [variableFilter, shadowed] },
        [{ name: 'service', values: ['not-an-option'] }],
        NO_TARGETS,
      ),
    ).toEqual({
      variables: [
        {
          name: 'service',
          expression: 'ServiceName',
          values: ['not-an-option'],
        },
      ],
    });
  });

  it('lets the last entry win on a repeated name', () => {
    const resolved = resolveDashboardVariables(
      { filters: [variableFilter] },
      [
        { name: 'service', values: ['a'] },
        { name: 'service', values: ['b'] },
      ],
      NO_TARGETS,
    );

    expect(resolved).toEqual({
      variables: [
        { name: 'service', expression: 'ServiceName', values: ['b'] },
      ],
    });
  });
});

describe('withResolvedFilterVariableNames', () => {
  it('leaves a broadcast-only filter untouched', () => {
    const broadcastOnly = filter();
    expect(withResolvedFilterVariableNames([broadcastOnly])).toEqual([
      broadcastOnly,
    ]);
  });

  it('leaves an explicit variableName untouched', () => {
    expect(withResolvedFilterVariableNames([variableFilter])).toEqual([
      variableFilter,
    ]);
  });

  it('fills in the name derived from the display name when omitted', () => {
    const noExplicitName = filter({
      name: 'Service Name',
      isBroadcastEnabled: false,
      isVariableEnabled: true,
      variableName: undefined,
    });

    expect(withResolvedFilterVariableNames([noExplicitName])).toEqual([
      { ...noExplicitName, variableName: 'Service_Name' },
    ]);
  });

  it('fills in the derived name on a static filter', () => {
    const noExplicitName = staticFilter({
      name: 'Deploy Env',
      variableName: undefined,
    });

    expect(withResolvedFilterVariableNames([noExplicitName])).toEqual([
      { ...noExplicitName, variableName: 'Deploy_Env' },
    ]);
  });
});

describe('toMcpOutputFilters', () => {
  it('keeps the mode flags on a query expression filter', () => {
    expect(toMcpOutputFilters([variableFilter])).toEqual([variableFilter]);
  });

  it('drops the fixed mode flags after resolving the variable name', () => {
    const unnamed = staticFilter({
      name: 'Deploy Env',
      variableName: undefined,
    });

    expect(toMcpOutputFilters([unnamed])).toEqual([
      {
        id: unnamed.id,
        type: 'STATIC_LIST',
        name: 'Deploy Env',
        options: ['prod', 'staging', 'dev'],
        variableName: 'Deploy_Env',
      },
    ]);
  });

  it('drops the fixed selection limits of a reference variable', () => {
    const connection: ExternalDashboardFilterWithId = {
      id: 'conn',
      type: 'CONNECTION',
      name: 'Connection',
      variableName: 'conn',
      minSelections: 1,
      maxSelections: 1,
      isBroadcastEnabled: false,
      isVariableEnabled: true,
    };

    expect(toMcpOutputFilters([connection])).toEqual([
      {
        id: 'conn',
        type: 'CONNECTION',
        name: 'Connection',
        variableName: 'conn',
      },
    ]);
  });
});

const target = (id: string, kind: SourceKind, connection: string) => ({
  id,
  kind,
  connection,
  name: `${kind} source`,
  from: { databaseName: 'default', tableName: `${kind}_table` },
});

describe('resolveTileVariableReferences', () => {
  const objectId = () => new mongoose.Types.ObjectId().toString();
  const connectionId = objectId();
  const otherConnectionId = objectId();
  const traceSourceId = objectId();
  const logSourceId = objectId();
  const metricSourceId = objectId();
  const promqlSourceId = objectId();
  const otherConnectionLogSourceId = objectId();
  const targets: ReferenceTargets = {
    sources: [
      target(traceSourceId, SourceKind.Trace, connectionId),
      target(logSourceId, SourceKind.Log, connectionId),
      target(metricSourceId, SourceKind.Metric, connectionId),
      target(promqlSourceId, SourceKind.Promql, connectionId),
      target(otherConnectionLogSourceId, SourceKind.Log, otherConnectionId),
    ],
    connections: [
      { id: connectionId, name: 'Main' },
      { id: otherConnectionId, name: 'Other' },
    ],
  };

  const referenceVariableFields = {
    minSelections: 1,
    maxSelections: 1,
    isBroadcastEnabled: false,
    isVariableEnabled: true,
  } as const;
  const connectionVariable: ExternalDashboardFilterWithId = {
    ...referenceVariableFields,
    id: objectId(),
    type: 'CONNECTION',
    name: 'Connection',
    variableName: 'conn',
  };
  const tracesVariable = (
    connection?: string,
  ): ExternalDashboardFilterWithId => ({
    ...referenceVariableFields,
    id: objectId(),
    type: 'DATA_SOURCE',
    name: 'Traces source',
    variableName: 'traces',
    allowedSourceKinds: [SourceKind.Trace],
    connectionId: connection,
  });

  const sourceVariable = (
    allowedSourceKinds: SourceKind[],
  ): ExternalDashboardFilterWithId => ({
    ...referenceVariableFields,
    id: objectId(),
    type: 'DATA_SOURCE',
    name: 'Source',
    variableName: 'src',
    allowedSourceKinds,
  });

  const builderTile: ExternalDashboardTileWithId = {
    id: 'builder',
    name: 'Builder',
    x: 0,
    y: 0,
    w: 6,
    h: 3,
    config: {
      displayType: 'number',
      sourceId: '$traces',
      select: [{ aggFn: 'count', where: '' }],
    },
  };
  const rawSqlTile: ExternalDashboardTileWithId = {
    id: 'raw-sql',
    name: 'Raw SQL',
    x: 0,
    y: 0,
    w: 6,
    h: 3,
    config: {
      configType: 'sql',
      displayType: 'table',
      connectionId: '$conn',
      sqlTemplate: 'SELECT 1',
    },
  };

  const promqlTile: ExternalDashboardTileWithId = {
    id: 'promql',
    name: 'PromQL',
    x: 0,
    y: 0,
    w: 6,
    h: 3,
    config: {
      configType: 'promql',
      displayType: 'line',
      sourceId: '$src',
      expressions: [{ expression: 'up' }],
    },
  } as ExternalDashboardTileWithId;
  const searchTile: ExternalDashboardTileWithId = {
    id: 'search',
    name: 'Search',
    x: 0,
    y: 0,
    w: 6,
    h: 3,
    config: {
      displayType: 'search',
      sourceId: '$src',
      select: '',
      where: '',
      whereLanguage: 'sql',
    },
  };
  const rawSqlSourceTile: ExternalDashboardTileWithId = {
    ...rawSqlTile,
    id: 'raw-sql-source',
    config: {
      configType: 'sql',
      displayType: 'table',
      connectionId: '$conn',
      sourceId: '$src',
      sqlTemplate: 'SELECT 1',
    },
  };

  const resolve = (
    tile: ExternalDashboardTileWithId,
    filters: ExternalDashboardFilterWithId[],
    selections: Record<string, string[]>,
  ) =>
    resolveTileVariableReferences(
      tile,
      filters,
      Object.entries(selections).map(([name, values]) => ({ name, values })),
      [],
      targets,
    );

  it("resolves a connection reference to the variable's selection", () => {
    const result = resolve(rawSqlTile, [connectionVariable], {
      conn: [connectionId],
    });

    expect(result).toEqual({
      tile: {
        ...rawSqlTile,
        config: { ...rawSqlTile.config, connectionId },
      },
    });
  });

  it('resolves a source on the connection its connection variable selects', () => {
    const result = resolve(
      builderTile,
      [connectionVariable, tracesVariable('$conn')],
      { conn: [connectionId], traces: [traceSourceId] },
    );

    expect(result).toEqual({
      tile: {
        ...builderTile,
        config: { ...builderTile.config, sourceId: traceSourceId },
      },
    });
  });

  it('resolves a source of a kind the tile accepts', () => {
    const result = resolve(
      promqlTile,
      [sourceVariable([SourceKind.Log, SourceKind.Promql])],
      { src: [promqlSourceId] },
    );

    expect(result).toEqual({
      tile: {
        ...promqlTile,
        config: { ...promqlTile.config, sourceId: promqlSourceId },
      },
    });
  });

  it.each<{
    case: string;
    tile: ExternalDashboardTileWithId;
    selection: string;
    kinds: SourceKind[];
  }>([
    {
      case: 'a log source on a PromQL tile',
      tile: promqlTile,
      selection: logSourceId,
      kinds: [SourceKind.Log, SourceKind.Promql],
    },
    {
      case: 'a metric source on a search tile',
      tile: searchTile,
      selection: metricSourceId,
      kinds: [SourceKind.Log, SourceKind.Metric],
    },
  ])('rejects $case', ({ tile, selection, kinds }) => {
    expect(
      resolve(tile, [sourceVariable(kinds)], { src: [selection] }),
    ).toEqual({
      error: expect.stringContaining('this tile only accepts'),
    });
  });

  it('resolves a raw SQL source on the connection the query runs on', () => {
    const result = resolve(
      rawSqlSourceTile,
      [connectionVariable, sourceVariable([SourceKind.Log])],
      { conn: [connectionId], src: [logSourceId] },
    );

    expect(result).toEqual({
      tile: {
        ...rawSqlSourceTile,
        config: {
          ...rawSqlSourceTile.config,
          connectionId,
          sourceId: logSourceId,
        },
      },
    });
  });

  it('rejects a raw SQL source on another connection than the query', () => {
    const result = resolve(
      rawSqlSourceTile,
      [connectionVariable, sourceVariable([SourceKind.Log])],
      { conn: [connectionId], src: [otherConnectionLogSourceId] },
    );

    expect(result).toEqual({
      error: expect.stringContaining(
        `the source is on connection "${otherConnectionId}"`,
      ),
    });
  });

  it.each<{
    case: string;
    tile: ExternalDashboardTileWithId;
    filters: ExternalDashboardFilterWithId[];
    selections: Record<string, string[]>;
    variable: string;
  }>([
    {
      case: 'a source selection that is not a source',
      tile: builderTile,
      filters: [tracesVariable()],
      selections: { traces: [connectionId] },
      variable: '$traces',
    },
    {
      case: 'a source variable whose connection variable has no selection',
      tile: builderTile,
      filters: [connectionVariable, tracesVariable('$conn')],
      selections: { traces: [traceSourceId] },
      variable: '$conn',
    },
    {
      case: 'a connection selection that is not a connection',
      tile: rawSqlTile,
      filters: [connectionVariable],
      selections: { conn: [traceSourceId] },
      variable: '$conn',
    },
    {
      case: 'a sourceId read from a connection variable',
      tile: {
        ...builderTile,
        config: {
          displayType: 'number',
          sourceId: '$conn',
          select: [{ aggFn: 'count', where: '' }],
        },
      },
      filters: [connectionVariable],
      selections: { conn: [connectionId] },
      variable: '$conn',
    },
    {
      case: 'a connectionId read from a data source variable',
      tile: {
        ...rawSqlTile,
        config: {
          configType: 'sql',
          displayType: 'table',
          connectionId: '$traces',
          sqlTemplate: 'SELECT 1',
        },
      },
      filters: [tracesVariable()],
      selections: { traces: [connectionId] },
      variable: '$traces',
    },
  ])('rejects $case', ({ tile, filters, selections, variable }) => {
    expect(resolve(tile, filters, selections)).toEqual({
      error: expect.stringContaining(`${variable} variable`),
    });
  });

  const textReferenceTile: ExternalDashboardTileWithId = {
    ...rawSqlTile,
    id: 'text-reference',
    config: {
      configType: 'sql',
      displayType: 'table',
      connectionId,
      sqlTemplate: 'SELECT ${conn.name}, count() FROM $src',
    },
  };
  const textReferenceFilters = [
    connectionVariable,
    sourceVariable([SourceKind.Log]),
  ];

  it('resolves a tile whose text references selected variables', () => {
    expect(
      resolve(textReferenceTile, textReferenceFilters, {
        conn: [connectionId],
        src: [logSourceId],
      }),
    ).toEqual({ tile: textReferenceTile });
  });

  it.each<{
    case: string;
    selections: Record<string, string[]>;
    error: string;
  }>([
    {
      case: 'a source variable with no selection',
      selections: { conn: [connectionId] },
      error: 'references the $src variable in its text, which has no selection',
    },
    {
      case: 'a source selection the variable would not offer',
      selections: { conn: [connectionId], src: [traceSourceId] },
      error: `references the $src variable in its text, which selects "${traceSourceId}"`,
    },
    {
      case: 'a connection variable with no selection',
      selections: { src: [logSourceId] },
      error:
        'references the $conn variable in its text, which has no selection',
    },
  ])('rejects text that references $case', ({ selections, error }) => {
    expect(
      resolve(textReferenceTile, textReferenceFilters, selections),
    ).toEqual({ error: expect.stringContaining(error) });
  });

  it('resolves a markdown tile whose text references an unselected variable', () => {
    const markdownTile: ExternalDashboardTileWithId = {
      ...rawSqlTile,
      id: 'markdown',
      config: { displayType: 'markdown', markdown: 'Showing ${src.name}' },
    };
    expect(resolve(markdownTile, textReferenceFilters, {})).toEqual({
      tile: markdownTile,
    });
  });
});

describe('resolveDashboardVariables with data source and connection variables', () => {
  const objectId = () => new mongoose.Types.ObjectId().toString();
  const connectionId = objectId();
  const logSourceId = objectId();
  const traceSourceId = objectId();
  const targets: ReferenceTargets = {
    sources: [
      target(logSourceId, SourceKind.Log, connectionId),
      target(traceSourceId, SourceKind.Trace, connectionId),
    ],
    connections: [{ id: connectionId, name: 'Main' }],
  };
  const filters: ExternalDashboardFilterWithId[] = [
    {
      id: objectId(),
      type: 'DATA_SOURCE',
      name: 'Source',
      variableName: 'src',
      allowedSourceKinds: [SourceKind.Log],
      minSelections: 1,
      maxSelections: 1,
      isBroadcastEnabled: false,
      isVariableEnabled: true,
    },
    {
      id: objectId(),
      type: 'CONNECTION',
      name: 'Connection',
      variableName: 'conn',
      minSelections: 1,
      maxSelections: 1,
      isBroadcastEnabled: false,
      isVariableEnabled: true,
    },
  ];

  const expand = (
    variableValues: McpVariableValues | undefined,
    savedFilterValues: ExternalDashboard['savedFilterValues'] = undefined,
  ) => {
    const resolved = resolveDashboardVariables(
      { filters, savedFilterValues },
      variableValues,
      targets,
    );
    if ('error' in resolved) throw new Error(resolved.error);
    return substituteVariables('SELECT ${conn.name} FROM $src', {
      variables: resolved.variables,
      inputLanguage: 'sql',
    });
  };

  it('expands text references to the selected source and connection', () => {
    expect(
      expand([
        { name: 'src', values: [logSourceId] },
        { name: 'conn', values: [connectionId] },
      ]),
    ).toBe("SELECT 'Main' FROM `default`.`log_table`");
  });

  it('falls back to the saved selection', () => {
    expect(
      expand(undefined, [
        { type: 'variable', name: 'src', values: [logSourceId] },
      ]),
    ).toBe('SELECT  FROM `default`.`log_table`');
  });

  it('leaves a selection the variable would not offer unselected', () => {
    const resolved = resolveDashboardVariables(
      { filters, savedFilterValues: undefined },
      [{ name: 'src', values: [traceSourceId] }],
      targets,
    );
    if ('error' in resolved) throw new Error(resolved.error);
    expect(
      resolved.variables.find(variable => variable.name === 'src')?.reference,
    ).toMatchObject({ hasSelection: false });
  });

  it('still rejects an unknown variable name', () => {
    expect(
      resolveDashboardVariables(
        { filters, savedFilterValues: undefined },
        [{ name: 'nope', values: ['x'] }],
        targets,
      ),
    ).toEqual({ error: expect.stringContaining('nope') });
  });
});
