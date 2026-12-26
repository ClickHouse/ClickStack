import { MAX_TABLE_ROWS } from '@hyperdx/common-utils/dist/core/utils';
import { fireEvent, screen } from '@testing-library/react';

import { Table } from '@/HDXMultiSeriesTableChart';
import { downloadTextFile } from '@/utils/downloadFile';

jest.mock('@/utils/downloadFile');

it('exports every table row up to the display limit', () => {
  const data = Array.from({ length: MAX_TABLE_ROWS + 1 }, (_, id) => ({ id }));
  renderWithMantine(
    <Table
      data={data}
      columns={[{ id: 'id', dataKey: 'id', displayName: 'ID' }]}
      sorting={[]}
      onSortingChange={jest.fn()}
    />,
  );

  fireEvent.click(screen.getByTitle('Download table as CSV'));

  const [csv] = jest.mocked(downloadTextFile).mock.calls[0];
  const rows = csv.trim().split(/\r?\n/);
  expect(rows).toHaveLength(MAX_TABLE_ROWS + 1);
  expect(rows.at(-1)).toBe(`"${MAX_TABLE_ROWS - 1}"`);
});
