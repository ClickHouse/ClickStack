import { DisplayType } from '@hyperdx/common-utils/dist/types';

import { ChartExplorerPage } from '../page-objects/ChartExplorerPage';
import { DashboardPage } from '../page-objects/DashboardPage';
import { expect, test } from '../utils/base-test';
import {
  DEFAULT_LOGS_SOURCE_NAME,
  DEFAULT_METRICS_SOURCE_NAME,
  E2E_LOGS_TABLE,
} from '../utils/constants';

test.describe('Chart Explorer Functionality', { tag: ['@charts'] }, () => {
  let chartExplorerPage: ChartExplorerPage;

  test.beforeEach(async ({ page }) => {
    chartExplorerPage = new ChartExplorerPage(page);
    await chartExplorerPage.goto();
  });

  test('should interact with chart configuration', async () => {
    await test.step('Verify chart configuration form is accessible', async () => {
      await expect(chartExplorerPage.form).toBeVisible();
    });

    await test.step('Can run basic query and display chart', async () => {
      // Use chart editor component to run query
      await expect(chartExplorerPage.chartEditor.runButton).toBeVisible();
      // wait for network idle
      await chartExplorerPage.page.waitForLoadState('networkidle');

      await chartExplorerPage.chartEditor.runQuery();

      // Verify chart is rendered
      const chartContainer = chartExplorerPage.getFirstChart();
      await expect(chartContainer).toBeVisible();
    });
  });

  test('should color each series card like its chart line', async () => {
    await chartExplorerPage.page.waitForLoadState('networkidle');

    await test.step('Add a second series with its own filter and run', async () => {
      await chartExplorerPage.chartEditor.addSeries();
      await chartExplorerPage.chartEditor.setSeriesWhereAt(
        1,
        'SeverityText:error',
      );
      await chartExplorerPage.chartEditor.runQuery();
    });

    await test.step('Verify each card shows the color of its line', async () => {
      await expect
        .poll(() => chartExplorerPage.getLineColors(), { timeout: 15000 })
        .toHaveLength(2);
      const lineColors = await chartExplorerPage.getLineColors();
      const cardColors =
        await chartExplorerPage.chartEditor.getSeriesCardColors();

      expect(new Set(cardColors).size).toBe(2);
      expect([...cardColors].sort()).toEqual([...lineColors].sort());
    });
  });

  test('should render a bar chart', async () => {
    await test.step('Verify chart configuration form is accessible', async () => {
      await expect(chartExplorerPage.form).toBeVisible();
    });

    await test.step('Select the Bar chart type', async () => {
      await chartExplorerPage.page.waitForLoadState('networkidle');
      await chartExplorerPage.chartEditor.setChartType(DisplayType.Bar);
    });

    await test.step('Run query and verify the bar chart renders', async () => {
      await chartExplorerPage.chartEditor.setGroupBy('ServiceName');
      await chartExplorerPage.chartEditor.runQuery();

      await expect(
        chartExplorerPage.page.locator(
          '[data-testid="bar-chart-container"] .recharts-responsive-container',
        ),
      ).toBeVisible({ timeout: 15000 });
    });
  });

  test('should limit the number of bars on a categorical bar chart', async () => {
    let totalBars = 0;

    await test.step('Verify chart configuration form is accessible', async () => {
      await expect(chartExplorerPage.form).toBeVisible();
      await chartExplorerPage.page.waitForLoadState('networkidle');
    });

    await test.step('Select the Bar chart type', async () => {
      await chartExplorerPage.chartEditor.setChartType(DisplayType.Bar);
    });

    await test.step('Set group by ServiceName and run the query', async () => {
      await chartExplorerPage.chartEditor.setGroupBy('ServiceName');
      await chartExplorerPage.chartEditor.runQuery();

      await expect(chartExplorerPage.getBars().first()).toBeVisible({
        timeout: 15000,
      });
    });

    await test.step('Verify the unrestricted chart renders more bars than the limit we will apply', async () => {
      totalBars = await chartExplorerPage.getBars().count();
      expect(totalBars).toBeGreaterThan(3);
    });

    await test.step('Apply a series limit of 3', async () => {
      await chartExplorerPage.chartEditor.setSeriesLimit(3);
      // Re-run to ensure the limited config is fetched and rendered even if
      // the Display Settings drawer's own auto-submit hasn't settled yet.
      await chartExplorerPage.chartEditor.runQuery();
    });

    await test.step('Verify the chart now renders exactly the limited number of bars', async () => {
      const seriesLimit = 3;
      await expect
        .poll(async () => chartExplorerPage.getBars().count(), {
          timeout: 10000,
        })
        .toBe(seriesLimit);

      // Sanity check: the limit actually reduced the number of bars shown.
      expect(seriesLimit).toBeLessThan(totalBars);
    });
  });

  test('should apply a custom ORDER BY on a categorical bar chart', async () => {
    let ascendingLabels: string[] = [];
    let descendingLabels: string[] = [];

    await test.step('Verify chart configuration form is accessible', async () => {
      await expect(chartExplorerPage.form).toBeVisible();
      await chartExplorerPage.page.waitForLoadState('networkidle');
    });

    await test.step('Select the Bar chart type and group by ServiceName', async () => {
      await chartExplorerPage.chartEditor.setChartType(DisplayType.Bar);
      await chartExplorerPage.chartEditor.setGroupBy('ServiceName');
    });

    await test.step('Order by ServiceName ascending and capture the bar order', async () => {
      await chartExplorerPage.chartEditor.setOrderBy('ServiceName ASC');
      await chartExplorerPage.chartEditor.runQuery();
      await expect(chartExplorerPage.getBars().first()).toBeVisible({
        timeout: 15000,
      });

      ascendingLabels = await chartExplorerPage.getBarLabels();
      // Need at least two distinct bars for the ordering to be observable.
      expect(ascendingLabels.length).toBeGreaterThan(1);
    });

    await test.step('Order by ServiceName descending and verify the order is reversed', async () => {
      await chartExplorerPage.chartEditor.setOrderBy('ServiceName DESC');
      await chartExplorerPage.chartEditor.runQuery();

      // The descending result must be the exact reverse of the ascending one,
      // proving the custom ORDER BY is driving the SQL query ordering.
      await expect
        .poll(async () => chartExplorerPage.getBarLabels(), { timeout: 10000 })
        .toEqual([...ascendingLabels].reverse());

      descendingLabels = await chartExplorerPage.getBarLabels();
    });

    await test.step('Apply a series limit and confirm the custom order still drives which bars are kept', async () => {
      const seriesLimit = 3;
      await chartExplorerPage.chartEditor.setSeriesLimit(seriesLimit);
      await chartExplorerPage.chartEditor.runQuery();

      await expect
        .poll(async () => chartExplorerPage.getBars().count(), {
          timeout: 10000,
        })
        .toBe(seriesLimit);

      // With ServiceName DESC + LIMIT 3, the kept bars must be the first three
      // of the descending order — not the three largest by value. This proves
      // the custom ORDER BY overrides the default value-descending ordering and
      // is honored alongside the series limit.
      await expect
        .poll(async () => chartExplorerPage.getBarLabels(), { timeout: 10000 })
        .toEqual(descendingLabels.slice(0, seriesLimit));
    });
  });

  test('should query an edited Order By instead of the last header sort on a table', async () => {
    const { chartEditor } = chartExplorerPage;
    let headerSortValues: string[] = [];
    let headerSortDesc = false;

    await test.step('Query a table grouped by ServiceName', async () => {
      await expect(chartExplorerPage.form).toBeVisible();
      await chartExplorerPage.page.waitForLoadState('networkidle');
      await chartEditor.setChartType(DisplayType.Table);
      await chartEditor.setGroupBy('ServiceName');
      await chartEditor.runQuery(false);
      await expect(
        chartExplorerPage.getTableSortButton('ServiceName'),
      ).toBeVisible({ timeout: 15000 });
    });

    await test.step('Sort by clicking the ServiceName header', async () => {
      await chartExplorerPage.getTableSortButton('ServiceName').click();
      await expect
        .poll(() => chartExplorerPage.getOrderByText(), { timeout: 10000 })
        .toMatch(/^ServiceName (ASC|DESC)$/);
      headerSortDesc = (await chartExplorerPage.getOrderByText()).endsWith(
        'DESC',
      );
      await expect(chartExplorerPage.getTableSortIndicators()).toHaveCount(1);

      await expect
        .poll(
          async () =>
            (await chartExplorerPage.getTableColumnValues('ServiceName'))
              .length,
          { timeout: 10000 },
        )
        .toBeGreaterThan(1);
      headerSortValues =
        await chartExplorerPage.getTableColumnValues('ServiceName');
    });

    await test.step('Edit the Order By to the opposite direction with a trailing modifier', async () => {
      // "NULLS LAST" has no trailing ASC/DESC, so the table can't show it as a
      // header sort; it must still be queried as typed.
      await chartEditor.setOrderBy(
        `ServiceName ${headerSortDesc ? 'ASC' : 'DESC'} NULLS LAST`,
      );
      await chartEditor.runQuery(false);

      await expect
        .poll(() => chartExplorerPage.getTableColumnValues('ServiceName'), {
          timeout: 10000,
        })
        .toEqual([...headerSortValues].reverse());
      await expect(chartExplorerPage.getTableSortIndicators()).toHaveCount(0);
    });

    await test.step('Clear the Order By and verify the header sort is not restored', async () => {
      await chartEditor.setOrderBy('');
      await chartEditor.runQuery(false);

      await expect
        .poll(
          async () =>
            (await chartExplorerPage.getTableColumnValues('ServiceName'))
              .length,
          { timeout: 10000 },
        )
        .toBeGreaterThan(1);
      await expect(chartExplorerPage.getTableSortIndicators()).toHaveCount(0);
      expect(await chartExplorerPage.getOrderByText()).toBe('');
    });
  });

  test(
    'should sort a metric table by a formula column whose alias has a space',
    { tag: ['@full-stack'] },
    async ({ page }) => {
      const { chartEditor } = chartExplorerPage;

      await test.step('Query a metric table with a formula aliased "duration min"', async () => {
        await expect(chartExplorerPage.form).toBeVisible();
        await chartEditor.setChartType(DisplayType.Table);
        await chartEditor.selectSource(DEFAULT_METRICS_SOURCE_NAME);
        await chartEditor.selectMetricForSeries(
          0,
          'container.cpu.utilization',
          'container.cpu.utilization:::::::gauge',
        );
        await chartEditor.addFormula('A * 100', 'duration min');
        await chartEditor.runQuery(false);
        await expect(
          chartExplorerPage.getTableSortButton('duration min'),
        ).toBeVisible({ timeout: 15000 });
      });

      await test.step('Sort by the formula column and verify the query succeeds', async () => {
        await chartExplorerPage.getTableSortButton('duration min').click();

        await expect
          .poll(() => chartExplorerPage.getOrderByText(), { timeout: 10000 })
          .toMatch(/^"duration min" (ASC|DESC)$/);
        await expect(
          chartExplorerPage
            .getTableSortButton('duration min')
            .getByTestId('raw-log-table-sort-indicator'),
        ).toBeVisible({ timeout: 15000 });
        await page.waitForLoadState('networkidle');
        await expect(page.getByTestId('chart-error-state')).toHaveCount(0);
        await expect(
          page.locator('table tbody tr[data-index]').first(),
        ).toBeVisible();
      });
    },
  );

  test('should apply a custom ORDER BY on a categorical pie chart', async () => {
    let ascendingLabels: string[] = [];
    let descendingLabels: string[] = [];

    await test.step('Verify chart configuration form is accessible', async () => {
      await expect(chartExplorerPage.form).toBeVisible();
      await chartExplorerPage.page.waitForLoadState('networkidle');
    });

    await test.step('Select the Pie chart type and group by ServiceName', async () => {
      await chartExplorerPage.chartEditor.setChartType(DisplayType.Pie);
      await chartExplorerPage.chartEditor.setGroupBy('ServiceName');
    });

    await test.step('Order by ServiceName ascending and capture the legend order', async () => {
      await chartExplorerPage.chartEditor.setOrderBy('ServiceName ASC');
      await chartExplorerPage.chartEditor.runQuery();

      // Recharts populates the pie legend progressively as the chart animates
      // in, so a single read can catch it with only one row. Poll until at
      // least two slices are present (the ordering needs >1 to be observable)
      // before capturing, mirroring the descending step below.
      await expect
        .poll(
          async () => (await chartExplorerPage.getPieLegendLabels()).length,
          {
            timeout: 15000,
          },
        )
        .toBeGreaterThan(1);

      ascendingLabels = await chartExplorerPage.getPieLegendLabels();
    });

    await test.step('Order by ServiceName descending and verify the order is reversed', async () => {
      await chartExplorerPage.chartEditor.setOrderBy('ServiceName DESC');
      await chartExplorerPage.chartEditor.runQuery();

      // The descending result must be the exact reverse of the ascending one,
      // proving the custom ORDER BY is driving the SQL query ordering.
      await expect
        .poll(async () => chartExplorerPage.getPieLegendLabels(), {
          timeout: 10000,
        })
        .toEqual([...ascendingLabels].reverse());

      descendingLabels = await chartExplorerPage.getPieLegendLabels();
    });

    await test.step('Apply a series limit and confirm the custom order still drives which slices are kept', async () => {
      const seriesLimit = 3;
      await chartExplorerPage.chartEditor.setSeriesLimit(seriesLimit);
      await chartExplorerPage.chartEditor.runQuery();

      // With ServiceName DESC + LIMIT 3, the kept slices must be the first
      // three of the descending order — not the three largest by value. This
      // proves the custom ORDER BY overrides the default value-descending
      // ordering and is honored alongside the series limit.
      await expect
        .poll(async () => chartExplorerPage.getPieLegendLabels(), {
          timeout: 10000,
        })
        .toEqual(descendingLabels.slice(0, seriesLimit));
    });
  });
  test(
    'should carry the builder config over to a macro-based SQL template when switching to SQL mode',
    { tag: '@full-stack' },
    async () => {
      // (beforeEach already navigated to /chart.) Wait for the editor to load.
      await test.step('Wait for the chart editor data to load', async () => {
        await chartExplorerPage.chartEditor.waitForDataToLoad();
      });

      // Select the source, keeping the default Line display type + count() series.
      await test.step('Select the E2E Logs source', async () => {
        await chartExplorerPage.chartEditor.selectSource(
          DEFAULT_LOGS_SOURCE_NAME,
        );
      });

      await test.step('Switch to SQL mode', async () => {
        await chartExplorerPage.chartEditor.switchToSqlMode();
      });

      await test.step('Verify the SQL editor is populated with a macro-based template derived from the builder config', async () => {
        const sqlEditor = chartExplorerPage.chartEditor.sqlEditorContent();
        await expect(sqlEditor).toContainText('$__sourceTable');
        await expect(sqlEditor).toContainText('$__fromTime_ms');
        await expect(sqlEditor).toContainText('$__toTime_ms');
        await expect(sqlEditor).toContainText('$__timeInterval(');
        await expect(sqlEditor).toContainText('$__filters');
        await expect(sqlEditor).toContainText('count()');
        // Macros, not hardcoded values
        await expect(sqlEditor).not.toContainText(E2E_LOGS_TABLE);
        await expect(sqlEditor).not.toContainText('INTERVAL 1');
      });

      await test.step('Run the generated SQL and verify a chart renders', async () => {
        await chartExplorerPage.chartEditor.runQuery();
        await expect(chartExplorerPage.getFirstChart()).toBeVisible();
      });
    },
  );

  test(
    'should not overwrite hand-edited SQL when toggling back to SQL mode',
    { tag: '@full-stack' },
    async () => {
      const handEditedSql = 'SELECT 1 AS hand_edited_marker';

      await test.step('Wait for the chart editor data to load', async () => {
        await chartExplorerPage.chartEditor.waitForDataToLoad();
      });

      await test.step('Select the E2E Logs source', async () => {
        await chartExplorerPage.chartEditor.selectSource(
          DEFAULT_LOGS_SOURCE_NAME,
        );
      });

      await test.step('Switch to SQL mode and wait for the auto-generated template', async () => {
        await chartExplorerPage.chartEditor.switchToSqlMode();
        await expect(
          chartExplorerPage.chartEditor.sqlEditorContent(),
        ).toContainText('$__sourceTable');
      });

      await test.step('Replace the SQL with a hand-written sentinel query', async () => {
        await chartExplorerPage.chartEditor.replaceSqlQuery(handEditedSql);
        await expect(
          chartExplorerPage.chartEditor.sqlEditorContent(),
        ).toContainText('hand_edited_marker');
      });

      await test.step('Switch back to Builder mode, then back to SQL mode', async () => {
        await chartExplorerPage.chartEditor.switchToBuilderMode();
        // Settle on a builder-only control (the series aggregation select)
        // to confirm the mode switch registered before toggling back.
        await expect(chartExplorerPage.chartEditor.aggFn).toBeVisible();
        await chartExplorerPage.chartEditor.switchToSqlMode();
      });

      await test.step('Verify the hand-edited SQL was not overwritten by regeneration', async () => {
        const sqlEditor = chartExplorerPage.chartEditor.sqlEditorContent();
        await expect(sqlEditor).toContainText('hand_edited_marker');
        await expect(sqlEditor).not.toContainText('$__sourceTable');
      });
    },
  );

  test(
    'should regenerate SQL when the builder is edited more recently than the SQL',
    { tag: '@full-stack' },
    async () => {
      const handEditedSql = 'SELECT 1 AS hand_edited_marker';

      await test.step('Wait for the chart editor data to load', async () => {
        await chartExplorerPage.chartEditor.waitForDataToLoad();
      });

      await test.step('Select the E2E Logs source', async () => {
        await chartExplorerPage.chartEditor.selectSource(
          DEFAULT_LOGS_SOURCE_NAME,
        );
      });

      await test.step('Switch to SQL mode and wait for the auto-generated template', async () => {
        await chartExplorerPage.chartEditor.switchToSqlMode();
        await expect(
          chartExplorerPage.chartEditor.sqlEditorContent(),
        ).toContainText('$__sourceTable');
      });

      await test.step('Replace the SQL with a hand-written sentinel query', async () => {
        await chartExplorerPage.chartEditor.replaceSqlQuery(handEditedSql);
        await expect(
          chartExplorerPage.chartEditor.sqlEditorContent(),
        ).toContainText('hand_edited_marker');
      });

      await test.step('Switch to Builder mode and make a builder edit (group by)', async () => {
        await chartExplorerPage.chartEditor.switchToBuilderMode();
        await expect(chartExplorerPage.chartEditor.aggFn).toBeVisible();
        // A genuine builder edit — this is now the most recent edit, so the
        // next switch to SQL should regenerate and discard the hand-edited SQL.
        await chartExplorerPage.chartEditor.setGroupBy('ServiceName');
      });

      await test.step('Switch back to SQL mode', async () => {
        await chartExplorerPage.chartEditor.switchToSqlMode();
      });

      await test.step('Verify the SQL was regenerated from the newer builder config', async () => {
        const sqlEditor = chartExplorerPage.chartEditor.sqlEditorContent();
        await expect(sqlEditor).toContainText('$__sourceTable');
        await expect(sqlEditor).not.toContainText('hand_edited_marker');
      });
    },
  );
});

