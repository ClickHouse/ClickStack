import * as React from 'react';
import { atom, useAtom } from 'jotai';
import { Badge } from '@clickhouse/click-ui';
import {
  Divider,
  Group,
  Modal,
  Select,
  Stack,
  Switch,
  Text,
} from '@mantine/core';

import { CrtUnlockReveal } from './components/CrtUnlockReveal';
import { TimeZoneSelect, TimeZoneShortcuts } from './components/TimeZoneSelect';
import { isContentFontSize, OPTIONS_CONTENT_FONT_SIZE } from './config/fonts';
import { useKonamiCode } from './hooks/useKonamiCode';
import {
  DEFAULT_ROW_CLICK_ACTION,
  DEFAULT_SEVERITY_DISPLAY,
  RowClickAction,
  SeverityDisplay,
  useContentFontSize,
  UserPreferences,
  useUserPreferences,
} from './useUserPreferences';

const OPTIONS_COLOR_MODE = [
  { label: 'System', value: 'system' },
  { label: 'Light', value: 'light' },
  { label: 'Dark', value: 'dark' },
];

const OPTIONS_ROW_CLICK_ACTION: { label: string; value: RowClickAction }[] = [
  { label: 'Open side panel', value: 'sidePanel' },
  { label: 'Expand inline', value: 'expand' },
];

const OPTIONS_SEVERITY_DISPLAY: { label: string; value: SeverityDisplay }[] = [
  { label: 'Text', value: 'text' },
  { label: 'Color bar', value: 'bar' },
];

const userPreferencesModalOpenedAtom = atom(false);

/** Shared so the spotlight can open the modal that AppNav renders. */
export const useUserPreferencesModal = () => {
  const [opened, setOpened] = useAtom(userPreferencesModalOpenedAtom);
  const open = React.useCallback(() => setOpened(true), [setOpened]);
  const close = React.useCallback(() => setOpened(false), [setOpened]);
  return { opened, open, close };
};

const SettingContainer = ({
  label,
  description,
  children,
}: {
  label: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
}) => {
  return (
    <Group align="center" justify="space-between">
      <div style={{ flex: 1 }}>
        {label}
        {!!description && (
          <Text size="xs" mt={2} c="var(--color-text-muted)">
            {description}
          </Text>
        )}
      </div>
      <div style={{ flex: 0.8 }}>{children}</div>
    </Group>
  );
};

export const UserPreferencesModal = ({
  opened,
  onClose,
}: {
  opened: boolean;
  onClose: () => void;
}) => {
  const { userPreferences, setUserPreference } = useUserPreferences();
  const { contentFontSize } = useContentFontSize();
  const [crtUnlocked, setCrtUnlocked] = React.useState(false);
  // AppNav keeps this component mounted while closed, so gate on `opened`.
  useKonamiCode(
    React.useCallback(() => opened && setCrtUnlocked(true), [opened]),
  );
  // Stays true once CRT mode has been on while the modal is open, so turning
  // the switch off does not remove it mid-click.
  const [crtVisible, setCrtVisible] = React.useState(false);
  React.useEffect(() => {
    if (!opened) {
      setCrtUnlocked(false);
      setCrtVisible(false);
    } else if (userPreferences.crtMode) {
      setCrtVisible(true);
    }
  }, [opened, userPreferences.crtMode]);

  const crtSetting = (
    <SettingContainer
      label="CRT mode"
      description="Make the screen look like an old CRT monitor"
    >
      <Switch
        data-testid="crt-mode-switch"
        aria-label="CRT mode"
        checked={!!userPreferences.crtMode}
        onChange={e => setUserPreference({ crtMode: e.currentTarget.checked })}
      />
    </SettingContainer>
  );

  return (
    <Modal
      title={
        <>
          <span>Preferences</span>
          <Text size="xs" mt={6}>
            Customize your experience
          </Text>
        </>
      }
      size="lg"
      padding="lg"
      keepMounted={false}
      opened={opened}
      onClose={onClose}
    >
      <Stack gap="lg">
        <Divider label="Date and Time" labelPosition="left" />
        <SettingContainer label="Time format">
          <Select
            value={userPreferences.timeFormat}
            onChange={value =>
              value &&
              setUserPreference({
                timeFormat: value as UserPreferences['timeFormat'],
              })
            }
            data={['12h', '24h']}
            allowDeselect={false}
          />
        </SettingContainer>
        <SettingContainer
          label="Time zone"
          description="Times are displayed and input in this zone."
        >
          <Stack gap={4}>
            <TimeZoneSelect
              data-testid="time-zone-select"
              value={userPreferences.timeZone}
              onChange={timeZone => timeZone && setUserPreference({ timeZone })}
            />
            <TimeZoneShortcuts
              testIdPrefix="time-zone"
              onSelect={timeZone => setUserPreference({ timeZone })}
            />
          </Stack>
        </SettingContainer>

        <Divider label="Search results" labelPosition="left" mt="sm" />
        <SettingContainer
          label="Row click"
          description="What clicking a result row does. The chevron always expands inline."
        >
          <Select
            data-testid="row-click-action-select"
            value={userPreferences.rowClickAction ?? DEFAULT_ROW_CLICK_ACTION}
            onChange={value => {
              const option = OPTIONS_ROW_CLICK_ACTION.find(
                o => o.value === value,
              );
              if (option) {
                setUserPreference({ rowClickAction: option.value });
              }
            }}
            data={OPTIONS_ROW_CLICK_ACTION}
            allowDeselect={false}
          />
        </SettingContainer>
        <SettingContainer
          label="Severity"
          description="Show each row's severity as text, or as a colored bar. Hover the bar to see the level."
        >
          <Select
            data-testid="severity-display-select"
            value={userPreferences.severityDisplay ?? DEFAULT_SEVERITY_DISPLAY}
            onChange={value => {
              const option = OPTIONS_SEVERITY_DISPLAY.find(
                o => o.value === value,
              );
              if (option) {
                setUserPreference({ severityDisplay: option.value });
              }
            }}
            data={OPTIONS_SEVERITY_DISPLAY}
            allowDeselect={false}
          />
        </SettingContainer>

        <Divider
          label={
            <Group align="center" gap="xs">
              Appearance
              <Badge size="sm" text="Experimental" state="info" />
            </Group>
          }
          labelPosition="left"
          mt="sm"
        />
        <SettingContainer
          label="Color Mode"
          description="Use system setting, or choose light or dark"
        >
          <Select
            value={userPreferences.colorMode}
            onChange={value =>
              value &&
              setUserPreference({
                colorMode: value as UserPreferences['colorMode'],
              })
            }
            data={OPTIONS_COLOR_MODE}
            allowDeselect={false}
          />
        </SettingContainer>

        <SettingContainer
          label="Content font size"
          description="Text size for log tables, data tables, and charts"
        >
          <Select
            data-testid="content-font-size-select"
            value={contentFontSize}
            onChange={value =>
              value &&
              isContentFontSize(value) &&
              setUserPreference({ contentFontSize: value })
            }
            data={OPTIONS_CONTENT_FONT_SIZE}
            allowDeselect={false}
          />
        </SettingContainer>

        {crtUnlocked ? (
          <CrtUnlockReveal>{crtSetting}</CrtUnlockReveal>
        ) : (
          crtVisible && crtSetting
        )}
      </Stack>
    </Modal>
  );
};
