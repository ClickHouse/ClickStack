import { SearchPage } from '../../page-objects/SearchPage';
import { expect, test } from '../../utils/base-test';
import { DEFAULT_TRACES_SOURCE_NAME } from '../../utils/constants';

// Bounds are bind parameters: the SQL names them and the URL carries values.
const TIME_RANGE_PREDICATE =
  /Timestamp\s*>=\s*fromUnixTimestamp64Milli\(\{(\w+):Int64\}\)\s*AND\s*Timestamp\s*<=\s*fromUnixTimestamp64Milli\(\{(\w+):Int64\}\)/;
const RANGE_MS = 24 * 60 * 60 * 1000;

test.describe(
  'Search with a multi-key Order By',
  { tag: ['@search', '@full-stack'] },
  () => {
    test('does not bucket by time window when the leading sort key is not the timestamp', async ({
      page,
    }) => {
      test.setTimeout(60000);
      const searchPage = new SearchPage(page);

      const rowQuerySpansMs: number[] = [];
      // query_id marks ClickHouse queries from the app.
      page.on('request', request => {
        const url = new URL(request.url());
        const body = request.postData() ?? '';
        if (
          url.searchParams.has('query_id') &&
          /ORDER BY\s+Duration DESC,\s*Timestamp DESC\s+LIMIT/.test(body)
        ) {
          const range = body.match(TIME_RANGE_PREDICATE);
          if (range) {
            const start = Number(url.searchParams.get(`param_${range[1]}`));
            const end = Number(url.searchParams.get(`param_${range[2]}`));
            rowQuerySpansMs.push(end - start);
          }
        }
      });

      const to = Date.now();
      const from = to - RANGE_MS;
      await page.goto(
        `/search?isLive=false&from=${from}&to=${to}&source=${encodeURIComponent(
          DEFAULT_TRACES_SOURCE_NAME,
        )}&orderBy=${encodeURIComponent(
          encodeURIComponent('Duration DESC, Timestamp DESC'),
        )}`,
      );
      await searchPage.table.waitForRowsToPopulate();

      expect(rowQuerySpansMs.length).toBeGreaterThan(0);
      // A windowed query covers one narrow slice (1 to 15 minutes at first).
      for (const span of rowQuerySpansMs) {
        expect(span).toBeGreaterThanOrEqual(RANGE_MS - 1000);
      }
    });
  },
);
