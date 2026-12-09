import { WebhookService } from '@hyperdx/common-utils/dist/types';
import { performance } from 'perf_hooks';

import {
  logBlockedWebhookDelivery,
  webhookDeliveryCounter,
  webhookDeliveryDuration,
} from '@/tasks/checkAlerts/transports/generic';
import type {
  Message,
  WebhookChannel,
} from '@/tasks/checkAlerts/transports/types';
import * as slack from '@/utils/slack';
import { validateWebhookUrl } from '@/utils/validators';

// Slack rejects a section block whose text is over 3000 characters.
const MAX_SLACK_SECTION_LENGTH = 3000;
const ELLIPSIS = '...';
const CODE_FENCE = '```';
const CLOSING_FENCE = `\n${CODE_FENCE}`;

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;

const truncateBody = (body: string, maxLength: number): string => {
  if (body.length <= maxLength) {
    return body;
  }
  // Always reserve room to re-close a code fence, so the result fits either way.
  let kept = body.slice(
    0,
    Math.max(0, maxLength - ELLIPSIS.length - CLOSING_FENCE.length),
  );
  // Don't leave half of a surrogate pair (e.g. an emoji) at the cut.
  if (isHighSurrogate(kept.charCodeAt(kept.length - 1))) {
    kept = kept.slice(0, -1);
  }
  // Saved-search bodies end with sample lines in a code block; the cut
  // usually lands inside it.
  const isFenceOpen = kept.split(CODE_FENCE).length % 2 === 0;
  return `${kept}${ELLIPSIS}${isFenceOpen ? CLOSING_FENCE : ''}`;
};

export const formatSlackSectionText = (
  hdxLink: string,
  title: string,
  body: string,
  maxLength = MAX_SLACK_SECTION_LENGTH,
): string => {
  const header = `*<${hdxLink} | ${title}>*\n`;
  return `${header}${truncateBody(body, Math.max(0, maxLength - header.length))}`;
};

export const handleSendSlackWebhook = async (
  channel: WebhookChannel,
  message: Message,
) => {
  const webhook = channel.channel;
  const startedAt = performance.now();
  try {
    validateWebhookUrl(webhook);

    await slack.postMessageToWebhook(webhook.url, {
      text: message.title,
      blocks: [
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: formatSlackSectionText(
              message.hdxLink,
              message.title,
              message.body,
            ),
          },
        },
      ],
    });
    webhookDeliveryCounter.add(1, {
      service: WebhookService.Slack,
      outcome: 'success',
    });
  } catch (e) {
    logBlockedWebhookDelivery(e, webhook);
    webhookDeliveryCounter.add(1, {
      service: WebhookService.Slack,
      outcome: 'error',
    });
    throw e;
  } finally {
    webhookDeliveryDuration.record(performance.now() - startedAt, {
      service: WebhookService.Slack,
    });
  }
};
