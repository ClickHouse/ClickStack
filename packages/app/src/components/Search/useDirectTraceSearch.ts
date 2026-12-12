import { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  Filter,
  isTraceSource,
  SourceKind,
  TSource,
} from '@hyperdx/common-utils/dist/types';

import { getStoredLanguage } from '@/components/SearchInput/SearchWhereInput';
import {
  buildDirectTraceWhereClause,
  getDefaultDirectTraceDateRange,
} from '@/utils/directTrace';

import { SearchTimeInput } from './useSearchTimeInput';

type TraceSource = Extract<TSource, { kind: SourceKind.Trace }>;

/**
 * Opening the search page on one trace (`?traceId=`): applies a default time
 * range and the trace's where clause, and gives the trace side panel its
 * handlers.
 */
export function useDirectTraceSearch({
  directTraceId,
  setDirectTraceId,
  directTraceSource,
  sources,
  isReady,
  searchedTimeRange,
  onTimeRangeSelect,
  setIsLive,
  setSearchedConfig,
}: {
  directTraceId: string | null;
  setDirectTraceId: (traceId: string | null) => unknown;
  /** The searched source, when a trace is open and that source is a trace source. */
  directTraceSource: TraceSource | undefined;
  sources: TSource[] | undefined;
  setIsLive: (isLive: boolean) => unknown;
  setSearchedConfig: (config: {
    source: string | null;
    where: string;
    whereLanguage: 'sql' | 'lucene';
    filters: Filter[];
  }) => unknown;
} & Pick<
  SearchTimeInput,
  'isReady' | 'searchedTimeRange' | 'onTimeRangeSelect'
>) {
  const directTraceRangeAppliedRef = useRef<string | null>(null);
  const directTraceFilterAppliedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isReady || !directTraceId) {
      directTraceRangeAppliedRef.current = null;
      return;
    }

    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.has('from') && searchParams.has('to')) {
      return;
    }

    if (directTraceRangeAppliedRef.current === directTraceId) {
      return;
    }

    directTraceRangeAppliedRef.current = directTraceId;
    setIsLive(false);
    const [start, end] = getDefaultDirectTraceDateRange();
    onTimeRangeSelect(start, end, null);
  }, [directTraceId, isReady, onTimeRangeSelect, setIsLive]);

  useEffect(() => {
    if (!directTraceId || !directTraceSource) {
      directTraceFilterAppliedRef.current = null;
      return;
    }

    const nextKey = `${directTraceSource.id}:${directTraceId}`;
    if (directTraceFilterAppliedRef.current === nextKey) {
      return;
    }

    directTraceFilterAppliedRef.current = nextKey;
    setIsLive(false);
    setSearchedConfig({
      source: directTraceSource.id,
      where: buildDirectTraceWhereClause(
        directTraceSource.traceIdExpression,
        directTraceId,
      ),
      whereLanguage: 'sql',
      filters: [],
    });
  }, [directTraceId, directTraceSource, setIsLive, setSearchedConfig]);

  const directTraceFocusDate = useMemo(
    () =>
      new Date(
        (searchedTimeRange[0].getTime() + searchedTimeRange[1].getTime()) / 2,
      ),
    [searchedTimeRange],
  );

  const onDirectTraceSourceChange = useCallback(
    (sourceId: string | null) => {
      setIsLive(false);
      if (sourceId == null) {
        directTraceFilterAppliedRef.current = null;
        setSearchedConfig({
          source: null,
          where: '',
          whereLanguage: getStoredLanguage() ?? 'lucene',
          filters: [],
        });
        return;
      }

      const nextSource = sources?.find(
        (source): source is TraceSource =>
          source.id === sourceId && isTraceSource(source),
      );
      if (!nextSource || !directTraceId) {
        return;
      }

      setSearchedConfig({
        source: nextSource.id,
        where: buildDirectTraceWhereClause(
          nextSource.traceIdExpression,
          directTraceId,
        ),
        whereLanguage: 'sql',
        filters: [],
      });
    },
    [directTraceId, setIsLive, setSearchedConfig, sources],
  );

  const closeDirectTraceSidePanel = useCallback(() => {
    setDirectTraceId(null);
  }, [setDirectTraceId]);

  return {
    directTraceFocusDate,
    onDirectTraceSourceChange,
    closeDirectTraceSidePanel,
  };
}
