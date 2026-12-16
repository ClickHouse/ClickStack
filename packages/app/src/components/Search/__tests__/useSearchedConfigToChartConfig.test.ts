import { SourceKind, type TSource } from '@hyperdx/common-utils/dist/types';
import { renderHook } from '@testing-library/react';
import { fromPartial } from '@total-typescript/shoehorn';

import { useSearchedConfigToChartConfig } from '@/components/Search/useSearchedConfigToChartConfig';
import type { SearchConfig } from '@/types';

let mockSource: TSource | undefined;
jest.mock('@/source', () => ({
  useSource: () => ({ data: mockSource, isLoading: mockSource == null }),
}));

let mockDefaultOrderBy: string | undefined;
jest.mock('@/components/Search/useDefaultOrderBy', () => ({
  useDefaultOrderBy: () => mockDefaultOrderBy,
}));

const searched = (overrides: Partial<SearchConfig> = {}): SearchConfig => ({
  source: 'log-source',
  where: 'level:error',
  whereLanguage: 'lucene',
  filters: [],
  select: '',
  orderBy: '',
  ...overrides,
});

describe('useSearchedConfigToChartConfig', () => {
  beforeEach(() => {
    mockSource = fromPartial<TSource>({
      id: 'log-source',
      kind: SourceKind.Log,
      from: { databaseName: 'db', tableName: 'logs' },
      timestampValueExpression: 'Timestamp',
      defaultTableSelectExpression: 'Timestamp, Body',
      implicitColumnExpression: 'Body',
      connection: 'conn',
    });
    mockDefaultOrderBy = 'Timestamp DESC';
  });

  it('returns no config until the source has loaded', () => {
    mockSource = undefined;
    const { result } = renderHook(() =>
      useSearchedConfigToChartConfig(searched()),
    );

    expect(result.current).toEqual({ data: null, isLoading: true });
  });

  it('uses the searched SELECT and ORDER BY when they are set', () => {
    const { result } = renderHook(() =>
      useSearchedConfigToChartConfig(
        searched({ select: 'Body', orderBy: 'Body ASC' }),
        { select: 'ServiceName', orderBy: 'ServiceName DESC' },
      ),
    );

    expect(result.current.data).toMatchObject({
      select: 'Body',
      orderBy: 'Body ASC',
      where: 'level:error',
      whereLanguage: 'lucene',
      from: { databaseName: 'db', tableName: 'logs' },
    });
  });

  it('falls back to the default config for an empty SELECT or ORDER BY', () => {
    const { result } = renderHook(() =>
      useSearchedConfigToChartConfig(searched(), {
        select: 'ServiceName',
        orderBy: 'ServiceName DESC',
      }),
    );

    expect(result.current.data).toMatchObject({
      select: 'ServiceName',
      orderBy: 'ServiceName DESC',
    });
  });

  it('falls back to the source defaults when there is no default config', () => {
    const { result } = renderHook(() =>
      useSearchedConfigToChartConfig(searched()),
    );

    expect(result.current.data).toMatchObject({
      select: 'Timestamp, Body',
      orderBy: 'Timestamp DESC',
    });
  });

  it('leaves ORDER BY unset when the source has no default sort yet', () => {
    mockDefaultOrderBy = undefined;
    const { result } = renderHook(() =>
      useSearchedConfigToChartConfig(searched()),
    );

    expect(result.current.data).not.toHaveProperty('orderBy');
  });
});
