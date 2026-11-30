import express from 'express';
import omit from 'lodash/omit';

import { EXTERNAL_API_RATE_LIMIT_MAX } from '@/config';
import { recordOrgApiKeyUsage, validateUserAccessKey } from '@/middleware/auth';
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

// Every v2 route authenticates the same way: resolve the bearer key, refuse an
// org key that is not allowed on the External API, then record the use. Mounted
// once at the router level so a sub-route added later inherits the guard instead
// of silently skipping it. The rate limiter still runs first.
const authenticate = [
  validateUserAccessKey,
  requireOrgKeySurface('api'),
  recordOrgApiKeyUsage,
];

router.use(defaultRateLimiter);
router.use(authenticate);
router.use(parseBody);

router.get('/', (req, res) => {
  const user = req.user?.toJSON();
  res.json({
    version: 'v2',
    // A service account's accessKey is its org key hash; don't hand it out.
    user: user?.isVirtual ? omit(user, 'accessKey') : user,
  });
});

router.use('/alerts', alertsRouter);

router.use('/charts', chartsRouter);

router.use('/connections', connectionsRouter);

router.use('/dashboards', dashboardRouter);

router.use('/sources', sourcesRouter);

router.use('/saved-searches', savedSearchesRouter);

router.use('/search', searchRouter);

router.use('/webhooks', webhooksRouter);

router.use('/team', teamRouter);

export default router;
