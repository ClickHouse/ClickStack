import { Control } from 'react-hook-form';
import { TableConnectionChoice } from '@hyperdx/common-utils/dist/core/metadata';
import { Flex, Text } from '@mantine/core';

import { ChartEditorFormState } from '@/components/ChartEditor/types';
import { EDITOR_INPUT_HEIGHTS } from '@/components/editorInputHeights';
import { SQLInlineEditorControlled } from '@/components/SQLEditor/SQLInlineEditor';

/**
 * The "Group By" label and editor as two grid cells. The parent grid owns the
 * column template, so this renders as a fragment.
 */
export function ChartGroupByInput({
  control,
  connection,
  sourceId,
  dateRange,
  parentRef,
  onSubmit,
}: {
  control: Control<ChartEditorFormState>;
  connection: TableConnectionChoice & { intersectFields?: boolean };
  sourceId?: string;
  dateRange?: [Date, Date];
  parentRef?: HTMLElement | null;
  onSubmit: () => void;
}) {
  return (
    <>
      <Flex h={`${EDITOR_INPUT_HEIGHTS.sm}px`} align="center">
        <Text size="sm" style={{ whiteSpace: 'nowrap' }}>
          Group By
        </Text>
      </Flex>
      <div style={{ minWidth: 200, maxWidth: '100%' }}>
        <SQLInlineEditorControlled
          {...connection}
          parentRef={parentRef}
          sourceId={sourceId}
          dateRange={dateRange}
          control={control}
          name="groupBy"
          placeholder="SQL Columns"
          disableKeywordAutocomplete
          onSubmit={onSubmit}
          enableVariables
        />
      </div>
    </>
  );
}
