import numbro from 'numbro';

import { NumberFormat, NumericUnit } from '@/types';

type AutoScaleUnitConfig = {
  type: 'auto_scale';
  base: 'iec' | 'si';
  isBits: boolean;
  perSec: boolean;
};

type FixedUnitConfig = {
  type: 'fixed';
  suffix: string;
};

type UnitFormatConfig = AutoScaleUnitConfig | FixedUnitConfig;

const NUMERIC_UNIT_CONFIGS: Record<NumericUnit, UnitFormatConfig> = {
  // Data
  [NumericUnit.BytesIEC]: {
    type: 'auto_scale',
    base: 'iec',
    isBits: false,
    perSec: false,
  },
  [NumericUnit.BytesSI]: {
    type: 'auto_scale',
    base: 'si',
    isBits: false,
    perSec: false,
  },
  [NumericUnit.BitsIEC]: {
    type: 'auto_scale',
    base: 'iec',
    isBits: true,
    perSec: false,
  },
  [NumericUnit.BitsSI]: {
    type: 'auto_scale',
    base: 'si',
    isBits: true,
    perSec: false,
  },
  [NumericUnit.Kibibytes]: { type: 'fixed', suffix: 'KiB' },
  [NumericUnit.Kilobytes]: { type: 'fixed', suffix: 'KB' },
  [NumericUnit.Mebibytes]: { type: 'fixed', suffix: 'MiB' },
  [NumericUnit.Megabytes]: { type: 'fixed', suffix: 'MB' },
  [NumericUnit.Gibibytes]: { type: 'fixed', suffix: 'GiB' },
  [NumericUnit.Gigabytes]: { type: 'fixed', suffix: 'GB' },
  [NumericUnit.Tebibytes]: { type: 'fixed', suffix: 'TiB' },
  [NumericUnit.Terabytes]: { type: 'fixed', suffix: 'TB' },
  [NumericUnit.Pebibytes]: { type: 'fixed', suffix: 'PiB' },
  [NumericUnit.Petabytes]: { type: 'fixed', suffix: 'PB' },
  // Data Rate
  [NumericUnit.PacketsSec]: { type: 'fixed', suffix: 'pkt/s' },
  [NumericUnit.BytesSecIEC]: {
    type: 'auto_scale',
    base: 'iec',
    isBits: false,
    perSec: true,
  },
  [NumericUnit.BytesSecSI]: {
    type: 'auto_scale',
    base: 'si',
    isBits: false,
    perSec: true,
  },
  [NumericUnit.BitsSecIEC]: {
    type: 'auto_scale',
    base: 'iec',
    isBits: true,
    perSec: true,
  },
  [NumericUnit.BitsSecSI]: {
    type: 'auto_scale',
    base: 'si',
    isBits: true,
    perSec: true,
  },
  [NumericUnit.KibibytesSec]: { type: 'fixed', suffix: 'KiB/s' },
  [NumericUnit.KibibitsSec]: { type: 'fixed', suffix: 'Kibit/s' },
  [NumericUnit.KilobytesSec]: { type: 'fixed', suffix: 'KB/s' },
  [NumericUnit.KilobitsSec]: { type: 'fixed', suffix: 'Kbit/s' },
  [NumericUnit.MebibytesSec]: { type: 'fixed', suffix: 'MiB/s' },
  [NumericUnit.MebibitsSec]: { type: 'fixed', suffix: 'Mibit/s' },
  [NumericUnit.MegabytesSec]: { type: 'fixed', suffix: 'MB/s' },
  [NumericUnit.MegabitsSec]: { type: 'fixed', suffix: 'Mbit/s' },
  [NumericUnit.GibibytesSec]: { type: 'fixed', suffix: 'GiB/s' },
  [NumericUnit.GibibitsSec]: { type: 'fixed', suffix: 'Gibit/s' },
  [NumericUnit.GigabytesSec]: { type: 'fixed', suffix: 'GB/s' },
  [NumericUnit.GigabitsSec]: { type: 'fixed', suffix: 'Gbit/s' },
  [NumericUnit.TebibytesSec]: { type: 'fixed', suffix: 'TiB/s' },
  [NumericUnit.TebibitsSec]: { type: 'fixed', suffix: 'Tibit/s' },
  [NumericUnit.TerabytesSec]: { type: 'fixed', suffix: 'TB/s' },
  [NumericUnit.TerabitsSec]: { type: 'fixed', suffix: 'Tbit/s' },
  [NumericUnit.PebibytesSec]: { type: 'fixed', suffix: 'PiB/s' },
  [NumericUnit.PebibitsSec]: { type: 'fixed', suffix: 'Pibit/s' },
  [NumericUnit.PetabytesSec]: { type: 'fixed', suffix: 'PB/s' },
  [NumericUnit.PetabitsSec]: { type: 'fixed', suffix: 'Pbit/s' },
  // Throughput
  [NumericUnit.Cps]: { type: 'fixed', suffix: 'cps' },
  [NumericUnit.Ops]: { type: 'fixed', suffix: 'ops' },
  [NumericUnit.Rps]: { type: 'fixed', suffix: 'rps' },
  [NumericUnit.ReadsSec]: { type: 'fixed', suffix: 'rps' },
  [NumericUnit.Wps]: { type: 'fixed', suffix: 'wps' },
  [NumericUnit.Iops]: { type: 'fixed', suffix: 'iops' },
  [NumericUnit.Cpm]: { type: 'fixed', suffix: 'cpm' },
  [NumericUnit.Opm]: { type: 'fixed', suffix: 'opm' },
  [NumericUnit.RpmReads]: { type: 'fixed', suffix: 'rpm' },
  [NumericUnit.Wpm]: { type: 'fixed', suffix: 'wpm' },
};

