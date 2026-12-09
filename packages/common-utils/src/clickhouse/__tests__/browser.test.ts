import { createClient } from '@clickhouse/client-web';

import { consoleLogger, localModeFetch } from '@/clickhouse/browser';

describe('localModeFetch', () => {
  const PAGE_ORIGIN = 'http://clickhouse.example:8123';
  const AUTH = `Basic ${Buffer.from('default:s3cret').toString('base64')}`;
  const realFetch = global.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn().mockResolvedValue(new Response('ok'));
    global.fetch = fetchMock;
    // @ts-expect-error -- the node test environment has no window
    global.window = { location: { origin: PAGE_ORIGIN }, atob };
  });

  afterEach(() => {
    global.fetch = realFetch;
    // @ts-expect-error -- remove the stub window again
    delete global.window;
  });

  it('gets credentials from the ClickHouse web client as a header it keeps', async () => {
    const client = createClient({
      url: PAGE_ORIGIN,
      username: 'default',
      password: 's3cret',
      fetch: localModeFetch,
    });

    await client.command({ query: 'SELECT 1' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).not.toContain('s3cret');
    expect(init.headers.Authorization).toBe(AUTH);
    expect(init.credentials).toBe('omit');
    await client.close();
  });

  it('keeps credentials in the header for a same-origin ClickHouse', async () => {
    await localModeFetch(`${PAGE_ORIGIN}/?query_id=1`, {
      headers: { Authorization: AUTH },
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${PAGE_ORIGIN}/?query_id=1`);
    expect(url).not.toContain('s3cret');
    expect(init.headers).toEqual({ Authorization: AUTH });
    expect(init.credentials).toBe('omit');
  });

  it('moves credentials to query params for a cross-origin ClickHouse', async () => {
    await localModeFetch('http://other-host:8123/?query_id=1', {
      headers: { Authorization: AUTH },
    });

    const [url, init] = fetchMock.mock.calls[0];
    const params = new URL(url).searchParams;
    expect(params.get('user')).toBe('default');
    expect(params.get('password')).toBe('s3cret');
    expect(init.headers).toEqual({});
    expect(init.credentials).toBe('omit');
  });
});

describe('consoleLogger', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('pretty-prints SQL into a single multi-line message', () => {
    const debugSpy = jest.spyOn(console, 'debug').mockImplementation(() => {});
    const sql = 'SELECT a, b FROM default.otel_logs WHERE a = 1';

    consoleLogger.debug({
      module: 'clickhouse',
      message: 'Sending query',
      args: { sql },
    });

    // Exact layout is sqlFormatter's business; here we only pin the contract
    // devtools needs: one call, one string, and SQL broken across lines.
    expect(debugSpy).toHaveBeenCalledTimes(1);
    expect(debugSpy.mock.calls[0]).toHaveLength(1);

    const logged = String(debugSpy.mock.calls[0][0]);
    expect(logged.startsWith('Sending query:\n')).toBe(true);
    expect(logged.split('\n').length).toBeGreaterThan(2);
  });

  it('falls back to the raw SQL when it cannot be formatted', () => {
    const debugSpy = jest.spyOn(console, 'debug').mockImplementation(() => {});
    const sql = 'SELECT ((( FROM';

    consoleLogger.debug({
      module: 'clickhouse',
      message: 'Sending query',
      args: { sql },
    });

    expect(debugSpy).toHaveBeenCalledWith(`Sending query:\n${sql}`);
  });

  it('keeps the prefixed form for logs that carry no SQL', () => {
    const debugSpy = jest.spyOn(console, 'debug').mockImplementation(() => {});

    consoleLogger.debug({
      module: 'clickhouse',
      message: 'Response received',
      args: { rows: 5 },
    });

    expect(debugSpy).toHaveBeenCalledWith('[clickhouse] Response received', 5);
  });

  it('appends the error to error logs', () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const err = new Error('boom');

    consoleLogger.error({
      module: 'clickhouse',
      message: 'Query failed',
      err,
    });

    expect(errorSpy).toHaveBeenCalledWith('[clickhouse] Query failed', err);
  });
});
