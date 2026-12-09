import { SQL_QUERY_FILTER_VALUES_LIMIT } from '@hyperdx/common-utils/dist/filters';
import { Stack, Text } from '@mantine/core';

import { SQLPreview } from '@/components/ChartSQLPreview';
import { QueryPreviewAccordion } from '@/components/DBEditTimeChartForm/QueryPreviewAccordion';
import {
  SqlQueryFilterPreviewOptions,
  useSqlQueryFilterGeneratedSql,
} from '@/hooks/useSqlQueryFilterGeneratedSql';

/** The previewed values query with variables and macros filled in. */
export const SqlQueryFilterGeneratedSql = (
  props: SqlQueryFilterPreviewOptions,
) => {
  const { data: sql } = useSqlQueryFilterGeneratedSql(props);

  if (sql == null) {
    return null;
  }

  return (
    <div data-testid="filter-sql-generated-sql">
      {/* Flush with the form's other fields */}
      <QueryPreviewAccordion
        value="generated-sql"
        label="Generated SQL"
        variant="noPadding"
      >
        <Stack gap="xs">
          <Text size="xs" c="dimmed">
            The dropdown wraps your query to list the distinct values of its
            first column, as text, up to{' '}
            {SQL_QUERY_FILTER_VALUES_LIMIT.toLocaleString('en-US')}.
          </Text>
          <SQLPreview
            data={sql}
            enableCopy
            copyButtonSize="xs"
            enableLineWrapping
          />
        </Stack>
      </QueryPreviewAccordion>
    </div>
  );
};
