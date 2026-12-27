import { ClickHouseQueryError } from '@hyperdx/common-utils/dist/clickhouse';
import { QueryCache, QueryClient } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';

import {
  isProxyUnauthorizedError,
  recheckSessionOnUnauthorized,
} from '@/utils/sessionExpiry';

// What the browser ClickHouse client throws when the proxy answers 401: it
// keeps only the response body, which Express sets to "Unauthorized".
const proxyUnauthorized = () =>
  new ClickHouseQueryError('Unauthorized', 'SELECT 1');

// What it throws when ClickHouse itself rejects the connection's password.
const wrongPassword = () =>
  new ClickHouseQueryError(
    'default: Authentication failed: password is incorrect, or there is no user with such name. ',
    'SELECT 1',
  );

describe('isProxyUnauthorizedError', () => {
  it('matches a 401 from the ClickHouse proxy', () => {
    expect(isProxyUnauthorizedError(proxyUnauthorized())).toBe(true);
  });

  it('ignores ClickHouse rejecting the connection password', () => {
    expect(isProxyUnauthorizedError(wrongPassword())).toBe(false);
  });

  it('ignores other errors', () => {
    expect(
      isProxyUnauthorizedError(
        new ClickHouseQueryError('Syntax error: failed at position 1', 'x'),
      ),
    ).toBe(false);
    expect(isProxyUnauthorizedError('Unauthorized')).toBe(false);
    expect(isProxyUnauthorizedError(undefined)).toBe(false);
  });

  // loginHook already handles these; matching them would refetch me on every
  // failed me, including on /login.
  it('ignores 401s from the API itself', () => {
    expect(
      isProxyUnauthorizedError(
        new Error('Request failed with status code 401 Unauthorized'),
      ),
    ).toBe(false);
  });
});

describe('recheckSessionOnUnauthorized', () => {
  async function setup() {
    const queryClient: QueryClient = new QueryClient({
      queryCache: new QueryCache({
        onError: error => recheckSessionOnUnauthorized(queryClient, error),
      }),
      defaultOptions: { queries: { retry: false } },
    });
    const meQueryFn = jest.fn().mockResolvedValue({ id: 'u1' });
    await queryClient.prefetchQuery({ queryKey: ['me'], queryFn: meQueryFn });
    meQueryFn.mockClear();
    return { queryClient, meQueryFn };
  }

  it('refetches me when a query fails with a proxy 401', async () => {
    const { queryClient, meQueryFn } = await setup();

    await queryClient
      .fetchQuery({
        queryKey: ['search'],
        queryFn: () => Promise.reject(proxyUnauthorized()),
      })
      .catch(() => {});

    await waitFor(() => expect(meQueryFn).toHaveBeenCalledTimes(1));
  });

  it('asks once when many queries fail together', async () => {
    const { queryClient, meQueryFn } = await setup();
    const me = Promise.withResolvers();
    meQueryFn.mockReturnValue(me.promise);

    await Promise.all(
      ['tile-1', 'tile-2', 'tile-3'].map(key =>
        queryClient
          .fetchQuery({
            queryKey: [key],
            queryFn: () => Promise.reject(proxyUnauthorized()),
          })
          .catch(() => {}),
      ),
    );
    me.resolve({ id: 'u1' });

    await waitFor(() =>
      expect(queryClient.getQueryState(['me'])?.fetchStatus).toBe('idle'),
    );
    expect(meQueryFn).toHaveBeenCalledTimes(1);
  });

  it('leaves the session alone for a wrong ClickHouse password', async () => {
    const { queryClient, meQueryFn } = await setup();

    await queryClient
      .fetchQuery({
        queryKey: ['search'],
        queryFn: () => Promise.reject(wrongPassword()),
      })
      .catch(() => {});

    expect(meQueryFn).not.toHaveBeenCalled();
  });
});
