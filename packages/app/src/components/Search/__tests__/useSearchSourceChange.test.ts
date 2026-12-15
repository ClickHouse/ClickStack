import type { ColumnMeta } from '@hyperdx/common-utils/dist/clickhouse';
import { renderHook } from '@testing-library/react';
import { fromPartial } from '@total-typescript/shoehorn';

import { useSearchSourceChange } from '@/components/Search/useSearchSourceChange';

const mockShowNotification = jest.fn();
jest.mock('@mantine/notifications', () => ({
  notifications: {
    show: (...args: unknown[]) => mockShowNotification(...args),
  },
}));

const columns = (...names: string[]): ColumnMeta[] =>
  names.map(name => fromPartial<ColumnMeta>({ name, type: 'String' }));

const sources = [{ id: 'logs' }, { id: 'traces' }];
const savedSearch = {
  source: 'logs',
  select: 'Timestamp, Body',
  orderBy: 'Body DESC',
};

type Props = Pick<
  Parameters<typeof useSearchSourceChange>[0],
  | 'watchedSource'
  | 'watchedSourceColumns'
  | 'searchedSource'
  | 'rawSearchedConfig'
  | 'savedSearch'
  | 'savedSearchId'
  | 'groupByParam'
>;

const adHoc: Props = {
  watchedSource: 'logs',
  watchedSourceColumns: undefined,
  searchedSource: { id: 'logs' },
  rawSearchedConfig: { source: 'logs' },
  savedSearch: undefined,
  savedSearchId: null,
  groupByParam: null,
};

const onSavedSearch: Props = {
  ...adHoc,
  savedSearch,
  savedSearchId: 'saved-1',
};

function renderSourceChange(
  initialProps: Props,
  droppedFilters: unknown[] = [],
) {
  const callbacks = {
    setValue: jest.fn(),
    setSearchedConfig: jest.fn(),
    setLastSelectedSourceId: jest.fn(),
    debouncedCatchUpSubmit: jest.fn(),
    armTraceChartModeReset: jest.fn(),
    disarmTraceChartModeReset: jest.fn(),
    setGroupByParam: jest.fn(),
  };
  const retainFiltersByColumns = jest.fn(() => droppedFilters);
  const hook = renderHook(
    (props: Props) =>
      useSearchSourceChange({
        ...props,
        ...callbacks,
        inputSourceObjs: sources,
        searchFilters: { retainFiltersByColumns },
      }),
    { initialProps },
  );
  return { ...hook, ...callbacks, retainFiltersByColumns };
}

