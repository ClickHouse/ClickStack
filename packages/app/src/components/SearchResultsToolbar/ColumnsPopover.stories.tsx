import { useState } from 'react';
import { Box } from '@mantine/core';
import type { Meta, StoryObj } from '@storybook/nextjs';

import { ConfirmProvider } from '@/useConfirm';

import { ColumnsPopover } from './ColumnsPopover';

const LOG_COLUMNS = ['Timestamp', 'ServiceName', 'SeverityText', 'Body'];

// As wide as the default query_log view.
const WIDE_COLUMNS = [
  'event_time',
  'query_duration_ms',
  'normalizedQueryHash(query) AS "query_hash"',
  ...Array.from({ length: 71 }, (_, i) => `ProfileEvents_${i + 1}`),
];

function ColumnsPopoverStory({ columns }: { columns: string[] }) {
  const defaultValue = columns.join(', ');
  const [value, setValue] = useState(defaultValue);
  return (
    <Box mih={560}>
      <ColumnsPopover
        value={value}
        defaultValue={defaultValue}
        dimmed={value === defaultValue}
        fieldOptions={[...columns, 'TraceId', 'SpanId', 'ScopeName']}
        knownColumns={new Set(columns)}
        onApply={setValue}
        tableConnection={undefined}
      />
    </Box>
  );
}

const meta: Meta<typeof ColumnsPopoverStory> = {
  title: 'Components/ColumnsPopover',
  component: ColumnsPopoverStory,
  parameters: { layout: 'padded', nextjs: { router: { pathname: '/search' } } },
  decorators: [
    Story => (
      <ConfirmProvider>
        <Story />
      </ConfirmProvider>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof ColumnsPopoverStory>;

export const Default: Story = { args: { columns: LOG_COLUMNS } };

export const ManyColumns: Story = { args: { columns: WIDE_COLUMNS } };
