import type { OrgApiKeySurface } from '@hyperdx/common-utils/dist/types';

import * as orgApiKeyController from '@/controllers/orgApiKey';
import { createOrgApiKey } from '@/controllers/orgApiKey';
import * as userController from '@/controllers/user';
import { getLoggedInAgent, getServer } from '@/fixtures';
import Dashboard from '@/models/dashboard';
import User from '@/models/user';

describe('external api v2', () => {
  const server = getServer();

  beforeAll(async () => {
    await server.start();
  });

  afterEach(async () => {
    await server.clearDBs();
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await server.stop();
  });

  it('GET /api/v2', async () => {
    const { agent, user } = await getLoggedInAgent(server);
    const resp = await agent
      .get(`/api/v2`)
      .set('Authorization', `Bearer ${user?.accessKey}`)
      .expect(200);
    expect(resp.body.version).toEqual('v2');
    expect(resp.body.user._id).toEqual(user?._id.toString());
    expect(resp.body.user.email).toEqual(user?.email);
  });

  describe('org API keys', () => {
    const setup = async (allowedSurfaces?: OrgApiKeySurface[]) => {
      const { agent, team, user } = await getLoggedInAgent(server);
      const { doc, key } = await createOrgApiKey(team._id, user._id, {
        description: 'terraform',
        expiry: '30d',
        allowedSurfaces,
      });
      return { agent, team, user, doc, key };
    };

    it('GET /api/v2 returns the key service account as the user', async () => {
      const { agent, team, doc, key } = await setup();
      const resp = await agent
        .get('/api/v2')
        .set('Authorization', `Bearer ${key}`)
        .expect(200);
      expect(resp.body.user).toMatchObject({
        _id: doc._id.toString(),
        team: team._id.toString(),
        name: 'terraform',
        isVirtual: true,
      });
      expect(resp.body.user).not.toHaveProperty('accessKey');
    });

    it('rejects the stored key hash as a bearer token', async () => {
      const { agent, doc } = await setup();
      await agent
        .get('/api/v2')
        .set('Authorization', `Bearer ${doc.accessKey}`)
        .expect(401);
    });

    it('lists only its own team data', async () => {
      const { agent, team, key } = await setup();
      await Dashboard.create({ name: 'mine', team: team._id, tiles: [] });
      await Dashboard.create({
        name: 'other',
        team: new Dashboard()._id,
        tiles: [],
      });
      const resp = await agent
        .get('/api/v2/dashboards')
        .set('Authorization', `Bearer ${key}`)
        .expect(200);
      expect(resp.body.data.map((d: { name: string }) => d.name)).toEqual([
        'mine',
      ]);
    });

    it('rejects expired and revoked keys', async () => {
      const { agent, doc, key } = await setup();
      await User.updateOne(
        { _id: doc._id },
        { expiresAt: new Date(Date.now() - 1000) },
      );
      await agent
        .get('/api/v2')
        .set('Authorization', `Bearer ${key}`)
        .expect(401);

      await User.updateOne({ _id: doc._id }, { revokedAt: new Date() });
      await agent
        .get('/api/v2')
        .set('Authorization', `Bearer ${key}`)
        .expect(401);
    });

    it('records last use', async () => {
      const { agent, doc, key } = await setup();
      await agent
        .get('/api/v2')
        .set('Authorization', `Bearer ${key}`)
        .expect(200);
      let lastUsedAt: Date | null | undefined = null;
      for (let i = 0; i < 20 && lastUsedAt == null; i++) {
        await new Promise(r => setTimeout(r, 50));
        lastUsedAt = (await User.findById(doc._id))?.lastUsedAt;
      }
      expect(lastUsedAt).toBeInstanceOf(Date);
    });

    it('does not record last use for a refused surface', async () => {
      const touch = jest.spyOn(orgApiKeyController, 'touchOrgApiKeyLastUsed');
      try {
        const { agent, doc, key } = await setup(['mcp']);
        await agent
          .get('/api/v2')
          .set('Authorization', `Bearer ${key}`)
          .expect(403);
        expect(touch).not.toHaveBeenCalled();
        expect((await User.findById(doc._id))?.lastUsedAt).toBeFalsy();

        // Proves the spy intercepts calls, so the assertion above means something.
        await agent
          .post('/mcp')
          .set('Authorization', `Bearer ${key}`)
          .set('Accept', 'application/json, text/event-stream')
          .send({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
          .expect(200);
        expect(touch).toHaveBeenCalledTimes(1);
      } finally {
        touch.mockRestore();
      }
    });

    it('authenticates MCP requests and rejects revoked keys', async () => {
      const { agent, doc, key } = await setup();
      const listTools = () =>
        agent
          .post('/mcp')
          .set('Authorization', `Bearer ${key}`)
          .set('Accept', 'application/json, text/event-stream')
          .send({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });

      const ok = await listTools();
      expect(ok.status).toBe(200);
      expect(ok.text).toContain('clickstack_save_alert');

      await User.updateOne({ _id: doc._id }, { revokedAt: new Date() });
      expect((await listTools()).status).toBe(401);
    });

    it('rejects an MCP-only key on every External API route', async () => {
      const { agent, key } = await setup(['mcp']);

      const root = await agent
        .get('/api/v2')
        .set('Authorization', `Bearer ${key}`)
        .expect(403);
      expect(root.body.message).toBe('This API key is limited to MCP');

      const dashboards = await agent
        .get('/api/v2/dashboards')
        .set('Authorization', `Bearer ${key}`)
        .expect(403);
      expect(dashboards.body.message).toBe('This API key is limited to MCP');
    });

    it('allows an API-only key', async () => {
      const { agent, key } = await setup(['api']);
      await agent
        .get('/api/v2')
        .set('Authorization', `Bearer ${key}`)
        .expect(200);
    });

    it('allows a key restricted to both surfaces on either one', async () => {
      const { agent, key } = await setup(['mcp', 'api']);
      await agent
        .get('/api/v2')
        .set('Authorization', `Bearer ${key}`)
        .expect(200);
      const tools = await agent
        .post('/mcp')
        .set('Authorization', `Bearer ${key}`)
        .set('Accept', 'application/json, text/event-stream')
        .send({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
      expect(tools.status).toBe(200);
    });

    it('allows unrestricted keys, including ones created before the field', async () => {
      const { agent, doc, key } = await setup();
      await agent
        .get('/api/v2')
        .set('Authorization', `Bearer ${key}`)
        .expect(200);

      // A key whose stored document predates allowedSurfaces reads as
      // unrestricted.
      await User.collection.updateOne(
        { _id: doc._id },
        { $unset: { allowedSurfaces: '' } },
      );
      await agent
        .get('/api/v2')
        .set('Authorization', `Bearer ${key}`)
        .expect(200);
    });

    it('rejects a stored empty surface list', async () => {
      const { agent, doc, key } = await setup();
      await User.updateOne({ _id: doc._id }, { allowedSurfaces: [] });
      await agent
        .get('/api/v2')
        .set('Authorization', `Bearer ${key}`)
        .expect(403);
    });

    it('responds with an error when the key lookup fails', async () => {
      const { agent, key } = await setup();
      jest
        .spyOn(userController, 'findUserByAccessKey')
        .mockRejectedValueOnce(new Error('mongo unavailable'));
      await agent
        .get('/api/v2')
        .set('Authorization', `Bearer ${key}`)
        .expect(500);
    });
  });
});
