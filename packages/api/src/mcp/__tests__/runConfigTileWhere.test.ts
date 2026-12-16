// Unit tests for the chart-level `where` that clickstack_table and
// clickstack_timeseries pass to runConfigTile. ClickhouseClient is mocked so
// the chart config handed to the renderer can be inspected.

const mockQueryChartConfig = jest.fn();
const mockGetSource = jest.fn();
const mockGetConnectionById = jest.fn();

jest.mock('@/models/source', () => ({}));
jest.mock('@/controllers/sources', () => ({
  getSource: (...args: unknown[]) => mockGetSource(...args),
}));
jest.mock('@/controllers/connection', () => ({
  getConnectionById: (...args: unknown[]) => mockGetConnectionById(...args),
}));
jest.mock('@/clickhouse', () => ({
  ClickhouseClient: jest.fn().mockImplementation(() => ({
    queryChartConfig: (...args: unknown[]) => mockQueryChartConfig(...args),
  })),
}));
jest.mock('@hyperdx/common-utils/dist/core/metadata', () => ({
  ...jest.requireActual('@hyperdx/common-utils/dist/core/metadata'),
  getMetadata: () => ({}),
}));
jest.mock('@/utils/trimToolResponse', () => ({
  trimToolResponse: (data: unknown) => ({ data, isTrimmed: false, notes: [] }),
}));

import { SourceKind } from '@hyperdx/common-utils/dist/types';
import mongoose from 'mongoose';

import { buildTile, runConfigTile } from '@/mcp/tools/query/helpers';

const sourceId = new mongoose.Types.ObjectId().toString();
const connectionId = new mongoose.Types.ObjectId().toString();
const context = { teamId: 'team-1', userId: 'user-1' };
const start = new Date('2026-11-16T11:00:00.000Z');
const end = new Date('2026-11-16T12:00:00.000Z');

type RenderedConfig = {
  where?: string;
  whereLanguage?: string;
  select: { aggCondition?: string; aggConditionLanguage?: string }[];
};

const renderedConfig = (): RenderedConfig =>
  mockQueryChartConfig.mock.calls[0][0].config;

const errorCountTile = (displayType: string) =>
  buildTile('MCP Table', 12, 4, {
    displayType,
    sourceId,
    select: [
      {
        aggFn: 'count',
        where: "StatusCode = 'STATUS_CODE_ERROR'",
        whereLanguage: 'sql',
        alias: 'Errors',
      },
    ],
    groupBy: displayType === 'number' ? undefined : 'ServiceName',
  });

describe('runConfigTile chart-level where', () => {
  beforeEach(() => {
    mockGetSource.mockResolvedValue({
      _id: sourceId,
      name: 'Traces',
      kind: SourceKind.Trace,
      connection: connectionId,
      timestampValueExpression: 'Timestamp',
      from: { databaseName: 'default', tableName: 'otel_traces' },
    });
    mockGetConnectionById.mockResolvedValue({
      host: 'http://localhost:8123',
      username: 'default',
      password: '',
    });
    mockQueryChartConfig.mockResolvedValue({ data: [{ Errors: 1 }] });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it.each(['table', 'number', 'line'])(
    'puts the where on the chart and keeps the item filter in its own language (%s)',
    async displayType => {
      await runConfigTile(context, errorCountTile(displayType), start, end, {
        where: 'ServiceName:"a"',
        whereLanguage: 'lucene',
      });

      const config = renderedConfig();
      expect(config.where).toBe('ServiceName:"a"');
      expect(config.whereLanguage).toBe('lucene');
      expect(config.select[0]).toMatchObject({
        aggCondition: "StatusCode = 'STATUS_CODE_ERROR'",
        aggConditionLanguage: 'sql',
      });
    },
  );

  it.each(['pie', 'bar'])(
    'keeps the where through the categorical conversion (%s)',
    async displayType => {
      await runConfigTile(context, errorCountTile(displayType), start, end, {
        where: "ServiceName = 'a'",
        whereLanguage: 'sql',
      });

      expect(renderedConfig()).toMatchObject({
        where: "ServiceName = 'a'",
        whereLanguage: 'sql',
      });
    },
  );

  it.each(['', '   ', undefined])(
    'leaves the tile where alone when the where is %p',
    async where => {
      await runConfigTile(context, errorCountTile('table'), start, end, {
        where,
        whereLanguage: 'sql',
      });

      expect(renderedConfig().where).toBe('');
    },
  );

  it('ignores the option on search tiles', async () => {
    const tile = buildTile('MCP Search', 24, 6, {
      displayType: 'search',
      sourceId,
      select: '',
      where: 'SeverityText:error',
      whereLanguage: 'lucene',
    });

    await runConfigTile(context, tile, start, end, {
      where: "ServiceName = 'a'",
      whereLanguage: 'sql',
    });

    expect(renderedConfig()).toMatchObject({
      where: 'SeverityText:error',
      whereLanguage: 'lucene',
    });
  });
});