const DAY_MS = 24 * 60 * 60 * 1000;
// "Oct 27"
const DATE_ONLY_LABEL = /^[A-Z][a-z]{2} \d{1,2}$/;
// "Oct 26 7:00PM"
const DATE_AND_SHORT_TIME_LABEL =
  /^[A-Z][a-z]{2} \d{1,2} \d{1,2}:\d{2}(AM|PM)$/;
// "Oct 26 7:00:00 PM"
const DATE_AND_TIME_LABEL =
  /^[A-Z][a-z]{2} \d{1,2} \d{1,2}:\d{2}:\d{2} (AM|PM)$/;
// "7:00:00 PM"
const TIME_ONLY_LABEL = /^\d{1,2}:\d{2}:\d{2} (AM|PM)$/;

async function runTimeChart(
  chartExplorerPage: ChartExplorerPage,
  rangeDays: number,
  granularityLabel: string,
) {
  const to = new Date();
  await chartExplorerPage.gotoWithTimeRange(
    new Date(to.getTime() - rangeDays * DAY_MS),
    to,
  );
  await chartExplorerPage.chartEditor.waitForDataToLoad();
  await chartExplorerPage.chartEditor.setGranularity(granularityLabel);
  await chartExplorerPage.chartEditor.runQuery();
}

