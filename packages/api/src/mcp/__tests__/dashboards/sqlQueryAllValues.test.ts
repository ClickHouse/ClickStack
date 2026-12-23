import { fromAny } from '@total-typescript/shoehorn';

import {
  expandSqlQueryAllVariables,
  getTileAllMessages,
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

const sqlFilter = (
  name: string,
  sqlTemplate: string,
): ExternalDashboardFilterWithId =>
  fromAny({
    id: `${name.toLowerCase()}-filter`,
    type: 'SQL_QUERY',
    name,
    connectionId: 'conn-1',
    sqlTemplate,
    allowAll: true,
    isBroadcastEnabled: false,
    isVariableEnabled: true,
    variableName: name.toLowerCase(),
  });

const regionFilter = sqlFilter('Region', 'SELECT region FROM regions');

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

// Answers each options query by the table it reads
const respondByTable = (valuesByTable: Record<string, string[]>) =>
  mockQuery.mockImplementation(async ({ query }: { query: string }) => {
    const [, values = []] =
      Object.entries(valuesByTable).find(([table]) =>
        query.includes(`FROM ${table}`),
      ) ?? [];
    return { json: async () => ({ data: values.map(value => ({ value })) }) };
  });

const queryFor = (table: string): string =>
  mockQuery.mock.calls
    .map(([args]) => args.query)
    .find(query => query.includes(`FROM ${table}`));

const expand = (filters = [regionFilter]) => {
  const all = filters.map(filter => ({
    name: filter.variableName ?? '',
    values: [],
    all: true as const,
  }));
  return expandSqlQueryAllVariables(
    context,
    { filters, savedFilterValues: [] },
    {
      variables: all,
      variableValues: all,
      dateRange: [new Date(0), new Date(1000)],
    },
  );
};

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
      unavailable: new Map(),
    });
  });

  it('marks "All" with no options, and the queries that need it, unavailable', async () => {
    respondByTable({ regions: [], clouds: ['aws'] });
    const zoneFilter = sqlFilter(
      'Zone',
      'SELECT zone FROM zones WHERE $__filter(region, $region)',
    );
    const cloudFilter = sqlFilter('Cloud', 'SELECT cloud FROM clouds');

    const result = await expand([zoneFilter, regionFilter, cloudFilter]);

    const message =
      '"All" on Region has no options: its query returned no rows.';
    expect(result).toEqual({
      variables: [
        { name: 'zone', values: [], all: true },
        { name: 'region', values: [], all: true },
        { name: 'cloud', values: ['aws'], all: true },
      ],
      warnings: new Map(),
      unavailable: new Map([
        ['region', message],
        ['zone', message],
      ]),
    });
    expect(queryFor('zones')).toBeUndefined();
  });

  it('marks a chain of dependents unavailable whatever their order', async () => {
    respondByTable({ regions: [], zones: ['z1'], racks: ['r1'] });
    const rackFilter = sqlFilter(
      'Rack',
      'SELECT rack FROM racks WHERE $__filter(zone, $zone)',
    );
    const zoneFilter = sqlFilter(
      'Zone',
      'SELECT zone FROM zones WHERE $__filter(region, $region)',
    );

    const result = await expand([rackFilter, zoneFilter, regionFilter]);

    const message =
      '"All" on Region has no options: its query returned no rows.';
    expect(result).toMatchObject({
      unavailable: new Map([
        ['region', message],
        ['zone', message],
        ['rack', message],
      ]),
    });
    expect(queryFor('racks')).toBeUndefined();
  });

  it('says when a query with no options was cut off', async () => {
    respondWith([], 30_200);

    expect(await expand()).toMatchObject({
      warnings: new Map(),
      unavailable: new Map([
        [
          'region',
          '"All" on Region has no options: its query stopped after 30 s before returning any.',
        ],
      ]),
    });
  });

  it('runs a query that references another "All" with its options', async () => {
    respondByTable({ regions: ['us', 'eu'], zones: ['z1'] });
    const zoneFilter = sqlFilter(
      'Zone',
      'SELECT zone FROM zones WHERE $__filter(region, $region)',
    );

    const result = await expand([zoneFilter, regionFilter]);

    expect(queryFor('zones')).toMatch(/region IN \('eu', ?'us'\)/);
    expect(result).toMatchObject({
      variables: [
        { name: 'zone', values: ['z1'] },
        { name: 'region', values: ['eu', 'us'] },
      ],
    });
  });

  it('fails when filter queries reference each other in a loop with "All"', async () => {
    const result = await expand([
      sqlFilter(
        'Cloud',
        'SELECT cloud FROM clouds WHERE $__filter(region, $region)',
      ),
      sqlFilter(
        'Region',
        'SELECT region FROM regions WHERE $__filter(cloud, $cloud)',
      ),
    ]);

    expect(result).toEqual({
      error:
        'Cloud and Region reference each other in their options queries, which "All" doesn\'t support. Remove one of the references.',
    });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('runs independent options queries at the same time', async () => {
    let release = () => {};
    const released = new Promise<void>(resolve => (release = resolve));
    mockQuery.mockImplementation(async () => {
      await released;
      return { json: async () => ({ data: [] }) };
    });

    const result = expand([
      regionFilter,
      sqlFilter('Cloud', 'SELECT cloud FROM clouds'),
    ]);
    await new Promise(resolve => setImmediate(resolve));

    expect(mockQuery).toHaveBeenCalledTimes(2);
    release();
    await result;
  });

  it('does not wait on a query referenced only in a discarded condition', async () => {
    let release = () => {};
    const released = new Promise<void>(resolve => (release = resolve));
    mockQuery.mockImplementation(async () => {
      await released;
      return { json: async () => ({ data: [] }) };
    });
    const envFilter: ExternalDashboardFilterWithId = fromAny({
      id: 'env-filter',
      name: 'Environment',
      variableName: 'env',
      type: 'STATIC_LIST',
      options: ['prod'],
      allowAll: true,
      isBroadcastEnabled: false,
      isVariableEnabled: true,
    });
    const result = expand([
      regionFilter,
      envFilter,
      sqlFilter(
        'Zone',
        'SELECT zone FROM zones WHERE $__conditionalAll(region IN ($region), $env)',
      ),
    ]);
    await new Promise(resolve => setImmediate(resolve));

    try {
      expect(mockQuery).toHaveBeenCalledTimes(2);
      expect(queryFor('zones')).not.toContain('region IN');
    } finally {
      release();
      await result;
    }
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

describe('getTileAllMessages', () => {
  const variables = [
    { name: 'region', values: ['eu-west'], all: true as const },
  ];
  const warnings = new Map([['region', 'Region may be incomplete.']]);

  it('returns the messages for the variables a tile references', () => {
    expect(
      getTileAllMessages(
        sqlTile('SELECT 1 WHERE $__filter(region, $region)'),
        variables,
        warnings,
      ),
    ).toEqual(['Region may be incomplete.']);
  });

  it("returns nothing for a tile that doesn't reference them", () => {
    expect(
      getTileAllMessages(sqlTile('SELECT 1'), variables, warnings),
    ).toEqual([]);
  });
});
