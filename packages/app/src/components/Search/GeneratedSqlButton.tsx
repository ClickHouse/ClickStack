import { ChartConfigWithDateRange } from '@hyperdx/common-utils/dist/types';
import { ActionIcon, Modal, Tooltip } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconCode } from '@tabler/icons-react';

import ChartSQLPreview from '@/components/ChartSQLPreview';

type GeneratedSqlButtonProps = {
  config: ChartConfigWithDateRange;
  sqlConfig?: ChartConfigWithDateRange;
  enabled: boolean;
};

export function GeneratedSqlButton({
  config,
  sqlConfig,
  enabled,
}: GeneratedSqlButtonProps) {
  const [opened, { open, close }] = useDisclosure(false);

  if (!enabled) {
    return null;
  }

  // The preview is derived purely from config, not the explain query, so it
  // renders unconditionally. Gating it on explain loading/data would make it
  // flicker on every live-tail poll, since each poll changes the dateRange
  // (and thus the explain queryKey).
  return (
    <>
      <Modal
        opened={opened}
        onClose={close}
        title={sqlConfig != null ? 'Generated SQL (timeline)' : 'Generated SQL'}
        size="xl"
      >
        <ChartSQLPreview config={sqlConfig ?? config} enableCopy />
      </Modal>
      <Tooltip label="Show generated SQL" position="top">
        <ActionIcon
          variant="subtle"
          size="sm"
          color="gray"
          onClick={open}
          aria-label="Show generated SQL"
        >
          <IconCode size={16} />
        </ActionIcon>
      </Tooltip>
    </>
  );
}
