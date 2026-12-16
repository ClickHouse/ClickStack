import * as React from 'react';
import { useRouter } from 'next/router';
import { Spotlight, SpotlightActionData } from '@mantine/spotlight';
import { IconLayout, IconLogs, IconSearch } from '@tabler/icons-react';

import { IS_K8S_DASHBOARD_ENABLED } from './config';
import { useDashboards } from './dashboard';
import { useSavedSearches } from './savedSearch';
import { useMenuSpotlightActions } from './spotlightMenuActions';
import { useSettingsSpotlightActions } from './spotlightSettingsActions';

import '@mantine/spotlight/styles.css';

export const useSpotlightActions = () => {
  const router = useRouter();

  const { data: logViewsData } = useSavedSearches();
  const { data: dashboardsData } = useDashboards();
  const menuActions = useMenuSpotlightActions();
  const settingsActions = useSettingsSpotlightActions();

  const actions = React.useMemo<SpotlightActionData[]>(() => {
    const logViews = logViewsData ?? [];
    const dashboards = dashboardsData ?? [];

    const logViewActions: SpotlightActionData[] = [];

    // Saved searches
    logViews.forEach(logView => {
      logViewActions.push({
        id: logView.id,
        group: 'Saved searches',
        leftSection: <IconLogs size={16} />,
        label: logView.name,
        keywords: ['search', 'log', 'saved'],
        onClick: () => {
          router.push(`/search/${logView.id}`);
        },
      });
    });

    // Dashboards
    dashboards.forEach(dashboard => {
      logViewActions.push({
        id: dashboard.id,
        group: 'Dashboards',
        leftSection: <IconLayout size={16} />,
        label: dashboard.name,
        keywords: ['dashboard'],
        onClick: () => {
          router.push(`/dashboards/${dashboard.id}`);
        },
      });
    });

    // Preset dashboards
    const presetDashboards = [
      {
        id: 'preset-services',
        label: 'Services',
        description: 'Monitor HTTP endpoints, latency, and error rates',
        href: '/services',
        keywords: ['preset', 'dashboard', 'http', 'latency', 'errors'],
      },
      {
        id: 'preset-clickhouse',
        label: 'ClickHouse',
        description: 'ClickHouse cluster health and query performance',
        href: '/clickhouse',
        keywords: ['preset', 'dashboard', 'database', 'queries'],
      },
      ...(IS_K8S_DASHBOARD_ENABLED
        ? [
            {
              id: 'preset-kubernetes',
              label: 'Kubernetes',
              description: 'Kubernetes cluster monitoring and pod health',
              href: '/kubernetes',
              keywords: ['preset', 'dashboard', 'k8s', 'pods', 'cluster'],
            },
          ]
        : []),
      {
        id: 'preset-llm',
        label: 'LLM',
        description: 'LLM calls, token usage, cost, and latency by model',
        href: '/llm',
        keywords: ['preset', 'dashboard', 'ai', 'genai', 'tokens', 'cost'],
      },
    ];

    presetDashboards.forEach(preset => {
      logViewActions.push({
        id: preset.id,
        group: 'Preset dashboards',
        leftSection: <IconLayout size={16} />,
        label: preset.label,
        description: preset.description,
        keywords: preset.keywords,
        onClick: () => {
          router.push(preset.href);
        },
      });
    });

    logViewActions.push(...menuActions, ...settingsActions);

    return logViewActions;
  }, [logViewsData, dashboardsData, router, menuActions, settingsActions]);

  return { actions };
};

export const HDXSpotlightProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const { actions } = useSpotlightActions();

  return (
    <div className="notranslate" translate="no">
      {children}
      <Spotlight
        shortcut="mod + K"
        searchProps={{
          leftSection: <IconSearch size={16} />,
          placeholder: 'Search',
        }}
        nothingFound="Nothing found"
        zIndex={200001} // above the autocomplete
        tagsToIgnore={[]}
        highlightQuery
        actions={actions}
        limit={7}
        scrollable
      />
    </div>
  );
};
