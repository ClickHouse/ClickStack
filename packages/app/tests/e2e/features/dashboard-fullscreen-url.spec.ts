/**
 * The fullscreen tile view lives in the `?fullscreenTileId` query param so a
 * single tile can be shared by link. These tests guard its interaction with
 * the other dashboard URL params (time range, granularity, where, group
 * state) and with browser history.
 */
import { Page } from '@playwright/test';

import { DashboardPage } from '../page-objects/DashboardPage';
import { getApiUrl, getSources } from '../utils/api-helpers';
import { expect, test } from '../utils/base-test';
import { DEFAULT_LOGS_SOURCE_NAME } from '../utils/constants';

const markdownTile = (
  sourceId: string,
  id: string,
  x: number,
  placement: { containerId?: string; tabId?: string } = {},
) => ({
  id,
  x,
  y: 0,
  w: 12,
  h: 4,
  ...placement,
  config: {
    name: id,
    source: sourceId,
    displayType: 'markdown',
    select: [],
    where: '',
    whereLanguage: 'lucene',
    markdown: tileContent(id),
  },
});

const tileContent = (id: string) => `Fullscreen content ${id}`;

const rangeHours = (params: Record<string, string>) =>
  (Number(params.to) - Number(params.from)) / (60 * 60 * 1000);

async function seedDashboard(page: Page): Promise<string> {
  const logSources = await getSources(page, 'log');
  const sourceId: string = logSources.find(
    (s: { name: string }) => s.name === DEFAULT_LOGS_SOURCE_NAME,
  ).id;
  const tile = markdownTile.bind(null, sourceId);
  const res = await page.request.post(`${getApiUrl()}/dashboards`, {
    data: {
      name: `E2E fullscreen URL ${Date.now()}`,
      containers: [
        { id: 'collapsed-group', title: 'Collapsed group', collapsed: true },
        {
          id: 'tabbed-group',
          title: 'Tabbed group',
          collapsed: false,
          tabs: [
            { id: 'tab-one', title: 'Tab one' },
            { id: 'tab-two', title: 'Tab two' },
          ],
        },
      ],
      tiles: [
        tile('tile-a', 0),
        tile('tile-b', 12),
        tile('tile-collapsed', 0, { containerId: 'collapsed-group' }),
        tile('tile-tab-one', 0, {
          containerId: 'tabbed-group',
          tabId: 'tab-one',
        }),
        tile('tile-tab-two', 0, {
          containerId: 'tabbed-group',
          tabId: 'tab-two',
        }),
        tile('tile-stale-tab', 12, {
          containerId: 'tabbed-group',
          tabId: 'deleted-tab',
        }),
      ],
      tags: [],
    },
  });
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  return body.id ?? body._id;
}

