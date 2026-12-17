/**
 * Static list and SQL query filters with "Include "All" option" offer "All" in
 * their dropdown. Picking it stores `all: true` in the `filters=` param and
 * hands tiles every option.
 */
import { DashboardPage } from '../page-objects/DashboardPage';
import { expect, test } from '../utils/base-test';
import {
  DEFAULT_CONNECTION_NAME,
  DEFAULT_LOGS_SOURCE_NAME,
} from '../utils/constants';
import { expectFiltersParam } from '../utils/filters-param';

const ENVIRONMENTS = ['prod', 'staging', 'dev'];
const ALL_ENTRY = {
  type: 'variable' as const,
  name: 'env',
  values: [],
  all: true as const,
};

test.describe(
  'Dashboard filter "All" option',
  { tag: ['@dashboard', '@full-stack'] },
  () => {
    let dashboardPage: DashboardPage;

    test.beforeEach(async ({ page }) => {
      dashboardPage = new DashboardPage(page);
      await dashboardPage.goto();
      await dashboardPage.createNewDashboard();
      await dashboardPage.addMarkdownTile('Envs', 'Environments: $env');
      await dashboardPage.openEditFiltersModal();
      await dashboardPage.addStaticListFilterToDashboard(
        'Environment',
        ENVIRONMENTS,
        { variableName: 'env', allowAll: true },
      );
      await dashboardPage.closeFiltersModal();
    });

    test('selects every option for tiles', async ({ page }) => {
      await dashboardPage.openFilterDropdown('Environment');
      await dashboardPage.getFilterOption('All').click();

      await expect(
        dashboardPage.getFilterPill('Environment', 'All'),
      ).toBeVisible();
      await expectFiltersParam(page, [ALL_ENTRY]);
      await expect(dashboardPage.getTile(0)).toContainText(
        'Environments: dev, prod, staging',
      );
    });

    test('replaces "All" with a value picked after it', async ({ page }) => {
      await dashboardPage.openFilterDropdown('Environment');
      await dashboardPage.getFilterOption('All').click();
      await expectFiltersParam(page, [ALL_ENTRY]);

      await dashboardPage.openFilterDropdown('Environment');
      await dashboardPage.getFilterOption('prod').click();

      await expect(
        dashboardPage.getFilterPill('Environment', 'prod'),
      ).toBeVisible();
      await expect(
        dashboardPage.getFilterPill('Environment', 'All'),
      ).toHaveCount(0);
      await expectFiltersParam(page, [
        { type: 'variable', name: 'env', values: ['prod'] },
      ]);
    });
  },
);

