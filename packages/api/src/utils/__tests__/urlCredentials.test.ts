import { AsyncLocalStorage } from 'node:async_hooks';

import { WebhookService } from '@hyperdx/common-utils/dist/types';
import { context, type ContextManager, ROOT_CONTEXT } from '@opentelemetry/api';
import { IncomingWebhook } from '@slack/webhook';
import { fromPartial } from '@total-typescript/shoehorn';
import { ObjectId } from 'mongodb';

import { AlertState } from '@/models/alert';
import { handleSendGenericWebhook } from '@/tasks/checkAlerts/transports/generic';
import type { WebhookChannel } from '@/tasks/checkAlerts/transports/types';
import {
  scrubbedIncomingSpanAttributes,
  scrubbedOutgoingSpanAttributes,
} from '@/utils/urlCredentials';

describe('scrubbedIncomingSpanAttributes', () => {
  it('overrides path and query when the URL carries a credential', () => {
    expect(
      scrubbedIncomingSpanAttributes({ url: '/team/setup/secret?a=1' }),
    ).toEqual({ 'url.path': '/team/setup/[REDACTED]', 'url.query': 'a=1' });
    expect(
      scrubbedIncomingSpanAttributes({ url: '/team/setup/secret' }),
    ).toEqual({ 'url.path': '/team/setup/[REDACTED]' });
  });

  it('leaves other requests to the instrumentation', () => {
    expect(scrubbedIncomingSpanAttributes({ url: '/alerts?a=1' })).toEqual({});
    expect(scrubbedIncomingSpanAttributes({})).toEqual({});
  });
});

// jest.setup.ts mocks the Slack senders.
const { postMessageToWebhook } =
  jest.requireActual<typeof import('@/utils/slack')>('@/utils/slack');

describe('webhook sends', () => {
  const HIDDEN = {
    'url.full': '[REDACTED]',
    'url.path': '[REDACTED]',
    'url.query': '[REDACTED]',
  };
  const storage = new AsyncLocalStorage<typeof ROOT_CONTEXT>();
  const originalFetch = global.fetch;

  beforeAll(() => {
    context.setGlobalContextManager(
      fromPartial<ContextManager>({
        active: () => storage.getStore() ?? ROOT_CONTEXT,
        with: (ctx: typeof ROOT_CONTEXT, fn: () => unknown) =>
          storage.run(ctx, fn),
      }),
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
    global.fetch = originalFetch;
  });

  // The span hook runs while the client sends, after async steps of its own.
  const spanAttributesDuringSend = async () => {
    await Promise.resolve();
    return scrubbedOutgoingSpanAttributes();
  };

  it('hides the URL of a Slack webhook', async () => {
    let attributes;
    jest
      .spyOn(IncomingWebhook.prototype, 'send')
      .mockImplementation(async () => {
        attributes = await spanAttributesDuringSend();
        return { text: 'ok' };
      });

    await postMessageToWebhook('https://hooks.slack.com/services/x', {
      text: 'hi',
    });

    expect(attributes).toEqual(HIDDEN);
    expect(scrubbedOutgoingSpanAttributes()).toEqual({});
  });

  it('hides the URL of a generic webhook', async () => {
    let attributes;
    global.fetch = jest.fn(async () => {
      attributes = await spanAttributesDuringSend();
      return new Response('ok');
    });

    await handleSendGenericWebhook(
      fromPartial<WebhookChannel>({
        type: 'webhook',
        channel: {
          _id: new ObjectId(),
          team: new ObjectId(),
          service: WebhookService.Generic,
          name: 'hook',
          url: 'https://webhook.site/secret',
        },
      }),
      {
        hdxLink: 'https://example.test/alert',
        title: 'title',
        body: 'body',
        state: AlertState.ALERT,
        startTime: 0,
        endTime: 1,
        eventId: 'evt-1',
      },
    );

    expect(attributes).toEqual(HIDDEN);
  });
});
