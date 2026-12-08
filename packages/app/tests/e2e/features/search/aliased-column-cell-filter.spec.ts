import { SearchPage } from '../../page-objects/SearchPage';
import { expect, test } from '../../utils/base-test';
import { expectFiltersParam, filtersParam } from '../../utils/filters-param';

const QUERY_TIMEOUT = 20_000;

type CellAction = 'Toggle filter for this value' | 'Exclude this value';

// HDX-6289: a dotted alias like "user.id" was used as the filter key, then
// rewritten as the Map access `user['id']`, so the search failed.
test.describe(
  'Search: filtering on an aliased column cell',
  { tag: ['@search'] },
  () => {
    let searchPage: SearchPage;

    test.beforeEach(async ({ page }) => {
      searchPage = new SearchPage(page);
      await searchPage.goto();
    });

    const search = async (select: string, visibleValue: string) => {
      await searchPage.setCustomSELECT(select);
      await searchPage.submitEmptySearch();
      await expect(
        searchPage
          .getSearchResultsTable()
          .getByText(visibleValue, { exact: true })
          .first(),
      ).toBeVisible({ timeout: QUERY_TIMEOUT });
    };

    const clickValue = async (value: string, action: CellAction) => {
      await searchPage
        .getSearchResultsTable()
        .getByText(value, { exact: true })
        .first()
        .hover();
      await searchPage.page
        .getByRole('button', { name: action })
        .last()
        .click();
    };

    test('filters on a dotted alias', async ({ page }) => {
      const table = searchPage.getSearchResultsTable();
      await search(
        `Timestamp, LogAttributes['user.id'] AS "user.id", Body`,
        'user-2',
      );

      await test.step('Include filters on the column path behind the alias', async () => {
        await clickValue('user-1', 'Toggle filter for this value');
        await expectFiltersParam(page, [
          { type: 'sql', condition: "LogAttributes['user.id'] IN ('user-1')" },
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

      // HDX-6294: the alias filter was shown as a group "user" > "id".
      await test.step('The sidebar shows the filter under its Map column', async () => {
        await searchPage.filters.revealColumnValues(
          [
            'nested-filter-group-LogAttributes',
            "nested-filter-group-LogAttributes['user.id']",
          ],
          'user.id',
          'user-1',
        );
        await expect(
          searchPage.filters.getFilterCheckboxInput('user.id', 'user-1'),
        ).toBeChecked();
        await expect(page.getByTestId('nested-filter-group-user')).toHaveCount(
          0,
        );
      });

      await test.step('Toggling the same value again removes the filter', async () => {
        await clickValue('user-1', 'Toggle filter for this value');
        await expect(
          table.getByText('user-2', { exact: true }).first(),
        ).toBeVisible({ timeout: QUERY_TIMEOUT });
      });

      await test.step('Exclude filters out the value', async () => {
        await clickValue('user-1', 'Exclude this value');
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

    test('toggles off a filter on an alias of a quoted, wrapped expression', async ({
      page,
    }) => {
      const table = searchPage.getSearchResultsTable();
      await search(
        'Timestamp, toString(`ServiceName`) AS "svc.name", Body',
        'frontend',
      );

      await clickValue('api-server', 'Toggle filter for this value');
      await expectFiltersParam(page, [
        { type: 'sql', condition: "`svc.name` IN ('api-server')" },
      ]);
      await expect(table.getByText('frontend', { exact: true })).toHaveCount(
        0,
        { timeout: QUERY_TIMEOUT },
      );

      await clickValue('api-server', 'Toggle filter for this value');
      await expect.poll(() => filtersParam(page) ?? []).toEqual([]);
      await expect(
        table.getByText('frontend', { exact: true }).first(),
      ).toBeVisible({ timeout: QUERY_TIMEOUT });
    });

    test('filters on an alias of a computed date', async ({ page }) => {
      await searchPage.setCustomSELECT(
        'Body, toStartOfHour(Timestamp) AS "ts.hour"',
      );
      await searchPage.submitEmptySearch();
      const dateCell = searchPage.table
        .getRow(0)
        .locator(`[data-column-id='"ts.hour"'] span`)
        .first();
      await expect(dateCell).toBeVisible({ timeout: QUERY_TIMEOUT });

      await dateCell.hover();
      await page
        .getByRole('button', { name: 'Toggle filter for this value' })
        .last()
        .click();

      // Unwrapped, ClickHouse can't compare the ISO string with a DateTime.
      await expect
        .poll(() => filtersParam(page))
        .toEqual([
          {
            type: 'sql',
            condition: expect.stringMatching(
              /^`ts\.hour` IN \(parseDateTime(64)?BestEffort\('[^']+'(, \d)?\)\)$/,
            ),
          },
        ]);
      await expect(searchPage.getTableError()).toHaveCount(0);
      await expect(searchPage.table.getRows().first()).toBeVisible({
        timeout: QUERY_TIMEOUT,
      });

      // No column is behind the alias, so the sidebar lists it as one field.
      await searchPage.filters.showMoreFilters();
      await expect(page.getByTestId('filter-group-ts.hour')).toBeVisible();
      await expect(page.getByTestId('nested-filter-group-ts')).toHaveCount(0);
    });
  },
);