test.describe(
  'Chart Explorer x-axis labels in UTC',
  { tag: ['@charts'] },
  () => {
    test.use({ timezoneId: 'UTC' });

    test('shows the date on every tick at daily granularity', async ({
      page,
    }) => {
      const chartExplorerPage = new ChartExplorerPage(page);
      await runTimeChart(chartExplorerPage, 30, '1 Day Granularity');

      await expect
        .poll(
          async () => (await chartExplorerPage.getTimeChartXAxisLabels())[1],
          { timeout: 15000 },
        )
        .toMatch(DATE_ONLY_LABEL);
      const labels = await chartExplorerPage.getTimeChartXAxisLabels();
      expect(labels.length).toBeGreaterThan(1);
      for (const label of labels) {
        expect(label).toMatch(DATE_ONLY_LABEL);
      }
      expect(new Set(labels).size).toBe(labels.length);
    });

    test('keeps time-only ticks after the first below daily granularity within a day', async ({
      page,
    }) => {
      const chartExplorerPage = new ChartExplorerPage(page);
      await runTimeChart(chartExplorerPage, 0.5, '1 Hour Granularity');

      await expect
        .poll(
          async () => (await chartExplorerPage.getTimeChartXAxisLabels())[1],
          { timeout: 15000 },
        )
        .toMatch(TIME_ONLY_LABEL);
      const [first, ...rest] =
        await chartExplorerPage.getTimeChartXAxisLabels();
      expect(first).toMatch(DATE_AND_TIME_LABEL);
      for (const label of rest) {
        expect(label).toMatch(TIME_ONLY_LABEL);
      }
    });

    test('shows the date on every tick below daily granularity over a multi-day range', async ({
      page,
    }) => {
      const chartExplorerPage = new ChartExplorerPage(page);
      await runTimeChart(chartExplorerPage, 2, '1 Hour Granularity');

      await expect
        .poll(
          async () => (await chartExplorerPage.getTimeChartXAxisLabels())[1],
          { timeout: 15000 },
        )
        .toMatch(DATE_AND_SHORT_TIME_LABEL);
      const [first, ...rest] =
        await chartExplorerPage.getTimeChartXAxisLabels();
      expect(first).toMatch(DATE_AND_TIME_LABEL);
      for (const label of rest) {
        expect(label).toMatch(DATE_AND_SHORT_TIME_LABEL);
      }
    });
  },
);

