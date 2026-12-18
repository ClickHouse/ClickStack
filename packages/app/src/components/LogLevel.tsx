import { Box, Text, TextProps } from '@mantine/core';

import { getLogLevelClass } from '@/utils';

export default function LogLevel({
  level,
  ...props
}: { level: string } & TextProps) {
  const levelClass = getLogLevelClass(level);

  return (
    <Text
      component="span"
      size="xs"
      c={
        levelClass === 'error'
          ? 'red'
          : levelClass === 'warn'
            ? 'var(--color-chart-warning)'
            : 'gray'
      }
      {...props}
    >
      {level}
    </Text>
  );
}

function getLogLevelBarColor(level: string) {
  const levelClass = getLogLevelClass(level);
  if (levelClass === 'error') return 'var(--color-chart-error)';
  if (levelClass === 'warn') return 'var(--color-chart-warning)';
  const lower = level.toLowerCase();
  // `getLogLevelClass` groups debug and trace with info; the bar keeps them
  // apart so the noisy levels recede.
  if (lower.startsWith('info') || lower.startsWith('notice')) {
    return 'var(--color-chart-info)';
  }
  return 'var(--color-chart-gray)';
}

const SEVERITY_ICON_COLORS = [
  'var(--color-chart-error)',
  'var(--color-chart-warning)',
  'var(--color-chart-info)',
];

/** Three level-colored bars, for the control that turns the bars on. */
export function SeverityBarsIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden="true"
      data-testid="severity-bars-icon"
    >
      {SEVERITY_ICON_COLORS.map((color, i) => (
        <rect
          key={color}
          x={3.5 + i * 3.5}
          y={3}
          width={2.5}
          height={10}
          rx={1.25}
          fill={color}
        />
      ))}
    </svg>
  );
}

/** A level shown as a colored pill instead of text. */
export function LogLevelBar({ level }: { level: string }) {
  return (
    <Box
      component="span"
      role="img"
      aria-label={level.trim() || 'No severity'}
      data-testid="log-level-bar"
      display="inline-block"
      w={4}
      h="1.15em"
      bg={getLogLevelBarColor(level)}
      style={{ borderRadius: 2, verticalAlign: 'middle' }}
    />
  );
}
