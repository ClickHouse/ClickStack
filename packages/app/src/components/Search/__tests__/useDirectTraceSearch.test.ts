import { SourceKind, type TSource } from '@hyperdx/common-utils/dist/types';
import { renderHook } from '@testing-library/react';
import { fromPartial } from '@total-typescript/shoehorn';

import { useDirectTraceSearch } from '@/components/Search/useDirectTraceSearch';

jest.mock('@/components/SearchInput/SearchWhereInput', () => ({
  getStoredLanguage: () => null,
}));

type TraceSource = Extract<TSource, { kind: SourceKind.Trace }>;

const traces = fromPartial<TraceSource>({
  id: 'traces',
  kind: SourceKind.Trace,
  traceIdExpression: 'TraceId',
});
const otherTraces = fromPartial<TraceSource>({
  id: 'other-traces',
  kind: SourceKind.Trace,
  traceIdExpression: 'trace_id',
});
const logs = fromPartial<TSource>({ id: 'logs', kind: SourceKind.Log });

type Props = {
  directTraceId: string | null;
  directTraceSource: TraceSource | undefined;
  isReady: boolean;
};

function renderDirectTrace(overrides: Partial<Props> = {}) {
  const callbacks = {
    setDirectTraceId: jest.fn(),
    onTimeRangeSelect: jest.fn(),
    setIsLive: jest.fn(),
    setSearchedConfig: jest.fn(),
  };
  const hook = renderHook(
    (props: Props) =>
      useDirectTraceSearch({
        ...props,
        ...callbacks,
        sources: [logs, traces, otherTraces],
        searchedTimeRange: [new Date(1000), new Date(3000)],
      }),
    {
      initialProps: {
        directTraceId: 'abc',
        directTraceSource: traces,
        isReady: true,
        ...overrides,
      },
    },
  );
  return { ...hook, ...callbacks };
}

describe('useDirectTraceSearch', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/search?traceId=abc');
  });

  it('does nothing without a trace ID', () => {
    const { setIsLive, onTimeRangeSelect, setSearchedConfig } =
      renderDirectTrace({ directTraceId: null, directTraceSource: undefined });

    expect(setIsLive).not.toHaveBeenCalled();
    expect(onTimeRangeSelect).not.toHaveBeenCalled();
    expect(setSearchedConfig).not.toHaveBeenCalled();
  });

  it('applies a default time range once when the URL has none', () => {
    const { onTimeRangeSelect, setIsLive, rerender } = renderDirectTrace();

    expect(setIsLive).toHaveBeenCalledWith(false);
    expect(onTimeRangeSelect).toHaveBeenCalledTimes(1);
    expect(onTimeRangeSelect.mock.calls[0][2]).toBeNull();

    rerender({
      directTraceId: 'abc',
      directTraceSource: traces,
      isReady: true,
    });
    expect(onTimeRangeSelect).toHaveBeenCalledTimes(1);
  });

  it('keeps a time range the URL already has', () => {
    window.history.pushState({}, '', '/search?traceId=abc&from=1&to=2');
    const { onTimeRangeSelect } = renderDirectTrace();

    expect(onTimeRangeSelect).not.toHaveBeenCalled();
  });

  it('waits for the page before applying the time range', () => {
    const { onTimeRangeSelect, rerender } = renderDirectTrace({
      isReady: false,
    });
    expect(onTimeRangeSelect).not.toHaveBeenCalled();

    rerender({
      directTraceId: 'abc',
      directTraceSource: traces,
      isReady: true,
    });
    expect(onTimeRangeSelect).toHaveBeenCalledTimes(1);
  });

  it('searches the trace source for the trace, once per source and trace', () => {
    const { setSearchedConfig, rerender } = renderDirectTrace();

    expect(setSearchedConfig).toHaveBeenCalledTimes(1);
    expect(setSearchedConfig).toHaveBeenCalledWith({
      source: 'traces',
      where: "TraceId = 'abc'",
      whereLanguage: 'sql',
      filters: [],
    });

    rerender({
      directTraceId: 'abc',
      directTraceSource: traces,
      isReady: true,
    });
    expect(setSearchedConfig).toHaveBeenCalledTimes(1);

    rerender({
      directTraceId: 'def',
      directTraceSource: traces,
      isReady: true,
    });
    expect(setSearchedConfig).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: "TraceId = 'def'" }),
    );
  });

  it('does not write a search until the trace source is known', () => {
    const { setSearchedConfig } = renderDirectTrace({
      directTraceSource: undefined,
    });

    expect(setSearchedConfig).not.toHaveBeenCalled();
  });

  it('focuses the side panel on the middle of the searched range', () => {
    const { result } = renderDirectTrace();

    expect(result.current.directTraceFocusDate).toEqual(new Date(2000));
  });

  it('searches another trace source picked in the side panel', () => {
    const { result, setSearchedConfig, setIsLive } = renderDirectTrace();
    setSearchedConfig.mockClear();

    result.current.onDirectTraceSourceChange('other-traces');

    expect(setIsLive).toHaveBeenLastCalledWith(false);
    expect(setSearchedConfig).toHaveBeenCalledWith({
      source: 'other-traces',
      where: "trace_id = 'abc'",
      whereLanguage: 'sql',
      filters: [],
    });
  });

  it('ignores a picked source that is not a trace source', () => {
    const { result, setSearchedConfig } = renderDirectTrace();
    setSearchedConfig.mockClear();

    result.current.onDirectTraceSourceChange('logs');

    expect(setSearchedConfig).not.toHaveBeenCalled();
  });

  it('clears the search when the side panel source is cleared', () => {
    const { result, setSearchedConfig } = renderDirectTrace();
    setSearchedConfig.mockClear();

    result.current.onDirectTraceSourceChange(null);

    expect(setSearchedConfig).toHaveBeenCalledWith({
      source: null,
      where: '',
      whereLanguage: 'lucene',
      filters: [],
    });
  });

  it('closes the side panel by clearing the trace ID', () => {
    const { result, setDirectTraceId } = renderDirectTrace();

    result.current.closeDirectTraceSidePanel();

    expect(setDirectTraceId).toHaveBeenCalledWith(null);
  });
});
