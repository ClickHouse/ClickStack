import type { SavedSearchListApiResponse } from '@hyperdx/common-utils/dist/types';
import { renderHook } from '@testing-library/react';
import { fromPartial } from '@total-typescript/shoehorn';

import { useSavedSearchLanding } from '@/components/Search/useSavedSearchLanding';
import type { SearchedConfig } from '@/components/Search/useSearchUrlConfig';

let mockLanding: unknown = null;
jest.mock('@/components/SavedSearches/savedSearchTimeRange', () => ({
  getSavedSearchLanding: () => mockLanding,
}));
jest.mock('@/components/SearchInput/SearchWhereInput', () => ({
  getStoredLanguage: () => 'sql',
}));

const savedSearch = fromPartial<SavedSearchListApiResponse>({
  id: 'saved-1',
  source: 'logs',
  where: 'level:error',
  select: 'Timestamp, Body',
  whereLanguage: 'lucene',
  filters: [{ type: 'sql', condition: "ServiceName = 'api'" }],
  orderBy: 'Body DESC',
});

const emptyConfig: SearchedConfig = {
  source: undefined,
  where: null,
  select: null,
  whereLanguage: null,
  filters: null,
  orderBy: null,
};

type Props = Omit<
  Parameters<typeof useSavedSearchLanding>[0],
  | 'setSearchedConfig'
  | 'setIsLive'
  | 'setInterval'
  | 'onTimeRangeSelect'
  | 'setAppliedTimeInput'
  | 'setWindowPreset'
>;

function renderLanding(overrides: Partial<Props> = {}) {
  const callbacks = {
    setSearchedConfig: jest.fn(),
    setIsLive: jest.fn(),
    setInterval: jest.fn(),
    onTimeRangeSelect: jest.fn(),
    setAppliedTimeInput: jest.fn(),
    setWindowPreset: jest.fn(),
  };
  const hook = renderHook(
    (props: Props) => useSavedSearchLanding({ ...props, ...callbacks }),
    {
      initialProps: {
        savedSearch: undefined,
        savedSearchId: null,
        searchedConfig: emptyConfig,
        rawSearchedConfig: { source: null },
        defaultSourceId: 'default-source',
        directTraceId: null,
        sources: [],
        ...overrides,
      },
    },
  );
  return { ...hook, ...callbacks };
}

describe('useSavedSearchLanding', () => {
  beforeEach(() => {
    mockLanding = null;
  });

  describe('on a saved search route', () => {
    const onSavedSearch = { savedSearch, savedSearchId: 'saved-1' };

    it('fills an empty URL with the saved search', () => {
      const { setSearchedConfig, setIsLive } = renderLanding(onSavedSearch);

      expect(setSearchedConfig).toHaveBeenCalledTimes(1);
      expect(setSearchedConfig).toHaveBeenCalledWith({
        source: 'logs',
        where: 'level:error',
        select: 'Timestamp, Body',
        whereLanguage: 'lucene',
        filters: [{ type: 'sql', condition: "ServiceName = 'api'" }],
        orderBy: 'Body DESC',
      });
      expect(setIsLive).not.toHaveBeenCalled();
    });

    it('leaves a URL that already carries a search alone', () => {
      const { setSearchedConfig } = renderLanding({
        ...onSavedSearch,
        searchedConfig: { ...emptyConfig, where: 'level:warn' },
      });

      expect(setSearchedConfig).not.toHaveBeenCalled();
    });

    // A source name that does not resolve still counts as a search in the URL.
    it('treats an unresolved source param as a search in the URL', () => {
      const { setSearchedConfig } = renderLanding({
        ...onSavedSearch,
        rawSearchedConfig: { source: 'Unknown source' },
      });

      expect(setSearchedConfig).not.toHaveBeenCalled();
    });

    it('waits for the saved search to load', () => {
      const { setSearchedConfig, rerender } = renderLanding({
        savedSearchId: 'saved-1',
      });
      expect(setSearchedConfig).not.toHaveBeenCalled();

      rerender({
        ...onSavedSearch,
        searchedConfig: emptyConfig,
        rawSearchedConfig: { source: null },
        defaultSourceId: 'default-source',
        directTraceId: null,
        sources: [],
      });
      expect(setSearchedConfig).toHaveBeenCalledTimes(1);
    });

    it('ignores a saved search that is not the one in the route', () => {
      const { setSearchedConfig } = renderLanding({
        savedSearch,
        savedSearchId: 'saved-2',
      });

      expect(setSearchedConfig).not.toHaveBeenCalled();
    });

    // Never the default source: that would overwrite the saved search's own.
    it('does not fall back to the default source', () => {
      const { setSearchedConfig } = renderLanding({ savedSearchId: 'saved-1' });

      expect(setSearchedConfig).not.toHaveBeenCalled();
    });

    it('opens in live tail when the saved range is a live tail window', () => {
      mockLanding = { kind: 'live', intervalMs: 15 * 60 * 1000 };
      const { setIsLive, setInterval, onTimeRangeSelect, setAppliedTimeInput } =
        renderLanding(onSavedSearch);

      // Replace, so Back does not land on the bare URL and re-apply the range.
      expect(setIsLive).toHaveBeenCalledWith(true, { history: 'replace' });
      expect(setInterval).toHaveBeenCalledWith(15 * 60 * 1000, {
        history: 'replace',
      });
      const [start, end, label, options] = onTimeRangeSelect.mock.calls[0];
      expect(end.getTime() - start.getTime()).toBe(15 * 60 * 1000);
      expect(label).toBeNull();
      expect(options).toEqual({ history: 'replace' });
      expect(setAppliedTimeInput).toHaveBeenCalledWith('Live Tail');
    });

    it('opens on a fixed window when the saved range is longer', () => {
      const range: [Date, Date] = [new Date(1000), new Date(5000)];
      mockLanding = { kind: 'window', range };
      const { setIsLive, setWindowPreset, onTimeRangeSelect } =
        renderLanding(onSavedSearch);

      expect(setWindowPreset).toHaveBeenCalledWith({
        durationMs: 4000,
        endMs: 5000,
      });
      expect(setIsLive).toHaveBeenCalledWith(false, { history: 'replace' });
      expect(onTimeRangeSelect).toHaveBeenCalledWith(
        range[0],
        range[1],
        undefined,
        { history: 'replace' },
      );
    });
  });

  describe('on an ad-hoc search', () => {
    it('fills an empty URL with the default source', () => {
      const { setSearchedConfig } = renderLanding();

      expect(setSearchedConfig).toHaveBeenCalledWith({
        source: 'default-source',
        where: '',
        select: '',
        whereLanguage: 'sql',
        filters: [],
        orderBy: '',
      });
    });

    it('leaves a URL that already carries a search alone', () => {
      const { setSearchedConfig } = renderLanding({
        searchedConfig: { ...emptyConfig, source: 'logs' },
        rawSearchedConfig: { source: 'logs' },
      });

      expect(setSearchedConfig).not.toHaveBeenCalled();
    });

    it('waits until there is a default source', () => {
      const { setSearchedConfig } = renderLanding({ defaultSourceId: '' });

      expect(setSearchedConfig).not.toHaveBeenCalled();
    });

    // The trace side panel picks the source for a direct trace link.
    it('does not pick a source for a direct trace link', () => {
      const { setSearchedConfig } = renderLanding({ directTraceId: 'abc' });

      expect(setSearchedConfig).not.toHaveBeenCalled();
    });
  });
});
