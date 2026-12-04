import {
  ClickHouseQueryError,
  convertCHDataTypeToJSType,
  extractColumnReferencesFromKey,
  isAccessDeniedError,
  isJSDataTypeScalar,
  isMissingColumnError,
  JSDataType,
} from '@/clickhouse';
import { ClickhouseClient } from '@/clickhouse/node';
import { Metadata } from '@/core/metadata';
import { buildTextIndexInfoLookup } from '@/queryParser';
import { ChartConfigWithOptDateRange } from '@/types';

describe('isAccessDeniedError', () => {
  const withCause = (cause: object) =>
    Object.assign(new ClickHouseQueryError('query failed', 'SELECT 1'), {
      cause,
    });

  it('detects ACCESS_DENIED from the client error type', () => {
    expect(isAccessDeniedError(withCause({ type: 'ACCESS_DENIED' }))).toBe(
      true,
    );
  });

  it('detects ACCESS_DENIED from the numeric code', () => {
    expect(isAccessDeniedError(withCause({ code: '497' }))).toBe(true);
  });

  it.each([
    'Code: 497. DB::Exception: Not enough privileges. (ACCESS_DENIED)',
    'Cannot read from `mergeTreeTextIndex` because a row policy is applied on table default.otel_logs',
  ])('detects ACCESS_DENIED from the message: %s', msg => {
    expect(isAccessDeniedError(new Error(msg))).toBe(true);
  });

  it('returns false for other errors', () => {
    expect(
      isAccessDeniedError(withCause({ type: 'BAD_ARGUMENTS', code: '36' })),
    ).toBe(false);
    expect(isAccessDeniedError(new Error('Code: 4970. Timeout'))).toBe(false);
    expect(isAccessDeniedError(undefined)).toBe(false);
  });
});

describe('isMissingColumnError', () => {
  it.each([
    'Code: 47. DB::Exception: Unknown identifier: foo',
    'DB::Exception: Unknown expression identifier `bar`',
    'UNKNOWN_IDENTIFIER',
    'Missing columns: baz while processing query',
    'Code: 16. NO_SUCH_COLUMN_IN_TABLE',
    'There is no column with name qux',
    'There is no column with name qux',
    "Identifier '__table1.skip_indices' cannot be resolved from table with name __table1.",
  ])('returns true for missing-column error: %s', msg => {
    expect(isMissingColumnError(new Error(msg))).toBe(true);
  });

  it('detects the error via a ClickHouseQueryError instance', () => {
    expect(
      isMissingColumnError(
        new ClickHouseQueryError('Missing columns: foo', 'SELECT * FROM t'),
      ),
    ).toBe(true);
  });

  it.each([
    'Code: 60. DB::Exception: Table default.foo does not exist',
    'Syntax error: failed at position 10',
    'Timeout exceeded',
    '',
  ])('returns false for unrelated error: %s', msg => {
    expect(isMissingColumnError(new Error(msg))).toBe(false);
  });

  it('handles non-Error inputs', () => {
    expect(isMissingColumnError(undefined)).toBe(false);
    expect(isMissingColumnError('Unknown identifier: x')).toBe(true);
  });
});

