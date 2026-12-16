import { Label } from '@clickhouse/click-ui';
import { Group, Tooltip } from '@mantine/core';
import { IconHelpCircle } from '@tabler/icons-react';

export function InputLabelWithTooltip({
  label,
  tooltip,
}: {
  label: string;
  tooltip: string;
}) {
  return (
    <Group gap="xs" align="center" mb={4}>
      <Label>{label}</Label>
      <Tooltip label={tooltip}>
        <IconHelpCircle size={16} className="cursor-pointer" />
      </Tooltip>
    </Group>
  );
}
