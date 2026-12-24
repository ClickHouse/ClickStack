/**
 * Autocomplete while editing a query, not just typing one from scratch:
 * unquoted values, operators and groups around a term, terms in the middle of
 * a query, and SQL strings, Map keys and values.
 *
 * The matching logic is unit tested; these cover what only the browser has:
 * the textarea's real cursor, the debounced value query against ClickHouse,
 * and CodeMirror's bracket auto-closing.
 */
import { Locator, Page } from '@playwright/test';

import { SearchPage } from '../page-objects/SearchPage';
import { expect, test } from '../utils/base-test';

const SUGGESTION_TIMEOUT = 15_000;
/**
 * Accepts the SQL completion `label` with Tab, leaving `content` reading
 * `expected` (by default, just the label). With `expected` given, the cursor
 * stays where typing left it, e.g. inside an auto-closed string.
 *
 * Fields load in the background and an open list only picks them up on the
 * next query, so an attempt that doesn't see `label` (re)opens the list with
 * Ctrl+Space and fails; the next attempt, one interval later, presses Tab.
 * Pressing it straight away would be ignored: CodeMirror rejects accepting
 * within 75ms of the list opening (`interactionDelay`), and focus moves on.
 */
async function acceptSqlCompletion(
  page: Page,
  content: Locator,
  label: string,
  expected?: string,
) {
  const option = page
    .locator('.cm-tooltip-autocomplete')
    .getByText(label, { exact: true });
  await expect(async () => {
    if (!(await option.isVisible())) {
      await content.focus();
      if (expected == null) await page.keyboard.press('End');
      await page.keyboard.press('Control+Space');
      throw new Error(`opened completions; accepting ${label} next attempt`);
    }
    await page.keyboard.press('Tab');
    await expect(content).toHaveText(expected ?? label, { timeout: 500 });
  }).toPass({ timeout: SUGGESTION_TIMEOUT, intervals: [250] });
}

const luceneSuggestion = (page: Page, text: string) =>
  page
    .getByTestId('autocomplete-suggestion')
    .filter({ hasText: new RegExp(`^${escapeRegExp(text)}`) });

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Picks the suggestion with the keyboard, as most users do. */
async function acceptLuceneSuggestion(page: Page, text: string) {
  const option = luceneSuggestion(page, text).first();
  await expect(option).toBeVisible({ timeout: SUGGESTION_TIMEOUT });
  await option.hover();
  await page.keyboard.press('Tab');
}

/** Puts the textarea cursor `offset` characters from the start. */
async function placeCursor(input: Locator, offset: number) {
  await input.evaluate((el: HTMLTextAreaElement, pos) => {
    el.focus();
    el.setSelectionRange(pos, pos);
    el.dispatchEvent(new Event('select', { bubbles: true }));
  }, offset);
}

test.describe('Autocomplete while editing', { tag: '@search' }, () => {
  let searchPage: SearchPage;

  test.beforeEach(async ({ page }) => {
    searchPage = new SearchPage(page);
    // Not `searchPage.goto()`: that waits 5s for result rows, which these
    // tests don't use and which flakes when several workers load the page.
    await page.goto('/search');
    await expect(searchPage.whereInput.languageSwitch).toBeVisible({
      timeout: SUGGESTION_TIMEOUT,
    });
  });

  test.describe('Lucene', () => {
    let input: Locator;

    test.beforeEach(async () => {
      await searchPage.whereInput.selectLanguage('Lucene');
      input = searchPage.whereInput.luceneInput;
      await input.click();
    });

    test('a value typed without quotes suggests the quoted pair', async ({
      page,
    }) => {
      await input.fill('ServiceName:paym');
      await acceptLuceneSuggestion(page, 'ServiceName:"payment-service"');
      await expect(input).toHaveValue('ServiceName:"payment-service"');
    });

    test('a negated term inside a group keeps its operator and parens', async ({
      page,
    }) => {
      await input.fill('(SeverityText:"error" OR -ServiceName:fron)');
      await page.keyboard.press('End');
      await page.keyboard.press('ArrowLeft');
      await acceptLuceneSuggestion(page, 'ServiceName:"frontend"');
      await expect(input).toHaveValue(
        '(SeverityText:"error" OR -ServiceName:"frontend")',
      );
    });

    test('typing into a term in the middle of the query completes that term', async ({
      page,
    }) => {
      const before = 'SeverityText:"error" ServiceName:"';
      await input.fill(`${before}" Body:"x"`);
      await placeCursor(input, before.length);
      await page.keyboard.type('fro');
      await acceptLuceneSuggestion(page, 'ServiceName:"frontend"');
      await expect(input).toHaveValue(
        'SeverityText:"error" ServiceName:"frontend" Body:"x"',
      );
    });

    test('a term on a new line keeps the line break', async ({ page }) => {
      await input.fill('SeverityText:"error"\nServiceName:paym');
      await acceptLuceneSuggestion(page, 'ServiceName:"payment-service"');
      await expect(input).toHaveValue(
        'SeverityText:"error"\nServiceName:"payment-service"',
      );
    });
  });

  test.describe('SQL', () => {
    let content: Locator;
    const tooltip = (page: Page) => page.locator('.cm-tooltip-autocomplete');

    test.beforeEach(async () => {
      await searchPage.whereInput.selectLanguage('SQL');
      content = searchPage.whereInput.sqlEditor.locator('.cm-content');
      await content.click();
      await content.press('ControlOrMeta+a');
      await content.press('Delete');
    });

    test('closes column suggestions once the cursor is inside a string', async ({
      page,
    }) => {
      const column = tooltip(page).getByText('ServiceName', { exact: true });
      await page.keyboard.type('Ser');
      await expect(column).toBeVisible({ timeout: SUGGESTION_TIMEOUT });

      await page.keyboard.type("viceName = 'Ser");
      await expect(column).toBeHidden();
    });

    test('a compared column suggests its values', async ({ page }) => {
      // The editor closes the `'` as it is typed.
      await page.keyboard.type("ServiceName = 'paym");
      await acceptSqlCompletion(
        page,
        content,
        "'payment-service'",
        "ServiceName = 'payment-service'",
      );
      await expect(content).toHaveText("ServiceName = 'payment-service'");
    });

    test('a compared Map key suggests its values', async ({ page }) => {
      await page.keyboard.type("ResourceAttributes['service.name'] = 'fro");
      await acceptSqlCompletion(
        page,
        content,
        "'frontend'",
        "ResourceAttributes['service.name'] = 'frontend'",
      );
      await expect(content).toHaveText(
        "ResourceAttributes['service.name'] = 'frontend'",
      );
    });

    test('a Map key typed with dots completes to a subscript', async ({
      page,
    }) => {
      await page.keyboard.type('ResourceAttributes.serv');
      await acceptSqlCompletion(
        page,
        content,
        "ResourceAttributes['service.name']",
      );
      await expect(content).toHaveText("ResourceAttributes['service.name']");
    });

    test('a Map key with auto-closed brackets is not duplicated', async ({
      page,
    }) => {
      // The editor closes `[` and `'` as they are typed.
      await page.keyboard.type("ResourceAttributes['serv");
      await acceptSqlCompletion(
        page,
        content,
        "ResourceAttributes['service.name']",
      );
      await expect(content).toHaveText("ResourceAttributes['service.name']");
    });
  });
});
