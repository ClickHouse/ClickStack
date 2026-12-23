import { ReactNode } from 'react';
import { Group, Text, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconHelp } from '@tabler/icons-react';

/** What a filter does with its value, from `getFilterEffect`. */
export type FilterEffect = { hasEffect: boolean; tooltip: string };

/**
 * Explain a dropdown query that may list nothing until one of the variables it
 * depends on is selected. Only the bare SQL reference form gets here — the
 * macros and Lucene both have an empty state that lists every value.
 */
export const getPendingVariablesTooltip = (
  pendingVariables: string[],
): string => {
  const names = pendingVariables.map(name => `$${name}`).join(', ');
  return `Filter depends on ${names}, which ${
    pendingVariables.length === 1 ? 'has' : 'have'
  } no selected value.`;
};

/** Explain a filter whose data source variable selects a source it can't use. */
export const getIncompatibleVariablesTooltip = (
  incompatibleVariables: string[],
): string => {
  const names = incompatibleVariables.map(name => `$${name}`).join(', ');
  return `This filter can't use the source ${names} ${
    incompatibleVariables.length === 1 ? 'selects' : 'select'
  }. Select a different source.`;
};

/** Explain a SQL query filter whose values query was cut off at its time limit. */
export const getValuesCutOffTooltip = (seconds: number): string =>
  `The options query stopped after ${seconds} s, so this list may be incomplete. Narrow the query or add a LIMIT.`;

/** One of the caution icons a filter's label row can carry, with its tooltip. */
export const FilterCaution = ({
  label,
  testId,
  variant = 'warning',
}: {
  label: string;
  testId: string;
  variant?: 'warning' | 'danger';
}) => (
  <Tooltip label={label} withinPortal multiline maw={400}>
    <IconAlertTriangle
      size={12}
      color={`var(--color-text-${variant})`}
      data-testid={testId}
    />
  </Tooltip>
);

/**
 * The row above a dashboard filter's input: its name, what it does, and any
 * cautions passed as children.
 */
export const DashboardFilterLabel = ({
  name,
  effect,
  children,
}: {
  name: string;
  effect: FilterEffect;
  children?: ReactNode;
}) => (
  <Group gap={4} align="center" wrap="nowrap">
    <Text size="xs" c="dimmed">
      {name}
    </Text>
    <Tooltip label={effect.tooltip} withinPortal>
      {effect.hasEffect ? (
        <IconHelp
          size={12}
          color="var(--color-text-muted)"
          data-testid={`dashboard-filter-help-${name}`}
        />
      ) : (
        <IconAlertTriangle
          size={12}
          color="var(--color-text-warning)"
          data-testid={`dashboard-filter-no-effect-${name}`}
        />
      )}
    </Tooltip>
    {children}
  </Group>
);
