import type { Request } from '@playwright/test';

import { SearchPage } from '../../page-objects/SearchPage';
import { expect, test } from '../../utils/base-test';

function isRowQuery(request: Request) {
  return (
    new URL(request.url()).searchParams.has('query_id') &&
    /FORMAT JSONCompactEachRowWithNamesAndTypes/.test(request.postData() ?? '')
  );
}

test.describe('Submitted search readiness', { tag: '@search' }, () => {
  test('accepts an unchanged cached result without another row request', async ({
    page,
  }) => {
    const to = Math.floor(Date.now() / 1000) * 1000;
    await page.goto(`/search?isLive=false&from=${to - 3600000}&to=${to}`);
    const search = new SearchPage(page);
    await search.table.waitForRowsToPopulate();
    await search.submitEmptySearch();
    const firstRow = await search.table.firstRow.getAttribute('data-testid');
    const requests: Request[] = [];
    await page.route('**/*', async route => {
      if (isRowQuery(route.request())) {
        requests.push(route.request());
        await route.abort();
      } else {
        await route.continue();
      }
    });

    await search.submitEmptySearch();

    expect(requests).toHaveLength(0);
    await expect(search.table.firstRow).toHaveAttribute(
      'data-testid',
      firstRow!,
    );
  });

  test('waits for a delayed live refresh while the previous rows remain visible', async ({
    page,
  }) => {
    await page.goto('/search?isLive=true&refreshFrequency=600000');
    const search = new SearchPage(page);
    await search.table.waitForRowsToPopulate();
    await page.clock.setFixedTime(new Date(Date.now() + 60000));
    await search.timePicker.input.fill('Past 15m');
    await page.keyboard.press('Escape');
    let responseDelivered = false;
    let intercepted = false;
    await page.route('**/*', async route => {
      if (!isRowQuery(route.request())) return route.continue();
      intercepted = true;
      const response = await route.fetch();
      const lines = (await response.text()).trimEnd().split('\n');
      const columns: string[] = JSON.parse(lines[0]);
      const bodyIndex = columns.indexOf('Body');
      expect(bodyIndex).toBeGreaterThanOrEqual(0);
      for (let i = 2; i < lines.length; i++) {
        const row: unknown[] = JSON.parse(lines[i]);
        row[bodyIndex] = 'Readiness refresh completed';
        lines[i] = JSON.stringify(row);
      }
      // Exceed the old helper's swallowed 3s timeout; assert completion, not speed.
      await new Promise(resolve => setTimeout(resolve, 4000));
      await route.fulfill({ response, body: `${lines.join('\n')}\n` });
      responseDelivered = true;
    });

    try {
      const submission = search.submitEmptySearch();
      await expect.poll(() => intercepted).toBe(true);
      await expect(search.table.firstRow).toBeVisible();
      expect(responseDelivered).toBe(false);
      await submission;

      expect(responseDelivered).toBe(true);
      await expect(search.table.firstRow).toContainText(
        'Readiness refresh completed',
      );
    } finally {
      await page.unrouteAll({ behavior: 'wait' });
    }
  });

  test('rejects a failed refresh instead of accepting the previous rows', async ({
    page,
  }) => {
    await page.goto('/search?isLive=true&refreshFrequency=600000');
    const search = new SearchPage(page);
    await search.table.waitForRowsToPopulate();
    await page.clock.setFixedTime(new Date(Date.now() + 60000));
    await search.timePicker.input.fill('Past 15m');
    await page.keyboard.press('Escape');
    await page.route('**/*', async route => {
      if (!isRowQuery(route.request())) return route.continue();
      await new Promise(resolve => setTimeout(resolve, 4000));
      await route.fulfill({
        status: 500,
        body: 'Controlled search readiness failure',
      });
    });

    try {
      await expect(search.submitEmptySearch()).rejects.toThrow();
      await expect(search.table.firstRow).toBeHidden();
      await expect(search.getTableError()).toBeVisible();
    } finally {
      await page.unrouteAll({ behavior: 'wait' });
    }
  });

  test('still requires a nonempty result after a successful empty query', async ({
    page,
  }) => {
    const to = Math.floor(Date.now() / 1000) * 1000;
    await page.goto(`/search?isLive=false&from=${to - 3600000}&to=${to}`);
    const search = new SearchPage(page);
    await search.table.waitForRowsToPopulate();
    await search.input.fill('ServiceName:"readiness-no-such-service"');
    await page.keyboard.press('Escape');

    await expect(search.submitEmptySearch()).rejects.toThrow();
    await expect(search.table.firstRow).toBeHidden();
    await expect(search.getSearchResultsTable()).toContainText(
      'No results found.',
    );
    await expect(search.getTableError()).toHaveCount(0);
  });
});
