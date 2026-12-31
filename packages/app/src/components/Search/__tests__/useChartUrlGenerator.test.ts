import { renderWhereExpressionStr } from '@hyperdx/common-utils/dist/core/renderChartConfig';
import { renderHook } from '@testing-library/react';

import { useChartUrlGenerator } from '@/components/Search/useChartUrlGenerator';
import { makeTraceSource } from '@/llm/__fixtures__/sources';

jest.mock('@hyperdx/common-utils/dist/core/renderChartConfig', () => ({
  renderWhereExpressionStr: jest.fn(),
}));

jest.mock('@/hooks/useMetadata', () => ({
  useMetadataWithSettings: () => ({}),
}));

const mockRender = jest.mocked(renderWhereExpressionStr);

describe('useChartUrlGenerator', () => {
  const luceneRenderContext = {
    from: { databaseName: 'default', tableName: 'otel_logs' },
    connection: 'conn',
    implicitColumnExpression: 'Body',
  };
  const serviceFilter = {
    type: 'sql' as const,
    condition: "ServiceName IN ('checkout')",
  };

  const generate = async (
    searchConfig: Parameters<typeof useChartUrlGenerator>[0]['searchConfig'],
    args: Partial<Parameters<ReturnType<typeof useChartUrlGenerator>>[0]> = {},
  ) => {
    const { result } = renderHook(() =>
      useChartUrlGenerator({
        searchConfig,
        luceneRenderContext,
        searchedSourceId: 'logs',
        searchedTimeRange: [new Date(1000), new Date(2000)],
      }),
    );
    const url = await result.current({
      aggFn: 'count',
      field: '',
      groupBy: ['ServiceName'],
      ...args,
    });
    return JSON.parse(
      decodeURIComponent(new URLSearchParams(url.split('?')[1]).get('config')!),
    );
  };

  beforeEach(() => {
    mockRender.mockReset();
    mockRender.mockImplementation(async ({ condition }) => `SQL[${condition}]`);
  });

  it('renders a Lucene where clause as SQL to share the series with SQL filters', async () => {
    const config = await generate({
      where: 'level:error',
      whereLanguage: 'lucene',
      filters: [serviceFilter],
    });

    expect(mockRender).toHaveBeenCalledWith(
      expect.objectContaining({
        condition: 'level:error',
        language: 'lucene',
        from: luceneRenderContext.from,
        implicitColumnExpression: 'Body',
        connectionId: 'conn',
      }),
    );
    expect(config.select[0]).toMatchObject({
      aggCondition: "(SQL[level:error]) AND (ServiceName IN ('checkout'))",
      aggConditionLanguage: 'sql',
    });
    expect(config.where).toBe('');
  });

  it('renders Lucene filters as SQL too', async () => {
    const config = await generate({
      where: '',
      whereLanguage: 'lucene',
      filters: [serviceFilter, { type: 'lucene', condition: 'env:prod' }],
    });

    expect(config.select[0]).toMatchObject({
      aggCondition: "(ServiceName IN ('checkout')) AND (SQL[env:prod])",
      aggConditionLanguage: 'sql',
    });
  });

  it('renders Lucene filters as SQL to share the series with a SQL where clause', async () => {
    const config = await generate({
      where: "SeverityText = 'error'",
      whereLanguage: 'sql',
      filters: [{ type: 'lucene', condition: 'env:prod' }],
    });

    expect(config.select[0]).toMatchObject({
      aggCondition: "(SeverityText = 'error') AND (SQL[env:prod])",
      aggConditionLanguage: 'sql',
    });
    expect(config.where).toBe('');
  });

  it('renders a Lucene where clause to share the series with an extra condition', async () => {
    const config = await generate(
      { where: 'level:error', whereLanguage: 'lucene', filters: [] },
      { condition: 'toFloat64OrNull(x) IS NOT NULL' },
    );

    expect(config.select[0].aggCondition).toBe(
      '(SQL[level:error]) AND (toFloat64OrNull(x) IS NOT NULL)',
    );
  });

  it('keeps a Lucene where clause as Lucene when nothing needs SQL', async () => {
    const config = await generate({
      where: 'level:error',
      whereLanguage: 'lucene',
      filters: [],
    });

    expect(mockRender).not.toHaveBeenCalled();
    expect(config.select[0]).toMatchObject({
      aggCondition: 'level:error',
      aggConditionLanguage: 'lucene',
    });
  });

  it('falls back to the chart-level where when rendering fails', async () => {
    mockRender.mockRejectedValue(new Error('no metadata'));
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    const config = await generate({
      where: 'level:error',
      whereLanguage: 'lucene',
      filters: [serviceFilter],
    });

    expect(config.select[0]).toMatchObject({
      aggCondition: 'level:error',
      aggConditionLanguage: 'lucene',
    });
    expect(config.where).toBe("ServiceName IN ('checkout')");
  });

  it('renders nothing for a row from another source', async () => {
    await generate(
      {
        where: 'level:error',
        whereLanguage: 'lucene',
        filters: [serviceFilter],
      },
      { source: makeTraceSource({ id: 'traces' }) },
    );

    expect(mockRender).not.toHaveBeenCalled();
  });
});