// A fixed unit's suffix is the same on every value, unlike an auto-scale
// one (KiB/MiB/GiB...), so it carries no information on its own.
export function isFixedNumericUnit(numericUnit?: NumericUnit): boolean {
  return (
    numericUnit != null && NUMERIC_UNIT_CONFIGS[numericUnit]?.type === 'fixed'
  );
}

const IEC_BYTE_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
const SI_BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
const IEC_BIT_UNITS = ['b', 'Kibit', 'Mibit', 'Gibit', 'Tibit', 'Pibit'];
const SI_BIT_UNITS = ['b', 'Kbit', 'Mbit', 'Gbit', 'Tbit', 'Pbit'];

const formatAutoScaleData = (
  value: number,
  base: 'iec' | 'si',
  isBits: boolean,
  perSec: boolean,
  mantissa: number,
): string => {
  const divisor = base === 'iec' ? 1024 : 1000;
  const units =
    base === 'iec'
      ? isBits
        ? IEC_BIT_UNITS
        : IEC_BYTE_UNITS
      : isBits
        ? SI_BIT_UNITS
        : SI_BYTE_UNITS;
  const rateSuffix = perSec ? '/s' : '';

  let absVal = Math.abs(value);
  let i = 0;
  while (absVal >= divisor && i < units.length - 1) {
    absVal /= divisor;
    i++;
  }
  const scaledValue = value < 0 ? -absVal : absVal;
  return `${scaledValue.toFixed(mantissa)} ${units[i]}${rateSuffix}`;
};

const AVERAGE_UNITS = [
  [1e3, 'thousand'],
  [1e6, 'million'],
  [1e9, 'billion'],
  [1e12, 'trillion'],
] as const;

// numbro's default lowPrecision abbreviates anything that rounds to the next
// unit (750 -> "0.8k"), while turning it off picks the unit before rounding
// (999,700 -> "1000k"). Pick the unit from the rounded value instead.
function averageUnitOptions(
  displayed: number,
  mantissa: number,
): Pick<numbro.Format, 'forceAverage' | 'lowPrecision'> {
  const abs = Math.abs(displayed);
  const round = (v: number) => Math.round(v * 10 ** mantissa) / 10 ** mantissa;
  let scaled = abs;
  let unit: numbro.Format['forceAverage'];
  for (const [power, name] of AVERAGE_UNITS) {
    if (round(scaled) < 1000) break;
    unit = name;
    scaled = abs / power;
  }
  return unit ? { forceAverage: unit } : { lowPrecision: false };
}

