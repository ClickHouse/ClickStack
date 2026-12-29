import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ResourceInfoPopover } from '@/components/ResourceInfoPopover';

jest.mock('@/useFormatTime', () => ({ FormatTime: () => null }));

describe('ResourceInfoPopover', () => {
  it('opens provenance details from the labelled button', async () => {
    renderWithMantine(
      <ResourceInfoPopover
        label="About this dashboard"
        createdBy={{ name: 'Ada' }}
        updatedAt={new Date().toISOString()}
        updatedBy={{ email: 'grace@example.com' }}
      />,
    );

    const button = screen.getByRole('button', { name: 'About this dashboard' });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(button);

    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByText('Ada')).toBeInTheDocument();
    expect(screen.getByText(/by grace@example\.com/)).toBeInTheDocument();
  });

  it('renders nothing without provenance', () => {
    renderWithMantine(<ResourceInfoPopover />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('ignores malformed updatedAt without throwing', async () => {
    const { unmount } = renderWithMantine(
      <ResourceInfoPopover updatedAt="not-a-date" />,
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    unmount();

    renderWithMantine(
      <ResourceInfoPopover
        label="About this dashboard"
        createdBy={{ name: 'Ada' }}
        updatedAt="not-a-date"
      />,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'About this dashboard' }),
    );
    expect(await screen.findByText('Ada')).toBeInTheDocument();
    expect(screen.queryByText('Last updated')).not.toBeInTheDocument();
  });
});
