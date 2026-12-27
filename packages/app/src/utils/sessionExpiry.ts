import type { QueryClient } from '@tanstack/react-query';

/**
 * Whether a query failed because the API's ClickHouse proxy answered 401.
 *
 * The browser ClickHouse client drops the status and keeps only the body.
 * The proxy sits behind `isUserAuthenticated` (packages/api/src/middleware/
 * auth.ts), whose `res.sendStatus(401)` sets that body to "Unauthorized".
 * ClickHouse rejecting the connection's own password has a different body, and
 * hdxServer's own 401s carry ky's longer message, so neither matches.
 */
export function isProxyUnauthorizedError(error: unknown): boolean {
  return error instanceof Error && error.message.trim() === 'Unauthorized';
}

/**
 * ClickHouse queries bypass hdxServer, so their 401s never reach loginHook and
 * an expired session leaves the page showing "Unauthorized". Refetch `me` to
 * find out: its 401 goes through loginHook, which saves the URL and opens
 * /login. If `me` still loads, the session is fine and nothing changes.
 */
export function recheckSessionOnUnauthorized(
  queryClient: QueryClient,
  error: unknown,
): void {
  if (!isProxyUnauthorizedError(error)) {
    return;
  }
  // Join a check already in flight: a dashboard can fail many tiles at once.
  void queryClient.refetchQueries(
    { queryKey: ['me'] },
    { cancelRefetch: false },
  );
}
