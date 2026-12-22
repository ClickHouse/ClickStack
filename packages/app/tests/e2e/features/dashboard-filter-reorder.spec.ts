/**
 * Filters are stored as an ordered list, and that order drives both the Edit
 * Filters modal's list and the filter bar on the dashboard. The modal's up/down
 * controls on each row let a user change that order, and the change persists.
 */
import { DashboardPage } from '../page-objects/DashboardPage';
import { expect, test } from '../utils/base-test';

const FILTERS = ['Alpha', 'Bravo', 'Charlie'] as const;

test.describe(
  'Dashboard filter reordering',
  { tag: ['@dashboard', '@full-stack'] },
  () => {
    let dashboardPage: DashboardPage;

    test.beforeEach(async ({ page }) => {
      dashboardPage = new DashboardPage(page);
      await dashboardPage.goto();
    });

    const createThreeFilters = async () => {
      await dashboardPage.createNewDashboard();
      await dashboardPage.openEditFiltersModal();
      for (const [i, name] of FILTERS.entries()) {
        await dashboardPage.addStaticListFilterToDashboard(name, ['x', 'y'], {
          variableName: `v${i}`,
        });
      }
    };

    test('reorders filters with the up/down controls and persists the order', async ({
      page,
    }) => {
      test.setTimeout(150000);

      await test.step('Create three filters in a known order', async () => {
        await createThreeFilters();
        await expect
          .poll(() => dashboardPage.getFilterListItemNames(), {
            timeout: 15000,
          })
          .toEqual([...FILTERS]);
      });

      await test.step('The ends are pinned: up on the first, down on the last', async () => {
        await expect(
          dashboardPage.getMoveFilterUpButton('Alpha'),
        ).toBeDisabled();
        await expect(
          dashboardPage.getMoveFilterDownButton('Charlie'),
        ).toBeDisabled();
        await expect(
          dashboardPage.getMoveFilterDownButton('Alpha'),
        ).toBeEnabled();
      });

      // Each move persists through the dashboard update mutation, so poll until
      // the reordered list lands before issuing the next move.
      await test.step('Moving the first filter down swaps it with the second', async () => {
        await dashboardPage.moveFilterDown('Alpha');
        await expect
          .poll(() => dashboardPage.getFilterListItemNames(), {
            timeout: 15000,
          })
          .toEqual(['Bravo', 'Alpha', 'Charlie']);
      });

      await test.step('Moving the last filter up swaps it with the one above', async () => {
        await dashboardPage.moveFilterUp('Charlie');
        await expect
          .poll(() => dashboardPage.getFilterListItemNames(), {
            timeout: 15000,
          })
          .toEqual(['Bravo', 'Charlie', 'Alpha']);
      });

      await test.step('The new order survives a reload', async () => {
        await dashboardPage.closeFiltersModal();
        await page.reload();
        await dashboardPage.waitForLoaded();
        await dashboardPage.openEditFiltersModal();
        await expect
          .poll(() => dashboardPage.getFilterListItemNames(), {
            timeout: 15000,
          })
          .toEqual(['Bravo', 'Charlie', 'Alpha']);
      });
    });
  },
);
