import type { Page } from '@playwright/test';

import { DEFAULT_TEST_USER } from '../global-setup-fullstack';
import { SearchPage } from '../page-objects/SearchPage';
import { expect, test } from '../utils/base-test';

function recordPaths(page: Page): string[] {
  const paths: string[] = [];
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame()) {
      paths.push(new URL(frame.url()).pathname);
    }
  });
  return paths;
}

test.describe('Session expiry', { tag: ['@full-stack'] }, () => {
  test('opens login once when the session expires', async ({
    page,
    context,
  }) => {
    // Every spec shares one session, so log in again to get one this test can
    // end. Clearing cookies instead races with the API renewing them on each
    // response.
    const me = await page.request.get('/api/me', { failOnStatusCode: true });
    const { email } = await me.json();
    await context.clearCookies();
    await page.request.post('/api/login/password', {
      data: { email, password: DEFAULT_TEST_USER.password },
      failOnStatusCode: true,
    });

    const searchPage = new SearchPage(page);
    await searchPage.goto();

    // The loop bounced several times a second, so a single URL check can land
    // on /login mid-bounce. Check every route change instead.
    const paths = recordPaths(page);
    const loginTeamCheck = () =>
      page.waitForResponse(
        res =>
          res.url().endsWith('/api/team') &&
          res.status() === 401 &&
          new URL(page.url()).pathname === '/login',
      );
    const firstCheck = loginTeamCheck();

    await page.request.get('/api/logout', { maxRedirects: 0 });

    // Live tail refetches through the ClickHouse proxy every 10s. Its 401 is
    // the only request that can open /login here.
    await expect(page).toHaveURL(/\/login/, { timeout: 30_000 });

    // The login page used to trust the cached team and send the user back to
    // /search. Let its own team check, and one on refocus, finish first.
    await firstCheck;
    const refocusCheck = loginTeamCheck();
    await page.evaluate(() =>
      window.dispatchEvent(new Event('visibilitychange')),
    );
    await refocusCheck;

    expect(paths).toContain('/login');
    expect(paths.slice(paths.indexOf('/login'))).not.toContain('/search');
    await expect(
      page.getByRole('button', { name: 'Login', exact: true }),
    ).toBeVisible();
  });
});