export const formatNumber = (
  value?: string | number,
  options?: NumberFormat,
): string => {
  if (!value && value !== 0) {
    return 'N/A';
  }

  // Guard against NaN only - ClickHouse can return numbers as strings, which
  // we should still format. Only truly non-numeric values (NaN) get passed through.
  if (typeof value !== 'number') {
    if (isNaN(Number(value))) {
      return String(value);
    }
    value = Number(value);
  }

  if (!options) {
    return value.toString();
  }

  const mantissa = options.mantissa ?? 0;

  // Handle new unit categories with numericUnit
  if (
    options.numericUnit &&
    (options.output === 'byte' ||
      options.output === 'data_rate' ||
      options.output === 'throughput')
  ) {
    const config = NUMERIC_UNIT_CONFIGS[options.numericUnit];
    if (config) {
      if (config.type === 'auto_scale') {
        return formatAutoScaleData(
          value,
          config.base,
          config.isBits,
          config.perSec,
          mantissa,
        );
      }
      return `${value.toFixed(mantissa)} ${config.suffix}`;
    }
  }

  // Handle data_rate / throughput without a numericUnit — fall through to number
  if (options.output === 'data_rate' || options.output === 'throughput') {
    return value.toFixed(mantissa);
  }

  if (options.output === 'duration') {
    const factor = options.factor ?? 1;
    const ms = value * factor * 1000;
    return formatDurationMs(ms);
  }

  // Factor is only currently available for the time output
  const factor = options.output === 'time' ? (options.factor ?? 1) : 1;

  const numbroFormat: numbro.Format = {
    output: options.output || 'number',
    mantissa: mantissa,
    thousandSeparated: options.thousandSeparated || false,
    average: options.average || false,
    ...(options.average &&
      options.output !== 'byte' &&
      averageUnitOptions(
        value * factor * (options.output === 'percent' ? 100 : 1),
        mantissa,
      )),
    ...(options.output === 'byte' && {
      base: options.decimalBytes ? 'decimal' : 'general',
      spaceSeparated: true,
      average: false,
    }),
    ...(options.output === 'currency' && {
      currencySymbol: options.currencySymbol || '$',
    }),
  };

  return (
    numbro(value * factor).format(numbroFormat) +
    (options.unit ? ` ${options.unit}` : '')
  );
};

/** The number of decimal places needed to print `n` exactly. */
export const countDecimalPlaces = (n: number): number => {
  const formatted = new Intl.NumberFormat('en-US', {
    maximumSignificantDigits: 21,
    useGrouping: false,
  }).format(n);
  const decimalIndex = formatted.indexOf('.');
  return decimalIndex === -1 ? 0 : formatted.length - decimalIndex - 1;
};

// How many places formatNumber shifts the decimal point before applying the
// mantissa, or undefined when it scales adaptively (durations, auto-scaled
// bytes, abbreviations) and no fixed mantissa can show a value exactly.
const mantissaShift = (format: NumberFormat): number | undefined => {
  // formatNumber honors `average` only on numbro's paths. A unit output keeps a
  // stale flag from an earlier output, and ignores it.
  switch (format.output) {
    case 'number':
    case 'currency':
      return format.average ? undefined : 0;
    case 'percent':
      return format.average ? undefined : 2;
    case 'byte':
      return isFixedNumericUnit(format.numericUnit) ? 0 : undefined;
    case 'data_rate':
    case 'throughput':
      return !format.numericUnit || isFixedNumericUnit(format.numericUnit)
        ? 0
        : undefined;
    case 'time':
    case 'duration':
      return undefined;
    default:
      format.output satisfies never;
      return undefined;
  }
};

// toFixed throws outside this range, and numbro prints "ERROR: invalid format"
// below it. A tiny value alone can ask for more than 100 places.
const MAX_MANTISSA = 100;

/**
 * Raises `format`'s mantissa so formatNumber prints each of `values` without
 * rounding it, e.g. a 0.25 threshold on a chart that shows no decimals.
 * Formats that scale adaptively keep their own mantissa. The result is always
 * within the range formatNumber accepts.
 */
export const fitMantissa = (
  format: NumberFormat,
  values: number[],
): NumberFormat => {
  const shift = mantissaShift(format);
  const needed =
    shift == null || values.length === 0
      ? 0
      : Math.max(...values.map(v => countDecimalPlaces(v) - shift));
  const mantissa = Math.max(format.mantissa ?? 0, needed, 0);
  return { ...format, mantissa: Math.min(mantissa, MAX_MANTISSA) };
};

/**
 * Formats a duration value given in milliseconds into a human-readable
 * adaptive string (e.g. "120.41s", "45ms", "3µs"). Mirrors the trace
 * waterfall rendering style.
 */
export function formatDurationMs(ms: number): string {
  if (ms < 0) {
    return `-${formatDurationMs(-ms)}`;
  }

  if (ms === 0) {
    return '0ms';
  }

  if (ms < 1) {
    const µs = ms * 1000;
    if (µs < 10) {
      return `${parseFloat(µs.toPrecision(2))}µs`;
    }
    const µsRounded = Math.round(µs);
    if (µsRounded < 1000) {
      return `${µsRounded}µs`;
    }
  }

  if (ms < 1000) {
    if (ms < 10) {
      return `${parseFloat(ms.toPrecision(3))}ms`;
    }
    return `${parseFloat(ms.toFixed(1))}ms`;
  }

  if (ms < 60_000) {
    return `${parseFloat((ms / 1000).toFixed(2))}s`;
  }

  if (ms < 3_600_000) {
    return `${parseFloat((ms / 60_000).toFixed(2))}min`;
  }

  return `${parseFloat((ms / 3_600_000).toFixed(2))}h`;
}
