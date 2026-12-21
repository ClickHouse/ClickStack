import {
  fitMantissa,
  formatDurationMs,
  formatNumber,
} from '@/core/numberFormat';
import { NumberFormat, NumericUnit } from '@/types';

describe('formatNumber', () => {
  it('handles undefined/null values', () => {
    expect(formatNumber(undefined)).toBe('N/A');
    expect(formatNumber(null as unknown as undefined)).toBe('N/A');
  });

  it('returns string representation when no format options provided', () => {
    expect(formatNumber(1234)).toBe('1234');
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(-1234)).toBe('-1234');
  });

  describe('number format', () => {
    it('formats with mantissa', () => {
      const format: NumberFormat = {
        output: 'number',
        mantissa: 2,
      };
      expect(formatNumber(1234.5678, format)).toBe('1234.57');
    });

    it('formats with thousand separator', () => {
      const format: NumberFormat = {
        output: 'number',
        thousandSeparated: true,
      };
      expect(formatNumber(1234567, format)).toBe('1,234,567');
    });

    it('does not apply factor multiplication', () => {
      const format: NumberFormat = {
        output: 'number',
        factor: 0.001, // Convert to milliseconds
      };
      expect(formatNumber(1000, format)).toBe('1000');
    });
  });

  describe('currency format', () => {
    it('formats with default currency symbol', () => {
      const format: NumberFormat = {
        output: 'currency',
        thousandSeparated: true,
      };
      expect(formatNumber(1234.56, format)).toBe('$1,235');
    });

    it('formats with custom currency symbol', () => {
      const format: NumberFormat = {
        output: 'currency',
        currencySymbol: '€',
      };
      expect(formatNumber(1234.56, format)).toBe('€1235');
    });
  });

  describe('percentage format', () => {
    it('formats as percentage', () => {
      const format: NumberFormat = {
        output: 'percent',
      };
      expect(formatNumber(0.1234, format)).toBe('12%');
    });

    it('formats percentage with mantissa', () => {
      const format: NumberFormat = {
        output: 'percent',
        mantissa: 2,
      };
      expect(formatNumber(0.1234, format)).toBe('12.34%');
    });
  });

  describe('byte format', () => {
    it('formats bytes with binary base', () => {
      const format: NumberFormat = {
        output: 'byte',
        decimalBytes: false,
      };
      expect(formatNumber(1024, format)).toBe('1 KB');
    });

    it('formats bytes with decimal base', () => {
      const format: NumberFormat = {
        output: 'byte',
        decimalBytes: true,
      };
      expect(formatNumber(1000, format)).toBe('1 KB');
    });
  });

  describe('time format', () => {
    it('formats seconds input', () => {
      const format: NumberFormat = {
        output: 'time',
        factor: 1, // seconds
      };
      expect(formatNumber(3661, format)).toBe('1:01:01');
    });

    it('formats milliseconds input', () => {
      const format: NumberFormat = {
        output: 'time',
        factor: 0.001, // milliseconds
      };
      expect(formatNumber(61000, format)).toBe('0:01:01');
    });

    it('formats microseconds input', () => {
      const format: NumberFormat = {
        output: 'time',
        factor: 0.000001, // microseconds
      };
      expect(formatNumber(1000000, format)).toBe('0:00:01');
    });

    it('formats nanoseconds input', () => {
      const format: NumberFormat = {
        output: 'time',
        factor: 0.000000001, // nanoseconds
      };
      expect(formatNumber(1000000001, format)).toBe('0:00:01');
    });
  });

  describe('duration format', () => {
    it('formats seconds input as adaptive duration', () => {
      const format: NumberFormat = {
        output: 'duration',
        factor: 1,
      };
      expect(formatNumber(30.41, format)).toBe('30.41s');
      expect(formatNumber(0.045, format)).toBe('45ms');
      expect(formatNumber(3661, format)).toBe('1.02h');
    });

    it('formats milliseconds input as adaptive duration', () => {
      const format: NumberFormat = {
        output: 'duration',
        factor: 0.001,
      };
      expect(formatNumber(30410, format)).toBe('30.41s');
      expect(formatNumber(45, format)).toBe('45ms');
    });

    it('formats nanoseconds input as adaptive duration', () => {
      const format: NumberFormat = {
        output: 'duration',
        factor: 0.000000001,
      };
      expect(formatNumber(30410000000, format)).toBe('30.41s');
      expect(formatNumber(45000000, format)).toBe('45ms');
      expect(formatNumber(500, format)).toBe('0.5µs');
    });

    it('handles zero value', () => {
      const format: NumberFormat = {
        output: 'duration',
        factor: 1,
      };
      expect(formatNumber(0, format)).toBe('0ms');
    });

    it('defaults factor to 1 (seconds) when not specified', () => {
      const format: NumberFormat = {
        output: 'duration',
      };
      expect(formatNumber(1.5, format)).toBe('1.5s');
    });

    it('formats sub-millisecond values as microseconds', () => {
      const format: NumberFormat = {
        output: 'duration',
        factor: 1,
      };
      expect(formatNumber(0.0003, format)).toBe('300µs');
    });

    it('formats large values as hours', () => {
      const format: NumberFormat = {
        output: 'duration',
        factor: 1,
      };
      expect(formatNumber(7200, format)).toBe('2h');
    });
  });

  describe('unit handling', () => {
    it('appends unit to formatted number', () => {
      const format: NumberFormat = {
        output: 'number',
        unit: 'ms',
      };
      expect(formatNumber(1234, format)).toBe('1234 ms');
    });
  });

  describe('average format', () => {
    it('formats large numbers with abbreviations when average is true', () => {
      const format: NumberFormat = {
        output: 'number',
        average: true,
      };
      expect(formatNumber(1234567, format)).toBe('1m');
    });

    it('only abbreviates from 1000, not from 500', () => {
      const format: NumberFormat = {
        output: 'number',
        average: true,
        mantissa: 1,
      };
      expect(formatNumber(750, format)).toBe('750.0');
      expect(formatNumber(1500, format)).toBe('1.5k');
      expect(formatNumber(600000, format)).toBe('600.0k');
    });

    it('moves to the next unit when rounding reaches 1000 of the current one', () => {
      const format: NumberFormat = { output: 'number', average: true };
      expect(formatNumber(999700, format)).toBe('1m');
      expect(formatNumber(-999700, format)).toBe('-1m');
      expect(formatNumber(999.6e6, format)).toBe('1b');
      expect(formatNumber(999.6, format)).toBe('1k');
      expect(formatNumber(999960, { ...format, mantissa: 1 })).toBe('1.0m');
      expect(formatNumber(999940, { ...format, mantissa: 1 })).toBe('999.9k');
      expect(formatNumber(9.9999, { output: 'percent', average: true })).toBe(
        '1k%',
      );
    });

    it('still formats byte output when average is set', () => {
      expect(
        formatNumber(268435456, { output: 'byte', average: true, mantissa: 1 }),
      ).toBe('256.0 MB');
    });
  });

  describe('numericUnit with data output (byte)', () => {
    it('formats with fixed unit suffix', () => {
      expect(
        formatNumber(500, {
          output: 'byte',
          numericUnit: NumericUnit.Kibibytes,
        }),
      ).toBe('500 KiB');
      expect(
        formatNumber(500, {
          output: 'byte',
          numericUnit: NumericUnit.Megabytes,
          mantissa: 1,
        }),
      ).toBe('500.0 MB');
    });

    it('auto-scales IEC bytes', () => {
      expect(
        formatNumber(0, {
          output: 'byte',
          numericUnit: NumericUnit.BytesIEC,
        }),
      ).toBe('0 B');
      expect(
        formatNumber(1024, {
          output: 'byte',
          numericUnit: NumericUnit.BytesIEC,
        }),
      ).toBe('1 KiB');
      expect(
        formatNumber(1048576, {
          output: 'byte',
          numericUnit: NumericUnit.BytesIEC,
          mantissa: 2,
        }),
      ).toBe('1.00 MiB');
    });

    it('auto-scales SI bytes', () => {
      expect(
        formatNumber(1000, {
          output: 'byte',
          numericUnit: NumericUnit.BytesSI,
        }),
      ).toBe('1 KB');
      expect(
        formatNumber(1000000, {
          output: 'byte',
          numericUnit: NumericUnit.BytesSI,
        }),
      ).toBe('1 MB');
    });

    it('auto-scales IEC bits', () => {
      expect(
        formatNumber(1024, {
          output: 'byte',
          numericUnit: NumericUnit.BitsIEC,
        }),
      ).toBe('1 Kibit');
    });

    it('auto-scales SI bits', () => {
      expect(
        formatNumber(1000, {
          output: 'byte',
          numericUnit: NumericUnit.BitsSI,
        }),
      ).toBe('1 Kbit');
    });

    it('handles negative values in auto-scale', () => {
      expect(
        formatNumber(-1024, {
          output: 'byte',
          numericUnit: NumericUnit.BytesIEC,
        }),
      ).toBe('-1 KiB');
      expect(
        formatNumber(-1500000, {
          output: 'byte',
          numericUnit: NumericUnit.BytesSI,
          mantissa: 2,
        }),
      ).toBe('-1.50 MB');
    });

    it('falls back to numbro for byte output without numericUnit', () => {
      // Without numericUnit, the legacy numbro byte formatting is used
      expect(formatNumber(1024, { output: 'byte', decimalBytes: false })).toBe(
        '1 KB',
      );
    });
  });

  describe('numericUnit with data_rate output', () => {
    it('formats fixed data rate units', () => {
      expect(
        formatNumber(42, {
          output: 'data_rate',
          numericUnit: NumericUnit.PacketsSec,
        }),
      ).toBe('42 pkt/s');
      expect(
        formatNumber(100, {
          output: 'data_rate',
          numericUnit: NumericUnit.KilobytesSec,
          mantissa: 1,
        }),
      ).toBe('100.0 KB/s');
    });

    it('auto-scales data rate (IEC bytes/s)', () => {
      expect(
        formatNumber(1024, {
          output: 'data_rate',
          numericUnit: NumericUnit.BytesSecIEC,
        }),
      ).toBe('1 KiB/s');
    });

    it('auto-scales data rate (SI bits/s)', () => {
      expect(
        formatNumber(1000, {
          output: 'data_rate',
          numericUnit: NumericUnit.BitsSecSI,
        }),
      ).toBe('1 Kbit/s');
    });

    it('falls back to plain toFixed for data_rate without numericUnit', () => {
      expect(formatNumber(1234.567, { output: 'data_rate', mantissa: 2 })).toBe(
        '1234.57',
      );
    });

    it('handles string-type numeric values', () => {
      expect(
        formatNumber('500', {
          output: 'byte',
          numericUnit: NumericUnit.Kibibytes,
        }),
      ).toBe('500 KiB');

      expect(
        formatNumber('1024', {
          output: 'data_rate',
          numericUnit: NumericUnit.BytesSecIEC,
        }),
      ).toBe('1 KiB/s');
    });
  });

  describe('numericUnit with throughput output', () => {
    it('formats fixed throughput units', () => {
      expect(
        formatNumber(100, {
          output: 'throughput',
          numericUnit: NumericUnit.Rps,
        }),
      ).toBe('100 rps');
      expect(
        formatNumber(50, {
          output: 'throughput',
          numericUnit: NumericUnit.Iops,
        }),
      ).toBe('50 iops');
      expect(
        formatNumber(200, {
          output: 'throughput',
          numericUnit: NumericUnit.Opm,
          mantissa: 1,
        }),
      ).toBe('200.0 opm');
    });

    it('falls back to plain toFixed for throughput without numericUnit', () => {
      expect(formatNumber(9999, { output: 'throughput' })).toBe('9999');
    });
  });

  describe('numericUnit ignored for non-data outputs', () => {
    it('ignores numericUnit for number output', () => {
      // numericUnit is only checked for byte/data_rate/throughput
      expect(
        formatNumber(1024, {
          output: 'number',
          numericUnit: NumericUnit.BytesIEC,
        }),
      ).toBe('1024');
    });

    it('ignores numericUnit for percent output', () => {
      expect(
        formatNumber(0.5, {
          output: 'percent',
          numericUnit: NumericUnit.BytesIEC,
        }),
      ).toBe('50%');
    });
  });

  describe('NaN handling', () => {
    it('returns "N/A" for NaN without options', () => {
      expect(formatNumber(NaN)).toBe('N/A');
      expect(formatNumber(NaN, { output: 'number', mantissa: 2 })).toBe('N/A');
    });

    it('returns a string unchanged if a number cannot be parsed from it', () => {
      expect(formatNumber('not a number')).toBe('not a number');

      expect(
        formatNumber('not a number', { output: 'number', mantissa: 2 }),
      ).toBe('not a number');
    });
  });
});