test.describe(
  'Chart Explorer x-axis labels outside UTC',
  { tag: ['@charts'] },
  () => {
    test.use({ timezoneId: 'America/New_York' });

    test('shows the date and time when daily buckets do not start at local midnight', async ({
      page,
    }) => {
      const chartExplorerPage = new ChartExplorerPage(page);
      await runTimeChart(chartExplorerPage, 30, '1 Day Granularity');

      await expect
        .poll(
          async () => (await chartExplorerPage.getTimeChartXAxisLabels())[1],
          { timeout: 15000 },
        )
        .toMatch(DATE_AND_SHORT_TIME_LABEL);
      const labels = await chartExplorerPage.getTimeChartXAxisLabels();
      expect(labels.length).toBeGreaterThan(1);
      for (const label of labels) {
        expect(label).toMatch(DATE_AND_SHORT_TIME_LABEL);
      }
    });
  },
);

test.describe('Chart Explorer save to dashboard', { tag: ['@charts'] }, () => {
  test(
    'saves the chart to a new dashboard',
    { tag: '@full-stack' },
    async ({ page }) => {
      const chartExplorerPage = new ChartExplorerPage(page);
      const dashboardPage = new DashboardPage(page);
      const dashboardName = `E2E Explorer Dashboard ${Date.now()}`;
      // The explorer has no name field, so the tile takes the default name
      // for the default query: a count of events.
      const defaultChartName = 'Count of events';

      await test.step('Open the explorer and run the default chart', async () => {
        await chartExplorerPage.goto();
        await expect(chartExplorerPage.form).toBeVisible();
        await chartExplorerPage.chartEditor.runQuery();
      });

      await test.step('Save the chart to a new dashboard', async () => {
        await expect(chartExplorerPage.saveToDashboardButton).toBeVisible();
        await chartExplorerPage.saveToNewDashboard(dashboardName);
      });

      await test.step('Open the dashboard and find the chart on it', async () => {
        await chartExplorerPage.openSavedDashboard(dashboardName);
        await dashboardPage.waitForLoaded();
        await expect(
          dashboardPage.getDashboardHeading(dashboardName),
        ).toBeVisible();
        await expect(dashboardPage.getTile(0)).toContainText(defaultChartName);
      });
    },
  );
});
