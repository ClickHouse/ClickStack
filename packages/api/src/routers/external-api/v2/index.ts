import express from 'express';
import omit from 'lodash/omit';

import { EXTERNAL_API_RATE_LIMIT_MAX } from '@/config';
import { validateUserAccessKey } from '@/middleware/auth';
import { parseBody } from '@/middleware/bodyParser';
import { requireOrgKeySurface } from '@/middleware/orgApiKeySurface';
import alertsRouter from '@/routers/external-api/v2/alerts';
import chartsRouter from '@/routers/external-api/v2/charts';
import connectionsRouter from '@/routers/external-api/v2/connections';
import dashboardRouter from '@/routers/external-api/v2/dashboards';
import savedSearchesRouter from '@/routers/external-api/v2/savedSearches';
import searchRouter from '@/routers/external-api/v2/search';
import sourcesRouter from '@/routers/external-api/v2/sources';
import teamRouter from '@/routers/external-api/v2/team';
import webhooksRouter from '@/routers/external-api/v2/webhooks';
import rateLimiter, { rateLimiterKeyGenerator } from '@/utils/rateLimiter';

const router = express.Router();

const defaultRateLimiter = rateLimiter({
  windowMs: 60 * 1000, // 1 minute
  max: EXTERNAL_API_RATE_LIMIT_MAX, // Limit each API key to this many requests per `window`
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  keyGenerator: rateLimiterKeyGenerator,
});

// Every v2 route authenticates the same way: resolve the bearer key, then
// refuse an org key that is not allowed on the External API. Applied per route
// (not router-wide) so the rate limiter still runs first.
const authenticate = [validateUserAccessKey, requireOrgKeySurface('api')];

router.get('/', authenticate, (req, res) => {
  const user = req.user?.toJSON();
  res.json({
    version: 'v2',
    // A service account's accessKey is its org key hash; don't hand it out.
    user: user?.isVirtual ? omit(user, 'accessKey') : user,
  });
});

router.use(
  '/alerts',
  defaultRateLimiter,
  ...authenticate,
  parseBody,
  alertsRouter,
);

router.use(
  '/charts',
  defaultRateLimiter,
  ...authenticate,
  parseBody,
  chartsRouter,
);

router.use(
  '/connections',
  defaultRateLimiter,
  ...authenticate,
  parseBody,
  connectionsRouter,
);

router.use(
  '/dashboards',
  defaultRateLimiter,
  ...authenticate,
  parseBody,
  dashboardRouter,
);

router.use(
  '/sources',
  defaultRateLimiter,
  ...authenticate,
  parseBody,
  sourcesRouter,
);

router.use(
  '/saved-searches',
  defaultRateLimiter,
  ...authenticate,
  parseBody,
  savedSearchesRouter,
);

router.use(
  '/search',
  defaultRateLimiter,
  ...authenticate,
  parseBody,
  searchRouter,
);

router.use(
  '/webhooks',
  defaultRateLimiter,
  ...authenticate,
  parseBody,
  webhooksRouter,
);

router.use('/team', defaultRateLimiter, ...authenticate, parseBody, teamRouter);

export default router;
