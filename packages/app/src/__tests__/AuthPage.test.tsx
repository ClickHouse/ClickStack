import React from 'react';
import ky from 'ky-universal';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';

import AuthPage from '@/AuthPage';

const mockPush = jest.fn();

jest.mock('next/router', () => ({
  useRouter: () => ({ push: mockPush, query: {} }),
}));

// hdxServer is a ky instance, and ky is mocked for the app's tests.
const kyMock: jest.Mock = jest.mocked(ky);

const team = { id: 't1', name: 'Team' };

function mockTeamResponse(teamJson: () => Promise<unknown>) {
  kyMock.mockImplementation((url: string) => ({
    json: url === 'team' ? teamJson : () => Promise.resolve(null),
  }));
}

function renderLoginPage({
  cachedTeam,
  // useTeam retries once; don't wait a second for it.
  queryClient = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 } },
  }),
}: { cachedTeam?: typeof team; queryClient?: QueryClient } = {}) {
  if (cachedTeam) {
    queryClient.setQueryData(['team'], cachedTeam);
  }
  const { unmount } = renderWithMantine(
    <QueryClientProvider client={queryClient}>
      <AuthPage action="login" />
    </QueryClientProvider>,
  );
  return { queryClient, unmount };
}

// Leaves the cache holding the old team with an error, as after /login gave up
// on it and the user moved to /register.
async function cacheFailedTeam() {
  mockTeamResponse(() => Promise.reject(new Error('Unauthorized')));
  const { queryClient, unmount } = renderLoginPage({ cachedTeam: team });
  await waitFor(() =>
    expect(queryClient.getQueryState(['team'])?.status).toBe('error'),
  );
  unmount();
  return queryClient;
}

describe('AuthPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('stays on login when the cached team no longer loads', async () => {
    mockTeamResponse(() => Promise.reject(new Error('Unauthorized')));

    const { queryClient } = renderLoginPage({ cachedTeam: team });

    await waitFor(() =>
      expect(queryClient.getQueryState(['team'])?.status).toBe('error'),
    );
    expect(mockPush).not.toHaveBeenCalledWith('/search');
  });

  it('opens search only after the cached team loads again', async () => {
    const teamResponse = Promise.withResolvers();
    mockTeamResponse(() => teamResponse.promise);

    renderLoginPage({ cachedTeam: team });

    await waitFor(() =>
      expect(kyMock).toHaveBeenCalledWith('team', expect.anything()),
    );
    expect(mockPush).not.toHaveBeenCalledWith('/search');

    teamResponse.resolve(team);

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/search'));
  });

  it('opens search for a logged-in user with nothing cached', async () => {
    mockTeamResponse(() => Promise.resolve(team));

    renderLoginPage();

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/search'));
  });

  it('stays on login when the team does not load', async () => {
    mockTeamResponse(() => Promise.reject(new Error('Unauthorized')));

    const { queryClient } = renderLoginPage();

    await waitFor(() =>
      expect(queryClient.getQueryState(['team'])?.status).toBe('error'),
    );
    expect(mockPush).not.toHaveBeenCalledWith('/search');
  });

  // Local mode: useTeam returns null without a request.
  it('stays on login when there is no team', async () => {
    mockTeamResponse(() => Promise.resolve(null));

    const { queryClient } = renderLoginPage();

    await waitFor(() =>
      expect(queryClient.getQueryState(['team'])?.status).toBe('success'),
    );
    expect(mockPush).not.toHaveBeenCalledWith('/search');
  });

  it('stays on login when a team that failed before fails again', async () => {
    const queryClient = await cacheFailedTeam();
    mockTeamResponse(() => Promise.reject(new Error('Unauthorized')));
    kyMock.mockClear();

    renderLoginPage({ queryClient });

    await waitFor(() => expect(kyMock).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(queryClient.getQueryState(['team'])?.fetchStatus).toBe('idle'),
    );
    expect(queryClient.getQueryState(['team'])?.status).toBe('error');
    expect(mockPush).not.toHaveBeenCalledWith('/search');
  });

  it('opens search when a team that failed before loads again', async () => {
    const queryClient = await cacheFailedTeam();
    mockTeamResponse(() => Promise.resolve(team));

    renderLoginPage({ queryClient });

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/search'));
  });
});
