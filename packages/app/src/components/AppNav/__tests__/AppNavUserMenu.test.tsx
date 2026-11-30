import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  AppNavContext,
  AppNavUserMenu,
} from '@/components/AppNav/AppNav.components';

const renderUserMenu = (isCollapsed: boolean) =>
  render(
    <MantineProvider>
      <AppNavContext value={{ isCollapsed, pathname: '/search' }}>
        <AppNavUserMenu userName="Jane Doe" teamName="Acme" />
      </AppNavContext>
    </MantineProvider>,
  );

describe('AppNavUserMenu', () => {
  // The initials avatar is hidden from screen readers, so the name is the
  // user's name (plus the team when expanded), not "JD Jane Doe".
  it.each([
    ['expanded', 'Enter', false, 'Jane Doe Acme', '{Enter}'],
    ['expanded', 'Space', false, 'Jane Doe Acme', '[Space]'],
    ['collapsed', 'Enter', true, 'Jane Doe', '{Enter}'],
    ['collapsed', 'Space', true, 'Jane Doe', '[Space]'],
  ] as const)(
    'opens from the keyboard when the nav is %s (%s)',
    async (_state, _keyName, isCollapsed, name, key) => {
      const user = userEvent.setup();
      renderUserMenu(isCollapsed);

      await user.tab();
      const trigger = screen.getByRole('button', { name });
      expect(trigger).toHaveFocus();

      await user.keyboard(key);
      expect(
        await screen.findByRole('menuitem', { name: 'User preferences' }),
      ).toBeInTheDocument();
    },
  );
});