test.describe(
  'Dashboard fullscreen tile URL state',
  { tag: ['@dashboard', '@full-stack'] },
  () => {
    let dashboardPage: DashboardPage;
    let dashboardId: string;

    // Fixed past range so the values can be compared exactly.
    const to = Date.UTC(2026, 0, 15, 12, 0, 0);
    const from = to - 2 * 60 * 60 * 1000;
    const baseParams = {
      from: String(from),
      to: String(to),
      granularity: '5 minute',
    };

    test.beforeEach(async ({ page }) => {
      test.setTimeout(60000);
      dashboardPage = new DashboardPage(page);
      dashboardId = await seedDashboard(page);
    });

    async function expectFullscreenShowing(tileId: string) {
      await expect(dashboardPage.fullscreenModalBody).toContainText(
        tileContent(tileId),
      );
      await expect
        .poll(() => dashboardPage.getFullscreenTileIdParam())
        .toBe(tileId);
    }

    async function expectFullscreenClosed() {
      await expect(dashboardPage.fullscreenModalBody).toHaveCount(0);
      await expect
        .poll(() => dashboardPage.getFullscreenTileIdParam())
        .toBeNull();
      expect(dashboardPage.getFullscreenViewParams()).toEqual({
        from: null,
        to: null,
        granularity: null,
      });
    }

    test('a link with the param opens that tile fullscreen with the URL time range and granularity', async () => {
      await dashboardPage.gotoDashboardWithParams(dashboardId, {
        ...baseParams,
        fullscreenTileId: 'tile-b',
      });

      await test.step('The linked tile opens fullscreen', async () => {
        await expectFullscreenShowing('tile-b');
        await expect(dashboardPage.fullscreenModalBody).not.toContainText(
          tileContent('tile-a'),
        );
      });

      await test.step('The fullscreen pickers start from the URL values', async () => {
        await expect(dashboardPage.fullscreenTimePickerInput).toHaveValue(
          await dashboardPage.dashboardTimePickerInput.inputValue(),
        );
        await expect(dashboardPage.fullscreenGranularityPicker).toHaveValue(
          '5 Minutes Granularity',
        );
      });

      await test.step('Closing removes only the fullscreen param', async () => {
        await dashboardPage.closeFullscreen();
        await expectFullscreenClosed();
        expect(dashboardPage.getUrlParamsExceptFullscreen()).toMatchObject(
          baseParams,
        );
      });

      await test.step('The fullscreen view survives a reload', async () => {
        await dashboardPage.goBack();
        await expectFullscreenShowing('tile-b');
        await dashboardPage.reload();
        await expectFullscreenShowing('tile-b');
        expect(dashboardPage.getUrlParamsExceptFullscreen()).toMatchObject(
          baseParams,
        );
      });
    });

    test('entering and exiting fullscreen keeps time range, granularity, and where params', async () => {
      await dashboardPage.gotoDashboardWithParams(dashboardId, baseParams);
      await expect(dashboardPage.getTileById('tile-a')).toBeVisible();

      await dashboardPage.setGlobalFilter('ServiceName:fullscreen-test');
      await expect
        .poll(() => dashboardPage.getUrlParamsExceptFullscreen().where)
        .toBeTruthy();
      const paramsBefore = dashboardPage.getUrlParamsExceptFullscreen();
      expect(paramsBefore).toMatchObject(baseParams);

      await test.step('Open with the toolbar button', async () => {
        await dashboardPage.openFullscreenForTileId('tile-a');
        await expectFullscreenShowing('tile-a');
        expect(dashboardPage.getUrlParamsExceptFullscreen()).toMatchObject(
          paramsBefore,
        );
      });

      await test.step('Fullscreen picker changes keep the tile open and leave dashboard params alone', async () => {
        await dashboardPage.selectFullscreenRelativeTime('Last 15 minutes');
        await dashboardPage.changeFullscreenGranularity('1 Minute Granularity');
        await expect(dashboardPage.fullscreenGranularityPicker).toHaveValue(
          '1 Minute Granularity',
        );
        await expectFullscreenShowing('tile-a');
        expect(dashboardPage.getUrlParamsExceptFullscreen()).toMatchObject(
          paramsBefore,
        );
      });

      await test.step('Close with Escape', async () => {
        await dashboardPage.closeFullscreen();
        await expectFullscreenClosed();
        expect(dashboardPage.getUrlParamsExceptFullscreen()).toMatchObject(
          paramsBefore,
        );
      });

      await test.step('The f shortcut toggles the param', async () => {
        await dashboardPage.pressFullscreenHotkeyOnTile('tile-b');
        await expectFullscreenShowing('tile-b');
        await dashboardPage.pressFullscreenHotkey();
        await expectFullscreenClosed();
        expect(dashboardPage.getUrlParamsExceptFullscreen()).toMatchObject(
          paramsBefore,
        );
      });
    });

    test('the range and granularity picked in fullscreen are shared by the link', async () => {
      await dashboardPage.gotoDashboardWithParams(dashboardId, baseParams);
      await expect(dashboardPage.getTileById('tile-a')).toBeVisible();
      await dashboardPage.openFullscreenForTileId('tile-a');
      const dashboardRangeText =
        await dashboardPage.fullscreenTimePickerInput.inputValue();

      await test.step('Picker changes go to the fullscreen params only', async () => {
        await dashboardPage.selectFullscreenRelativeTime('Last 15 minutes');
        await expect
          .poll(() => dashboardPage.getFullscreenViewParams().from)
          .not.toBeNull();
        await dashboardPage.changeFullscreenGranularity('1 Minute Granularity');
        await expect
          .poll(() => dashboardPage.getFullscreenViewParams().granularity)
          .toBe('1 minute');
        const { from: fsFrom, to: fsTo } =
          dashboardPage.getFullscreenViewParams();
        expect(rangeHours({ from: fsFrom ?? '', to: fsTo ?? '' })).toBeCloseTo(
          0.25,
          2,
        );
        expect(dashboardPage.getUrlParamsExceptFullscreen()).toMatchObject(
          baseParams,
        );
      });

      const fullscreenParams = dashboardPage.getFullscreenViewParams();

      await test.step('Opening the link restores the fullscreen pickers', async () => {
        await dashboardPage.reload();
        await expectFullscreenShowing('tile-a');
        expect(dashboardPage.getFullscreenViewParams()).toEqual(
          fullscreenParams,
        );
        await expect(dashboardPage.fullscreenGranularityPicker).toHaveValue(
          '1 Minute Granularity',
        );
        await expect(dashboardPage.fullscreenTimePickerInput).not.toHaveValue(
          dashboardRangeText,
        );
        expect(dashboardPage.getUrlParamsExceptFullscreen()).toMatchObject(
          baseParams,
        );
      });

      await test.step('Back steps through the picker changes, then closes', async () => {
        await dashboardPage.goBack();
        await expectFullscreenShowing('tile-a');
        await expect(dashboardPage.fullscreenGranularityPicker).toHaveValue(
          '5 Minutes Granularity',
        );
        await dashboardPage.goBack();
        await expectFullscreenShowing('tile-a');
        await expect(dashboardPage.fullscreenTimePickerInput).toHaveValue(
          dashboardRangeText,
        );
        await dashboardPage.goBack();
        await expectFullscreenClosed();
      });
    });

    test('reopening fullscreen drops picker text that was typed but not applied', async () => {
      await dashboardPage.gotoDashboardWithParams(dashboardId, baseParams);
      await expect(dashboardPage.getTileById('tile-a')).toBeVisible();
      await dashboardPage.openFullscreenForTileId('tile-a');
      const dashboardRangeText =
        await dashboardPage.fullscreenTimePickerInput.inputValue();

      await dashboardPage.typeFullscreenTimeRange('Last 3 days');
      await dashboardPage.closeFullscreenFromPicker();
      await expectFullscreenClosed();

      await dashboardPage.openFullscreenForTileId('tile-a');
      await expect(dashboardPage.fullscreenTimePickerInput).toHaveValue(
        dashboardRangeText,
      );
    });

    test('rapid time range and fullscreen changes end in the combined URL state', async () => {
      await dashboardPage.gotoDashboardWithParams(dashboardId, baseParams);
      await expect(dashboardPage.getTileById('tile-a')).toBeVisible();

      await test.step('Change the time range, then open fullscreen right away', async () => {
        await dashboardPage.timePicker.selectRelativeTime('Last 6 hours');
        await dashboardPage.openFullscreenForTileId('tile-a');
        await expectFullscreenShowing('tile-a');
        await expect
          .poll(() => dashboardPage.getUrlParamsExceptFullscreen().from)
          .not.toBe(baseParams.from);
        const params = dashboardPage.getUrlParamsExceptFullscreen();
        expect(rangeHours(params)).toBeCloseTo(6, 2);
        expect(params.granularity).toBe(baseParams.granularity);
      });

      await test.step('Close fullscreen, then change the time range right away', async () => {
        await dashboardPage.closeFullscreen();
        await dashboardPage.timePicker.selectRelativeTime('Last 1 hour');
        await expectFullscreenClosed();
        await expect
          .poll(() =>
            Math.round(
              rangeHours(dashboardPage.getUrlParamsExceptFullscreen()),
            ),
          )
          .toBe(1);
        expect(dashboardPage.getUrlParamsExceptFullscreen().granularity).toBe(
          baseParams.granularity,
        );
      });
    });

    test('back and forward toggle the fullscreen view', async () => {
      await dashboardPage.gotoDashboardWithParams(dashboardId, baseParams);
      await expect(dashboardPage.getTileById('tile-a')).toBeVisible();

      await dashboardPage.openFullscreenForTileId('tile-a');
      await expectFullscreenShowing('tile-a');
      await dashboardPage.closeFullscreen();
      await expectFullscreenClosed();

      await test.step('Back reopens the tile', async () => {
        await dashboardPage.goBack();
        await expectFullscreenShowing('tile-a');
      });

      await test.step('Back again returns to the dashboard', async () => {
        await dashboardPage.goBack();
        await expectFullscreenClosed();
        await expect(dashboardPage.getTileById('tile-a')).toBeVisible();
      });

      await test.step('Forward reopens the tile', async () => {
        await dashboardPage.goForward();
        await expectFullscreenShowing('tile-a');
        expect(dashboardPage.getUrlParamsExceptFullscreen()).toMatchObject(
          baseParams,
        );
      });

      await test.step('Forward again closes it', async () => {
        await dashboardPage.goForward();
        await expectFullscreenClosed();
        expect(dashboardPage.getUrlParamsExceptFullscreen()).toMatchObject(
          baseParams,
        );
      });
    });

    test('a live dashboard keeps the fullscreen picker values while the tab is hidden', async () => {
      // Without a URL granularity, hiding the tab swaps the tiles from the
      // live auto granularity back to none.
      await dashboardPage.gotoDashboardWithParams(dashboardId, {
        from: baseParams.from,
        to: baseParams.to,
      });
      await expect(dashboardPage.getTileById('tile-a')).toBeVisible();
      await dashboardPage.toggleLiveMode();

      await dashboardPage.openFullscreenForTileId('tile-a');
      await dashboardPage.selectFullscreenRelativeTime('Last 15 minutes');
      await dashboardPage.changeFullscreenGranularity('1 Minute Granularity');
      await expect(dashboardPage.fullscreenGranularityPicker).toHaveValue(
        '1 Minute Granularity',
      );
      const fullscreenRange =
        await dashboardPage.fullscreenTimePickerInput.inputValue();

      await dashboardPage.setTabHidden(true);
      await dashboardPage.setTabHidden(false);

      await expectFullscreenShowing('tile-a');
      await expect(dashboardPage.fullscreenGranularityPicker).toHaveValue(
        '1 Minute Granularity',
      );
      await expect(dashboardPage.fullscreenTimePickerInput).toHaveValue(
        fullscreenRange,
      );
    });

    test('an unknown tile ID shows the normal dashboard', async () => {
      await dashboardPage.gotoDashboardWithParams(dashboardId, {
        ...baseParams,
        fullscreenTileId: 'no-such-tile',
      });

      await expect(dashboardPage.getTileById('tile-a')).toBeVisible();
      await expect(dashboardPage.fullscreenModalBody).toHaveCount(0);

      await test.step('A tile whose tab no longer exists leaves the tabs alone', async () => {
        await dashboardPage.gotoDashboardWithParams(dashboardId, {
          ...baseParams,
          fullscreenTileId: 'tile-stale-tab',
        });
        await expect(dashboardPage.getTileById('tile-tab-one')).toBeVisible();
        await expect(dashboardPage.fullscreenModalBody).toHaveCount(0);
        expect(dashboardPage.getActiveTabsParam()).toEqual({});
      });

      await test.step('Opening a real tile replaces the unknown ID', async () => {
        await dashboardPage.openFullscreenForTileId('tile-a');
        await expectFullscreenShowing('tile-a');
        expect(dashboardPage.getUrlParamsExceptFullscreen()).toMatchObject(
          baseParams,
        );
      });
    });

    test('a link to a tile in a collapsed group or inactive tab reveals it', async () => {
      await test.step('Collapsed group', async () => {
        await dashboardPage.gotoDashboardWithParams(dashboardId, {
          ...baseParams,
          fullscreenTileId: 'tile-collapsed',
        });
        await expectFullscreenShowing('tile-collapsed');
        await expect
          .poll(() => dashboardPage.getExpandedParam())
          .toContain('collapsed-group');
        await dashboardPage.closeFullscreen();
        await expect(dashboardPage.getTileById('tile-collapsed')).toBeVisible();
      });

      await test.step('Inactive tab', async () => {
        await dashboardPage.gotoDashboardWithParams(dashboardId, {
          ...baseParams,
          fullscreenTileId: 'tile-tab-two',
        });
        await expectFullscreenShowing('tile-tab-two');
        await expect
          .poll(() => dashboardPage.getActiveTabsParam()['tabbed-group'])
          .toBe('tab-two');
        await dashboardPage.closeFullscreen();
        await expect(dashboardPage.getTileById('tile-tab-two')).toBeVisible();
        await expect(dashboardPage.getTileById('tile-tab-one')).toHaveCount(0);
        expect(dashboardPage.getUrlParamsExceptFullscreen()).toMatchObject(
          baseParams,
        );
      });
    });
  },
);
