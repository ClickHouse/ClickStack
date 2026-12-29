import { useEffect, useState } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';

import { makeTraceSource } from '@/llm/__fixtures__/sources';

// jsdom has no IntersectionObserver; PageHeader observes its sticky row.
class IntersectionObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (!('IntersectionObserver' in globalThis)) {
  Object.assign(globalThis, { IntersectionObserver: IntersectionObserverStub });
}

// The page is wrapped in dynamic(() => ...). Hold the resolved component in
// state so its arrival triggers a re-render.
jest.mock('next/dynamic', () => ({
  __esModule: true,
  default: (loader: () => Promise<unknown>) => {
    const Wrapped = (props: any) => {
      const [Component, setComponent] = useState<React.ComponentType | null>(
        null,
      );
      useEffect(() => {
        let active = true;
        loader().then((mod: any) => {
          if (active) setComponent(() => mod?.default ?? mod);
        });
        return () => {
          active = false;
        };
      }, []);
      return Component ? <Component {...props} /> : null;
    };
    return Wrapped;
  },
}));

jest.mock('nuqs', () => {
  const noop = () => {};
  return {
    __esModule: true,
    parseAsString: { withDefault: () => ({}) },
    parseAsStringEnum: () => ({
      withDefault: (d: unknown) => ({ defaultValue: d }),
    }),
    useQueryState: (_key: string, parser?: { defaultValue?: unknown }) => [
      parser?.defaultValue ?? null,
      noop,
    ],
    useQueryStates: () => [{}, noop],
  };
});

// Chart and tab children issue ClickHouse queries; the test only covers the
// page shell and its info popover.
jest.mock('@/llm/dashboard/AgentToolCharts', () => ({
  __esModule: true,
  AgentToolCharts: () => null,
}));
jest.mock('@/llm/dashboard/AttributionCharts', () => ({
  __esModule: true,
  AttributionCharts: () => null,
}));
jest.mock('@/llm/dashboard/EfficiencyCharts', () => ({
  __esModule: true,
  EfficiencyCharts: () => null,
}));
jest.mock('@/llm/dashboard/ErrorsTab', () => ({
  __esModule: true,
  ErrorsTab: () => null,
}));
jest.mock('@/llm/dashboard/LatencyCharts', () => ({
  __esModule: true,
  LatencyCharts: () => null,
}));
jest.mock('@/llm/dashboard/LatencyTab', () => ({
  __esModule: true,
  LatencyTab: () => null,
}));
jest.mock('@/llm/dashboard/LLMEmptyStateBanner', () => ({
  __esModule: true,
  LLMEmptyStateBanner: () => null,
}));
jest.mock('@/llm/dashboard/LLMSessionPanel', () => ({
  __esModule: true,
  LLMSessionPanel: () => null,
}));
jest.mock('@/llm/dashboard/OverviewCharts', () => ({
  __esModule: true,
  OverviewCharts: () => null,
}));
jest.mock('@/llm/dashboard/SessionSelect', () => ({
  __esModule: true,
  SessionSelect: () => null,
}));
jest.mock('@/llm/dashboard/SessionsTab', () => ({
  __esModule: true,
  SessionsTab: () => null,
}));
jest.mock('@/llm/dashboard/TokenCostCharts', () => ({
  __esModule: true,
  TokenCostCharts: () => null,
}));
jest.mock('@/llm/dashboard/UserSelect', () => ({
  __esModule: true,
  UserSelect: () => null,
}));

jest.mock('@/components/OnboardingModal', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@/components/SearchInput/SearchWhereInput', () => ({
  __esModule: true,
  default: () => null,
  getStoredLanguage: () => 'sql',
}));
jest.mock('@/components/SourceSelect', () => ({
  __esModule: true,
  SourceSelectControlled: () => null,
}));
jest.mock('@/components/TimePicker', () => ({
  __esModule: true,
  TimePicker: () => null,
}));

jest.mock('@/llm/hooks/useLLMDashboardExpressions', () => ({
  __esModule: true,
  useLLMDashboardExpressions: () => ({ expressions: {} }),
  useLLMLogDashboardExpressions: () => ({ expressions: undefined }),
}));

const mockTraceSource = makeTraceSource();

jest.mock('@/ServicesDashboardPage', () => ({
  __esModule: true,
  getEffectiveTraceSourceId: () => 'trace-source',
}));

jest.mock('@/source', () => ({
  __esModule: true,
  useSource: () => ({ data: mockTraceSource }),
  useSources: () => ({ data: [mockTraceSource] }),
}));

jest.mock('@/timeQuery', () => ({
  __esModule: true,
  parseTimeQuery: () => [new Date(0), new Date(1)],
  useDefaultTimeRange: () => [new Date(0), new Date(1)],
  useNewTimeQuery: () => ({
    searchedTimeRange: [new Date(0), new Date(1)],
    onSearch: jest.fn(),
    onTimeRangeSelect: jest.fn(),
  }),
}));

jest.mock('@/layout', () => ({
  __esModule: true,
  withAppNavForSurface: () => (page: unknown) => page,
}));

jest.mock('@/brand', () => ({
  __esModule: true,
  usePageTitle: (page?: string) =>
    page ? `${page} - ClickStack` : 'ClickStack',
}));

import LLMDashboardPage from '@/llm/dashboard/LLMDashboardPage';

describe('LLMDashboardPage', () => {
  it('opens the About this dashboard popover from the info button on click', async () => {
    renderWithMantine(<LLMDashboardPage />);

    const page = await screen.findByTestId('llm-dashboard-page');
    expect(
      within(page).queryByText('About this dashboard'),
    ).not.toBeInTheDocument();

    const infoButton = within(page).getByTestId('llm-dashboard-info-button');
    expect(infoButton).toHaveAccessibleName('About this dashboard');

    fireEvent.click(infoButton);

    await waitFor(() =>
      expect(screen.getByText('About this dashboard')).toBeInTheDocument(),
    );
    expect(
      screen.getByText(
        /Costs are estimates from a bundled model price catalog/,
      ),
    ).toBeInTheDocument();
  });
});
