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

export function getLogLevelBarColor(level: string) {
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

/** A level shown as a colored pill instead of text. */
export function LogLevelBar({ level }: { level: string }) {
  return (
    <Box
      component="span"
      role="img"
      aria-label={level}
      title={level}
      data-testid="log-level-bar"
      display="inline-block"
      w={4}
      h="1.15em"
      bg={getLogLevelBarColor(level)}
      style={{ borderRadius: 2, verticalAlign: 'middle' }}
    />
  );
}
