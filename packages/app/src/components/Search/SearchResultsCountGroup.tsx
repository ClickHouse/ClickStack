import { ReactNode } from 'react';
import { BuilderChartConfigWithDateRange } from '@hyperdx/common-utils/dist/types';
import { ActionIcon, Group, Tooltip } from '@mantine/core';
import { IconLayoutSidebarLeftExpand } from '@tabler/icons-react';

import SearchTotalCountChart from '@/components/SearchTotalCountChart';

import { QUERY_KEY_PREFIX } from './utils';

type ExpandFiltersButtonProps = {
  onExpand: () => void;
};

export function ExpandFiltersButton({ onExpand }: ExpandFiltersButtonProps) {
  return (
    <Tooltip label="Show filters" position="bottom">
      <ActionIcon
        variant="subtle"
        size="xs"
        onClick={onExpand}
        aria-label="Show filters"
      >
        <IconLayoutSidebarLeftExpand size={14} />
      </ActionIcon>
    </Tooltip>
  );
}

type SearchResultsCountGroupProps = {
  isFilterSidebarCollapsed: boolean;
  onExpandFilters: () => void;
  totalCountConfig: BuilderChartConfigWithDateRange;
  enableParallelQueries?: boolean;
  groupBy?: ReactNode;
  stats?: ReactNode;
};

export function SearchResultsCountGroup({
  isFilterSidebarCollapsed,
  onExpandFilters,
  totalCountConfig,
  enableParallelQueries,
  groupBy,
  stats,
}: SearchResultsCountGroupProps) {
  return (
    <Group gap="sm" align="center">
      {isFilterSidebarCollapsed && (
        <ExpandFiltersButton onExpand={onExpandFilters} />
      )}
      {groupBy}
      <SearchTotalCountChart
        config={totalCountConfig}
        queryKeyPrefix={QUERY_KEY_PREFIX}
        enableParallelQueries={enableParallelQueries}
      />
      {stats}
    </Group>
  );
}
