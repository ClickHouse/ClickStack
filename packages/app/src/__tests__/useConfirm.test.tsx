import { getDefaultZIndex, Modal } from '@mantine/core';
import { screen } from '@testing-library/react';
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
});
