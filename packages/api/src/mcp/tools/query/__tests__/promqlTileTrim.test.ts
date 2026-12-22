import { DisplayType } from '@hyperdx/common-utils/dist/types';

import { toPromqlTileResult } from '@/mcp/tools/query/promqlTile';
import {
  promqlTrimmedNote,
  trimPromqlTileResult,
} from '@/mcp/tools/query/promqlTileTrim';
import { trimToolResponse } from '@/utils/trimToolResponse';

const t0 = new Date('2026-11-02T10:00:00Z').getTime() / 1000;
const fmt = (n: number) => n.toLocaleString('en-US');

const series = (count: number, steps: number) =>
  Array.from({ length: count }, (_, i) => ({
    metric: {
      job: 'checkout',
      instance: `checkout-${i}.prod.example.internal:9090`,
      pod: `checkout-7f9c6d8b5-${String(i).padStart(5, '0')}`,
      path: `/api/v1/orders/${i}`,
    },
    values: Array.from({ length: steps }, (_, s): [number, number] => [
      t0 + s * 60,
      s,
    ]),
  }));

const tile = (displayType: DisplayType, count: number, steps: number) =>
  toPromqlTileResult({ displayType, promqlExpression: 'http_requests_total' }, [
    {
      expression: 'http_requests_total',
      isBucketed: true,
      result: series(count, steps),
    },
  ]);

describe('trimPromqlTileResult', () => {
  it.each([
    ['line', DisplayType.Line, 10],
    ['bar', DisplayType.Bar, 1],
  ])(
    'keeps only the labels of the series in the kept rows (%s tile)',
    (_, displayType, steps) => {
      const result = tile(displayType, 2000, steps);
      const { data, isTrimmed, notes } = trimPromqlTileResult(result);

      const kept = data.result.data;
      const names = new Set(kept.map(row => String(row.series_name)));
      expect(isTrimmed).toBe(true);
      expect(kept).toEqual(result.data.slice(0, kept.length));
      expect(data.result.seriesLabels).toEqual(
        Object.fromEntries(
          Object.entries(result.seriesLabels ?? {}).filter(([name]) =>
            names.has(name),
          ),
        ),
      );
      const size = JSON.stringify(data).length;
      expect(size).toBeLessThanOrEqual(50000);
      expect(size).toBeGreaterThan(49000);
      expect(notes[0]).toBe(
        `Response trimmed from ${fmt(JSON.stringify({ result }).length)} to ${fmt(size)} chars (limit 50,000).`,
      );
      expect(notes).toContain(
        `result.seriesLabels: kept for the ${fmt(names.size)} series in result.data (${fmt(2000 - names.size)} removed)`,
      );
    },
  );

  it('notes a series cut partway, with the time of its last point kept', () => {
    const result = tile(DisplayType.Line, 2, 100);
    const { data, notes } = trimPromqlTileResult(result, 5000);

    const kept = data.result.data;
    expect(kept.length).toBeLessThan(100);
    expect(notes).toEqual([
      expect.stringMatching(/^Response trimmed from /),
      `result.data: cut from 200 to ${kept.length} items`,
      `result.data: the last series is cut after ${kept.at(-1)?.__hdx_time_bucket}; its later points were trimmed, not missing from the data`,
      'result.seriesLabels: kept for the 1 series in result.data (1 removed)',
    ]);
  });

  it('adds no partial-series note when the cut falls between series', () => {
    const { notes } = trimPromqlTileResult(tile(DisplayType.Bar, 2000, 1));

    expect(notes.join('\n')).not.toContain('the last series is cut');
  });

  it('shortens a first row too large to fit with its labels', () => {
    const result = toPromqlTileResult(
      { displayType: DisplayType.Line, promqlExpression: 'up' },
      [
        {
          expression: 'up',
          isBucketed: true,
          result: ['a', 'b'].map(job => ({
            metric: { job, description: 'x'.repeat(5000) },
            values: [[t0, 1]],
          })),
        },
      ],
    );
    const { data, notes } = trimPromqlTileResult(result, 2000);

    expect(data.result.data).toEqual([result.data[0]]);
    expect(Object.keys(data.result.seriesLabels ?? {})).toEqual([
      result.data[0].series_name,
      '__hdx_trimmed',
    ]);
    expect(JSON.stringify(data).length).toBeLessThanOrEqual(2000);
    expect(notes).toEqual(
      expect.arrayContaining([
        'result.data: cut from 2 to 1 items',
        'result.seriesLabels: kept for the 1 series in result.data (1 removed)',
      ]),
    );
  });

  it('returns a result that fits unchanged', () => {
    const result = tile(DisplayType.Line, 2, 3);

    expect(trimPromqlTileResult(result)).toEqual({
      data: { result },
      isTrimmed: false,
      notes: [],
    });
  });

  it('trims a result without seriesLabels like any other', () => {
    const result = {
      data: Array.from({ length: 500 }, (_, i) => ({
        le: String(i),
        value: i,
      })),
      meta: [],
      rows: 500,
    };

    expect(trimPromqlTileResult(result, 2000)).toEqual(
      trimToolResponse({ result }, 2000),
    );
  });
});

describe('promqlTrimmedNote', () => {
  it('suggests aggregating series', () => {
    expect(promqlTrimmedNote({})).toContain('sum by (job) (<expr>)');
  });

  it('suggests a coarser granularity for a histogram heatmap, which needs sum by (le)', () => {
    const note = promqlTrimmedNote({ heatmap: { mode: 'histogram' } });

    expect(note).toContain('coarser granularity');
    expect(note).not.toContain('sum by');
  });
});