describe('extractColumnReferencesFromKey', () => {
  // Suppress expected console.error from parse failures in edge-case tests
  beforeAll(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterAll(() => {
    jest.restoreAllMocks();
  });

  it('should extract column references from simple column names', () => {
    expect(extractColumnReferencesFromKey('col1, col2, col3')).toEqual([
      'col1',
      'col2',
      'col3',
    ]);
  });

  it('should extract column references from function calls', () => {
    expect(
      extractColumnReferencesFromKey(
        "toStartOfInterval(timestamp, toIntervalDay(3)), col2, date_diff('DAY', col3, col4), now(), toDate(col5 + INTERVAL 1 DAY)",
      ),
    ).toEqual(['timestamp', 'col2', 'col3', 'col4', 'col5']);
  });

  it('should handle an empty expression', () => {
    expect(extractColumnReferencesFromKey('')).toEqual([]);
  });

  it('should handle map / json access expression', () => {
    // This is imperfect due to lack of full ClickHouse SQL parsing - we don't pickup the nested map access here.
    // It is not expected to be a common case that there are nested map accesses in a primary or partition key,
    // so we just want to make sure we don't error out in this case.
    expect(
      extractColumnReferencesFromKey("mapCol[otherMap['key']], col2"),
    ).toEqual(['col2']);
  });

  it('should handle array accesses', () => {
    expect(extractColumnReferencesFromKey('arrayCol[1], col2')).toEqual([
      'arrayCol[1]',
      'col2',
    ]);
  });
});

describe('convertCHDataTypeToJSType', () => {
  it('should handle Nullable(DateTime64) as Date', () => {
    expect(convertCHDataTypeToJSType("Nullable(DateTime64(3, 'UTC'))")).toBe(
      JSDataType.Date,
    );
  });

  it('should handle Nullable(Int32) as Number', () => {
    expect(convertCHDataTypeToJSType('Nullable(Int32)')).toBe(
      JSDataType.Number,
    );
  });

  it('should handle Nullable(String) as String', () => {
    expect(convertCHDataTypeToJSType('Nullable(String)')).toBe(
      JSDataType.String,
    );
  });

  it('should handle LowCardinality(Nullable(String)) as String', () => {
    expect(convertCHDataTypeToJSType('LowCardinality(Nullable(String))')).toBe(
      JSDataType.String,
    );
  });

  it('should handle DateTime64 as Date', () => {
    expect(convertCHDataTypeToJSType("DateTime64(3, 'UTC')")).toBe(
      JSDataType.Date,
    );
  });

  it('should handle Nullable(Bool) as Bool', () => {
    expect(convertCHDataTypeToJSType('Nullable(Bool)')).toBe(JSDataType.Bool);
  });

  // A UNION ALL over columns with no least supertype (e.g. Float64 and
  // Int64) produces Variant(...) when the server runs with
  // use_variant_as_common_type = 1. All-numeric variants chart as numbers.
  it('should handle all-numeric Variant as Number', () => {
    expect(convertCHDataTypeToJSType('Variant(Float64, Int64)')).toBe(
      JSDataType.Number,
    );
    expect(convertCHDataTypeToJSType('Variant(Int64, UInt64)')).toBe(
      JSDataType.Number,
    );
    expect(convertCHDataTypeToJSType('Variant(Float64, Nullable(Int32))')).toBe(
      JSDataType.Number,
    );
  });

  it('should not classify mixed or non-numeric Variant', () => {
    expect(convertCHDataTypeToJSType('Variant(Float64, String)')).toBeNull();
    expect(
      convertCHDataTypeToJSType('Variant(String, Array(Int64))'),
    ).toBeNull();
    expect(convertCHDataTypeToJSType('Variant()')).toBeNull();
  });
});

describe('isJSDataTypeScalar', () => {
  it.each([
    JSDataType.String,
    JSDataType.Number,
    JSDataType.Bool,
    JSDataType.Date,
    JSDataType.Dynamic,
    null,
  ])('treats %s as scalar', dataType => {
    expect(isJSDataTypeScalar(dataType)).toBe(true);
  });

  it.each([
    JSDataType.Map,
    JSDataType.JSON,
    JSDataType.Array,
    JSDataType.Tuple,
  ])('treats %s as non-scalar', dataType => {
    expect(isJSDataTypeScalar(dataType)).toBe(false);
  });
});

// logQuery is protected on the base class; this subclass exposes it so the
// tests can drive it without reaching through the client's public query path.
class TestClickhouseClient extends ClickhouseClient {
  logQuery(query: string, query_params: Record<string, any> = {}): void {
    super.logQuery(query, query_params);
  }
}

describe('BaseClickhouseClient.logQuery', () => {
  const makeLogger = () => ({
    trace: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('stays silent when no customLogger is configured', () => {
    const debugSpy = jest.spyOn(console, 'debug').mockImplementation(() => {});
    const client = new TestClickhouseClient({ host: 'http://localhost' });
    client.logQuery('SELECT 1 FROM system.one');
    expect(debugSpy).not.toHaveBeenCalled();
  });

  it('logs through the customLogger passed to the client', () => {
    const customLogger = makeLogger();
    const client = new TestClickhouseClient({
      host: 'http://localhost',
      customLogger,
    });
    client.logQuery('SELECT 1 FROM system.one');
    expect(customLogger.debug).toHaveBeenCalledWith({
      module: 'clickhouse',
      message: 'Sending query',
      args: { sql: 'SELECT 1 FROM system.one' },
    });
  });

  it('interpolates query_params into the logged SQL', () => {
    const customLogger = makeLogger();
    const client = new TestClickhouseClient({
      host: 'http://localhost',
      customLogger,
    });
    client.logQuery('SELECT {id:Int32}', { id: 5 });
    expect(customLogger.debug).toHaveBeenCalledWith({
      module: 'clickhouse',
      message: 'Sending query',
      args: { sql: 'SELECT 5' },
    });
  });
});

describe('BaseClickhouseClient.queryChartConfig KV items fallback', () => {
  const kvColumns = [
    {
      name: 'LogAttributes',
      type: 'Map(String, String)',
      default_type: '',
      default_expression: '',
    },
    {
      name: 'LogAttributeItems',
      type: 'Array(String)',
      default_type: 'MATERIALIZED',
      default_expression:
        "arrayMap((arr) -> concat(arr.1, '=', arr.2), LogAttributes::Array(Tuple(String, String)))",
    },
  ];
  // @ts-expect-error only the metadata the KV items lookup and SQL filter rendering read
  const metadata: Metadata = {
    getColumns: jest.fn().mockResolvedValue(kvColumns),
    getColumn: jest
      .fn()
      .mockImplementation(async ({ column }) =>
        kvColumns.find(c => c.name === column),
      ),
    getSkipIndices: jest.fn().mockResolvedValue([
      {
        name: 'idx_log_attr_items',
        type: 'text',
        typeFull: 'text(tokenizer=array)',
        expression: 'LogAttributeItems',
        granularity: 1,
      },
    ]),
    getServerVersion: jest.fn().mockResolvedValue([26, 5, 0, 0]),
    getMaterializedColumnsLookupTable: jest.fn().mockResolvedValue(new Map()),
    isClickHouseCloud: jest.fn().mockResolvedValue(false),
    getSetting: jest.fn().mockResolvedValue(undefined),
    getMapColumnTextIndexes: jest
      .fn()
      .mockImplementation(args =>
        buildTextIndexInfoLookup({ metadata, ...args }),
      ),
  };

  const config: ChartConfigWithOptDateRange = {
    configType: 'sql',
    sqlTemplate:
      'SELECT count() FROM (SELECT * FROM otel_logs) WHERE $__filters',
    connection: 'conn',
    source: 'source-1',
    from: { databaseName: 'default', tableName: 'otel_logs' },
    filters: [{ type: 'sql', condition: "LogAttributes['k'] = 'v'" }],
    dateRange: [new Date('2025-01-01'), new Date('2025-01-02')],
  };

  const scopeError = Object.assign(
    new Error(
      'Unknown expression or function identifier `LogAttributeItems` in scope SELECT count()',
    ),
    { type: 'UNKNOWN_IDENTIFIER' },
  );
  const resultSet = { json: async () => ({ data: [{ n: 1 }] }) };

  const makeClient = (responses: Array<Error | object>) => {
    const queries: string[] = [];
    const warn = jest.fn();
    const client = new ClickhouseClient({
      host: 'http://localhost',
      customLogger: {
        trace: jest.fn(),
        debug: jest.fn(),
        info: jest.fn(),
        warn,
        error: jest.fn(),
      },
    });
    // @ts-expect-error __query is protected; stubbed to avoid a network call
    client.__query = jest.fn().mockImplementation(async ({ query }) => {
      queries.push(query);
      const next = responses.shift();
      if (next instanceof Error) throw next;
      return next;
    });
    return { client, queries, warn };
  };

  it('retries without the rewrite when the items column is out of scope', async () => {
    const { client, queries, warn } = makeClient([scopeError, resultSet]);
    const result = await client.queryChartConfig({
      config,
      metadata,
      querySettings: undefined,
    });
    expect(result).toEqual({ data: [{ n: 1 }] });
    expect(queries).toHaveLength(2);
    expect(queries[0]).toContain('has(`LogAttributeItems`');
    expect(queries[1]).toContain("LogAttributes['k'] = 'v'");
    expect(queries[1]).not.toContain('LogAttributeItems');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('rethrows other errors without retrying', async () => {
    const otherError = Object.assign(new Error('Memory limit exceeded'), {
      type: 'MEMORY_LIMIT_EXCEEDED',
    });
    const { client, queries } = makeClient([otherError]);
    await expect(
      client.queryChartConfig({ config, metadata, querySettings: undefined }),
    ).rejects.toThrow('Memory limit exceeded');
    expect(queries).toHaveLength(1);
  });

  it('rethrows when the fallback fails too', async () => {
    const { client, queries } = makeClient([scopeError, scopeError]);
    await expect(
      client.queryChartConfig({ config, metadata, querySettings: undefined }),
    ).rejects.toThrow('LogAttributeItems');
    expect(queries).toHaveLength(2);
  });

  it('retries in any format and returns the SQL that ran', async () => {
    const streamSet = { stream: () => 'stream' };
    const { client, queries } = makeClient([scopeError, streamSet]);
    const { resultSet, query } = await client.queryChartConfigResultSet({
      config,
      metadata,
      querySettings: undefined,
      format: 'JSONCompactEachRowWithNamesAndTypes',
    });
    expect(resultSet).toBe(streamSet);
    expect(query.sql).toContain("LogAttributes['k'] = 'v'");
    expect(queries).toHaveLength(2);
  });

  it('returns the rewritten SQL when the first attempt succeeds', async () => {
    const { client } = makeClient([resultSet]);
    const { query } = await client.queryChartConfigResultSet({
      config,
      metadata,
      querySettings: undefined,
      format: 'JSON',
    });
    expect(query.sql).toContain('has(`LogAttributeItems`');
  });
});
