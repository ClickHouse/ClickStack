import { Control, Controller, FieldPath, FieldValues } from 'react-hook-form';
import { Box, Group, NumberInput, Text, Tooltip } from '@mantine/core';
import { IconInfoCircle } from '@tabler/icons-react';

type AlertWindowCountFieldProps<T extends FieldValues> = {
  control: Control<T>;
  name: FieldPath<T>;
  label: string;
  tooltip: string;
  /** Text after the input, for a count of one and of more. */
  unit: [one: string, many: string];
};

/** A count of alert windows where 1, the default, is stored as unset. */
export function AlertWindowCountField<T extends FieldValues>({
  control,
  name,
  label,
  tooltip,
  unit,
}: AlertWindowCountFieldProps<T>) {
  return (
    <Group gap="xs" mt="xs">
      <Group gap={4}>
        <Text size="sm" opacity={0.7}>
          {label}
        </Text>
        <Tooltip label={tooltip} multiline w={260} withArrow zIndex={10050}>
          <Box style={{ lineHeight: 1, cursor: 'help' }}>
            <IconInfoCircle size={14} opacity={0.4} />
          </Box>
        </Tooltip>
      </Group>
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          <>
            <NumberInput
              {...field}
              value={field.value ?? 1}
              onChange={v => {
                const num = typeof v === 'number' ? v : 1;
                field.onChange(num > 1 ? num : undefined);
              }}
              aria-label={label}
              min={1}
              size="xs"
              w={70}
            />
            <Text size="sm" opacity={0.7}>
              {(field.value ?? 1) === 1 ? unit[0] : unit[1]}
            </Text>
          </>
        )}
      />
    </Group>
  );
}
