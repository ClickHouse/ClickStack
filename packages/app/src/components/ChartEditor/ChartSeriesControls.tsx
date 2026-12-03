import { ReactNode } from 'react';
import { Control, Path } from 'react-hook-form';
import { NumberFormat } from '@hyperdx/common-utils/dist/types';
import {
  Button,
  ColorSwatch,
  Divider,
  Flex,
  Group,
  Text,
  Tooltip,
} from '@mantine/core';
import {
  IconArrowDown,
  IconArrowUp,
  IconCopy,
  IconTrash,
} from '@tabler/icons-react';

import { TextInputControlled } from '@/components/InputControlled';
import SeriesNumberFormatPopover from '@/components/SeriesNumberFormatPopover';

import { ChartEditorFormState } from './types';

export function ChartSeriesControls({
  control,
  aliasName,
  aliasPlaceholder,
  index,
  length = 1,
  numberFormat,
  onSubmit,
  onSwap,
  onRemove,
  onDuplicate,
  onNumberFormatChange,
  leadingSection,
  trailingSection,
  card = false,
  color,
}: {
  control: Control<ChartEditorFormState>;
  aliasName: Path<ChartEditorFormState>;
  aliasPlaceholder: string;
  index: number;
  length?: number;
  numberFormat?: NumberFormat;
  onSubmit: () => void;
  onSwap?: (from: number, to: number) => void;
  onRemove?: (index: number) => void;
  onDuplicate?: (index: number) => void;
  /** Absent where the row has no format of its own. */
  onNumberFormatChange?: (format: { numberFormat?: NumberFormat }) => void;
  /** Rendered before the alias (the builder's formula reference badge). */
  leadingSection?: ReactNode;
  /** Rendered after the format button (the builder's color picker). */
  trailingSection?: ReactNode;
  /** Lay the row out as a card header (alias left, actions right). */
  card?: boolean;
  /** The color the chart draws this series in, shown as a swatch. */
  color?: string;
}) {
  const isFirst = index <= 0;
  const isLast = index >= length - 1;

  const aliasInput = (
    <div style={{ width: 150 }}>
      <TextInputControlled
        name={aliasName}
        control={control}
        placeholder={aliasPlaceholder}
        onChange={() => onSubmit()}
        size="xs"
        data-testid="series-alias-input"
      />
    </div>
  );

  const actions = (
    <>
      {onSwap && !isFirst && (
        <Button
          variant="subtle"
          color="gray"
          size="xxs"
          onClick={() => onSwap(index, index - 1)}
          title="Move up"
        >
          <IconArrowUp size={14} />
        </Button>
      )}
      {onSwap && !isLast && (
        <Button
          variant="subtle"
          color="gray"
          size="xxs"
          onClick={() => onSwap(index, index + 1)}
          title="Move down"
        >
          <IconArrowDown size={14} />
        </Button>
      )}
      {onDuplicate && (
        <Button
          variant="subtle"
          color="gray"
          size="xxs"
          onClick={() => onDuplicate(index)}
          title="Duplicate"
          data-testid="series-duplicate-button"
        >
          <IconCopy size={14} />
        </Button>
      )}
      {onRemove && (
        <Button
          variant="subtle"
          color="gray"
          size="xs"
          onClick={() => onRemove(index)}
          data-testid="series-remove-button"
        >
          <IconTrash size={14} className="me-2" />
          Remove
        </Button>
      )}
      {onNumberFormatChange && (
        <SeriesNumberFormatPopover
          numberFormat={numberFormat}
          onChange={onNumberFormatChange}
        />
      )}
      {trailingSection}
    </>
  );

  if (card) {
    return (
      <Flex align="center" justify="space-between" gap="xs" wrap="wrap" mb="xs">
        <Group gap="xs">
          {color && (
            <Tooltip label="Line color on the chart">
              <ColorSwatch
                color={color}
                size={12}
                data-testid="series-color-swatch"
              />
            </Tooltip>
          )}
          {leadingSection}
          <Text size="xxs">Alias</Text>
          {aliasInput}
        </Group>
        <Group gap="xs">{actions}</Group>
      </Flex>
    );
  }

  return (
    <Divider
      label={
        <Group gap="xs">
          {leadingSection}
          <Text size="xxs">Alias</Text>
          {aliasInput}
          {actions}
        </Group>
      }
      labelPosition="right"
      mb={8}
      mt="sm"
    />
  );
}
