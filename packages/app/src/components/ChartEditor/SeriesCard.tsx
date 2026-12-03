import { ReactNode } from 'react';
import { Box, Paper } from '@mantine/core';

/** Groups one series' controls; a left accent bar takes the chart line's color. */
export function SeriesCard({
  color,
  children,
}: {
  color?: string;
  children: ReactNode;
}) {
  return (
    <Paper
      withBorder
      radius="sm"
      p="sm"
      mb="sm"
      pos="relative"
      style={{ overflow: 'hidden' }}
      data-testid="series-card"
    >
      {color && (
        <Box
          pos="absolute"
          top={0}
          bottom={0}
          left={0}
          w={4}
          bg={color}
          data-testid="series-card-accent"
        />
      )}
      {children}
    </Paper>
  );
}
