import type { OrgApiKeySurface } from '@hyperdx/common-utils/dist/types';

import { createOrgApiKey } from '@/controllers/orgApiKey';
import { getAgent, getLoggedInAgent, getServer } from '@/fixtures';
import User from '@/models/user';

describe('MCP org API key surfaces', () => {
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

  const setup = async (allowedSurfaces?: OrgApiKeySurface[]) => {
    const { agent, team, user } = await getLoggedInAgent(server);
    const { doc, key } = await createOrgApiKey(team._id, user._id, {
      description: 'terraform',
      expiry: '30d',
      allowedSurfaces,
    });
    return { agent, user, doc, key };
  };

  const listTools = (agent: ReturnType<typeof getAgent>, key: string) =>
    agent
      .post('/mcp')
      .set('Authorization', `Bearer ${key}`)
      .set('Accept', 'application/json, text/event-stream')
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });

  it('allows an MCP-only key', async () => {
    const { agent, key } = await setup(['mcp']);
    expect((await listTools(agent, key)).status).toBe(200);
  });

  it('allows an unrestricted key', async () => {
    const { agent, key } = await setup();
    expect((await listTools(agent, key)).status).toBe(200);
  });

  it('allows personal access keys', async () => {
    const { agent, user } = await setup();
    expect((await listTools(agent, user.accessKey)).status).toBe(200);
  });

  it('rejects an External-API-only key', async () => {
    const { agent, key } = await setup(['api']);
    const res = await listTools(agent, key).expect(403);
    expect(res.body.message).toBe(
      'This API key is limited to the External API',
    );
  });

  it('rejects a stored empty surface list', async () => {
    const { agent, doc, key } = await setup();
    await User.updateOne({ _id: doc._id }, { allowedSurfaces: [] });
    await listTools(agent, key).expect(403);
  });
});
