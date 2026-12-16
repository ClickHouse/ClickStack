import { OnboardingTaskId } from '@hyperdx/common-utils/dist/types';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fromPartial } from '@total-typescript/shoehorn';

import api from '@/api';
import { useConnections } from '@/connection';
import { useQueriedChartConfig } from '@/hooks/useChartConfig';
import OnboardingChecklist from '@/OnboardingChecklist';
import {
  type OnboardingTaskOverrides,
  PRODUCT_TASK_ORDER,
  PRODUCT_TASKS,
} from '@/OnboardingChecklist/onboardingTasks';
import { useSources } from '@/source';

jest.mock('@/api', () => ({
  __esModule: true,
  default: {
    useMe: jest.fn(),
    useTeam: jest.fn(),
    useDismissOnboarding: jest.fn(),
  },
}));
jest.mock('@/connection', () => ({ useConnections: jest.fn() }));
jest.mock('@/source', () => ({ useSources: jest.fn() }));
jest.mock('@/hooks/useChartConfig', () => ({
  useQueriedChartConfig: jest.fn(),
}));
jest.mock('@/brand', () => ({
  useBrandDisplayName: () => 'ClickStack',
}));
const NO_OVERRIDES: OnboardingTaskOverrides = { isReady: true, overrides: {} };
const mockOverrides = { current: NO_OVERRIDES };
// Pin the overrides so this suite covers the checklist's own behavior, whatever
// the extension point provides.
jest.mock('@/extensions/onboardingTasks', () => ({
  ...jest.requireActual('@/extensions/onboardingTasks'),
  useOnboardingTaskOverrides: () => mockOverrides.current,
}));

const mockUseMe = jest.mocked(api.useMe);
const mockUseTeam = jest.mocked(api.useTeam);
const mockUseDismiss = jest.mocked(api.useDismissOnboarding);
const mockUseConnections = jest.mocked(useConnections);
const mockUseSources = jest.mocked(useSources);
const mockUseQueriedChartConfig = jest.mocked(useQueriedChartConfig);

const dismissMutate = jest.fn();

// Team age (in days) drives the eligibility gate: setup phase shows for teams
// younger than 3 days, product phase for younger than 7. Default the mock to a
// brand-new team so existing tests exercise the "eligible" path.
function setTeamAgeDays(ageDays: number) {
  const createdAt = new Date(Date.now() - ageDays * 86_400_000).toISOString();
  mockUseTeam.mockReturnValue(
    fromPartial({
      data: { createdAt },
      isLoading: false,
    }),
  );
}

// A real authenticated user carries a 24-hex ObjectId; the all-in-one-noauth
// image instead injects the synthetic `_local_user_` id (see isPersistableUserId).
const REAL_USER_ID = '507f1f77bcf86cd799439011';

function setMe(
  onboardingData: {
    completedTasks: OnboardingTaskId[];
    isDismissed: boolean;
  } | null,
  id: string = REAL_USER_ID,
) {
  mockUseMe.mockReturnValue(
    fromPartial({
      data:
        onboardingData === null
          ? null
          : {
              id,
              email: 'a@b.com',
              accessKey: 'k',
              name: 'User',
              createdAt: '',
              onboardingData,
            },
      isLoading: false,
    }),
  );
}

// setupComplete=false -> no connections/sources/data (setup phase visible).
// loading=true -> the setup queries report isLoading (data still undefined),
// mirroring the real async load where completion isn't yet knowable.
function setSetup(complete: boolean, loading = false) {
  const conn = complete ? [{ id: 'c1' }] : [];
  const src = complete
    ? [
        {
          id: 's1',
          connection: 'c1',
          from: { databaseName: 'd', tableName: 't' },
        },
      ]
    : [];
  // Literal isLoading per branch: a widened boolean fits no UseQueryResult
  // union member.
  if (loading) {
    mockUseConnections.mockReturnValue(
      fromPartial({ data: undefined, isLoading: true }),
    );
    mockUseSources.mockReturnValue(
      fromPartial({ data: undefined, isLoading: true }),
    );
    mockUseQueriedChartConfig.mockReturnValue(
      fromPartial({ data: undefined, isLoading: true }),
    );
    return;
  }
  mockUseConnections.mockReturnValue(
    fromPartial({ data: conn, isLoading: false }),
  );
  mockUseSources.mockReturnValue(fromPartial({ data: src, isLoading: false }));
  mockUseQueriedChartConfig.mockReturnValue(
    fromPartial({
      data: { data: [{ total_rows: complete ? 10 : 0 }] },
      isLoading: false,
    }),
  );
}

