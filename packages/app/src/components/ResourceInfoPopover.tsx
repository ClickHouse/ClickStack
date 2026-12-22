import { formatDistanceToNow } from 'date-fns';
import { ActionIcon, Popover, Stack, Text, Tooltip } from '@mantine/core';
import { IconInfoCircle } from '@tabler/icons-react';

import { FormatTime } from '@/useFormatTime';

type ResourceUser = {
  name?: string | null;
  email?: string | null;
};

function formatUser(user?: ResourceUser | null): string | null {
  if (!user) return null;
  return user.name || user.email || null;
}

export function ResourceInfoPopover({
  createdBy,
  updatedAt,
  updatedBy,
  label = 'Details',
  size = 'input-xs',
  iconSize = 14,
  'data-testid': testId = 'resource-info-button',
}: {
  createdBy?: ResourceUser | null;
  updatedAt?: string | null;
  updatedBy?: ResourceUser | null;
  label?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'input-xs' | 'input-sm';
  iconSize?: number;
  'data-testid'?: string;
}) {
  const creator = formatUser(createdBy);
  const updater = formatUser(updatedBy);
  const parsedUpdatedAt = updatedAt ? new Date(updatedAt) : null;
  const validUpdatedAt =
    parsedUpdatedAt && !Number.isNaN(parsedUpdatedAt.getTime())
      ? parsedUpdatedAt
      : null;

  if (!creator && !validUpdatedAt) return null;

  return (
    <Popover position="bottom-end" withArrow shadow="md" width={260}>
      <Tooltip label={label}>
        <Popover.Target>
          <ActionIcon
            variant="secondary"
            size={size}
            aria-label={label}
            data-testid={testId}
          >
            <IconInfoCircle size={iconSize} />
          </ActionIcon>
        </Popover.Target>
      </Tooltip>
      <Popover.Dropdown>
        <Stack gap={6}>
          {creator && (
            <Stack gap={2}>
              <Text size="xs" c="dimmed">
                Created by
              </Text>
              <Text size="xs">{creator}</Text>
            </Stack>
          )}
          {validUpdatedAt && (
            <Stack gap={2}>
              <Text size="xs" c="dimmed">
                Last updated
              </Text>
              <Tooltip
                label={<FormatTime value={validUpdatedAt} format="short" />}
              >
                <Text size="xs">
                  {formatDistanceToNow(validUpdatedAt, {
                    addSuffix: true,
                  })}
                  {updater ? ` by ${updater}` : ''}
                </Text>
              </Tooltip>
            </Stack>
          )}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
