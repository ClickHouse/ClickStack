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
  Kbd,
  Loader,
  Popover,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconInfoCircle, IconSparkles } from '@tabler/icons-react';

import { useBrandDisplayName } from '@/brand';
import { InputControlled } from '@/components/InputControlled';
import { SourceSelectControlled } from '@/components/SourceSelect';
import { useChartAssistant } from '@/hooks/ai';
import { useLocalStorage } from '@/utils';

const POPOVER_WIDTH = 360;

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

export interface ChartAssistantPopoverProps {
  currentConfig: SavedChartConfig;
  searchedTimeRange: [Date, Date];
  setConfig: (config: SavedChartConfig) => void;
  onTimeRangeSelect: (start: Date, end: Date) => void;
  submitRef: RefObject<(() => void) | undefined>;
  opened: boolean;
  onOpenChange: (opened: boolean) => void;
}

/**
 * Generates a chart from a prompt, from a sparkles button in the page header.
 * The generated chart replaces the current one, so the notification after a
 * successful generation offers to restore the previous chart and time range.
 */
export function ChartAssistantPopover({
  currentConfig,
  searchedTimeRange,
  setConfig,
  onTimeRangeSelect,
  submitRef,
  opened,
  onOpenChange,
}: ChartAssistantPopoverProps) {
  const { control, handleSubmit, reset } = useForm<ChartAssistantFormValues>({
    defaultValues: {
      text: '',
      source: '',
    },
  });
  const chartAssistant = useChartAssistant();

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
          reset();
          onOpenChange(false);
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
    <Popover
      opened={opened}
      onChange={onOpenChange}
      position="bottom-end"
      width={POPOVER_WIDTH}
      shadow="md"
    >
      <Popover.Target>
        <Tooltip
          disabled={opened}
          label={
            <Group gap="xs">
              <Text size="xs">AI assistant</Text>
              <Kbd size="xs">A</Kbd>
            </Group>
          }
        >
          <ActionIcon
            variant="secondary"
            size="input-xs"
            aria-label="AI assistant"
            aria-expanded={opened}
            data-testid="chart-assistant-button"
            onClick={() => onOpenChange(!opened)}
          >
            <IconSparkles size={16} />
          </ActionIcon>
        </Tooltip>
      </Popover.Target>
      <Popover.Dropdown data-testid="chart-assistant-panel">
        <Stack gap="sm">
          <Text size="sm" fw={600}>
            AI assistant
          </Text>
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
      </Popover.Dropdown>
    </Popover>
  );
}
