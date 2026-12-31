import React, { useState } from 'react';
import { Separator } from '@clickhouse/click-ui';
import {
  Button,
  Group,
  Popover,
  Switch,
  Text,
  UnstyledButton,
} from '@mantine/core';
import {
  IconAdjustmentsHorizontal,
  IconCheckbox,
  IconChevronDown,
  IconCode,
  IconDownload,
  IconRotateClockwise,
  IconSettings,
  IconTextWrap,
} from '@tabler/icons-react';

import { SeverityBarsIcon } from '@/components/LogLevel';

import classes from './TableOptionsMenu.module.scss';

type Toggle = { checked: boolean; onChange: (checked: boolean) => void };

const SectionLabel = ({ children }: { children: React.ReactNode }) => (
  <Text size="xs" fw={500} className={classes.sectionLabel}>
    {children}
  </Text>
);

const ToggleRow = ({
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
    className={classes.toggleRow}
    styles={{
      body: {
        width: '100%',
        justifyContent: 'space-between',
        alignItems: 'center',
      },
      labelWrapper: { flex: 1 },
      label: {
        paddingInline: 0,
        fontSize: 'inherit',
        cursor: 'pointer',
      },
    }}
  />
);

const ActionRow = ({
  label,
  icon,
  hint,
  disabled,
  onClick,
}: {
  label: string;
  icon: React.ReactNode;
  hint?: string;
  disabled?: boolean;
  onClick?: () => void;
}) => (
  <UnstyledButton className={classes.row} disabled={disabled} onClick={onClick}>
    {icon}
    <span className={classes.rowLabel}>{label}</span>
    {hint && (
      <Text size="xs" c="var(--color-text-muted)">
        {hint}
      </Text>
    )}
  </UnstyledButton>
);

/**
 * Display toggles and actions for a results table, behind one button.
 *
 * A popover rather than a Menu: Menu forces role="menuitem" on its items, so
 * the switches would be skipped by arrow keys and hidden from screen readers.
 */
export function TableOptionsMenu({
  compact = false,
  severityBar,
  rowSelection,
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
  /** Only for tables that support row selection. */
  rowSelection?: Toggle;
  wrapLines: Toggle;
  onShowSql?: () => void;
  csv: { maxRows: number; isLimited: boolean; onDownload?: () => void };
  /** Only when the user has resized a column. */
  onResetColumnWidths?: () => void;
  onSettingsClick?: () => void;
}) {
  const [opened, setOpened] = useState(false);
  const runAndClose = (action?: () => void) =>
    action &&
    (() => {
      setOpened(false);
      action();
    });
  const rows = csv.maxRows.toLocaleString();

  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      position="bottom-end"
      width={280}
      trapFocus
      returnFocus
      withinPortal
      shadow="md"
    >
      <Popover.Target>
        <Button
          size={compact ? 'compact-xs' : 'xs'}
          variant="secondary"
          leftSection={<IconAdjustmentsHorizontal size={14} />}
          rightSection={<IconChevronDown size={14} />}
          onClick={() => setOpened(o => !o)}
          aria-haspopup="dialog"
          aria-expanded={opened}
          data-testid="table-options-button"
        >
          Options
        </Button>
      </Popover.Target>
      <Popover.Dropdown p={4} data-testid="table-options-menu">
        <SectionLabel>Display</SectionLabel>
        {severityBar && (
          <ToggleRow
            label="Show severity as color bar"
            icon={<SeverityBarsIcon size={14} />}
            toggle={severityBar}
            testId="severity-display-toggle"
          />
        )}
        <ToggleRow
          label="Wrap lines"
          icon={<IconTextWrap size={14} />}
          toggle={wrapLines}
          testId="wrap-lines-toggle"
        />
        {rowSelection && (
          <ToggleRow
            label="Show row checkboxes"
            icon={<IconCheckbox size={14} />}
            toggle={rowSelection}
            testId="row-selection-toggle"
          />
        )}
        <Separator size="sm" />
        <SectionLabel>Actions</SectionLabel>
        {onShowSql && (
          <ActionRow
            label="Show generated SQL"
            icon={<IconCode size={14} />}
            onClick={runAndClose(onShowSql)}
          />
        )}
        <ActionRow
          label="Download as CSV"
          icon={<IconDownload size={14} />}
          hint={
            csv.onDownload == null
              ? 'no data to export'
              : csv.isLimited
                ? `first ${rows} rows only`
                : `max ${rows} rows`
          }
          disabled={csv.onDownload == null}
          onClick={runAndClose(csv.onDownload)}
        />
        {onResetColumnWidths && (
          <ActionRow
            label="Reset column widths"
            icon={<IconRotateClockwise size={14} />}
            onClick={runAndClose(onResetColumnWidths)}
          />
        )}
        {onSettingsClick && (
          <ActionRow
            label="Settings"
            icon={<IconSettings size={14} />}
            onClick={runAndClose(onSettingsClick)}
          />
        )}
      </Popover.Dropdown>
    </Popover>
  );
}
