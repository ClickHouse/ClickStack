import { Parser as FullParser } from 'node-sql-parser';
import { Parser as MySqlParser } from 'node-sql-parser/build/mysql';
import { Parser as PostgresParser } from 'node-sql-parser/build/postgresql';

import { extractColumnReferencesFromKey } from '@/clickhouse';

describe('SQL parser dialect-build compatibility', () => {
  const full = new FullParser();
  const postgres = new PostgresParser();
  const mysql = new MySqlParser();
  const parseOptions = {
    database: 'Postgresql',
    parseOptions: { includeLocations: true },
  };
  const serializeOptions = { database: 'MySQL' };

  it.each([
    'SELECT ServiceName AS svc, count(*) AS hits FROM logs GROUP BY ServiceName',
    'SELECT "service.name" AS "service alias", lower(Body) AS body FROM logs',
    "SELECT LogAttributes['pod-name'] AS pod FROM logs WHERE SeverityText IN ('error', 'warn')",
    "SELECT * FROM logs WHERE TraceId = 'abc' AND Duration >= 1000",
    'WITH source AS (SELECT ServiceName FROM logs) SELECT ServiceName FROM source',
    String.raw`SELECT * FROM logs WHERE Body = 'it\'s\\a-path'`,
  ])('preserves PostgreSQL AST locations and existing SQL output: %s', sql => {
    const expected = full.astify(sql, parseOptions);
    const actual = postgres.astify(sql, parseOptions);
    expect(actual).toEqual(expected);
    // The all-dialect entry defaults to MySQL when serializing a PostgreSQL AST.
    expect(postgres.sqlify(actual, serializeOptions)).toBe(
      full.sqlify(expected),
    );
  });

  it.each([
    "LogAttributes['service.name'] = 'api'",
    String.raw`Body IN ('it\'s', 'back\\slash')`,
    "lower(ServiceName) = 'frontend' AND Duration > 10",
  ])('preserves expression serialization: %s', condition => {
    const ast = full.astify(
      `SELECT 1 FROM logs WHERE ${condition}`,
      parseOptions,
    );
    if (Array.isArray(ast) || ast.type !== 'select') {
      throw new Error('Expected a SELECT statement');
    }
    expect(postgres.exprToSQL(ast.where, serializeOptions)).toBe(
      full.exprToSQL(ast.where),
    );
    expect(postgres.exprToSQL(ast.where, parseOptions)).toBe(
      full.exprToSQL(ast.where, parseOptions),
    );
  });

  it.each<[string, string[]]>([
    ['Timestamp, ServiceName', ['Timestamp', 'ServiceName']],
    ['toDate(Timestamp), lower(ServiceName)', ['Timestamp', 'ServiceName']],
    [
      '`nested.column`, toStartOfInterval(Timestamp, INTERVAL 5 MINUTE)',
      ["''", 'nested.column', 'Timestamp'],
    ],
  ])('preserves default-MySQL column extraction: %s', (key, columns) => {
    expect(mysql.columnList(`SELECT ${key}`)).toEqual(
      full.columnList(`SELECT ${key}`),
    );
    expect(extractColumnReferencesFromKey(key)).toEqual(columns);
  });

  it.each(['SELECT FROM', 'SELECT 1 FROM logs WHERE', 'SELECT ('])(
    'rejects malformed SQL in both PostgreSQL builds: %s',
    sql => {
      expect(() => full.astify(sql, parseOptions)).toThrow();
      expect(() => postgres.astify(sql, parseOptions)).toThrow();
    },
  );
});
