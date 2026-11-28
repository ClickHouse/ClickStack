import { useCallback, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Head from 'next/head';
import Link from 'next/link';
import { parseAsJson, parseAsString, useQueryState } from 'nuqs';
import { useHotkeys } from 'react-hotkeys-hook';
import { SavedChartConfig } from '@hyperdx/common-utils/dist/types';
import {
  Anchor,
  Box,
  Button,
  Flex,
  Group,
  Kbd,
  Skeleton,
  Stack,
  Text,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconLayoutSidebarRight } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';

import api from '@/api';
import { usePageTitle } from '@/brand';
import { DEFAULT_CHART_CONFIG } from '@/ChartUtils';
import {
  ChartAssistantPanel,
  ChartAssistantUnavailableAlert,
} from '@/components/ChartAssistant/ChartAssistant';
import EditTimeChartForm from '@/components/DBEditTimeChartForm';
import { IS_ALERT_DETAILS_ENABLED } from '@/config';
import { useAlertSeededChartConfig } from '@/hooks/useAlertSeededChartConfig';
import { useResolvedSourceParam } from '@/hooks/useResolvedSourceParam';
import { withAppNavForSurface } from '@/layout';
import { useSources } from '@/source';
import { useDefaultTimeRange, useNewTimeQuery } from '@/timeQuery';
import { buildInlineAlertPayload } from '@/utils/alerts';
import { getApiErrorMessage } from '@/utils/apiErrors';

import OnboardingModal from './components/OnboardingModal';

// Autocomplete can focus on column/map keys

// Sampled field discovery and full field discovery

const DEFAULT_INTERVAL = 'Past 1h';

function DBChartExplorerPage() {
  const defaultTimeRange = useDefaultTimeRange(DEFAULT_INTERVAL);
  const title = usePageTitle('Chart Explorer');
  const {
    searchedTimeRange,
    displayedTimeInputValue,
    setDisplayedTimeInputValue,
    onSearch,
    onTimeRangeSelect,
  } = useNewTimeQuery({
    initialDisplayValue: DEFAULT_INTERVAL,
    initialTimeRange: defaultTimeRange,
    // showRelativeInterval: isLive,
  });

  const submitRef = useRef<(() => void) | undefined>(undefined);
  const { data: sources } = useSources();
  const { data: me } = api.useMe();
  const queryClient = useQueryClient();
  const createAlert = api.useCreateAlert();
  const aiAssistantEnabled = me?.aiAssistantEnabled ?? false;
  const [assistantOpened, setAssistantOpened] = useState(false);

  useHotkeys(
    'a',
    () => {
      if (aiAssistantEnabled) setAssistantOpened(v => !v);
    },
    { preventDefault: true },
  );

  const [rawChartConfig, setChartConfig] = useQueryState(
    'config',
    parseAsJson<SavedChartConfig>().withDefault({
      ...DEFAULT_CHART_CONFIG,
      source: sources?.[0]?.id ?? '',
      connection: sources?.[0]?.connection,
    }),
  );

  // Opens the explorer on an inline alert's persisted query. `history:
  // 'replace'` so the transient param doesn't leave a back-button step that
  // would re-seed over the user's edits.
  const [alertId, setAlertId] = useQueryState(
    'alertId',
    parseAsString.withOptions({ history: 'replace' }),
  );
  const clearAlertId = useCallback(() => {
    setAlertId(null);
  }, [setAlertId]);
  const isSeedingFromAlert = useAlertSeededChartConfig({
    alertId,
    setChartConfig,
    clearAlertId,
  });

  // `config.source` accepts a source name as well as a source ID. Resolve to a source object here.
  const { source: paramSource } = useResolvedSourceParam(rawChartConfig.source);

  const chartConfig = useMemo(() => {
    if (!rawChartConfig.source) return rawChartConfig;
    return { ...rawChartConfig, source: paramSource?.id ?? '' };
  }, [rawChartConfig, paramSource?.id]);

  // Creates an alert that carries this chart's config (an inline alert), with
  // no saved search or dashboard tile behind it. The alert is dropped from the
  // explorer's config afterwards: it now lives on the alert document, and
  // leaving it in the URL would offer to create a second copy.
  const onSaveAlert = useCallback(
    async (config: SavedChartConfig) => {
      const payload = buildInlineAlertPayload(config);
      if (payload == null) return;

      try {
        const { data: created } = await createAlert.mutateAsync(payload);
        queryClient.invalidateQueries({ queryKey: api.getAlertsQueryKey() });
        setChartConfig({ ...config, alert: undefined });
        notifications.show({
          color: 'green',
          message: (
            <>
              Alert created.{' '}
              <Anchor
                component={Link}
                href={
                  IS_ALERT_DETAILS_ENABLED && created?.id
                    ? `/alerts/${created.id}`
                    : '/alerts'
                }
                inherit
                underline="always"
              >
                View alert
              </Anchor>
            </>
          ),
          autoClose: 5000,
        });
      } catch (error) {
        console.error('Failed to create alert:', error);
        notifications.show({
          color: 'red',
          title: 'Error creating alert',
          // The API validates more than the editor can (raw SQL templates,
          // source/connection ownership, formula references), so its reason is
          // usually the only thing that says what to fix.
          message: await getApiErrorMessage(error, 'Failed to create alert.'),
          autoClose: 5000,
        });
      }
    },
    [createAlert, queryClient, setChartConfig],
  );

  return (
    <Box data-testid="chart-explorer-page" p="sm">
      <Head>
        <title>{title}</title>
      </Head>
      <OnboardingModal />
      <ChartAssistantUnavailableAlert aiAssistantEnabled={aiAssistantEnabled} />
      <Flex align="flex-start" gap="md">
        <Box flex={1} miw={0}>
          {/* Held back until an `alertId` seed resolves: the form auto-runs once
              on mount, and mounting it early would run the default config and
              then swap the query out from under the result. */}
          {isSeedingFromAlert ? (
            <Stack gap="md" data-testid="chart-explorer-loading">
              <Skeleton h={32} w="40%" />
              <Skeleton h={320} w="100%" />
            </Stack>
          ) : (
            <EditTimeChartForm
              data-testid="chart-explorer-form"
              chartConfig={chartConfig}
              setChartConfig={config => {
                setChartConfig(config);
              }}
              dateRange={searchedTimeRange}
              setDisplayedTimeInputValue={setDisplayedTimeInputValue}
              displayedTimeInputValue={displayedTimeInputValue}
              onTimeRangeSearch={onSearch}
              onTimeRangeSelect={onTimeRangeSelect}
              submitRef={submitRef}
              showChartName={false}
              autoRun
              enableAlerts
              onSaveAlert={onSaveAlert}
              saveAlertLabel="Create alert"
              isSavingAlert={createAlert.isPending}
              headerActions={
                aiAssistantEnabled ? (
                  <Button
                    onClick={() => setAssistantOpened(o => !o)}
                    size="xs"
                    variant="subtle"
                    leftSection={<IconLayoutSidebarRight size={14} />}
                    aria-expanded={assistantOpened}
                  >
                    <Group gap="xs">
                      <Text size="xxs">AI assistant</Text>
                      <Kbd size="xs">A</Kbd>
                    </Group>
                  </Button>
                ) : undefined
              }
            />
          )}
        </Box>
        {assistantOpened && aiAssistantEnabled && (
          <ChartAssistantPanel
            currentConfig={rawChartConfig}
            searchedTimeRange={searchedTimeRange}
            setConfig={setChartConfig}
            onTimeRangeSelect={onTimeRangeSelect}
            submitRef={submitRef}
            onClose={() => setAssistantOpened(false)}
          />
        )}
      </Flex>
    </Box>
  );
}

const DBChartExplorerPageDynamic = dynamic(async () => DBChartExplorerPage, {
  ssr: false,
});

// @ts-expect-error next/dynamic component type does not include the getLayout static
DBChartExplorerPageDynamic.getLayout = withAppNavForSurface('chart-explorer');

export default DBChartExplorerPageDynamic;
