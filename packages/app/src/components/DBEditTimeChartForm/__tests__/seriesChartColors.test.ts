import {
  ChartConfigWithOptDateRange,
  DisplayType,
} from '@hyperdx/common-utils/dist/types';

import { TimeChartSeriesColors } from '@/ChartUtils';

import { getSeriesChartColors } from '../seriesChartColors';

const baseConfig = {
  displayType: DisplayType.Line,
  source: 'source-id',
  from: { databaseName: 'db', tableName: 'logs' },
  timestampValueExpression: 'ts',
  connection: 'conn',
  where: '',
} as const;

const select = [
  { aggFn: 'count', valueExpression: '' },
  { aggFn: 'avg', valueExpression: 'duration' },
];

const colors = (
  byColumn: Record<string, string>,
  isGrouped = false,
): TimeChartSeriesColors => ({
  valueColumns: Object.keys(byColumn),
  colorByColumn: byColumn,
  isGrouped,
});

const config = (extra: object = {}) =>
  ({ ...baseConfig, select, ...extra }) as ChartConfigWithOptDateRange;

describe('getSeriesChartColors', () => {
  it('maps each series to the color of its column', () => {
    expect(
      getSeriesChartColors(config(), colors({ a: '#111', b: '#222' })),
    ).toEqual({ series: ['#111', '#222'], formulas: [] });
  });

  it('returns undefined for grouped charts', () => {
    expect(
      getSeriesChartColors(config(), colors({ a: '#111', b: '#222' }, true)),
    ).toBeUndefined();
  });

  it('returns undefined before the chart has reported colors', () => {
    expect(getSeriesChartColors(config(), undefined)).toBeUndefined();
  });

  it('returns undefined when the chart does not match the config', () => {
    expect(
      getSeriesChartColors(config(), colors({ a: '#111' })),
    ).toBeUndefined();
  });

  it('gives both ratio series the merged column color', () => {
    expect(
      getSeriesChartColors(
        config({ seriesReturnType: 'ratio' }),
        colors({ ratio: '#333' }),
      ),
    ).toEqual({ series: ['#333', '#333'], formulas: [] });
  });

  it('puts operand columns before formula columns', () => {
    expect(
      getSeriesChartColors(
        config({ formulas: [{ expression: 'A / B' }] }),
        colors({ a: '#111', b: '#222', f: '#444' }),
      ),
    ).toEqual({ series: ['#111', '#222'], formulas: ['#444'] });
  });

  it('skips operands when they are hidden', () => {
    expect(
      getSeriesChartColors(
        config({
          formulas: [{ expression: 'A / B' }],
          showOperandSeries: false,
        }),
        colors({ f: '#444' }),
      ),
    ).toEqual({ series: [undefined, undefined], formulas: ['#444'] });
  });
});
