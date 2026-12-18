import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { INVALID_SPAN_CONTEXT, trace } from '@opentelemetry/api';

import { getLoggedInAgent, getServer } from '@/fixtures';
import { McpContext } from '@/mcp/tools/types';
import Alert from '@/models/alert';
import Team from '@/models/team';
import Webhook, { WebhookService } from '@/models/webhook';

import { callTool, createTestClient, getFirstText } from './mcpTestUtils';

describe('MCP Webhook Tools', () => {
  const server = getServer();
  let team: any;
  let user: any;
  let client: Client;

  beforeAll(async () => {
    await server.start();
  });

  beforeEach(async () => {
    const result = await getLoggedInAgent(server);
    team = result.team;
    user = result.user;

    const context: McpContext = {
      teamId: team._id.toString(),
      userId: user._id.toString(),
    };
    client = await createTestClient(context);
  });

  afterEach(async () => {
    await client?.close();
    await server.clearDBs();
  });

  afterAll(async () => {
    await server.stop();
  });

  describe('clickstack_save_webhook (create)', () => {
    it('creates a generic webhook and persists it scoped to the team', async () => {
      const result = await callTool(client, 'clickstack_save_webhook', {
        name: 'My Generic Hook',
        service: 'generic',
        url: 'https://example.com/webhook',
        description: 'ci test',
      });

      expect(result.isError).toBeFalsy();
      const output = JSON.parse(getFirstText(result));
      expect(output).toMatchObject({
        name: 'My Generic Hook',
        service: 'generic',
      });
      expect(output.id).toBeDefined();
      // Never echo the URL back (write-only posture, mirrors get_webhook).
      expect(output.url).toBeUndefined();

      const stored = await Webhook.findById(output.id);
      expect(stored).not.toBeNull();
      expect(stored?.team.toString()).toBe(team._id.toString());
      expect(stored?.url).toBe('https://example.com/webhook');
    });

    it('creates a slack webhook with a slack.com host', async () => {
      const result = await callTool(client, 'clickstack_save_webhook', {
        name: 'Slack Alerts',
        service: 'slack',
        url: 'https://hooks.slack.com/services/T000/B000/XXXX',
      });

      expect(result.isError).toBeFalsy();
      const output = JSON.parse(getFirstText(result));
      expect(output.service).toBe('slack');
    });

    it.each([
      { headers: { 'X-Token': 'abc' } },
      { headers: {} },
      { queryParams: {} },
    ])('rejects unsupported Slack fields on create: %j', async fields => {
      const result = await callTool(client, 'clickstack_save_webhook', {
        name: 'Bad Slack',
        service: 'slack',
        url: 'https://hooks.slack.com/services/T000/B000/XXXX',
        ...fields,
      });

      expect(result.isError).toBe(true);
      expect(getFirstText(result)).toContain('slack');
    });

    it('rejects a slack webhook whose host is not slack.com', async () => {
      const result = await callTool(client, 'clickstack_save_webhook', {
        name: 'Fake Slack',
        service: 'slack',
        url: 'https://example.com/private-token',
      });
      expect(result.isError).toBe(true);
      expect(getFirstText(result)).not.toContain('private-token');
    });

    it.each([
      undefined,
      'https://example.com/****',
      'https://EXAMPLE.com/****',
    ])('rejects missing or masked create URL: %s', async url => {
      const result = await callTool(client, 'clickstack_save_webhook', {
        name: 'Incomplete',
        service: 'generic',
        url,
      });
      expect(result.isError).toBe(true);
      expect(await Webhook.countDocuments({ team: team._id })).toBe(0);
    });

    it('rejects an invalid URL', async () => {
      const result = await callTool(client, 'clickstack_save_webhook', {
        name: 'Broken',
        service: 'generic',
        url: 'not-a-url',
      });

      expect(result.isError).toBe(true);
    });

    it('rejects a body template that does not compile', async () => {
      const result = await callTool(client, 'clickstack_save_webhook', {
        name: 'Broken body',
        service: 'generic',
        url: 'https://example.com/webhook',
        body: '{"status": "{{#if (eq state \\"ALERT\\")}}firing{{/if}}"}',
      });

      expect(result.isError).toBe(true);
      expect(getFirstText(result)).toContain('Invalid webhook body template');
      expect(await Webhook.countDocuments({ team: team._id })).toBe(0);
    });

    it('accepts a body template that compiles but is not JSON as written', async () => {
      const body =
        '{"status": "{{#if (eq state "ALERT")}}firing{{else}}resolved{{/if}}"}';
      const result = await callTool(client, 'clickstack_save_webhook', {
        name: 'Conditional body',
        service: 'generic',
        url: 'https://example.com/webhook',
        body,
      });

      expect(result.isError).toBeFalsy();
      expect((await Webhook.findOne({ team: team._id }))?.body).toBe(body);
    });

    it('traces unexpected failures without exposing the driver message', async () => {
      const span = trace.wrapSpanContext(INVALID_SPAN_CONTEXT);
      const attributes = jest.spyOn(span, 'setAttributes');
      const active = jest.spyOn(trace, 'getActiveSpan').mockReturnValue(span);
      const error = Object.assign(new Error('private-token'), { code: 91 });
      const create = jest
        .spyOn(Webhook, 'create')
        .mockImplementationOnce(() => {
          throw error;
        });
      try {
        const result = await callTool(client, 'clickstack_save_webhook', {
          name: 'Failed save',
          service: 'generic',
          url: 'https://example.com/private-token',
        });
        expect(result.isError).toBe(true);
        expect(getFirstText(result)).toBe('Failed to save webhook');
        expect(attributes).toHaveBeenCalledWith({
          'error.type': 'Error',
          'mcp.webhook.operation': 'create',
          'mcp.webhook.error_code': 91,
        });
      } finally {
        create.mockRestore();
        active.mockRestore();
      }
    });

    it('rejects a duplicate (team, service, name)', async () => {
      await Webhook.create({
        team: team._id,
        name: 'Dup Hook',
        service: WebhookService.Generic,
        url: 'https://example.com/existing',
      });

      const result = await callTool(client, 'clickstack_save_webhook', {
        name: 'Dup Hook',
        service: 'generic',
        url: 'https://example.com/webhook',
      });

      expect(result.isError).toBe(true);
      expect(getFirstText(result)).toContain('already exists');
    });
  });

  describe('webhook detail and partial updates', () => {
    async function createWebhook(service = WebhookService.Generic) {
      return Webhook.create({
        team: team._id,
        name: 'Original',
        service,
        url: 'https://example.com/original',
        description: 'original desc',
        titleEmoji: false,
        body: '{{title}}',
        queryParams: { key: 'private' },
        headers: { 'X-Token': 'secret' },
      });
    }

    it.each(['invalid', '000000000000000000000000'])(
      'rejects an invalid or unknown detail ID: %s',
      async id => {
        const result = await callTool(client, 'clickstack_get_webhook', { id });
        expect(result.isError).toBe(true);
      },
    );

    it('returns only editable details and accepts the masked URL on update', async () => {
      const wh = await createWebhook();
      const id = wh._id.toString();
      const read = await callTool(client, 'clickstack_get_webhook', { id });
      const detail = JSON.parse(getFirstText(read));
      expect(detail).toEqual({
        id,
        name: wh.name,
        service: 'generic',
        url: 'https://example.com/****',
        description: wh.description,
        titleEmoji: false,
        body: wh.body,
      });
      const result = await callTool(client, 'clickstack_save_webhook', {
        id,
        url: detail.url,
        titleEmoji: true,
      });
      expect(result.isError).toBeFalsy();
      const stored = await Webhook.findById(wh._id);
      expect(stored?.url).toBe(wh.url);
      expect(stored?.titleEmoji).toBe(true);
      expect(stored?.headers?.get('X-Token')).toBe('secret');
    });

    it.each([WebhookService.Generic, WebhookService.IncidentIO])(
      'renames a %s webhook without changing delivery settings',
      async service => {
        const wh = await createWebhook(service);
        const id = wh._id.toString();
        const result = await callTool(client, 'clickstack_save_webhook', {
          id,
          name: 'Renamed',
        });
        expect(JSON.parse(getFirstText(result))).toEqual({
          id,
          name: 'Renamed',
          service,
        });
        const stored = await Webhook.findById(wh._id).lean();
        expect(stored).toMatchObject({
          name: 'Renamed',
          service,
          url: wh.url,
          description: wh.description,
          titleEmoji: false,
          body: wh.body,
          headers: { 'X-Token': 'secret' },
          queryParams: { key: 'private' },
        });
      },
    );

    it('hides incident.io templates on read', async () => {
      const wh = await createWebhook(WebhookService.IncidentIO);
      const result = await callTool(client, 'clickstack_get_webhook', {
        id: wh._id.toString(),
      });
      expect(JSON.parse(getFirstText(result))).not.toHaveProperty('body');
    });

    it('clears fields on explicit nulls or empty maps', async () => {
      const wh = await createWebhook();
      const result = await callTool(client, 'clickstack_save_webhook', {
        id: wh._id.toString(),
        description: null,
        titleEmoji: null,
        body: null,
        headers: {},
        queryParams: {},
      });
      expect(result.isError).toBeFalsy();
      const stored = await Webhook.findById(wh._id).lean();
      for (const key of [
        'description',
        'titleEmoji',
        'body',
        'headers',
        'queryParams',
      ]) {
        expect(stored).not.toHaveProperty(key);
      }
    });

    it('does not expose or update a webhook from another team', async () => {
      const otherTeam = await Team.create({ name: 'Other team' });
      const wh = await Webhook.create({
        team: otherTeam._id,
        name: 'Other',
        service: WebhookService.Generic,
        url: 'https://example.com/private',
      });
      const id = wh._id.toString();
      const read = await callTool(client, 'clickstack_get_webhook', { id });
      const write = await callTool(client, 'clickstack_save_webhook', {
        id,
        name: 'Renamed',
      });
      for (const result of [read, write]) {
        expect(result.isError).toBe(true);
        expect(getFirstText(result)).toContain('not found');
      }
      expect((await Webhook.findById(id))?.name).toBe('Other');
    });

    it.each([WebhookService.Slack, WebhookService.Generic])(
      'accepts explicit clears when updating %s to Slack',
      async service => {
        const url = 'https://hooks.slack.com/services/T000/B000/XXXX';
        const wh = await Webhook.create({
          team: team._id,
          name: 'Existing',
          service,
          url,
          headers: { 'X-Token': 'secret' },
          queryParams: { token: 'private' },
        });
        const result = await callTool(client, 'clickstack_save_webhook', {
          id: wh._id.toString(),
          ...(service === WebhookService.Generic
            ? { service: 'slack', url }
            : {}),
          headers: {},
          queryParams: {},
        });
        expect(result.isError).toBeFalsy();
        const stored = await Webhook.findById(wh._id).lean();
        expect(stored?.service).toBe(WebhookService.Slack);
        expect(stored).not.toHaveProperty('headers');
        expect(stored).not.toHaveProperty('queryParams');
      },
    );

    it.each([
      { body: 'test' },
      { headers: { 'X-Token': 'value' } },
      { queryParams: { key: 'value' } },
    ])(
      'checks Slack field restrictions even when service is omitted: %j',
      async fields => {
        const wh = await Webhook.create({
          team: team._id,
          name: 'Slack',
          service: WebhookService.Slack,
          url: 'https://hooks.slack.com/services/T000/B000/XXXX',
        });
        const result = await callTool(client, 'clickstack_save_webhook', {
          id: wh._id.toString(),
          ...fields,
        });
        expect(result.isError).toBe(true);
        expect(getFirstText(result)).toContain('slack');
      },
    );

    it('rejects an invalid template without exposing or persisting it', async () => {
      const wh = await createWebhook();
      const result = await callTool(client, 'clickstack_save_webhook', {
        id: wh._id.toString(),
        body: 'private-token {{#if title}}',
      });
      expect(result.isError).toBe(true);
      expect(getFirstText(result)).toContain('Invalid webhook body template');
      expect(getFirstText(result)).not.toContain('private-token');
      expect((await Webhook.findById(wh._id))?.body).toBe(wh.body);
    });

    it.each([
      { service: 'incidentio' },
      { service: 'incidentio', url: 'https://example.com/****' },
      { url: 'https://other.example.com/****' },
      { url: 'https://EXAMPLE.com/****' },
    ])('rejects an unresolved destination: %j', async patch => {
      const wh = await createWebhook();
      const result = await callTool(client, 'clickstack_save_webhook', {
        id: wh._id.toString(),
        ...patch,
      });
      expect(result.isError).toBe(true);
      expect((await Webhook.findById(wh._id))?.url).toBe(wh.url);
    });

    it.each([
      { url: 'https://example.com/new' },
      { url: 'https://example.com/original', service: 'incidentio' },
    ])(
      'clears omitted secrets and body when changing destination: %j',
      async patch => {
        const wh = await createWebhook();
        const result = await callTool(client, 'clickstack_save_webhook', {
          id: wh._id.toString(),
          ...patch,
        });
        expect(result.isError).toBeFalsy();
        const stored = await Webhook.findById(wh._id).lean();
        expect(stored).toMatchObject(patch);
        expect(stored).not.toHaveProperty('body');
        expect(stored).not.toHaveProperty('headers');
        expect(stored).not.toHaveProperty('queryParams');
      },
    );

    it('rejects a patch when the destination changed after the controller read', async () => {
      const wh = await createWebhook();
      await Webhook.updateOne(
        { _id: wh._id },
        { url: 'https://example.com/moved' },
      );
      const spy = jest.spyOn(Webhook, 'findOne');
      // @ts-expect-error only the awaited document matters for this stale read, not the full Mongoose query
      spy.mockReturnValueOnce(Promise.resolve(wh));
      try {
        const result = await callTool(client, 'clickstack_save_webhook', {
          id: wh._id.toString(),
          name: 'Renamed',
        });
        expect(result.isError).toBe(true);
        expect(getFirstText(result)).toContain('concurrently');
      } finally {
        spy.mockRestore();
      }
      expect((await Webhook.findById(wh._id))?.name).toBe(wh.name);
    });

    it('rejects renaming a webhook onto an existing (service, name)', async () => {
      await Webhook.create({
        team: team._id,
        name: 'Existing Name',
        service: WebhookService.Generic,
        url: 'https://example.com/a',
      });
      const target = await Webhook.create({
        team: team._id,
        name: 'Other Name',
        service: WebhookService.Generic,
        url: 'https://example.com/b',
      });

      const result = await callTool(client, 'clickstack_save_webhook', {
        id: target._id.toString(),
        name: 'Existing Name', // collide with the first webhook
        service: 'generic',
        url: 'https://example.com/b',
      });

      expect(result.isError).toBe(true);
      expect(getFirstText(result)).toContain('already exists');
    });

    it('rejects switching service to slack with a non-slack.com host on update', async () => {
      const wh = await createWebhook();

      const result = await callTool(client, 'clickstack_save_webhook', {
        id: wh._id.toString(),
        name: 'Original',
        service: 'slack',
        url: 'https://example.com/original', // not a slack.com host
      });

      expect(result.isError).toBe(true);
    });

    it('returns a user error for a non-existent id', async () => {
      const result = await callTool(client, 'clickstack_save_webhook', {
        id: '000000000000000000000000',
        name: 'Ghost',
        service: 'generic',
        url: 'https://example.com/webhook',
      });

      expect(result.isError).toBe(true);
      expect(getFirstText(result)).toContain('not found');
    });

    it('rejects an invalid id', async () => {
      const result = await callTool(client, 'clickstack_save_webhook', {
        id: 'not-an-object-id',
        name: 'Bad',
        service: 'generic',
        url: 'https://example.com/webhook',
      });

      expect(result.isError).toBe(true);
      expect(getFirstText(result)).toContain('webhook ID');
    });
  });

  describe('clickstack_delete_webhook', () => {
    it('deletes a webhook', async () => {
      const wh = await Webhook.create({
        team: team._id,
        name: 'To Delete',
        service: WebhookService.Generic,
        url: 'https://example.com/webhook',
      });

      const result = await callTool(client, 'clickstack_delete_webhook', {
        id: wh._id.toString(),
      });

      expect(result.isError).toBeFalsy();
      const output = JSON.parse(getFirstText(result));
      expect(output).toMatchObject({ deleted: true, id: wh._id.toString() });

      expect(await Webhook.findById(wh._id)).toBeNull();
    });

    it('blocks deletion when an alert references the webhook', async () => {
      const wh = await Webhook.create({
        team: team._id,
        name: 'Referenced',
        service: WebhookService.Generic,
        url: 'https://example.com/webhook',
      });
      await Alert.create({
        team: team._id,
        source: 'saved_search',
        threshold: 1,
        thresholdType: 'above',
        interval: '5m',
        channel: { type: 'webhook', webhookId: wh._id.toString() },
      });

      const result = await callTool(client, 'clickstack_delete_webhook', {
        id: wh._id.toString(),
      });

      expect(result.isError).toBe(true);
      expect(getFirstText(result)).toContain('still reference it');
      // Not deleted.
      expect(await Webhook.findById(wh._id)).not.toBeNull();
    });

    it('returns a user error for a non-existent id', async () => {
      const result = await callTool(client, 'clickstack_delete_webhook', {
        id: '000000000000000000000000',
      });

      expect(result.isError).toBe(true);
      expect(getFirstText(result)).toContain('not found');
    });

    it('does not delete a webhook owned by another team', async () => {
      const otherTeam = await Team.create({ name: 'Other Team' });
      const otherWebhook = await Webhook.create({
        team: otherTeam._id,
        name: 'Other Team Hook',
        service: WebhookService.Generic,
        url: 'https://example.com/other',
      });

      const result = await callTool(client, 'clickstack_delete_webhook', {
        id: otherWebhook._id.toString(),
      });

      expect(result.isError).toBe(true);
      expect(getFirstText(result)).toContain('not found');
      // Still present.
      expect(await Webhook.findById(otherWebhook._id)).not.toBeNull();
    });
  });
});
