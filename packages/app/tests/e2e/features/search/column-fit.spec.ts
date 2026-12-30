import { TableComponent } from '../../components/TableComponent';
import { SearchPage } from '../../page-objects/SearchPage';
import { expect, test } from '../../utils/base-test';

test.describe('Search results column fit', { tag: '@search' }, () => {
  let searchPage: SearchPage;

  test.beforeEach(async ({ page }) => {
    searchPage = new SearchPage(page);
    await searchPage.goto();
  });

  test(
    'widens a column that cuts its values off when its resize handle is double-clicked',
    { tag: ['@local-mode'] },
    async () => {
      const { table } = searchPage;
      await table.dragColumnResizeHandle('ServiceName', -100);
      await expect
        .poll(() => table.countTruncatedCells('ServiceName'))
        .toBeGreaterThan(0);
      const squeezedWidth = await table.getColumnWidth('ServiceName');

      await table.fitColumnToContent('ServiceName');

      await expect.poll(() => table.countTruncatedCells('ServiceName')).toBe(0);
      expect(await table.getColumnWidth('ServiceName')).toBeGreaterThan(
        squeezedWidth,
      );
    },
  );

  test(
    'narrows a column wider than its values when its resize handle is double-clicked',
    { tag: ['@local-mode'] },
    async () => {
      const { table } = searchPage;
      await table.dragColumnResizeHandle('ServiceName', 200);
      const widenedWidth = await table.getColumnWidth('ServiceName');

      await table.fitColumnToContent('ServiceName');

      await expect
        .poll(() => table.getColumnWidth('ServiceName'))
        .toBeLessThan(widenedWidth);
      expect(await table.countTruncatedCells('ServiceName')).toBe(0);
    },
  );

  test(
    'shows the whole header label of a column whose header is wider than its values',
    { tag: ['@local-mode'] },
    async ({ page }) => {
      // The color bar column has a fixed width, so use severity as text
      await page.addInitScript(() => {
        window.localStorage.setItem(
          'hdx-user-preferences',
          // `colorMode` is what marks stored preferences as already migrated.
          JSON.stringify({ colorMode: 'dark', severityDisplay: 'text' }),
        );
      });
      await page.reload();
      const { table } = searchPage;
      await table.waitForRowsToPopulate();
      await table.dragColumnResizeHandle('SeverityText', -40);
      await expect
        .poll(() => table.isColumnHeaderLabelTruncated('SeverityText'))
        .toBe(true);

      await table.fitColumnToContent('SeverityText');

      await expect
        .poll(() => table.isColumnHeaderLabelTruncated('SeverityText'))
        .toBe(false);
    },
  );

  test(
    'returns the last column to filling the table',
    { tag: ['@local-mode'] },
    async () => {
      const { table } = searchPage;
      const fillWidth = await table.getColumnWidth('Body');
      await table.dragColumnResizeHandle('Body', -150);
      await expect
        .poll(() => table.getColumnWidth('Body'))
        .toBeLessThan(fillWidth);

      await table.fitColumnToContent('Body');

      await expect
        .poll(() => table.getColumnWidth('Body'))
        .toBeCloseTo(fillWidth, 0);
    },
  );

  test(
    'keeps a fitted width after a reload',
    { tag: ['@local-mode'] },
    async ({ page }) => {
      const { table } = searchPage;
      await table.dragColumnResizeHandle('ServiceName', 200);
      const widenedWidth = await table.getColumnWidth('ServiceName');
      await table.fitColumnToContent('ServiceName');
      await expect
        .poll(() => table.getColumnWidth('ServiceName'))
        .toBeLessThan(widenedWidth);
      const fittedWidth = await table.getColumnWidth('ServiceName');

      await page.reload();
      await table.waitForRowsToPopulate();

      expect(await table.getColumnWidth('ServiceName')).toBeCloseTo(
        fittedWidth,
        0,
      );
    },
  );

  test(
    'fits a column of the surrounding context table, which does not save its widths',
    { tag: ['@local-mode'] },
    async ({ page }) => {
      await searchPage.table.clickFirstRow();
      await expect(searchPage.sidePanel.tabs).toBeVisible();
      await searchPage.sidePanel.clickTab('context');
      const contextTable = new TableComponent(
        page,
        '[data-testid="side-panel-tab-context"] [data-testid="search-results-table"]',
      );
      await expect(
        contextTable.container
          .locator('tbody [data-column-id="ServiceName"]')
          .first(),
      ).toBeVisible();
      await contextTable.dragColumnResizeHandle('ServiceName', -100);
      await expect
        .poll(() => contextTable.countTruncatedCells('ServiceName'))
        .toBeGreaterThan(0);
      // The last column takes the space the squeezed column gave up
      await expect
        .poll(() => contextTable.getEmptyWidthRightOfColumns())
        .toBeLessThan(1);

      await contextTable.fitColumnToContent('ServiceName');

      await expect
        .poll(() => contextTable.countTruncatedCells('ServiceName'))
        .toBe(0);
      await expect
        .poll(() => contextTable.getEmptyWidthRightOfColumns())
        .toBeLessThan(1);
    },
  );
});
