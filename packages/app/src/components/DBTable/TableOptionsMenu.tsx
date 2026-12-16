import React from 'react';
import { Button, Group, Menu, Switch, Text } from '@mantine/core';
import {
  IconAdjustmentsHorizontal,
  IconChevronDown,
  IconCode,
  IconDownload,
  IconRotateClockwise,
  IconSettings,
  IconTextWrap,
} from '@tabler/icons-react';

import { SeverityBarsIcon } from '@/components/LogLevel';

type Toggle = { checked: boolean; onChange: (checked: boolean) => void };

// A switch rather than a Menu.Item: Menu.Item forces role="menuitem", which
// can't carry a checked state, and clicking it would close the menu.
const ToggleItem = ({
  label,
  icon,
  toggle,
  testId,
}: {
  label: string;
  icon: React.ReactNode;
  toggle: Toggle;
  testId: string;
}) => (
  <Switch
    size="xs"
    labelPosition="left"
    label={
      <Group gap={10} wrap="nowrap">
        {icon}
        {label}
      </Group>
    }
    checked={toggle.checked}
    onChange={e => toggle.onChange(e.currentTarget.checked)}
    data-testid={testId}
    px={12}
    py={6}
    styles={{
      body: { justifyContent: 'space-between', alignItems: 'center' },
      labelWrapper: { flex: 1 },
      label: {
        paddingInlineStart: 0,
        fontSize: 'var(--mantine-font-size-sm)',
        cursor: 'pointer',
      },
    }}
  />
);

/** Display toggles and actions for a results table, behind one button. */
export function TableOptionsMenu({
  compact = false,
  severityBar,
  wrapLines,
  onShowSql,
  csv,
  onResetColumnWidths,
  onSettingsClick,
}: {
  /** For the last header cell, where a full-size button doesn't fit. */
  compact?: boolean;
  /** Only for tables that can show severity as a color bar. */
  severityBar?: Toggle;
  wrapLines: Toggle;
  onShowSql?: () => void;
  csv: { maxRows: number; isLimited: boolean; onDownload?: () => void };
  /** Only when the user has resized a column. */
  onResetColumnWidths?: () => void;
  onSettingsClick?: () => void;
}) {
  return (
    <Menu position="bottom-end" width={280} withinPortal>
      <Menu.Target>
        <Button
          size={compact ? 'compact-xs' : 'xs'}
          variant="secondary"
          leftSection={<IconAdjustmentsHorizontal size={14} />}
          rightSection={<IconChevronDown size={14} />}
          data-testid="table-options-button"
        >
          Options
        </Button>
      </Menu.Target>
      <Menu.Dropdown data-testid="table-options-menu">
        <Menu.Label>Display</Menu.Label>
        {severityBar && (
          <ToggleItem
            label="Show severity as color bar"
            icon={<SeverityBarsIcon size={14} />}
            toggle={severityBar}
            testId="severity-display-toggle"
          />
        )}
        <ToggleItem
          label="Wrap lines"
          icon={<IconTextWrap size={14} />}
          toggle={wrapLines}
          testId="wrap-lines-toggle"
        />
        <Menu.Divider />
        <Menu.Label>Actions</Menu.Label>
        {onShowSql && (
          <Menu.Item leftSection={<IconCode size={14} />} onClick={onShowSql}>
            Show generated SQL
          </Menu.Item>
        )}
        <Menu.Item
          leftSection={<IconDownload size={14} />}
          rightSection={
            <Text size="xs" c="var(--color-text-muted)">
              {csv.isLimited
                ? `first ${csv.maxRows.toLocaleString()} rows only`
                : `max ${csv.maxRows.toLocaleString()} rows`}
            </Text>
          }
          disabled={csv.onDownload == null}
          onClick={csv.onDownload}
        >
          Download as CSV
        </Menu.Item>
        {onResetColumnWidths && (
          <Menu.Item
            leftSection={<IconRotateClockwise size={14} />}
            onClick={onResetColumnWidths}
          >
            Reset column widths
          </Menu.Item>
        )}
        {onSettingsClick && (
          <Menu.Item
            leftSection={<IconSettings size={14} />}
            onClick={onSettingsClick}
          >
            Settings
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}