describe('fitMantissa', () => {
  // Asserted through formatNumber so a change to its scaling breaks these.
  const formatBoth = (format: NumberFormat, value: number, bound: number) => {
    const fitted = fitMantissa(format, [bound]);
    return `${formatNumber(value, fitted)} / ${formatNumber(bound, fitted)}`;
  };

  it.each<[string, NumberFormat, number, number, string]>([
    ['plain numbers', { output: 'number' }, 1234.5678, 0.25, '1234.57 / 0.25'],
    [
      'currency',
      { output: 'currency', mantissa: 2 },
      1234.5,
      0.125,
      '$1234.500 / $0.125',
    ],
    [
      'percent, by the scaled value',
      { output: 'percent', mantissa: 0 },
      0.5,
      0.125,
      '50.0% / 12.5%',
    ],
    [
      'a fixed byte unit',
      { output: 'byte', numericUnit: NumericUnit.Megabytes },
      6,
      0.25,
      '6.00 MB / 0.25 MB',
    ],
    [
      'a data rate without a unit',
      { output: 'data_rate' },
      2,
      0.25,
      '2.00 / 0.25',
    ],
    [
      'a fixed unit with a stale large-number flag',
      {
        output: 'data_rate',
        numericUnit: NumericUnit.MegabytesSec,
        average: true,
      },
      2,
      0.25,
      '2.00 MB/s / 0.25 MB/s',
    ],
  ])('raises the mantissa of %s', (_name, format, value, bound, expected) => {
    expect(formatBoth(format, value, bound)).toBe(expected);
  });

  it.each<[string, NumberFormat, number, number, string]>([
    [
      'an auto-scaled byte unit',
      { output: 'byte', numericUnit: NumericUnit.BytesIEC, mantissa: 1 },
      3072,
      1536.25,
      '3.0 KiB / 1.5 KiB',
    ],
    [
      'bytes without a unit',
      { output: 'byte', mantissa: 1 },
      3072,
      1536.25,
      '3.0 KB / 1.5 KB',
    ],
    [
      'an auto-scaled throughput unit',
      {
        output: 'throughput',
        numericUnit: NumericUnit.BytesSecSI,
        mantissa: 1,
      },
      2000,
      1000.125,
      '2.0 KB/s / 1.0 KB/s',
    ],
    [
      'the large-number format',
      { output: 'number', average: true, mantissa: 1 },
      2500,
      1500.25,
      '2.5k / 1.5k',
    ],
    [
      'a duration',
      { output: 'duration', factor: 1e-9 },
      6e9,
      1.5e9,
      '6s / 1.5s',
    ],
  ])('keeps the mantissa of %s', (_name, format, value, bound, expected) => {
    expect(formatBoth(format, value, bound)).toBe(expected);
  });

  it('fits the bound with the most decimals', () => {
    expect(fitMantissa({ output: 'number' }, [0.5, 0.125, 3]).mantissa).toBe(3);
  });

  it('never lowers the mantissa', () => {
    expect(fitMantissa({ output: 'number', mantissa: 4 }, [0.5]).mantissa).toBe(
      4,
    );
  });

  it.each<[string, NumberFormat, number[], number]>([
    [
      'a negative mantissa',
      {
        output: 'data_rate',
        numericUnit: NumericUnit.MegabytesSec,
        mantissa: -1,
      },
      [1],
      0,
    ],
    [
      'a mantissa over 100',
      {
        output: 'data_rate',
        numericUnit: NumericUnit.MegabytesSec,
        mantissa: 101,
      },
      [1],
      100,
    ],
    [
      'a value needing over 100 places',
      { output: 'data_rate', numericUnit: NumericUnit.MegabytesSec },
      [1e-200],
      100,
    ],
  ])(
    'clamps %s to what formatNumber accepts',
    (_name, format, values, mantissa) => {
      const fitted = fitMantissa(format, values);

      expect(fitted.mantissa).toBe(mantissa);
      expect(() => formatNumber(values[0], fitted)).not.toThrow();
    },
  );
});

