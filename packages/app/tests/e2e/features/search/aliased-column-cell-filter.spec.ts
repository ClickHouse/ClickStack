import { SearchPage } from '../../page-objects/SearchPage';
import { expect, test } from '../../utils/base-test';
import { expectFiltersParam } from '../../utils/filters-param';

const QUERY_TIMEOUT = 20_000;

// HDX-6289: a dotted alias like "user.id" was used as the filter key, then
// rewritten as the Map access `user['id']`, so the search failed.
test.describe(
  'Search: filtering on an aliased column cell',
  { tag: ['@search'] },
  () => {
    test('filters on the expression behind a dotted alias', async ({
      page,
    }) => {
      const searchPage = new SearchPage(page);
      const table = searchPage.getSearchResultsTable();
      const cellAction = async (
        value: string,
        name: 'Toggle filter for this value' | 'Exclude this value',
      ) => {
        await table.getByText(value, { exact: true }).first().hover();
        await page.getByRole('button', { name }).last().click();
      };

      await test.step('Select a Map key under a dotted alias', async () => {
        await searchPage.goto();
        await searchPage.setCustomSELECT(
          `Timestamp, LogAttributes['user.id'] AS "user.id", Body`,
        );
        await searchPage.submitEmptySearch();
        await expect(
          table.getByText('user-2', { exact: true }).first(),
        ).toBeVisible({ timeout: QUERY_TIMEOUT });
      });

      await test.step('Include filters on the Map key', async () => {
        await cellAction('user-1', 'Toggle filter for this value');
        await expectFiltersParam(page, [
          { type: 'sql', condition: `LogAttributes['user.id'] IN ('user-1')` },
        ]);
        await expect(searchPage.getTableError()).toHaveCount(0);
        await expect(table.getByText('user-2', { exact: true })).toHaveCount(
          0,
          { timeout: QUERY_TIMEOUT },
        );
        await expect(
          table.getByText('user-1', { exact: true }).first(),
        ).toBeVisible();
      });

      await test.step('Toggling the same value again removes the filter', async () => {
        await cellAction('user-1', 'Toggle filter for this value');
        await expect(
          table.getByText('user-2', { exact: true }).first(),
        ).toBeVisible({ timeout: QUERY_TIMEOUT });
      });

      await test.step('Exclude filters out the Map key value', async () => {
        await cellAction('user-1', 'Exclude this value');
        await expect(searchPage.getTableError()).toHaveCount(0);
        await expect(table.getByText('user-1', { exact: true })).toHaveCount(
          0,
          { timeout: QUERY_TIMEOUT },
        );
        await expect(
          table.getByText('user-2', { exact: true }).first(),
        ).toBeVisible();
      });
    });
  },
);
