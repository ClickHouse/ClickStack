import { SearchPage } from '../page-objects/SearchPage';
import { expect, test } from '../utils/base-test';

test.describe('Session expiry', { tag: ['@full-stack'] }, () => {
  test('opens login once when the session expires', async ({
    page,
    context,
  }) => {
    const searchPage = new SearchPage(page);
    await searchPage.goto();

    const loginTeamCheck = () =>
      page.waitForResponse(
        res =>
          res.url().endsWith('/api/team') &&
          res.status() === 401 &&
          new URL(page.url()).pathname === '/login',
      );
    const firstCheck = loginTeamCheck();

    await context.clearCookies();
    // Rerunning the same search is served from the cache, so change it to
    // send a new query through the proxy.
    await searchPage.whereInput.typeLucene('ServiceName:api-server');
    await page.keyboard.press('Escape');
    await searchPage.submitButton.click();

    await expect(page).toHaveURL(/\/login/);

    // The login page used to trust the cached team and send the user back to
    // /search. Let its own team check, and one on refocus, finish first.
    await firstCheck;
    const refocusCheck = loginTeamCheck();
    await page.evaluate(() =>
      window.dispatchEvent(new Event('visibilitychange')),
    );
    await refocusCheck;

    await expect(page).toHaveURL(/\/login/);
    await expect(
      page.getByRole('button', { name: 'Login', exact: true }),
    ).toBeVisible();
  });
});
