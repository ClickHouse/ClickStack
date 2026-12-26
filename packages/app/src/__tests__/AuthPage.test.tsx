import AuthPage from '@/AuthPage';

const mockRouterPush = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({ push: mockRouterPush, query: {} }),
}));

const mockUseTeam = jest.fn();
jest.mock('@/api', () => ({
  __esModule: true,
  default: {
    useTeam: (...args: unknown[]) => mockUseTeam(...args),
    useInstallation: () => ({ data: undefined }),
    useRegisterPassword: () => ({ mutate: jest.fn(), isPending: false }),
  },
}));

jest.mock('@/LandingHeader', () => ({
  __esModule: true,
  default: () => null,
}));

describe('AuthPage', () => {
  beforeEach(() => {
    mockRouterPush.mockReset();
  });

  it('redirects to /search when the team query succeeds', () => {
    mockUseTeam.mockReturnValue({
      data: { id: 'team-1', name: 'Team' },
      isLoading: false,
      error: null,
    });

    renderWithMantine(<AuthPage action="login" />);

    expect(mockRouterPush).toHaveBeenCalledWith('/search');
  });

  it('stays on the login page when a team refetch fails after the session expires', () => {
    mockUseTeam.mockReturnValue({
      data: { id: 'team-1', name: 'Team' },
      isLoading: false,
      error: new Error('Request failed with status code 401'),
    });

    renderWithMantine(<AuthPage action="login" />);

    expect(mockRouterPush).not.toHaveBeenCalled();
  });
});
