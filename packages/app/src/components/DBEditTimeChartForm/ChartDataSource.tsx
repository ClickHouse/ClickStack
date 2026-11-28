import { useState } from 'react';
import { Control } from 'react-hook-form';
import { isBuilderChartConfig } from '@hyperdx/common-utils/dist/guards';
import {
  ChartConfigWithOptTimestamp,
  SourceKind,
  TSource,
} from '@hyperdx/common-utils/dist/types';
import { Group, Text } from '@mantine/core';

import { ChartEditorFormState } from '@/components/ChartEditor/types';
import MVOptimizationIndicator from '@/components/MaterializedViews/MVOptimizationIndicator';
import SourceSchemaPreview, {
  isSourceSchemaPreviewEnabled,
} from '@/components/SourceSchemaPreview';
import { SourceSelectControlled } from '@/components/SourceSelect';

type ChartDataSourceProps = {
  control: Control<ChartEditorFormState>;
  tableSource?: TSource;
  allowedSourceKinds: SourceKind[];
  activeTab: string;
  chartConfigForExplanations?: ChartConfigWithOptTimestamp;
};

export function ChartDataSource({
  control,
  tableSource,
  allowedSourceKinds,
  activeTab,
  chartConfigForExplanations,
}: ChartDataSourceProps) {
  const [isSourceSchemaPreviewOpen, setIsSourceSchemaPreviewOpen] =
    useState(false);

  return (
    <Group gap="xs" wrap="nowrap">
      <Text pe="md" size="sm">
        Data Source
      </Text>
      <SourceSelectControlled
        size="xs"
        control={control}
        name="source"
        data-testid="source-selector"
        allowedSourceKinds={allowedSourceKinds}
        allowSourceVariables
        onSchemaPreview={() => setIsSourceSchemaPreviewOpen(true)}
        isSchemaPreviewEnabled={isSourceSchemaPreviewEnabled(tableSource)}
      />
      <SourceSchemaPreview
        source={tableSource}
        controlled
        open={isSourceSchemaPreviewOpen}
        onClose={() => setIsSourceSchemaPreviewOpen(false)}
      />
      {tableSource &&
        activeTab !== 'search' &&
        activeTab !== 'heatmap' &&
        activeTab !== 'event_patterns' &&
        chartConfigForExplanations &&
        isBuilderChartConfig(chartConfigForExplanations) && (
          <MVOptimizationIndicator
            source={tableSource}
            config={chartConfigForExplanations}
          />
        )}
    </Group>
  );
}
