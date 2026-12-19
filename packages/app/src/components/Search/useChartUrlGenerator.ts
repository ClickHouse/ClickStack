import { useCallback } from 'react';
import { Metadata } from '@hyperdx/common-utils/dist/core/metadata';
import { renderWhereExpressionStr } from '@hyperdx/common-utils/dist/core/renderChartConfig';
import {
  AggregateFunction,
  BuilderChartConfig,
  TSource,
} from '@hyperdx/common-utils/dist/types';

import { useMetadataWithSettings } from '@/hooks/useMetadata';
import { SearchConfig } from '@/types';

import { buildChartUrl } from './utils';

type ChartSearchConfig = Pick<
  SearchConfig,
  'where' | 'whereLanguage' | 'filters'
>;

/** What the search renders Lucene against. */
type LuceneRenderContext = Pick<
  BuilderChartConfig,
  | 'from'
  | 'connection'
  | 'implicitColumnExpression'
  | 'bodyExpression'
  | 'useTextIndexForImplicitColumn'
>;

/**
 * The search with its Lucene conditions rendered as SQL, when a chart would
 * otherwise have to split them from SQL ones: a series condition takes one
 * language. Returns the search unchanged when there's nothing to merge.
 */
async function toSqlWhenMixed(
  searchConfig: ChartSearchConfig,
  extraSqlCondition: string | undefined,
  context: LuceneRenderContext,
  metadata: Metadata,
): Promise<ChartSearchConfig> {
  const filters = searchConfig.filters ?? [];
  const hasWhere = !!searchConfig.where?.trim();
  const isLuceneWhere = hasWhere && searchConfig.whereLanguage !== 'sql';
  const hasLucene = isLuceneWhere || filters.some(f => f.type === 'lucene');
  const hasSql =
    (hasWhere && !isLuceneWhere) ||
    !!extraSqlCondition ||
    filters.some(f => f.type !== 'lucene');
  if (!hasLucene || !hasSql) {
    return searchConfig;
  }

  const render = (condition: string) =>
    renderWhereExpressionStr({
      condition,
      language: 'lucene',
      metadata,
      from: context.from,
      implicitColumnExpression: context.implicitColumnExpression,
      bodyExpression: context.bodyExpression,
      useTextIndexForImplicitColumn: context.useTextIndexForImplicitColumn,
      connectionId: context.connection,
    });

  const [where, ...renderedFilters] = await Promise.all([
    isLuceneWhere ? render(searchConfig.where ?? '') : searchConfig.where,
    ...filters.map(async filter =>
      filter.type === 'lucene' && filter.condition.trim()
        ? { type: 'sql' as const, condition: await render(filter.condition) }
        : filter,
    ),
  ]);
  return {
    where,
    whereLanguage: isLuceneWhere ? 'sql' : searchConfig.whereLanguage,
    filters: renderedFilters,
  };
}

/**
 * The search page's `generateChartUrl` for the row side panel. The searched
 * where clause, filters, and any extra condition all go on the chart's series
 * condition, converting Lucene to SQL as the search renders it when they mix.
 */
export function useChartUrlGenerator({
  searchConfig,
  luceneRenderContext,
  searchedSourceId,
  searchedTimeRange,
}: {
  searchConfig: ChartSearchConfig;
  luceneRenderContext: LuceneRenderContext | undefined;
  searchedSourceId: string | undefined;
  searchedTimeRange: [Date, Date];
}) {
  const metadata = useMetadataWithSettings();

  return useCallback(
    async ({
      aggFn,
      field,
      groupBy,
      source,
      condition,
    }: {
      aggFn: AggregateFunction;
      field: string;
      groupBy: string[];
      source?: TSource;
      condition?: string;
    }) => {
      let searchedConfig = searchConfig;
      const isSearchedSource = source == null || source.id === searchedSourceId;
      if (isSearchedSource && luceneRenderContext != null) {
        try {
          searchedConfig = await toSqlWhenMixed(
            searchConfig,
            condition,
            luceneRenderContext,
            metadata,
          );
        } catch (e) {
          // buildChartUrl still applies both, with the SQL conditions on the
          // chart-level where.
          console.warn('Could not render the search as SQL for a chart', e);
        }
      }
      return buildChartUrl({
        aggFn,
        valueExpression: field,
        groupBy,
        source,
        condition,
        searchedConfig,
        searchedSourceId,
        searchedTimeRange,
      });
    },
    [
      searchConfig,
      luceneRenderContext,
      searchedSourceId,
      searchedTimeRange,
      metadata,
    ],
  );
}
