import http from 'http';
import type { AddressInfo } from 'net';

import { ClickhouseClient } from '@/clickhouse/node';

/**
 * Sends `queries` queries at once to a server that holds each request for a
 * moment, and returns the most requests it had open at the same time.
 */
async function peakInFlight(
  maxOpenConnections: number | undefined,
  queries: number,
): Promise<number> {
  let inFlight = 0;
  let peak = 0;
  const server = http.createServer((req, res) => {
    inFlight++;
    peak = Math.max(peak, inFlight);
    req.resume();
    setTimeout(() => {
      inFlight--;
      res.setHeader('Content-Type', 'application/json');
      res.end('{"data":[]}');
    }, 100);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  const client = new ClickhouseClient({
    host: `http://127.0.0.1:${port}`,
    requestTimeout: 30_000,
    maxOpenConnections,
  });
  try {
    await Promise.all(
      Array.from({ length: queries }, async () =>
        (
          await client.query({
            query: 'SELECT 1',
            shouldSkipApplySettings: true,
          })
        ).json(),
      ),
    );
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
  return peak;
}

describe('ClickhouseClient maxOpenConnections', () => {
  it('keeps the client default of 10 queries in flight when unset', async () => {
    expect(await peakInFlight(undefined, 15)).toBe(10);
  });

  it('runs up to maxOpenConnections queries at once', async () => {
    expect(await peakInFlight(12, 15)).toBe(12);
  });
});