describe('useSearchSourceChange', () => {
  beforeEach(() => {
    mockShowNotification.mockReset();
  });

  it('does nothing while the source stays the same', () => {
    const rendered = renderSourceChange(adHoc);
    rendered.rerender({ ...adHoc, watchedSourceColumns: columns('Body') });

    expect(rendered.setValue).not.toHaveBeenCalled();
    expect(rendered.debouncedCatchUpSubmit).not.toHaveBeenCalled();
    expect(rendered.retainFiltersByColumns).not.toHaveBeenCalled();
  });

  describe('when the user picks another source on an ad-hoc search', () => {
    const pick = (
      droppedFilters: unknown[] = [],
      groupByParam: string | null = null,
    ) => {
      const rendered = renderSourceChange(
        { ...adHoc, groupByParam },
        droppedFilters,
      );
      rendered.rerender({ ...adHoc, groupByParam, watchedSource: 'traces' });
      return rendered;
    };

    it('resets SELECT and ORDER BY and runs the search', () => {
      const rendered = pick();

      expect(rendered.setValue.mock.calls).toEqual([
        ['select', ''],
        ['orderBy', ''],
      ]);
      expect(rendered.setLastSelectedSourceId).toHaveBeenCalledWith('traces');
      expect(rendered.armTraceChartModeReset).toHaveBeenCalledWith('traces');
      expect(rendered.debouncedCatchUpSubmit).toHaveBeenCalledTimes(1);
      expect(rendered.setSearchedConfig).not.toHaveBeenCalled();
    });

    it('waits for the new source columns before reconciling filters', () => {
      const rendered = pick();
      expect(rendered.retainFiltersByColumns).not.toHaveBeenCalled();

      rendered.rerender({
        ...adHoc,
        watchedSource: 'traces',
        watchedSourceColumns: columns('SpanName', 'Duration'),
      });
      expect(rendered.retainFiltersByColumns).toHaveBeenCalledTimes(1);
      expect(rendered.retainFiltersByColumns).toHaveBeenCalledWith(
        new Set(['SpanName', 'Duration']),
      );
      expect(mockShowNotification).not.toHaveBeenCalled();
    });

    it('reconciles once per source change', () => {
      const rendered = pick();
      const loaded = {
        ...adHoc,
        watchedSource: 'traces',
        watchedSourceColumns: columns('SpanName'),
      };
      rendered.rerender(loaded);
      rendered.rerender({
        ...loaded,
        watchedSourceColumns: columns('SpanName'),
      });

      expect(rendered.retainFiltersByColumns).toHaveBeenCalledTimes(1);
    });

    it('tells the user which filters were dropped', () => {
      const rendered = pick([{}, {}]);
      rendered.rerender({
        ...adHoc,
        watchedSource: 'traces',
        watchedSourceColumns: columns('SpanName'),
      });

      expect(mockShowNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "2 filters didn't apply to this source and were removed.",
        }),
      );
    });

    it('keeps the group-by fields the new source has and drops the rest', () => {
      const rendered = pick([], 'ServiceName, SeverityText');
      rendered.rerender({
        ...adHoc,
        groupByParam: 'ServiceName, SeverityText',
        watchedSource: 'traces',
        watchedSourceColumns: columns('ServiceName', 'SpanName'),
      });

      expect(rendered.setGroupByParam).toHaveBeenCalledWith('ServiceName');
      expect(mockShowNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          message:
            "Group by SeverityText didn't apply to this source and was removed.",
        }),
      );
    });

    it('leaves a group by the new source fully supports', () => {
      const rendered = pick([], 'ServiceName');
      rendered.rerender({
        ...adHoc,
        groupByParam: 'ServiceName',
        watchedSource: 'traces',
        watchedSourceColumns: columns('ServiceName'),
      });

      expect(rendered.setGroupByParam).not.toHaveBeenCalled();
      expect(mockShowNotification).not.toHaveBeenCalled();
    });
  });

  // A source name resolving to its ID, or history navigation: the URL's other
  // params were chosen deliberately.
  describe('when the form catches up to the searched source on an ad-hoc search', () => {
    const catchUp = (rawSource: string) => {
      const rendered = renderSourceChange({
        ...adHoc,
        watchedSource: undefined,
        rawSearchedConfig: { source: rawSource },
      });
      rendered.rerender({
        ...adHoc,
        watchedSource: 'logs',
        rawSearchedConfig: { source: rawSource },
        watchedSourceColumns: columns('Body'),
      });
      return rendered;
    };

    it('rewrites nothing and runs no search', () => {
      const rendered = catchUp('logs');

      expect(rendered.setValue).not.toHaveBeenCalled();
      expect(rendered.setSearchedConfig).not.toHaveBeenCalled();
      expect(rendered.debouncedCatchUpSubmit).not.toHaveBeenCalled();
      expect(rendered.retainFiltersByColumns).not.toHaveBeenCalled();
      expect(rendered.disarmTraceChartModeReset).toHaveBeenCalledTimes(1);
    });

    it('replaces a source name in the URL with its ID, and nothing else', () => {
      const rendered = catchUp('Logs');

      expect(rendered.setSearchedConfig).toHaveBeenCalledWith({
        source: 'logs',
      });
      expect(rendered.setValue).not.toHaveBeenCalled();
    });
  });

  describe('on a saved search', () => {
    // The saved-search effect writes the source; resetting here would discard
    // a select or sort the link carried.
    it('keeps the fields but runs the search when the form catches up to its source', () => {
      const rendered = renderSourceChange({
        ...onSavedSearch,
        watchedSource: undefined,
      });
      rendered.rerender({
        ...onSavedSearch,
        watchedSourceColumns: columns('Body'),
      });

      expect(rendered.setValue).not.toHaveBeenCalled();
      expect(rendered.armTraceChartModeReset).not.toHaveBeenCalled();
      expect(rendered.setLastSelectedSourceId).toHaveBeenCalledWith('logs');
      expect(rendered.debouncedCatchUpSubmit).toHaveBeenCalledTimes(1);
      expect(rendered.retainFiltersByColumns).not.toHaveBeenCalled();
    });

    it('resets the fields when the user picks a different source', () => {
      const rendered = renderSourceChange(onSavedSearch);
      rendered.rerender({
        ...onSavedSearch,
        watchedSource: 'traces',
        watchedSourceColumns: columns('SpanName'),
      });

      expect(rendered.setValue.mock.calls).toEqual([
        ['select', ''],
        ['orderBy', ''],
      ]);
      expect(rendered.retainFiltersByColumns).toHaveBeenCalledTimes(1);
    });

    it('restores the saved SELECT and ORDER BY when the user picks its source again', () => {
      const rendered = renderSourceChange({
        ...onSavedSearch,
        watchedSource: 'traces',
        searchedSource: { id: 'traces' },
      });
      rendered.rerender({
        ...onSavedSearch,
        searchedSource: { id: 'traces' },
        watchedSourceColumns: columns('Body'),
      });

      expect(rendered.setValue.mock.calls).toEqual([
        ['select', 'Timestamp, Body'],
        ['orderBy', 'Body DESC'],
      ]);
      // Filters come from the saved search here, so they are not reconciled.
      expect(rendered.retainFiltersByColumns).not.toHaveBeenCalled();
      expect(rendered.debouncedCatchUpSubmit).toHaveBeenCalledTimes(1);
    });
  });

  it('ignores a source that is not in the source list', () => {
    const rendered = renderSourceChange(adHoc);
    rendered.rerender({ ...adHoc, watchedSource: 'deleted-source' });

    expect(rendered.setValue).not.toHaveBeenCalled();
    expect(rendered.setLastSelectedSourceId).not.toHaveBeenCalled();
    expect(rendered.debouncedCatchUpSubmit).not.toHaveBeenCalled();
  });
});
