import mongoose from 'mongoose';

import { getAgent, getLoggedInAgent, getServer } from '@/fixtures';
import {
  LOGIN_MAX_FAILED_ATTEMPTS,
  loginRateLimiter,
} from '@/middleware/loginRateLimiter';
import User from '@/models/user';

const MOCK_USER = {
  email: 'login-limit@example.com',
  password: 'TacoCat!2#4X',
};
const OTHER_EMAIL = 'someone-else@example.com';

describe('POST /login/password rate limit', () => {
  const server = getServer();
  let signedInAgent: ReturnType<typeof getAgent>;

  beforeAll(async () => {
    await server.start();
    ({ agent: signedInAgent } = await getLoggedInAgent(server, MOCK_USER));
  });

  afterEach(() => {
    for (const email of [MOCK_USER.email, OTHER_EMAIL]) {
      loginRateLimiter.resetKey(email);
    }
  });

  afterAll(async () => {
    // This suite registers a user, and the registration creates a team. Leave
    // no rows behind: integration tests share one database and run in file
    // order, and a later suite's createTeam fails while any team exists.
    await server.clearDBs();
    await server.stop();
  });

  const login = (email: string, password: string) =>
    getAgent(server)
      .post('/login/password')
      .type('form')
      .send({ email, password });

  const failLogins = async (email: string) => {
    for (let i = 0; i < LOGIN_MAX_FAILED_ATTEMPTS; i++) {
      const res = await login(email, 'wrong-password');
      expect(res.headers.location).toContain('/login?err=authFail');
    }
  };

  it('does not count successful logins', async () => {
    for (let i = 0; i <= LOGIN_MAX_FAILED_ATTEMPTS; i++) {
      const res = await login(MOCK_USER.email, MOCK_USER.password);
      expect(res.status).toBe(303);
      expect(res.headers.location).not.toContain('err=');
    }
  });

  it('blocks an email after too many failed attempts, even with the right password', async () => {
    await failLogins(MOCK_USER.email);

    const blocked = await login(MOCK_USER.email, MOCK_USER.password);
    expect(blocked.status).toBe(303);
    expect(blocked.headers.location).toContain('/login?err=tooManyAttempts');

    // Emails are case-insensitive, so another spelling shares the limit.
    const upper = await login(MOCK_USER.email.toUpperCase(), 'wrong-password');
    expect(upper.headers.location).toContain('/login?err=tooManyAttempts');
  });

  it('keeps a separate limit for each email', async () => {
    await failLogins(MOCK_USER.email);
    const blocked = await login(MOCK_USER.email, 'wrong-password');
    expect(blocked.headers.location).toContain('/login?err=tooManyAttempts');

    const other = await login(OTHER_EMAIL, 'wrong-password');
    expect(other.headers.location).toContain('/login?err=authFail');
  });

  it('counts failed attempts made from a signed-in session', async () => {
    for (let i = 0; i < LOGIN_MAX_FAILED_ATTEMPTS; i++) {
      await signedInAgent
        .post('/login/password')
        .type('form')
        .send({ email: OTHER_EMAIL, password: 'wrong-password' });
    }

    const res = await login(OTHER_EMAIL, 'wrong-password');
    expect(res.headers.location).toContain('/login?err=tooManyAttempts');
  });

  it('limits an email sent in the query string, as passport accepts it there', async () => {
    const query = { email: OTHER_EMAIL, password: 'wrong-password' };
    // A new X-Forwarded-For each time, so falling back to req.ip can't limit it.
    const attempt = (i: number) =>
      getAgent(server)
        .post('/login/password')
        .set('X-Forwarded-For', `10.0.0.${i}`)
        .query(query);
    for (let i = 0; i < LOGIN_MAX_FAILED_ATTEMPTS; i++) {
      await attempt(i);
    }

    const res = await attempt(LOGIN_MAX_FAILED_ATTEMPTS);
    expect(res.headers.location).toContain('/login?err=tooManyAttempts');
  });

  it('does not count server errors, such as the database being down', async () => {
    const findByUsername = jest
      .spyOn(User, 'findByUsername')
      .mockImplementation(() => {
        throw new Error('database unavailable');
      });
    try {
      for (let i = 0; i <= LOGIN_MAX_FAILED_ATTEMPTS; i++) {
        const res = await login(OTHER_EMAIL, 'wrong-password');
        expect(res.headers.location).toContain('/login?err=unknown');
      }
    } finally {
      findByUsername.mockRestore();
    }

    const res = await login(OTHER_EMAIL, 'wrong-password');
    expect(res.headers.location).toContain('/login?err=authFail');
  });

  it('answers JSON clients such as the CLI with a 429', async () => {
    const attempt = () =>
      getAgent(server)
        .post('/login/password')
        .send({ email: OTHER_EMAIL, password: 'wrong-password' });
    for (let i = 0; i < LOGIN_MAX_FAILED_ATTEMPTS; i++) {
      await attempt();
    }

    const res = await attempt();
    expect(res.status).toBe(429);
    expect(res.body.error).toBe('tooManyAttempts');
    expect(res.body.message).toMatch(/too many failed login attempts/i);
  });
});

describe('session store', () => {
  const server = getServer();

  beforeAll(() => server.start());

  afterAll(async () => {
    await server.clearDBs();
    await server.stop();
  });

  it('saves a session with a TTL index and removes it on logout', async () => {
    const { agent } = await getLoggedInAgent(server, MOCK_USER);
    await agent.get('/me').expect(200);

    const sessions = mongoose.connection.collection('sessions');
    const [saved] = await sessions
      .find({ session: /passport/ })
      .sort({ expires: -1 })
      .toArray();
    expect(saved.expires.getTime()).toBeGreaterThan(Date.now());
    expect(await sessions.indexes()).toContainEqual(
      expect.objectContaining({ key: { expires: 1 }, expireAfterSeconds: 0 }),
    );

    await agent.get('/logout');
    await agent.get('/me').expect(401);
  });
});