test.describe(
  'Dashboard SQL query filter "All" option',
  { tag: ['@dashboard', '@full-stack'] },
  () => {
    const addRegionFilter = async (
      dashboardPage: DashboardPage,
      sql: string,
    ) => {
      await dashboardPage.goto();
      await dashboardPage.createNewDashboard();
      await dashboardPage.addMarkdownTile('Regions', 'Regions: $region');
      await dashboardPage.openEditFiltersModal();
      await dashboardPage.addSqlQueryFilterToDashboard({
        name: 'Region',
        connectionName: DEFAULT_CONNECTION_NAME,
        sql,
        variableName: 'region',
        allowAll: true,
      });
      await dashboardPage.closeFiltersModal();
      await dashboardPage.openFilterDropdown('Region');
      await dashboardPage.getFilterOption('All').click();
    };

    test('selects every option the query returns for tiles', async ({
      page,
    }) => {
      const dashboardPage = new DashboardPage(page);
      await addRegionFilter(
        dashboardPage,
        "SELECT arrayJoin(['us-west', 'eu-west'])",
      );

      await expectFiltersParam(page, [
        { type: 'variable', name: 'region', values: [], all: true },
      ]);
      await expect(dashboardPage.getTile(0)).toContainText(
        'Regions: eu-west, us-west',
      );
      await dashboardPage.editTile(0);
      await expect(page.getByTestId('tile-editor-form')).toContainText(
        'Regions: eu-west, us-west',
      );
    });

    test('blocks tiles when the query returns no options', async ({ page }) => {
      const dashboardPage = new DashboardPage(page);
      await addRegionFilter(dashboardPage, "SELECT 'us-west' WHERE 0");

      await expect(
        dashboardPage.getTile(0).getByTestId('tile-unavailable-variables'),
      ).toContainText(
        '"All" on Region has no options: its query returned no rows.',
      );
    });

    test("narrows another filter's options to every option it selects", async ({
      page,
    }) => {
      const dashboardPage = new DashboardPage(page);
      await addRegionFilter(
        dashboardPage,
        "SELECT arrayJoin(['us-west', 'eu-west'])",
      );
      await dashboardPage.openEditFiltersModal();
      await dashboardPage.addSqlQueryFilterToDashboard({
        name: 'Zone',
        connectionName: DEFAULT_CONNECTION_NAME,
        sql: "SELECT zone FROM (SELECT arrayJoin([('us-west', 'us-west-1'), ('eu-west', 'eu-west-1'), ('ap-south', 'ap-south-1')]) AS t, t.1 AS region, t.2 AS zone) WHERE $__filter(region, $region)",
        variableName: 'zone',
      });
      await dashboardPage.closeFiltersModal();

      await dashboardPage.openFilterDropdown('Zone');

      await expect(dashboardPage.getFilterOption('us-west-1')).toBeVisible();
      await expect(dashboardPage.getFilterOption('eu-west-1')).toBeVisible();
      await expect(dashboardPage.getFilterOption('ap-south-1')).toHaveCount(0);
    });

    test('won\'t save filters whose queries reference each other with "All"', async ({
      page,
    }) => {
      const dashboardPage = new DashboardPage(page);
      await addRegionFilter(
        dashboardPage,
        "SELECT arrayJoin(['us-west', 'eu-west'])",
      );
      await dashboardPage.openEditFiltersModal();
      await dashboardPage.addSqlQueryFilterToDashboard({
        name: 'Cloud',
        connectionName: DEFAULT_CONNECTION_NAME,
        sql: "SELECT arrayJoin(['aws', 'gcp']) AS cloud WHERE $__filter(cloud, $region) OR 1=1",
        variableName: 'cloud',
        allowAll: true,
      });
      await page.getByTestId('edit-filter-button-Region').click();
      await dashboardPage.fillSqlQueryFilterForm({
        name: 'Region',
        connectionName: DEFAULT_CONNECTION_NAME,
        sql: "SELECT arrayJoin(['us-west', 'eu-west']) AS region WHERE $__filter(region, $cloud) OR 1=1",
      });
      await page.getByTestId('save-filter-button').click();

      await expect(
        dashboardPage
          .getFilterForm()
          .getByText(
            'Cloud and Region reference each other in their options queries',
            { exact: false },
          ),
      ).toBeVisible();
    });

    test('refuses a loop saved from the SQL expression filter editor', async ({
      page,
    }) => {
      const dashboardPage = new DashboardPage(page);
      await dashboardPage.goto();
      await dashboardPage.createNewDashboard();
      await dashboardPage.openEditFiltersModal();
      await dashboardPage.addCustomFilter(
        'Tier',
        DEFAULT_LOGS_SOURCE_NAME,
        'ServiceName',
        {
          variableName: 'tier',
        },
      );
      await dashboardPage.addSqlQueryFilterToDashboard({
        name: 'Cloud',
        connectionName: DEFAULT_CONNECTION_NAME,
        sql: "SELECT 'aws' AS cloud WHERE $__filter(cloud, $tier)",
        variableName: 'cloud',
        allowAll: true,
      });
      await dashboardPage.openEditFilterForm('Tier');
      await dashboardPage.fillFilterDropdownValuesWhere({
        value: '$__filter(ServiceName, $cloud)',
        language: 'sql',
      });
      await page.getByTestId('save-filter-button').click();

      await expect(page.getByTestId('filter-save-error')).toContainText(
        'Cloud and Tier reference each other in their options queries',
      );

      await dashboardPage.fillFilterDropdownValuesWhere({
        value: '1=1',
        language: 'sql',
      });
      await page.getByTestId('save-filter-button').click();
      await expect(dashboardPage.getFilterItemByName('Tier')).toBeVisible();
    });

    test('shows an error on tiles and editor previews when the query returns over 1,000 options', async ({
      page,
    }) => {
      const dashboardPage = new DashboardPage(page);
      await addRegionFilter(
        dashboardPage,
        'SELECT toString(number) FROM numbers(1001)',
      );

      await expect(dashboardPage.getTile(0)).toContainText(
        'covers more than 1,000 options',
      );
      await dashboardPage.editTile(0);
      await expect(page.getByTestId('preview-blocked')).toContainText(
        'covers more than 1,000 options',
      );
    });
  },
);
