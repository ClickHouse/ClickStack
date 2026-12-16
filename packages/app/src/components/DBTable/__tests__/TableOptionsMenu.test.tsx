import { screen, within } from '@testing-library/react';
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
  it('opens a dialog whose switches report their state', async () => {
    const onWrapChange = jest.fn();
    renderWithMantine(
      <TableOptionsMenu
        severityBar={{ checked: true, onChange: () => {} }}
        wrapLines={{ checked: false, onChange: onWrapChange }}
        csv={{ maxRows: 4000, isLimited: false }}
      />,
    );
    const button = screen.getByRole('button', { name: 'Options' });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await openMenu();

    // Labelled by the Options button; jsdom doesn't resolve that name
    const dialog = screen.getByRole('dialog', { hidden: true });
    expect(dialog).toHaveAttribute('aria-labelledby', button.id);
    expect(
      within(dialog).getByRole('switch', {
        name: 'Show severity as color bar',
        hidden: true,
      }),
    ).toBeChecked();
    const wrap = within(dialog).getByRole('switch', {
      name: 'Wrap lines',
      hidden: true,
    });
    expect(wrap).not.toBeChecked();
    await userEvent.click(wrap);
    expect(onWrapChange).toHaveBeenCalledWith(true);
    const download = within(dialog).getByRole('button', {
      name: /Download as CSV/,
      hidden: true,
    });
    expect(download).toBeDisabled();
    expect(download).toHaveTextContent('no data to export');
  });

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
