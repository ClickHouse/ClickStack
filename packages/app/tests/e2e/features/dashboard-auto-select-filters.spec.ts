/**
 * A filter with "Auto-select when there's only one option" takes the option its
 * dropdown offers whenever there is exactly one, so a cascade of filters needs
 * no click once a parent narrows a child to one option.
 */
import { DashboardPage } from '../page-objects/DashboardPage';
import { expect, test } from '../utils/base-test';
import { DEFAULT_CONNECTION_NAME } from '../utils/constants';
import { expectFiltersParam } from '../utils/filters-param';

const REGIONS_SQL =
  "SELECT region FROM (SELECT arrayJoin([('prod', 'us-west'), ('staging', 'eu-west'), ('dev', 'ap-south'), ('dev', 'ap-east')]) AS t, t.1 AS env, t.2 AS region) WHERE $__filter(env, $env)";

test.describe(
  'Dashboard filter auto-select',
  { tag: ['@dashboard', '@full-stack'] },
  () => {
    let dashboardPage: DashboardPage;

    test.beforeEach(async ({ page }) => {
      dashboardPage = new DashboardPage(page);
      await dashboardPage.goto();
      await dashboardPage.createNewDashboard();
      await dashboardPage.addMarkdownTile('Region', 'Region: $region');
      await dashboardPage.openEditFiltersModal();
      await dashboardPage.addStaticListFilterToDashboard(
        'Environment',
        ['prod', 'staging', 'dev'],
        { variableName: 'env', singleSelect: true },
      );
      await dashboardPage.addSqlQueryFilterToDashboard({
        name: 'Region',
        connectionName: DEFAULT_CONNECTION_NAME,
        sql: REGIONS_SQL,
        variableName: 'region',
        autoSelectOnlyOption: true,
      });
      await dashboardPage.closeFiltersModal();
    });

    test('selects the only option once another filter narrows it to one', async ({
      page,
    }) => {
      await expect(
        dashboardPage.getFilterPill('Region', 'us-west'),
      ).toHaveCount(0);

      await dashboardPage.openFilterDropdown('Environment');
      await dashboardPage.getFilterOption('prod').click();

      await expect(
        dashboardPage.getFilterPill('Region', 'us-west'),
      ).toBeVisible();
      await expectFiltersParam(page, [
        { type: 'variable', name: 'env', values: ['prod'] },
        { type: 'variable', name: 'region', values: ['us-west'] },
      ]);
      await expect(dashboardPage.getTile(0)).toContainText('Region: us-west');
    });

    test('replaces the selection when the only option changes, and keeps it when there are several', async ({
      page,
    }) => {
      await dashboardPage.openFilterDropdown('Environment');
      await dashboardPage.getFilterOption('prod').click();
      await expect(
        dashboardPage.getFilterPill('Region', 'us-west'),
      ).toBeVisible();

      await dashboardPage.openFilterDropdown('Environment');
      await dashboardPage.getFilterOption('staging').click();
      await expect(
        dashboardPage.getFilterPill('Region', 'eu-west'),
      ).toBeVisible();
      await expect(dashboardPage.getTile(0)).toContainText('Region: eu-west');

      await dashboardPage.openFilterDropdown('Environment');
      await dashboardPage.getFilterOption('dev').click();
      await dashboardPage.openFilterDropdown('Region');
      await expect(dashboardPage.getFilterOption('ap-south')).toBeVisible();
      await expect(dashboardPage.getFilterOption('ap-east')).toBeVisible();
      await expectFiltersParam(page, [
        { type: 'variable', name: 'env', values: ['dev'] },
        { type: 'variable', name: 'region', values: ['eu-west'] },
      ]);
    });
  },
);

test.describe(
  'Dashboard connection variable auto-select',
  { tag: ['@dashboard', '@full-stack'] },
  () => {
    test('selects the only connection', async ({ page }) => {
      const dashboardPage = new DashboardPage(page);
      await dashboardPage.goto();
      await dashboardPage.createNewDashboard();
      await dashboardPage.openEditFiltersModal();
      await dashboardPage.addConnectionFilterToDashboard('Cluster', 'conn', {
        autoSelectOnlyOption: true,
      });
      await dashboardPage.closeFiltersModal();

      await expect(dashboardPage.getFilterSelectByName('Cluster')).toHaveValue(
        DEFAULT_CONNECTION_NAME,
      );
      await expect(
        page.getByTestId('dashboard-filter-required-Cluster'),
      ).toHaveCount(0);
    });
  },
);
