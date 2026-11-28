import type { RefObject } from 'react';
import { useForm } from 'react-hook-form';
import { SavedChartConfig, SourceKind } from '@hyperdx/common-utils/dist/types';
import {
  ActionIcon,
  Alert,
  Box,
  Button,
  Divider,
  Group,
  Loader,
  Stack,
  Text,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconInfoCircle, IconX } from '@tabler/icons-react';

import { useBrandDisplayName } from '@/brand';
import { InputControlled } from '@/components/InputControlled';
import { SourceSelectControlled } from '@/components/SourceSelect';
import { useChartAssistant } from '@/hooks/ai';
import useResizable from '@/hooks/useResizable';
import { useLocalStorage } from '@/utils';

import resizeStyles from '@styles/ResizablePanel.module.scss';

// Widths as percentages of the window, the unit useResizable drags in.
const DEFAULT_PANEL_WIDTH_PERCENT = 30;
const MAX_PANEL_WIDTH_PERCENT = 50;
const MIN_PANEL_WIDTH = 320;

const UNDO_NOTIFICATION_MS = 8000;

interface ChartAssistantFormValues {
  text: string;
  source: string;
}

export function ChartAssistantUnavailableAlert({
  aiAssistantEnabled,
}: {
  aiAssistantEnabled: boolean;
}) {
  const brandName = useBrandDisplayName();
  const [alertDismissed, setAlertDismissed] = useLocalStorage(
    'ai-assistant-alert-dismissed',
    false,
  );

  if (aiAssistantEnabled || alertDismissed) return null;

  return (
    <Box mb="sm">
      <Alert
        color="dark"
        icon={<IconInfoCircle size={16} />}
        variant="outline"
        withCloseButton
        onClose={() => setAlertDismissed(true)}
        p="xxs"
      >
        <Text size="xs" pt="2px">
          New AI Assistant available, enable with configuring the{' '}
          <code>ANTHROPIC_API_KEY</code> environment variable on the {brandName}{' '}
          server.
        </Text>
      </Alert>
      <Divider mt="sm" />
    </Box>
  );
}

export interface ChartAssistantPanelProps {
  currentConfig: SavedChartConfig;
  searchedTimeRange: [Date, Date];
  setConfig: (config: SavedChartConfig) => void;
  onTimeRangeSelect: (start: Date, end: Date) => void;
  submitRef: RefObject<(() => void) | undefined>;
  onClose: () => void;
}

/**
 * Generates a chart from a prompt, docked beside the chart explorer. The
 * generated chart replaces the current one, so the notification after a
 * successful generation offers to restore the previous chart and time range.
 */
export function ChartAssistantPanel({
  currentConfig,
  searchedTimeRange,
  setConfig,
  onTimeRangeSelect,
  submitRef,
  onClose,
}: ChartAssistantPanelProps) {
  const { control, handleSubmit } = useForm<ChartAssistantFormValues>({
    defaultValues: {
      text: '',
      source: '',
    },
  });
  const chartAssistant = useChartAssistant();
  const { size: widthPercent, startResize } = useResizable(
    DEFAULT_PANEL_WIDTH_PERCENT,
    'right',
    {
      minPercent:
        typeof window === 'undefined'
          ? undefined
          : (MIN_PANEL_WIDTH / window.innerWidth) * 100,
      maxPercent: MAX_PANEL_WIDTH_PERCENT,
    },
  );

  const onSubmit = (data: ChartAssistantFormValues) => {
    const previousConfig = currentConfig;
    const [previousStart, previousEnd] = searchedTimeRange;

    chartAssistant.mutate(
      {
        sourceId: data.source,
        text: data.text,
      },
      {
        onSuccess(generated) {
          setConfig({ ...generated, where: '' });
          onTimeRangeSelect(
            new Date(generated.dateRange[0]),
            new Date(generated.dateRange[1]),
          );

          // FIXME: This is a hack to submit after the form has been updated
          setTimeout(() => {
            if (submitRef.current) {
              submitRef.current();
            }
          }, 100);

          const notificationId = notifications.show({
            color: 'green',
            autoClose: UNDO_NOTIFICATION_MS,
            message: (
              <Group gap="xs" wrap="nowrap">
                <Text size="sm">Chart generated.</Text>
                <Button
                  variant="link"
                  size="xs"
                  onClick={() => {
                    setConfig(previousConfig);
                    onTimeRangeSelect(previousStart, previousEnd);
                    notifications.update({
                      id: notificationId,
                      color: 'blue',
                      message:
                        'Restored the previous chart. Run it to refresh the results.',
                      autoClose: UNDO_NOTIFICATION_MS,
                    });
                  }}
                >
                  Undo
                </Button>
              </Group>
            ),
          });
        },
        onError(err) {
          notifications.show({
            color: 'red',
            title: 'Error generating chart',
            message: err.message,
            autoClose: 2000,
          });
        },
      },
    );
  };

  return (
    <Box
      component="aside"
      data-testid="chart-assistant-panel"
      style={{
        flexShrink: 0,
        width: `${widthPercent}vw`,
        minWidth: MIN_PANEL_WIDTH,
        position: 'sticky',
        top: 0,
        alignSelf: 'flex-start',
        maxHeight: 'calc(100vh - 24px)',
        overflowY: 'auto',
        borderLeft: '1px solid var(--color-border)',
      }}
    >
      <div
        className={resizeStyles.resizeHandle}
        style={{ left: 0, right: 'auto' }}
        onMouseDown={startResize}
        data-testid="chart-assistant-resize-handle"
      />
      <Stack pl="md" gap="sm">
        <Group justify="space-between" wrap="nowrap">
          <Text size="sm" fw={600}>
            AI assistant
          </Text>
          <ActionIcon
            variant="subtle"
            size="sm"
            aria-label="Close AI assistant"
            onClick={onClose}
          >
            <IconX size={16} />
          </ActionIcon>
        </Group>
        <Text size="xs" c="dimmed">
          Describe the chart you want. It replaces the current chart, and you
          can undo it.
        </Text>
        {/* eslint-disable-next-line react-hooks/refs */}
        <form onSubmit={handleSubmit(onSubmit)}>
          <Stack gap="xs">
            <SourceSelectControlled
              size="xs"
              control={control}
              name="source"
              data-testid="source-selector"
              allowedSourceKinds={[SourceKind.Log, SourceKind.Trace]}
            />
            <InputControlled
              autoFocus
              placeholder="ex. Error counts by service over last 2 hours"
              data-testid="save-search-name-input"
              control={control}
              name="text"
              rules={{ required: true }}
              size="xs"
            />
            <Group justify="flex-end">
              {chartAssistant.isPending ? (
                <Loader size="xs" type="dots" />
              ) : (
                <Button type="submit" size="xs" variant="primary">
                  Generate
                </Button>
              )}
            </Group>
          </Stack>
        </form>
      </Stack>
    </Box>
  );
}
