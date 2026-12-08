import { ActionIcon, Tooltip } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';

interface HiddenSeriesIndicatorProps {
  hiddenSeriesCount: number;
  renderedSeriesCount: number;
  /** Rendered series past the chart's draw cap: loaded but not drawn. */
  undrawnSeriesCount?: number;
  /** Render every series, bypassing the cap. Omit to keep the notice passive. */
  onLoadAll?: () => void;
  /** Set when every series is loaded and `onLoadAll` only draws more, up to this many. */
  loadAllDrawCount?: number;
  /** How to reduce cardinality when "load all" isn't offered. Defaults to SQL advice. */
  reduceCardinalityHint?: string;
}

const DEFAULT_REDUCE_CARDINALITY_HINT =
  'Add a stricter GROUP BY, a WHERE filter, or a series limit to reduce cardinality.';

/**
 * Warns that the chart returned more series than the client renders. The
 * transform caps series to protect memory and the chart caps how many it draws;
 * this surfaces both and, when `onLoadAll` is provided, lets the user load all
 * of them anyway.
 */
export default function HiddenSeriesIndicator({
  hiddenSeriesCount,
  renderedSeriesCount,
  undrawnSeriesCount = 0,
  onLoadAll,
  loadAllDrawCount,
  reduceCardinalityHint = DEFAULT_REDUCE_CARDINALITY_HINT,
}: HiddenSeriesIndicatorProps) {
  if (hiddenSeriesCount + undrawnSeriesCount <= 0) {
    return null;
  }

  const total = renderedSeriesCount + hiddenSeriesCount;
  const shown = renderedSeriesCount - undrawnSeriesCount;
  const loadAllAction =
    loadAllDrawCount == null
      ? `Load all ${total.toLocaleString()}`
      : loadAllDrawCount >= renderedSeriesCount
        ? `Draw all ${loadAllDrawCount.toLocaleString()}`
        : `Draw the top ${loadAllDrawCount.toLocaleString()}`;
  const label =
    `This query returned ${total.toLocaleString()} series. ` +
    `${(total - shown).toLocaleString()} low-value series were hidden to keep the page responsive; ` +
    `showing the top ${shown.toLocaleString()} by peak value. ` +
    (onLoadAll
      ? `Click to ${loadAllAction.toLowerCase()} (may be slow).`
      : reduceCardinalityHint);

  const icon = (
    <IconAlertTriangle size={16} color="var(--color-text-warning)" />
  );

  return (
    <Tooltip multiline maw={500} label={label}>
      {onLoadAll ? (
        <ActionIcon
          variant="subtle"
          size="sm"
          onClick={onLoadAll}
          // Toolbar sits in react-grid-layout's drag subtree; stop propagation
          // (as ChartContainer does) so a click doesn't start a tile drag.
          onMouseDown={e => e.stopPropagation()}
          aria-label={`${loadAllAction} series`}
        >
          {icon}
        </ActionIcon>
      ) : (
        icon
      )}
    </Tooltip>
  );
}
