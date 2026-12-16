import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TableOptionsMenu } from '@/components/DBTable/TableOptionsMenu';

const renderMenu = (isLimited: boolean) =>
  renderWithMantine(
    <TableOptionsMenu
      wrapLines={{ checked: false, onChange: () => {} }}
      csv={{ maxRows: 4000, isLimited, onDownload: () => {} }}
    />,
  );

const openMenu = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Options' }));
  return screen.findByTestId('table-options-menu');
};

describe('TableOptionsMenu', () => {
  it('shows the CSV row cap', async () => {
    renderMenu(false);
    const menu = await openMenu();

    expect(menu).toHaveTextContent('max 4,000 rows');
  });

  it('says the CSV is cut off when the results pass the cap', async () => {
    renderMenu(true);
    const menu = await openMenu();

    expect(menu).toHaveTextContent('first 4,000 rows only');
  });
});