describe('formatDurationMs', () => {
  it('formats zero', () => {
    expect(formatDurationMs(0)).toBe('0ms');
  });

  it('formats microseconds', () => {
    expect(formatDurationMs(0.5)).toBe('500µs');
    expect(formatDurationMs(0.003)).toBe('3µs');
    expect(formatDurationMs(0.01)).toBe('10µs');
  });

  it('formats milliseconds', () => {
    expect(formatDurationMs(1)).toBe('1ms');
    expect(formatDurationMs(45)).toBe('45ms');
    expect(formatDurationMs(999)).toBe('999ms');
    expect(formatDurationMs(5.5)).toBe('5.5ms');
  });

  it('formats seconds', () => {
    expect(formatDurationMs(1000)).toBe('1s');
    expect(formatDurationMs(1500)).toBe('1.5s');
    expect(formatDurationMs(30410)).toBe('30.41s');
  });

  it('formats minutes', () => {
    expect(formatDurationMs(60000)).toBe('1min');
    expect(formatDurationMs(90000)).toBe('1.5min');
  });

  it('formats hours', () => {
    expect(formatDurationMs(3600000)).toBe('1h');
    expect(formatDurationMs(7200000)).toBe('2h');
  });

  it('handles negative values', () => {
    expect(formatDurationMs(-1500)).toBe('-1.5s');
  });

  it('handles sub-microsecond precision', () => {
    expect(formatDurationMs(0.0005)).toBe('0.5µs');
  });
});
