import { NextApiRequest, NextApiResponse } from 'next';
import { createProxyMiddleware } from 'http-proxy-middleware';

// eslint-disable-next-line no-restricted-imports -- Next.js pages/ dir lives outside src, no @/ alias reaches it
import handler from '../../pages/api/[...all]';

// http-proxy-middleware is ESM-only, so Jest cannot load the real module
jest.mock('http-proxy-middleware', () => ({
  createProxyMiddleware: jest.fn(() => jest.fn()),
}));

describe('/api/* proxy route', () => {
  // Each proxy instance adds a `close` listener to the HTTP server that keeps
  // it reachable forever, so creating one per request leaks memory.
  it('reuses one proxy across requests', async () => {
    const res: NextApiResponse = Object.create(null);
    const requests: NextApiRequest[] = [1, 2, 3].map(() => Object.create(null));
    for (const req of requests) {
      await handler(req, res);
    }

    const { mock } = jest.mocked(createProxyMiddleware);
    expect(mock.calls).toHaveLength(1);
    const proxy = jest.mocked(mock.results[0].value);
    expect(proxy).toHaveBeenCalledTimes(requests.length);
  });
});
