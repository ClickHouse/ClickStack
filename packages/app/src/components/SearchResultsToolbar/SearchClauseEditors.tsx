import { TableConnection } from '@hyperdx/common-utils/dist/core/metadata';
import { Group } from '@mantine/core';

import { ColumnsPopover } from './ColumnsPopover';
import { SortPopover } from './SortPopover';
import { type SearchClauses } from './useSearchClauses';

type SearchClauseEditorsProps = {
  clauses: SearchClauses;
  fieldOptions: string[];
  knownColumns: Set<string>;
  tableConnection: TableConnection | undefined;
  sourceId?: string;
  dateRange?: [Date, Date];
};

/** The Columns and Sort buttons on the search results table. */
export function SearchClauseEditors({
  clauses,
  fieldOptions,
  knownColumns,
  tableConnection,
  sourceId,
  dateRange,
}: SearchClauseEditorsProps) {
  return (
    <Group gap="xs" wrap="wrap">
      <ColumnsPopover
        value={clauses.select.value}
        defaultValue={clauses.select.defaultValue}
        dimmed={clauses.select.unset}
        fieldOptions={fieldOptions}
        knownColumns={knownColumns}
        onApply={clauses.applySelect}
        tableConnection={tableConnection}
        sourceId={sourceId}
        dateRange={dateRange}
      />
      <SortPopover
        value={clauses.orderBy.value}
        defaultValue={clauses.orderBy.defaultValue}
        dimmed={clauses.orderBy.unset}
        fieldOptions={fieldOptions}
        onApply={clauses.applyOrderBy}
        tableConnection={tableConnection}
        sourceId={sourceId}
        dateRange={dateRange}
      />
    </Group>
  );
}
