import { memo } from 'react';
import { useController, UseControllerProps } from 'react-hook-form';
import { Granularity } from '@hyperdx/common-utils/dist/core/utils';
import { Select, Tooltip } from '@mantine/core';

export function GranularityPicker({
  value,
  onChange,
  disabled,
}: {
  value: Granularity | 'auto' | undefined;
  onChange: (granularity: Granularity | 'auto' | undefined) => void;
  disabled?: boolean;
}) {
  return (
    <Tooltip withArrow label="Granularity" fz="xs" color="gray">
      <Select
        disabled={disabled}
        aria-label="Granularity"
        size="sm"
        w={96}
        data-testid="granularity-picker"
        data={[
          {
            value: 'auto' as const,
            label: 'Auto',
          },
          {
            value: Granularity.ThirtySecond,
            label: '30s',
          },
          {
            value: Granularity.OneMinute,
            label: '1m',
          },
          {
            value: Granularity.FiveMinute,
            label: '5m',
          },
          {
            value: Granularity.TenMinute,
            label: '10m',
          },
          {
            value: Granularity.FifteenMinute,
            label: '15m',
          },
          {
            value: Granularity.ThirtyMinute,
            label: '30m',
          },
          {
            value: Granularity.OneHour,
            label: '1h',
          },
          {
            value: Granularity.TwelveHour,
            label: '12h',
          },
          {
            value: Granularity.OneDay,
            label: '1d',
          },
          {
            value: Granularity.SevenDay,
            label: '7d',
          },
        ]}
        onChange={v =>
          onChange((v ?? undefined) as Granularity | 'auto' | undefined)
        }
        value={value}
      />
    </Tooltip>
  );
}

function GranularityPickerControlledComponent(props: UseControllerProps<any>) {
  const { field } = useController(props);

  return <GranularityPicker value={field.value} onChange={field.onChange} />;
}

export const GranularityPickerControlled = memo(
  GranularityPickerControlledComponent,
);
