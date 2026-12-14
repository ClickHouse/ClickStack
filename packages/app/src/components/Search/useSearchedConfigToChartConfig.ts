import { useMemo } from 'react';
import { buildSearchChartConfig } from '@hyperdx/common-utils/dist/core/searchChartConfig';
import { DisplayType, SourceKind } from '@hyperdx/common-utils/dist/types';

import { useSource } from '@/source';
import { SearchConfig } from '@/types';

import { useDefaultOrderBy } from './useDefaultOrderBy';

/**
 * Takes in a input search config (user edited search config) and a default search config (saved search or source default config)
 * and returns a chart config.
 */
export function useSearchedConfigToChartConfig(
  { select, source, whereLanguage, where, filters, orderBy }: SearchConfig,
  defaultSearchConfig?: Partial<SearchConfig>,
) {
  const { data: sourceObj, isLoading } = useSource({
    id: source,
    kinds: [SourceKind.Log, SourceKind.Trace],
  });
  const defaultOrderBy = useDefaultOrderBy(source);

  return useMemo(() => {
    if (sourceObj != null) {
      const resolvedOrderBy =
        orderBy || defaultSearchConfig?.orderBy || defaultOrderBy;

      const chartConfig = buildSearchChartConfig(sourceObj, {
        where,
        whereLanguage,
        filters,
        select: select || defaultSearchConfig?.select || null,
        displayType: DisplayType.Search,
        ...(resolvedOrderBy != null ? { orderBy: resolvedOrderBy } : {}),
      });

      return {
        data: chartConfig,
      };
    }

    return { data: null, isLoading };
  }, [
    sourceObj,
    isLoading,
    select,
    filters,
    defaultSearchConfig,
    where,
    whereLanguage,
    defaultOrderBy,
    orderBy,
  ]);
}
