import { getDefaultZIndex, Modal } from '@mantine/core';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ConfirmProvider, useConfirm } from '@/useConfirm';

jest.mock('next/router', () => ({
  useRouter: () => ({ events: { on: jest.fn(), off: jest.fn() } }),
}));

function ModalThatConfirms() {
  const confirm = useConfirm();
  return (
    <Modal opened onClose={() => {}} title="Editor">
      <button onClick={() => confirm('Discard?', 'Discard')}>Close</button>
    </Modal>
  );
}

describe('ConfirmProvider', () => {
  it('stacks the confirm above a modal at the default z-index', async () => {
    renderWithMantine(
      <ConfirmProvider>
        <ModalThatConfirms />
      </ConfirmProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Close' }));

    const confirmModal = await screen.findByTestId('confirm-modal');
    const zIndex = Number(confirmModal.style.getPropertyValue('--mb-z-index'));
    expect(zIndex).toBeGreaterThan(getDefaultZIndex('modal'));
  });

  it('resolves a request as cancelled when a newer one replaces it', async () => {
    const results: string[] = [];
    function TwoConfirms() {
      const confirm = useConfirm();
      return (
        <button
          onClick={() => {
            void confirm('First?').then(ok => results.push(`first:${ok}`));
            void confirm('Second?').then(ok => results.push(`second:${ok}`));
          }}
        >
          Ask twice
        </button>
      );
    }
    renderWithMantine(
      <ConfirmProvider>
        <TwoConfirms />
      </ConfirmProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Ask twice' }));
    expect(await screen.findByText('Second?')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('confirm-confirm-button'));

    await waitFor(() => {
      expect(results).toEqual(['first:false', 'second:true']);
    });
  });
});
