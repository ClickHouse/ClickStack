import { deriveRowSidePanelContextForSource } from '@/components/DBRowSidePanel';
import { makeLogSource, makeTraceSource } from '@/llm/__fixtures__/sources';

describe('deriveRowSidePanelContextForSource', () => {
  const logs = makeLogSource({ id: 'logs' });
  const traces = makeTraceSource({ id: 'traces' });

  it("charts against the row's source", () => {
    const generateChartUrl = jest.fn(async () => '/chart?mock');
    const context = deriveRowSidePanelContextForSource(
      { source: traces, generateChartUrl },
      logs,
    );

    void context.generateChartUrl?.({
      aggFn: 'count',
      field: '',
      groupBy: ['x'],
    });

    expect(generateChartUrl).toHaveBeenCalledWith({
      aggFn: 'count',
      field: '',
      groupBy: ['x'],
      source: logs,
    });
  });

  it('keeps a source the caller names', () => {
    const generateChartUrl = jest.fn(async () => '/chart?mock');
    const context = deriveRowSidePanelContextForSource(
      { source: traces, generateChartUrl },
      logs,
    );

    void context.generateChartUrl?.({
      aggFn: 'avg',
      field: 'Duration',
      groupBy: [],
      source: traces,
    });

    expect(generateChartUrl).toHaveBeenCalledWith(
      expect.objectContaining({ source: traces }),
    );
  });

  it('leaves chart links off when the parent has none', () => {
    expect(
      deriveRowSidePanelContextForSource({ source: traces }, logs)
        .generateChartUrl,
    ).toBeUndefined();
  });
});