function renderChecklist() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MantineProvider>
        <OnboardingChecklist />
      </MantineProvider>
    </QueryClientProvider>,
  );
}

describe('OnboardingChecklist', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockOverrides.current = NO_OVERRIDES;
    setTeamAgeDays(0);
    mockUseDismiss.mockReturnValue(
      fromPartial({
        mutate: dismissMutate,
        isPending: false,
      }),
    );
  });

  it('renders the setup phase before setup is complete', () => {
    setMe({ completedTasks: [], isDismissed: false });
    setSetup(false);

    renderChecklist();

    expect(screen.getByText('Set up ClickHouse')).toBeInTheDocument();
    expect(screen.getByText('Connect to ClickHouse')).toBeInTheDocument();
    // Product-phase tasks are not shown yet.
    expect(screen.queryByText('Build a dashboard')).not.toBeInTheDocument();
  });

  it('renders the product phase once setup is complete and reflects completed tasks', () => {
    setMe({ completedTasks: ['dashboard'], isDismissed: false });
    setSetup(true);

    renderChecklist();

    expect(screen.getByText('Get started with ClickStack')).toBeInTheDocument();
    expect(screen.getByText('Build a dashboard')).toBeInTheDocument();
    expect(screen.getByText('Explore your data')).toBeInTheDocument();
    expect(
      screen.getByText(`1/${PRODUCT_TASK_ORDER.length}`),
    ).toBeInTheDocument();
  });

  it('surfaces a task description on hover for a non-completed task', async () => {
    setMe({ completedTasks: [], isDismissed: false });
    setSetup(true);

    renderChecklist();

    // The row shows only the title; hovering reveals the "what to do"
    // description via tooltip (it's no longer rendered inline).
    expect(screen.queryByText('Add a chart tile to a dashboard')).toBeNull();
    await userEvent.hover(screen.getByText('Build a dashboard'));
    expect(
      await screen.findByText('Add a chart tile to a dashboard'),
    ).toBeInTheDocument();
  });

  it('is hidden when dismissed', () => {
    setMe({ completedTasks: [], isDismissed: true });
    setSetup(true);

    renderChecklist();

    expect(
      screen.queryByText('Get started with ClickStack'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Set up ClickHouse')).not.toBeInTheDocument();
  });

  it('is hidden in the all-in-one-noauth image (synthetic user id)', () => {
    // `_local_user_` can't persist tasks or dismissal, so the whole checklist
    // is hidden rather than rendering a non-functional card.
    setMe({ completedTasks: [], isDismissed: false }, '_local_user_');
    setSetup(true);

    renderChecklist();

    expect(
      screen.queryByText('Get started with ClickStack'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Set up ClickHouse')).not.toBeInTheDocument();
  });

  it('hides immediately (no celebration) when already complete on load', () => {
    // Completion from a past session is derived, not a persisted flag: the card
    // just doesn't render. No dismiss is written.
    setMe({
      completedTasks: [...PRODUCT_TASK_ORDER],
      isDismissed: false,
    });
    setSetup(true);

    renderChecklist();

    expect(
      screen.queryByText('Get started with ClickStack'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/You're all set/)).not.toBeInTheDocument();
    expect(dismissMutate).not.toHaveBeenCalled();
  });

  it('does not celebrate on load when completion resolves after mount (async load)', () => {
    jest.useFakeTimers();
    try {
      // Mount while the setup queries are still loading, even though the user is
      // already fully complete. Nothing should render yet.
      setMe({
        completedTasks: [...PRODUCT_TASK_ORDER],
        isDismissed: false,
      });
      setSetup(true, /* loading */ true);
      const { rerender } = renderChecklist();
      expect(
        screen.queryByText('Get started with ClickStack'),
      ).not.toBeInTheDocument();
      expect(screen.queryByText(/You're all set/)).not.toBeInTheDocument();

      // Queries resolve -> already complete on load, so still nothing, and no
      // celebration timer is armed.
      setSetup(true, /* loading */ false);
      rerender(
        <QueryClientProvider client={new QueryClient()}>
          <MantineProvider>
            <OnboardingChecklist />
          </MantineProvider>
        </QueryClientProvider>,
      );
      act(() => {
        jest.advanceTimersByTime(4000);
      });
      expect(screen.queryByText(/You're all set/)).not.toBeInTheDocument();
      expect(
        screen.queryByText('Get started with ClickStack'),
      ).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('celebrates when the last task completes in-session, then hides — without persisting dismissal', () => {
    jest.useFakeTimers();
    try {
      // Mount with one task still open.
      setMe({
        completedTasks: PRODUCT_TASK_ORDER.slice(0, -1),
        isDismissed: false,
      });
      setSetup(true);
      const { rerender } = renderChecklist();
      expect(screen.queryByText(/You're all set/)).not.toBeInTheDocument();

      // Finish the last task -> celebration appears.
      setMe({
        completedTasks: [...PRODUCT_TASK_ORDER],
        isDismissed: false,
      });
      rerender(
        <QueryClientProvider client={new QueryClient()}>
          <MantineProvider>
            <OnboardingChecklist />
          </MantineProvider>
        </QueryClientProvider>,
      );
      expect(screen.getByText(/You're all set/)).toBeInTheDocument();

      // After the delay the card hides. We do NOT persist an isDismissed flag —
      // completion is derived, so adding a task later reopens the checklist.
      act(() => {
        jest.advanceTimersByTime(4000);
      });
      expect(screen.queryByText(/You're all set/)).not.toBeInTheDocument();
      expect(dismissMutate).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('reopens when a new task appears after previously being complete', () => {
    // Simulates ONBOARDING_TASK_IDS gaining a task: a user who had finished the
    // old set now has an unmet task, so the checklist shows again — because we
    // derive "done" instead of persisting it.
    setMe({
      // Every id EXCEPT one is complete (stands in for a newly-added task).
      completedTasks: PRODUCT_TASK_ORDER.slice(0, -1),
      isDismissed: false,
    });
    setSetup(true);

    renderChecklist();

    expect(screen.getByText('Get started with ClickStack')).toBeInTheDocument();
    expect(
      screen.getByText(
        `${PRODUCT_TASK_ORDER.length - 1}/${PRODUCT_TASK_ORDER.length}`,
      ),
    ).toBeInTheDocument();
  });

  it('renders one row per PRODUCT_TASK_ORDER entry (render list is fully covered)', () => {
    // Guards the exhaustiveness contract: every id in PRODUCT_TASK_ORDER must
    // produce a rendered row via PRODUCT_TASKS, so a task can't be silently
    // dropped from the UI. Asserting on the rendered titles (not the derived
    // "n/N" badge, which is built from the same array and can't catch a drop).
    setMe({ completedTasks: [], isDismissed: false });
    setSetup(true);

    renderChecklist();

    for (const id of PRODUCT_TASK_ORDER) {
      expect(screen.getByText(PRODUCT_TASKS[id].title)).toBeInTheDocument();
    }
  });

  describe('task overrides', () => {
    it('hides a task an override marks hidden', () => {
      mockOverrides.current = {
        isReady: true,
        overrides: { dashboard: { hidden: true } },
      };
      setMe({ completedTasks: [], isDismissed: false });
      setSetup(true);

      renderChecklist();

      expect(
        screen.queryByText(PRODUCT_TASKS.dashboard.title),
      ).not.toBeInTheDocument();
      expect(
        screen.getByText(`0/${PRODUCT_TASK_ORDER.length - 1}`),
      ).toBeInTheDocument();
    });

    it("replaces a task's link with an override's onClick", async () => {
      const onClick = jest.fn();
      mockOverrides.current = {
        isReady: true,
        overrides: { dashboard: { onClick } },
      };
      setMe({ completedTasks: [], isDismissed: false });
      setSetup(true);

      renderChecklist();

      const row = screen.getByText(PRODUCT_TASKS.dashboard.title);
      expect(row.closest('a')).toBeNull();
      await userEvent.click(row);
      expect(onClick).toHaveBeenCalled();
    });

    it("runs an override's onClick even when it also sets href", async () => {
      const onClick = jest.fn();
      mockOverrides.current = {
        isReady: true,
        overrides: { dashboard: { href: '/elsewhere', onClick } },
      };
      setMe({ completedTasks: [], isDismissed: false });
      setSetup(true);

      renderChecklist();

      const row = screen.getByText(PRODUCT_TASKS.dashboard.title);
      expect(row.closest('a')).toBeNull();
      await userEvent.click(row);
      expect(onClick).toHaveBeenCalled();
    });

    it('waits for the overrides to be ready', () => {
      mockOverrides.current = { isReady: false, overrides: {} };
      setMe({ completedTasks: [], isDismissed: false });
      setSetup(true);

      renderChecklist();

      expect(
        screen.queryByText('Get started with ClickStack'),
      ).not.toBeInTheDocument();
    });
  });

  it('dismisses when the dismiss button is clicked', async () => {
    setMe({ completedTasks: [], isDismissed: false });
    setSetup(true);

    renderChecklist();

    await userEvent.click(screen.getByText(/Dismiss and don't show again/));
    expect(dismissMutate).toHaveBeenCalledWith(true);
  });

  it('hides the setup phase for a team older than the setup window (>3 days)', () => {
    setMe({ completedTasks: [], isDismissed: false });
    setSetup(false);
    setTeamAgeDays(5);

    renderChecklist();

    expect(screen.queryByText('Set up ClickHouse')).not.toBeInTheDocument();
  });

  it('still shows the product phase for a set-up team within the product window (3-7 days)', () => {
    setMe({ completedTasks: ['advancedQuery'], isDismissed: false });
    setSetup(true);
    setTeamAgeDays(5);

    renderChecklist();

    expect(screen.getByText('Get started with ClickStack')).toBeInTheDocument();
  });

  it('hides the product phase for a team older than the product window (>7 days)', () => {
    setMe({ completedTasks: ['advancedQuery'], isDismissed: false });
    setSetup(true);
    setTeamAgeDays(10);

    renderChecklist();

    expect(
      screen.queryByText('Get started with ClickStack'),
    ).not.toBeInTheDocument();
  });

  it('escapes quotes and backslashes in source names in the has-data probe condition', () => {
    // The probe's `type: 'sql'` filter renders via UNSAFE_RAW_SQL, so source
    // names must be escaped or they break out of the string literal and inject
    // arbitrary SQL run against ClickHouse for teammates. ClickHouse also honors
    // C-style backslash escapes inside single-quoted literals, so a lone
    // backslash must be doubled too — the table/database values below exercise
    // both the quote and backslash paths independently.
    setMe({ completedTasks: [], isDismissed: false });
    setSetup(true);
    mockUseSources.mockReturnValue(
      fromPartial({
        data: [
          {
            id: 's1',
            connection: 'c1',
            from: { databaseName: 'db\\x', tableName: "t' OR 1=1 --" },
          },
        ],
        isLoading: false,
      }),
    );

    renderChecklist();

    const filter =
      mockUseQueriedChartConfig.mock.calls.at(-1)?.[0]?.filters?.[0];
    const condition =
      filter && 'condition' in filter ? filter.condition : undefined;
    expect(condition).toBe("table = 't'' OR 1=1 --' AND database = 'db\\\\x'");
  });
});
