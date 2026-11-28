import { useCallback, useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Separator } from '@clickhouse/click-ui';
import { NumberFormat } from '@hyperdx/common-utils/dist/types';
import {
  ActionIcon,
  Button,
  Group,
  Popover,
  SegmentedControl,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';

import {
  DEFAULT_NUMBER_FORMAT,
  FORMAT_ICONS,
  NumberFormatForm,
} from './NumberFormat';

type FormState = { numberFormat?: NumberFormat };

// Above the tile editor's overlays, matching the other popovers in the series
// editor (see ColorSwatchInput).
const Z_INDEX = 9999;

interface SeriesNumberFormatPopoverProps {
  numberFormat?: NumberFormat;
  onChange: (format: FormState) => void;
}

export default function SeriesNumberFormatPopover({
  numberFormat: initialNumberFormat,
  onChange,
}: SeriesNumberFormatPopoverProps) {
  const [opened, setOpened] = useState(false);
  const titleId = useId();

  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      position="bottom-end"
      shadow="md"
      withinPortal
      trapFocus
      closeOnEscape
      closeOnClickOutside
    >
      <Tooltip label="Edit display format" disabled={opened}>
        <Popover.Target>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="xs"
            onClick={() => setOpened(o => !o)}
            aria-label="Edit display format"
          >
            {FORMAT_ICONS[initialNumberFormat?.output ?? 'number']}
          </ActionIcon>
        </Popover.Target>
      </Tooltip>
      <Popover.Dropdown
        w={320}
        p="md"
        style={{ zIndex: Z_INDEX }}
        aria-labelledby={titleId}
      >
        {/* Mounted only while open, so each open starts from the saved format
            and unapplied edits are discarded on close. */}
        {opened && (
          <SeriesNumberFormatForm
            titleId={titleId}
            numberFormat={initialNumberFormat}
            onApply={format => {
              onChange(format);
              setOpened(false);
            }}
          />
        )}
      </Popover.Dropdown>
    </Popover>
  );
}

function SeriesNumberFormatForm({
  titleId,
  numberFormat: initialNumberFormat,
  onApply,
}: {
  titleId: string;
  numberFormat?: NumberFormat;
  onApply: (format: FormState) => void;
}) {
  const { control, handleSubmit, reset, setValue } = useForm<FormState>({
    defaultValues: { numberFormat: initialNumberFormat },
  });

  const numberFormat = useWatch({ control, name: 'numberFormat' });
  const isUsingCustomFormat = numberFormat != null;

  const resetToDefaults = useCallback(() => {
    reset({ numberFormat: initialNumberFormat });
  }, [reset, initialNumberFormat]);

  const applyChanges = useCallback(() => {
    handleSubmit(onApply)();
  }, [onApply, handleSubmit]);

  return (
    <Stack gap="sm">
      <Text id={titleId} size="sm" fw={600}>
        Series display settings
      </Text>
      <SegmentedControl
        size="xs"
        value={isUsingCustomFormat ? 'format' : 'inherit'}
        onChange={value => {
          if (value === 'inherit') {
            setValue('numberFormat', undefined);
          } else if (numberFormat) {
            setValue('numberFormat', numberFormat);
          } else {
            setValue('numberFormat', DEFAULT_NUMBER_FORMAT);
          }
        }}
        data={[
          { label: 'Inherit', value: 'inherit' },
          { label: 'Custom', value: 'format' },
        ]}
      />
      {isUsingCustomFormat ? (
        <>
          <NumberFormatForm control={control} setValue={setValue} />
          <Separator size="xs" />
        </>
      ) : (
        <Text size="xs">
          Inherit display settings from chart's display settings.
        </Text>
      )}
      <Group gap="xs" mt="xs" justify="space-between">
        {isUsingCustomFormat ? (
          <Button type="submit" variant="secondary" onClick={resetToDefaults}>
            Reset
          </Button>
        ) : (
          <span />
        )}
        <Button type="submit" variant="primary" onClick={applyChanges}>
          Apply
        </Button>
      </Group>
    </Stack>
  );
}
