import { fromAny } from '@total-typescript/shoehorn';

import {
  expandSqlQueryAllVariables,
  getTileAllWarnings,
} from '@/mcp/tools/dashboards/sqlQueryAllValues';
import type { McpContext } from '@/mcp/tools/types';
import type {
  ExternalDashboardFilterWithId,
  ExternalDashboardTileWithId,
} from '@/utils/zod';

const mockQuery = jest.fn();

jest.mock('@/mcp/utils/clickhouse', () => ({
  ...jest.requireActual('@/mcp/utils/clickhouse'),
  getMcpClickhouseClient: async () => ({ query: mockQuery }),
}));

const context: McpContext = { teamId: 'team-1', userId: 'user-1' };

const regionFilter: ExternalDashboardFilterWithId = fromAny({
  id: 'region-filter',
  type: 'SQL_QUERY',
  name: 'Region',
  connectionId: 'conn-1',
  sqlTemplate: 'SELECT region FROM regions',
  allowAll: true,
  isBroadcastEnabled: false,
  isVariableEnabled: true,
  variableName: 'region',
});

const sqlTile = (sqlTemplate: string): ExternalDashboardTileWithId => ({
  id: 'tile',
  name: 'Tile',
  x: 0,
  y: 0,
  w: 6,
  h: 3,
  config: {
    configType: 'sql',
    displayType: 'table',
    connectionId: 'conn-1',
    sqlTemplate,
  },
});

// Each request takes `requestMs` on a fake clock
const respondWith = (values: string[], requestMs: number) => {
  let now = 0;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  mockQuery.mockImplementation(async () => {
    now += requestMs;
    return { json: async () => ({ data: values.map(value => ({ value })) }) };
  });
};

const expand = () =>
  expandSqlQueryAllVariables(
    context,
    { filters: [regionFilter], savedFilterValues: [] },
    {
      variables: [{ name: 'region', values: [], all: true }],
      variableValues: [{ name: 'region', values: [], all: true }],
      dateRange: [new Date(0), new Date(1000)],
    },
  );

describe('expandSqlQueryAllVariables', () => {
  beforeEach(() => mockQuery.mockReset());
  afterEach(() => jest.restoreAllMocks());

  it('expands "All" with the options the query returns', async () => {
    respondWith(['us-west', 'eu-west'], 100);

    expect(await expand()).toEqual({
      variables: [
        { name: 'region', values: ['eu-west', 'us-west'], all: true },
      ],
      warnings: new Map(),
    });
  });

  it('warns when the options request took the whole time limit', async () => {
    respondWith(['eu-west'], 30_200);

    const result = await expand();

    expect(result).toMatchObject({
      warnings: new Map([
        [
          'region',
          '"All" on Region may be missing options: its options query stopped after 30 s.',
        ],
      ]),
    });
  });
});

describe('getTileAllWarnings', () => {
  const variables = [
    { name: 'region', values: ['eu-west'], all: true as const },
  ];
  const warnings = new Map([['region', 'Region may be incomplete.']]);

  it('returns the warnings for the variables a tile references', () => {
    expect(
      getTileAllWarnings(
        sqlTile('SELECT 1 WHERE $__filter(region, $region)'),
        variables,
        warnings,
      ),
    ).toEqual(['Region may be incomplete.']);
  });

  it("returns nothing for a tile that doesn't reference them", () => {
    expect(
      getTileAllWarnings(sqlTile('SELECT 1'), variables, warnings),
    ).toEqual([]);
  });
});
