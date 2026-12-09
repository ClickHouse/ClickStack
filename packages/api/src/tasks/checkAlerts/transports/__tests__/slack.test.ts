import { WebhookService } from '@hyperdx/common-utils/dist/types';
import { fromPartial } from '@total-typescript/shoehorn';
import { ObjectId } from 'mongodb';

import { AlertState } from '@/models/alert';
import {
  formatSlackSectionText,
  handleSendSlackWebhook,
} from '@/tasks/checkAlerts/transports/slack';
import type {
  Message,
  WebhookChannel,
} from '@/tasks/checkAlerts/transports/types';
import * as slack from '@/utils/slack';

jest.mock('@/utils/slack');
jest.mock('@/utils/validators');

describe('Slack transport', () => {
  describe('formatSlackSectionText', () => {
    const link = 'https://app.hyperdx.io/alerts/123';
    const title = 'High Error Rate';
    const header = `*<${link} | ${title}>*\n`;

    it('keeps the body when the text fits', () => {
      const body = 'Error rate exceeded 5%';
      expect(formatSlackSectionText(link, title, body)).toBe(
        `${header}${body}`,
      );
    });

    it('keeps a body that exactly fills the limit', () => {
      const body = 'b'.repeat(3000 - header.length);
      expect(formatSlackSectionText(link, title, body)).toBe(
        `${header}${body}`,
      );
    });

    it('truncates the body to fit the limit, keeping the link', () => {
      const formatted = formatSlackSectionText(link, title, 'b'.repeat(3500));

      expect(formatted).toBe(
        `${header}${'b'.repeat(3000 - header.length - 7)}...`,
      );
      expect(formatted.length).toBeLessThanOrEqual(3000);
    });

    it('re-closes a code block the cut lands inside', () => {
      const body = `5 lines found\n\`\`\`\n${'log line\n'.repeat(400)}\`\`\``;
      const formatted = formatSlackSectionText(link, title, body);

      expect(formatted.endsWith('...\n```')).toBe(true);
      expect(formatted.split('```')).toHaveLength(3);
      expect(formatted.length).toBeLessThanOrEqual(3000);
    });

    it('does not add a fence when the cut lands after a closed code block', () => {
      const body = `\`\`\`\nsample\n\`\`\`\n${'m'.repeat(3500)}`;
      const formatted = formatSlackSectionText(link, title, body);

      expect(formatted.endsWith('m...')).toBe(true);
      expect(formatted.split('```')).toHaveLength(3);
    });

    it('does not split an emoji at the cut', () => {
      const prefix = 'b'.repeat(3000 - header.length - 7 - 1);
      const formatted = formatSlackSectionText(
        link,
        title,
        `${prefix}🚨${'b'.repeat(100)}`,
      );

      expect(formatted).toBe(`${header}${prefix}...`);
    });
  });

  describe('handleSendSlackWebhook', () => {
    it('passes formatted section block text to postMessageToWebhook', async () => {
      const mockPostMessage = jest
        .spyOn(slack, 'postMessageToWebhook')
        .mockResolvedValue({ text: 'ok' });

      const channel = fromPartial<WebhookChannel>({
        type: 'webhook',
        channel: {
          _id: new ObjectId(),
          name: 'Slack Alerts',
          service: WebhookService.Slack,
          url: 'https://hooks.slack.com/services/T00/B00/X00',
        },
      });

      const message: Message = {
        hdxLink: 'https://app.hyperdx.io/alerts/123',
        title: 'CPU Alert',
        body: 'CPU > 90%',
        state: AlertState.ALERT,
        startTime: 0,
        endTime: 1000,
        eventId: 'evt-1',
      };

      await handleSendSlackWebhook(channel, message);

      expect(mockPostMessage).toHaveBeenCalledTimes(1);
      expect(mockPostMessage).toHaveBeenCalledWith(
        'https://hooks.slack.com/services/T00/B00/X00',
        {
          text: 'CPU Alert',
          blocks: [
            {
              type: 'section',
              text: {
                type: 'mrkdwn',
                text: '*<https://app.hyperdx.io/alerts/123 | CPU Alert>*\nCPU > 90%',
              },
            },
          ],
        },
      );
    });
  });
});
