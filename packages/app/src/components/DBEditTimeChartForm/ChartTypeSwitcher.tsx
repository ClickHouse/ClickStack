import { Control, Controller } from 'react-hook-form';
import { isTimeSeriesDisplayType } from '@hyperdx/common-utils/dist/core/utils';
import { DisplayType } from '@hyperdx/common-utils/dist/types';
import { Flex, SegmentedControl, Text, Tooltip } from '@mantine/core';
import {
  IconBracketsContain,
  IconChartBar,
  IconChartLine,
  IconChartPie,
  IconGrid3x3,
  IconList,
  IconMarkdown,
  IconNumbers,
  IconTable,
} from '@tabler/icons-react';

import { ChartEditorFormState } from '@/components/ChartEditor/types';
import { EDITOR_INPUT_HEIGHTS } from '@/components/editorInputHeights';

const CHART_TYPE_OPTIONS: {
  value: DisplayType;
  label: string;
  Icon: typeof IconChartLine;
}[] = [
  { value: DisplayType.Line, label: 'Time Series', Icon: IconChartLine },
  { value: DisplayType.Table, label: 'Table', Icon: IconTable },
  { value: DisplayType.Number, label: 'Number', Icon: IconNumbers },
  { value: DisplayType.Bar, label: 'Bar', Icon: IconChartBar },
  { value: DisplayType.Pie, label: 'Pie', Icon: IconChartPie },
  { value: DisplayType.Search, label: 'Search', Icon: IconList },
  { value: DisplayType.Heatmap, label: 'Heatmap', Icon: IconGrid3x3 },
  {
    value: DisplayType.EventPatterns,
    label: 'Patterns',
    Icon: IconBracketsContain,
  },
  { value: DisplayType.Markdown, label: 'Markdown', Icon: IconMarkdown },
];

/**
 * Chart type as an icon strip: the selected type also shows its name, and the
 * others name themselves in a tooltip.
 */
export function ChartTypeSwitcher({
  control,
  isDashboardForm,
}: {
  control: Control<ChartEditorFormState>;
  isDashboardForm: boolean;
}) {
  return (
    <Controller
      control={control}
      name="displayType"
      render={({ field: { onChange, value } }) => {
        const selectedType = isTimeSeriesDisplayType(value)
          ? DisplayType.Line
          : value;
        // Markdown tiles are a dashboard feature; the explorer has no place to
        // save one, so only offer it on dashboard forms (or keep it when the
        // current value already is markdown).
        const options = CHART_TYPE_OPTIONS.filter(
          option =>
            option.value !== DisplayType.Markdown ||
            isDashboardForm ||
            value === DisplayType.Markdown,
        );
        return (
          <SegmentedControl
            aria-label="Chart type"
            data-testid="chart-type-input"
            h={`${EDITOR_INPUT_HEIGHTS.xs}px`}
            value={selectedType}
            onChange={v => {
              // Line, stacked bar and stacked line share one "Time Series"
              // option, so picking it must not reset a stacked variant.
              if (v === DisplayType.Line && isTimeSeriesDisplayType(value))
                return;
              onChange(v);
            }}
            data={options.map(({ value: optionValue, label, Icon }) => {
              const selected = optionValue === selectedType;
              return {
                value: optionValue,
                label: (
                  <Tooltip label={label} disabled={selected} openDelay={300}>
                    <Flex
                      align="center"
                      gap={6}
                      aria-label={label}
                      data-testid={`chart-type-option-${optionValue}`}
                      data-selected={selected}
                    >
                      <Icon size={16} />
                      {selected && (
                        <Text size="sm" fw={600} lh={1}>
                          {label}
                        </Text>
                      )}
                    </Flex>
                  </Tooltip>
                ),
              };
            })}
          />
        );
      }}
    />
  );
}
