import { useCallback, useMemo, useState } from 'react';
import type { ColumnMetaType } from '@hyperdx/common-utils/dist/clickhouse';
import type { AdhocConditionEntry } from '@hyperdx/common-utils/dist/filters';
import type {
  ChartConfigWithOptTimestamp,
  NumberFormat,
} from '@hyperdx/common-utils/dist/types';

import {
  type CategoricalChartEntry,
  inferGroupColumns,
  inferValueColumns,
} from '@/ChartUtils';
import { useCrossChartPinDismiss } from '@/components/DBTimeChart/crossChartPin';
import { getSeriesFilterEntries } from '@/components/DBTimeChart/searchUrl';
import { useResultColumnFilterKeys } from '@/hooks/useResultColumnFilterKeys';
import type { TileFilterHandler } from '@/types';
import { getQueryShape } from '@/utils/chartConfig';

/**
 * The ad hoc filter entries that select one pie slice or bar, or undefined
 * when it can't be filtered on.
 */
export function getCategoricalSeriesFilters({
  entry,
  meta,
  filterKeyByColumn,
  promqlSeriesLabels,
}: {
  entry: Pick<CategoricalChartEntry, 'groupValues'> | undefined;
  meta: ColumnMetaType[];
  filterKeyByColumn: ReadonlyMap<string, string>;
  promqlSeriesLabels?: Record<string, Record<string, string>>;
}): AdhocConditionEntry[] | undefined {
  const groupColumns = inferGroupColumns(meta)?.map(({ name }) => name) ?? [];
  const valueColumn = inferValueColumns(meta, new Set())?.[0]?.name;
  // A column left out of the label, e.g. a numeric or DateTime group-by,
  // would leave the entries matching more than the slice.
  const hasUnlabelledColumn = meta.some(
    ({ name }) => name !== valueColumn && !groupColumns.includes(name),
  );
  if (hasUnlabelledColumn) return undefined;
  return getSeriesFilterEntries({
    line: entry,
    groupColumns,
    filterKeyByColumn,
    promqlSeriesLabels,
  });
}

/**
 * Click-to-filter for pie and bar charts: clicking a filterable entry pins a
 * tooltip with its filter / exclude actions. Entries are keyed by index, as
 * labels can repeat (e.g. NULL and '' both render as '').
 */
export function useCategoricalChartFilters({
  config,
  meta,
  promqlSeriesLabels,
  chartData,
  numberFormat,
  onFilter,
}: {
  config: ChartConfigWithOptTimestamp;
  meta: ColumnMetaType[] | undefined;
  promqlSeriesLabels?: Record<string, Record<string, string>>;
  chartData: CategoricalChartEntry[];
  numberFormat?: NumberFormat;
  onFilter?: TileFilterHandler;
}) {
  const filterKeyByColumn = useResultColumnFilterKeys({
    config,
    meta,
    enabled: !!onFilter && !promqlSeriesLabels,
  });

  const getSeriesFilters = useCallback(
    (dataKey: string | undefined) =>
      onFilter && meta && dataKey != null
        ? getCategoricalSeriesFilters({
            entry: chartData[Number(dataKey)],
            meta,
            filterKeyByColumn,
            promqlSeriesLabels,
          })
        : undefined,
    [onFilter, meta, chartData, filterKeyByColumn, promqlSeriesLabels],
  );
  const isEntryFilterable = useCallback(
    (index: number) => !!getSeriesFilters(String(index))?.length,
    [getSeriesFilters],
  );

  const queryShape = useMemo(
    () => JSON.stringify(getQueryShape(config)),
    [config],
  );
  const [pinned, setPinned] = useState<{
    index: number;
    label: string;
    queryShape: string;
    viewportX: number;
    viewportY: number;
  }>();
  // Like the time chart's, a pin belongs to the query it was opened on. Within
  // it, a refetch can reorder or drop entries, so the pin also needs its index
  // to still have its label.
  const pinnedEntry =
    pinned &&
    pinned.queryShape === queryShape &&
    chartData[pinned.index]?.label === pinned.label
      ? chartData[pinned.index]
      : undefined;
  // Cleared rather than hidden, so it can't reopen at stale coordinates when
  // a later refetch brings the entry back.
  if (pinned && !pinnedEntry) setPinned(undefined);

  const pinnedPayload = useMemo(
    () =>
      pinned && pinnedEntry
        ? {
            viewportX: pinned.viewportX,
            viewportY: pinned.viewportY,
            activePayload: [
              {
                dataKey: String(pinned.index),
                name: pinnedEntry.label,
                value: pinnedEntry.value,
                color: pinnedEntry.color,
              },
            ],
          }
        : undefined,
    [pinned, pinnedEntry],
  );
  const dismissPinned = useCallback(() => setPinned(undefined), []);
  const notifyTooltipPinned = useCrossChartPinDismiss(dismissPinned);

  const onEntryClick = useCallback(
    (_entry: unknown, index: number, event: React.MouseEvent) => {
      const entry = chartData[index];
      if (!entry || !isEntryFilterable(index)) return;
      notifyTooltipPinned();
      setPinned({
        index,
        label: entry.label,
        queryShape,
        viewportX: event.clientX,
        viewportY: event.clientY,
      });
    },
    [chartData, isEntryFilterable, notifyTooltipPinned, queryShape],
  );

  return {
    isEntryFilterable,
    onEntryClick,
    isPinned: pinnedPayload != null,
    pinnedTooltipProps: {
      payload: pinnedPayload,
      onDismiss: dismissPinned,
      getSeriesFilters,
      onFilterSeries: onFilter,
      fallbackNumberFormat: numberFormat,
    },
  };
}
