import { renderHook } from '@testing-library/react';

import { useSearchUrlConfig } from '@/components/Search/useSearchUrlConfig';

let mockRawConfig: Record<string, unknown> = {};
const mockSetSearchedConfig = jest.fn();
jest.mock('nuqs', () => ({
  parseAsString: 'parseAsString',
  parseAsStringEnum: () => 'parseAsStringEnum',
  useQueryStates: () => [mockRawConfig, mockSetSearchedConfig],
}));
jest.mock('@/utils/queryParsers', () => ({
  parseAsJsonEncoded: () => 'parseAsJsonEncoded',
  parseAsStringEncoded: 'parseAsStringEncoded',
}));

let mockResolvedSource: { id: string } | undefined;
const mockUseResolvedSourceParam = jest.fn();
jest.mock('@/hooks/useResolvedSourceParam', () => ({
  useResolvedSourceParam: (...args: unknown[]) => {
    mockUseResolvedSourceParam(...args);
    return { source: mockResolvedSource };
  },
}));

describe('useSearchUrlConfig', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRawConfig = {
      source: 'Logs',
      where: 'level:error',
      select: null,
      whereLanguage: 'lucene',
      filters: null,
      orderBy: null,
    };
    mockResolvedSource = { id: 'log-source-id' };
  });

  // `?source=` accepts a source name; everything downstream needs the ID.
  it('resolves the source param to a source ID and leaves the raw param as written', () => {
    const { result } = renderHook(() => useSearchUrlConfig());

    expect(mockUseResolvedSourceParam).toHaveBeenCalledWith(
      'Logs',
      expect.objectContaining({ kinds: expect.any(Array) }),
    );
    expect(result.current.rawSearchedConfig.source).toBe('Logs');
    expect(result.current.searchedConfig).toEqual({
      ...mockRawConfig,
      source: 'log-source-id',
    });
    expect(result.current.searchedSource).toEqual({ id: 'log-source-id' });
    expect(result.current.setSearchedConfig).toBe(mockSetSearchedConfig);
  });

  it('has no searched source while the param does not resolve', () => {
    mockResolvedSource = undefined;
    const { result } = renderHook(() => useSearchUrlConfig());

    expect(result.current.searchedConfig.source).toBeUndefined();
    expect(result.current.searchedSource).toBeUndefined();
  });

  it('keeps the searched config identity while the URL is unchanged', () => {
    const { result, rerender } = renderHook(() => useSearchUrlConfig());
    const first = result.current.searchedConfig;

    rerender();

    expect(result.current.searchedConfig).toBe(first);
  });
});
