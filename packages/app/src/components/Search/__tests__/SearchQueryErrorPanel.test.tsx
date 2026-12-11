import React from 'react';
import { ClickHouseQueryError } from '@hyperdx/common-utils/dist/clickhouse';
import type { SearchChartConfig } from '@hyperdx/common-utils/dist/core/searchChartConfig';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fromPartial } from '@total-typescript/shoehorn';

import { SearchQueryErrorPanel } from '@/components/Search/SearchQueryErrorPanel';

jest.mock('@/components/ChartSQLPreview', () => ({
  SQLPreview: ({ data }: { data: string }) => <pre>{data}</pre>,
}));
jest.mock('@uiw/react-codemirror', () => ({
  __esModule: true,
  default: ({ value }: { value: string }) => (
    <pre data-testid="lucene-where">{value}</pre>
  ),
}));

const chartConfig = fromPartial<SearchChartConfig>({
  select: 'Timestamp, Body',
  orderBy: 'Timestamp DESC',
  where: 'level:error',
  whereLanguage: 'lucene',
});

function renderPanel(
  overrides: Partial<React.ComponentProps<typeof SearchQueryErrorPanel>> = {},
) {
  const onAcceptSuggestion = jest.fn();
  renderWithMantine(
    <SearchQueryErrorPanel
      chartConfig={chartConfig}
      queryError={new Error('Unknown identifier Bod')}
      whereSuggestions={null}
      onAcceptSuggestion={onAcceptSuggestion}
      {...overrides}
    />,
  );
  return { onAcceptSuggestion };
}

describe('SearchQueryErrorPanel', () => {
  it('shows the failed search and the error message', () => {
    renderPanel();

    expect(screen.getByText('Timestamp, Body')).toBeInTheDocument();
    expect(screen.getByText('Timestamp DESC')).toBeInTheDocument();
    expect(screen.getByText('Unknown identifier Bod')).toBeInTheDocument();
    expect(screen.queryByText('Original Query:')).not.toBeInTheDocument();
    expect(screen.queryByText('Query Helper')).not.toBeInTheDocument();
  });

  it('labels a Lucene where clause as what was searched for', () => {
    renderPanel();

    expect(screen.getByText('Searched For')).toBeInTheDocument();
    expect(screen.getByTestId('lucene-where')).toHaveTextContent('level:error');
  });

  it('labels a SQL where clause as WHERE', () => {
    renderPanel({
      chartConfig: fromPartial<SearchChartConfig>({
        ...chartConfig,
        where: "SeverityText = 'error'",
        whereLanguage: 'sql',
      }),
    });

    expect(screen.getByText('WHERE')).toBeInTheDocument();
    expect(screen.getByText("SeverityText = 'error'")).toBeInTheDocument();
    expect(screen.queryByTestId('lucene-where')).not.toBeInTheDocument();
  });

  it('shows the generated query for a ClickHouse error', () => {
    renderPanel({
      queryError: new ClickHouseQueryError(
        'Unknown identifier Bod',
        'SELECT Bod FROM logs',
      ),
    });

    expect(screen.getByText('Original Query:')).toBeInTheDocument();
    expect(screen.getByText('SELECT Bod FROM logs')).toBeInTheDocument();
  });

  it('reports the corrected where clause when a suggestion is accepted', async () => {
    const { onAcceptSuggestion } = renderPanel({
      whereSuggestions: [
        {
          userMessage: () => 'Did you mean Body?',
          corrected: () => 'Body:error',
        },
      ],
    });

    expect(screen.getByText('Did you mean Body?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Accept' }));

    expect(onAcceptSuggestion).toHaveBeenCalledWith('Body:error');
  });
});
