import * as React from 'react';
import { useRouter } from 'next/router';
import { SpotlightActionData } from '@mantine/spotlight';
import {
  IconActivityHeartbeat,
  IconBell,
  IconChartLine,
  IconDeviceFloppy,
  IconDeviceLaptop,
  IconGridDots,
  IconHelpCircle,
  IconLayoutGrid,
  IconLogs,
  IconSitemap,
  IconTemplate,
  IconUpload,
} from '@tabler/icons-react';

import { useBrandDisplayName, useLogomark } from './brand';
import { IS_LOCAL_MODE } from './config';

const GROUP_MENU = 'Menu';

type MenuPage = {
  id: string;
  label: string;
  description: string;
  href: string;
  icon: React.ReactNode;
  keywords?: string[];
  cloudOnly?: boolean;
};

const MENU_PAGES: MenuPage[] = [
  {
    id: 'search',
    label: 'Search',
    description: 'Start a new search',
    href: '/search',
    icon: <IconLogs size={16} />,
    keywords: ['log', 'events', 'logs'],
  },
  {
    id: 'saved-searches',
    label: 'Saved searches',
    description: 'Browse all saved searches',
    href: '/search/list',
    icon: <IconDeviceFloppy size={16} />,
    keywords: ['search', 'log', 'saved', 'list'],
  },
  {
    id: 'chart-explorer',
    label: 'Chart explorer',
    description: 'Explore your data',
    href: '/chart',
    icon: <IconChartLine size={16} />,
    keywords: ['graph', 'metrics'],
  },
  {
    id: 'dashboards',
    label: 'Dashboards',
    description: 'Browse all dashboards',
    href: '/dashboards/list',
    icon: <IconLayoutGrid size={16} />,
    keywords: ['dashboard', 'list'],
  },
  {
    id: 'new-dashboard',
    label: 'New dashboard',
    description: 'Create a new dashboard',
    href: '/dashboards',
    icon: <IconGridDots size={16} />,
    keywords: ['graph'],
  },
  {
    id: 'dashboard-templates',
    label: 'Dashboard templates',
    description: 'Create a dashboard from a template',
    href: '/dashboards/templates',
    icon: <IconTemplate size={16} />,
    keywords: ['dashboard', 'template', 'new'],
  },
  {
    id: 'import-dashboard',
    label: 'Import dashboard',
    description: 'Create a dashboard from a JSON file',
    href: '/dashboards/import',
    icon: <IconUpload size={16} />,
    keywords: ['dashboard', 'json', 'upload'],
  },
  {
    id: 'sessions',
    label: 'Client sessions',
    description: 'View client sessions',
    href: '/sessions',
    icon: <IconDeviceLaptop size={16} />,
    keywords: ['browser', 'web'],
  },
  {
    id: 'service-map',
    label: 'Service map',
    description: 'See how your services call each other',
    href: '/service-map',
    icon: <IconSitemap size={16} />,
    keywords: ['topology', 'dependencies', 'graph', 'traces'],
  },
  {
    id: 'alerts',
    label: 'Alerts',
    description: 'View and manage alerts',
    href: '/alerts',
    icon: <IconBell size={16} />,
    // The alerts page needs the API; AppNav hides its link in local mode too.
    cloudOnly: true,
  },
  {
    id: 'service-health',
    label: 'Service health',
    description: 'HTTP, database, and infrastructure metrics',
    href: '/services',
    icon: <IconActivityHeartbeat size={16} />,
  },
];

export const useMenuSpotlightActions = (): SpotlightActionData[] => {
  const router = useRouter();
  const brandName = useBrandDisplayName();
  const logomark = useLogomark({ size: 16 });

  return React.useMemo<SpotlightActionData[]>(
    () => [
      ...MENU_PAGES.filter(page => !page.cloudOnly || !IS_LOCAL_MODE).map(
        page => ({
          id: page.id,
          group: GROUP_MENU,
          leftSection: page.icon,
          label: page.label,
          description: page.description,
          keywords: page.keywords,
          onClick: () => {
            router.push(page.href);
          },
        }),
      ),
      {
        id: 'documentation',
        group: GROUP_MENU,
        leftSection: <IconHelpCircle size={16} />,
        label: 'Documentation',
        keywords: ['help', 'docs'],
        onClick: () => {
          router.push(
            'https://clickhouse.com/docs/use-cases/observability/clickstack',
          );
        },
      },
      {
        id: 'cloud',
        group: GROUP_MENU,
        leftSection: logomark,
        label: `${brandName} Cloud`,
        description: `Ready to use ${brandName} Cloud? Get started for free.`,
        keywords: ['account', 'profile'],
        onClick: () => {
          router.push(
            'https://clickhouse.com/docs/use-cases/observability/clickstack/getting-started#deploy-with-clickhouse-cloud',
          );
        },
      },
    ],
    [brandName, logomark, router],
  );
};
