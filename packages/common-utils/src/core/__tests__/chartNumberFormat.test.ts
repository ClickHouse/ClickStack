import {
  getTraceDurationNumberFormat,
  getValueColumnNumberFormats,
  NumberFormatSource,
} from '@/core/chartNumberFormat';
import { NumberFormat, SourceKind } from '@/types';

const TRACE_SOURCE: NumberFormatSource = {
  kind: SourceKind.Trace,
  durationExpression: 'Duration',
  durationPrecision: 9,
};

const DURATION_FORMAT: NumberFormat = { output: 'duration', factor: 1e-9 };
const PERCENT_FORMAT: NumberFormat = { output: 'percent' };
const CURRENCY_FORMAT: NumberFormat = { output: 'currency' };

describe('getTraceDurationNumberFormat', () => {
  it('returns undefined for non-trace sources', () => {
    const result = getTraceDurationNumberFormat(
      { kind: SourceKind.Log },
      {
        valueExpression: 'count()',
      },
    );
    expect(result).toBeUndefined();
  });

  it('returns undefined when source is undefined', () => {
    const result = getTraceDurationNumberFormat(undefined, {
      valueExpression: 'count()',
    });
    expect(result).toBeUndefined();
  });

  it('returns undefined when select expression does not reference duration', () => {
    const result = getTraceDurationNumberFormat(TRACE_SOURCE, {
      valueExpression: 'count()',
    });
    expect(result).toBeUndefined();
  });

  // --- exact match ---

  it('matches when valueExpression exactly equals durationExpression', () => {
    expect(
      getTraceDurationNumberFormat(TRACE_SOURCE, {
        valueExpression: 'Duration',
        aggFn: 'avg',
      }),
    ).toEqual({ output: 'duration', factor: 1e-9 });
  });

  it('matches without aggFn (raw expression passed through)', () => {
    expect(
      getTraceDurationNumberFormat(TRACE_SOURCE, {
        valueExpression: 'Duration',
      }),
    ).toEqual({ output: 'duration', factor: 1e-9 });
  });

  // --- non-matching expressions ---

  it('does not match expressions that only contain the duration name', () => {
    expect(
      getTraceDurationNumberFormat(TRACE_SOURCE, {
        valueExpression: 'avg(Duration)',
      }),
    ).toBeUndefined();
  });

  it.each(['Duration/1e6', '(Duration)/1e6', 'Duration / 1e9'])(
    'does not match division expression %s',
    valueExpression => {
      expect(
        getTraceDurationNumberFormat(TRACE_SOURCE, { valueExpression }),
      ).toBeUndefined();
    },
  );

  it.each(['Duration * 2', 'LongerDuration', 'round(Duration / 1e6, 2)'])(
    'does not match modified or similar-named expression %s',
    valueExpression => {
      expect(
        getTraceDurationNumberFormat(TRACE_SOURCE, { valueExpression }),
      ).toBeUndefined();
    },
  );

  // --- aggFn filtering ---

  it('returns undefined for count aggFn', () => {
    expect(
      getTraceDurationNumberFormat(TRACE_SOURCE, {
        valueExpression: 'Duration',
        aggFn: 'count',
      }),
    ).toBeUndefined();
  });

  it('returns undefined for count_distinct aggFn', () => {
    expect(
      getTraceDurationNumberFormat(TRACE_SOURCE, {
        valueExpression: 'Duration',
        aggFn: 'count_distinct',
      }),
    ).toBeUndefined();
  });

  it.each(['sum', 'min', 'max', 'quantile', 'avg', 'any', 'last_value'])(
    'detects duration with %s aggFn',
    aggFn => {
      expect(
        getTraceDurationNumberFormat(TRACE_SOURCE, {
          valueExpression: 'Duration',
          aggFn,
        }),
      ).toEqual({ output: 'duration', factor: 1e-9 });
    },
  );

  it('detects duration with combinator aggFn like avgIf', () => {
    expect(
      getTraceDurationNumberFormat(TRACE_SOURCE, {
        valueExpression: 'Duration',
        aggFn: 'avgIf',
      }),
    ).toEqual({ output: 'duration', factor: 1e-9 });
  });
});

describe('getValueColumnNumberFormats', () => {
  it('resolves one format per series: series, then config, then inferred duration', () => {
    expect(
      getValueColumnNumberFormats(
        {
          select: [
            { valueExpression: 'count()', numberFormat: PERCENT_FORMAT },
            { valueExpression: 'Duration', aggFn: 'avg' },
            { valueExpression: 'count()' },
          ],
        },
        TRACE_SOURCE,
      ),
    ).toEqual([PERCENT_FORMAT, DURATION_FORMAT, undefined]);
  });

  it('prefers the config format over the inferred duration format', () => {
    expect(
      getValueColumnNumberFormats(
        {
          select: [{ valueExpression: 'Duration', aggFn: 'avg' }],
          numberFormat: CURRENCY_FORMAT,
        },
        TRACE_SOURCE,
      ),
    ).toEqual([CURRENCY_FORMAT]);
  });

  it('merges a ratio into one column', () => {
    expect(
      getValueColumnNumberFormats(
        {
          select: [
            { valueExpression: 'a' },
            { valueExpression: 'b', numberFormat: PERCENT_FORMAT },
          ],
          seriesReturnType: 'ratio',
        },
        undefined,
      ),
    ).toEqual([PERCENT_FORMAT]);
  });

  it('lists operands then formulas', () => {
    expect(
      getValueColumnNumberFormats(
        {
          select: [{ valueExpression: 'a' }, { valueExpression: 'b' }],
          formulas: [{ expression: 'A / B', numberFormat: PERCENT_FORMAT }],
          numberFormat: CURRENCY_FORMAT,
        },
        undefined,
      ),
    ).toEqual([CURRENCY_FORMAT, CURRENCY_FORMAT, PERCENT_FORMAT]);
  });

  it('omits hidden operands', () => {
    expect(
      getValueColumnNumberFormats(
        {
          select: [{ valueExpression: 'a' }, { valueExpression: 'b' }],
          formulas: [{ expression: 'A / B' }],
          showOperandSeries: false,
          numberFormat: CURRENCY_FORMAT,
        },
        undefined,
      ),
    ).toEqual([CURRENCY_FORMAT]);
  });

  it('returns no columns for a string select', () => {
    expect(
      getValueColumnNumberFormats(
        { select: 'count()', numberFormat: CURRENCY_FORMAT },
        undefined,
      ),
    ).toEqual([]);
  });
});
