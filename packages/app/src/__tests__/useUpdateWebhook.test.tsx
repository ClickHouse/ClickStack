import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';

import api from '@/api';

const mockRequest = jest.fn();

jest.mock('ky-universal', () => ({
  create:
    () =>
    (...args: unknown[]) =>
      mockRequest(...args),
}));

describe('useUpdateWebhook', () => {
  const cases: (Record<string, string> | undefined)[] = [
    undefined,
    {},
    { token: 'replacement' },
  ];
  it.each(cases)('serializes queryParams: %j', async queryParams => {
    mockRequest.mockReturnValue({ json: async () => ({}) });
    const client = new QueryClient();
    const { result } = renderHook(() => api.useUpdateWebhook(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await act(async () => {
      await result.current.mutateAsync({
        id: 'wh-1',
        name: 'Renamed',
        service: 'generic',
        url: 'https://example.com/****',
        description: '',
        queryParams,
        headers: {},
      });
    });
    const [url, options] = mockRequest.mock.calls.at(-1);
    expect(url).toBe('webhooks/wh-1');
    expect(options.method).toBe('PUT');
    const body = JSON.parse(JSON.stringify(options.json));
    expect(body.queryParams).toEqual(queryParams);
    expect(body.headers).toEqual({});
  });
});
