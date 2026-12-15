import { renderHook } from '@testing-library/react';

import { useMenuSpotlightActions } from '@/spotlightMenuActions';

let mockIsLocalMode = false;

jest.mock('@/config', () => ({
  ...jest.requireActual('@/config'),
  get IS_LOCAL_MODE() {
    return mockIsLocalMode;
  },
}));

jest.mock('next/router', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

describe('useMenuSpotlightActions', () => {
  it.each([
    [false, true],
    [true, false],
  ])('with IS_LOCAL_MODE=%s, shows alerts: %s', (isLocalMode, showsAlerts) => {
    mockIsLocalMode = isLocalMode;

    const { result } = renderHook(() => useMenuSpotlightActions());
    const ids = result.current.map(action => action.id);

    expect(ids.includes('alerts')).toBe(showsAlerts);
    expect(ids).toContain('service-map');
  });
});
