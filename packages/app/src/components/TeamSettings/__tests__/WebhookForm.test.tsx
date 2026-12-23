import {
  DEFAULT_GENERIC_WEBHOOK_BODY,
  DEFAULT_INCIDENT_IO_WEBHOOK_BODY,
  WebhookService,
} from '@hyperdx/common-utils/dist/types';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  render,
  screen,
  waitFor,
  waitForElementToBeRemoved,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  getWebhookTemplateVariables,
  WebhookForm,
} from '@/components/TeamSettings/WebhookForm';

const mockSaveWebhook = jest.fn();
const mockUpdateWebhook = jest.fn();
const mockTestWebhook = jest.fn();

jest.mock('@/api', () => ({
  __esModule: true,
  default: {
    useSaveWebhook: () => ({ mutateAsync: mockSaveWebhook, isPending: false }),
    useUpdateWebhook: () => ({
      mutateAsync: mockUpdateWebhook,
      isPending: false,
    }),
    useTestWebhook: () => ({ mutateAsync: mockTestWebhook, isPending: false }),
  },
}));

// CodeMirror needs layout APIs jsdom doesn't provide.
jest.mock('@uiw/react-codemirror', () => ({
  __esModule: true,
  default: ({
    value,
    onChange,
  }: {
    value?: string;
    onChange?: (value: string) => void;
  }) => (
    <textarea
      data-testid="codemirror"
      value={value ?? ''}
      onChange={e => onChange?.(e.target.value)}
    />
  ),
  EditorView: class {},
  placeholder: jest.fn(),
}));

function renderForm(
  webhook?: React.ComponentProps<typeof WebhookForm>['webhook'],
  {
    onClose = jest.fn(),
    onSuccess = jest.fn(),
  }: Partial<
    Pick<React.ComponentProps<typeof WebhookForm>, 'onClose' | 'onSuccess'>
  > = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MantineProvider>
        <WebhookForm
          webhook={webhook}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      </MantineProvider>
    </QueryClientProvider>,
  );
}

describe('WebhookForm', () => {
  beforeEach(() => {
    mockSaveWebhook.mockReset().mockResolvedValue({ data: { _id: 'wh-1' } });
    mockUpdateWebhook.mockReset().mockResolvedValue({ data: { _id: 'wh-1' } });
    mockTestWebhook.mockReset().mockResolvedValue({});
  });

  it.each(['Generic', 'incident.io'])(
    'lists every template variable for a %s webhook',
    async service => {
      const user = userEvent.setup();
      renderForm();

      await user.click(screen.getByRole('radio', { name: service }));

      const variables = screen.getByTestId('webhook-template-variables');
      for (const { name } of getWebhookTemplateVariables('HyperDX')) {
        expect(variables).toHaveTextContent(name);
      }
    },
  );

  it('saves an incident.io webhook with the incident.io default body', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByRole('radio', { name: 'incident.io' }));
    await user.type(screen.getByTestId('webhook-name-input'), 'oncall');
    await user.type(
      screen.getByTestId('webhook-url-input'),
      'https://api.incident.io/v2/alert_events/http/abc?token=xyz',
    );
    await user.click(screen.getByTestId('add-webhook-button'));

    expect(mockSaveWebhook).toHaveBeenCalledWith(
      expect.objectContaining({ body: DEFAULT_INCIDENT_IO_WEBHOOK_BODY }),
    );
  });

  // The alert editor selects the new webhook in onSuccess, after refetching
  // the list. Closing first let the user pick it again, which deselects it.
  it('closes only after an async onSuccess settles', async () => {
    const user = userEvent.setup();
    let finishSuccess: () => void = () => {};
    const onSuccess = jest.fn(
      () => new Promise<void>(resolve => (finishSuccess = resolve)),
    );
    const onClose = jest.fn();
    renderForm(undefined, { onClose, onSuccess });

    await user.type(screen.getByTestId('webhook-name-input'), 'oncall');
    await user.type(
      screen.getByTestId('webhook-url-input'),
      'https://hooks.slack.com/services/T00000000/B00000000/XXXXXXXX',
    );
    await user.click(screen.getByTestId('add-webhook-button'));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('wh-1'));
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => finishSuccess());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('uses the new service body and ignores hidden headers for both test and save', async () => {
    const user = userEvent.setup();
    renderForm({
      _id: 'wh-1',
      name: 'oncall',
      url: 'https://example.com/****',
      service: WebhookService.Generic,
      headers: { Authorization: '****' },
      body: DEFAULT_GENERIC_WEBHOOK_BODY,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    } as React.ComponentProps<typeof WebhookForm>['webhook']);

    await user.click(screen.getByRole('radio', { name: 'incident.io' }));
    const url = screen.getByTestId('webhook-url-input');
    await user.clear(url);
    await user.type(url, 'https://api.incident.io/new');
    await user.click(screen.getByRole('button', { name: 'Test Webhook' }));
    await user.click(screen.getByTestId('add-webhook-button'));

    const expected = expect.objectContaining({
      body: DEFAULT_INCIDENT_IO_WEBHOOK_BODY,
      headers: undefined,
    });
    expect(mockTestWebhook).toHaveBeenCalledWith(expected);
    expect(mockUpdateWebhook).toHaveBeenCalledWith(expected);
  });

  it('requires valid JSON in the visible headers editor for both test and save', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole('radio', { name: 'Generic' }));
    await user.type(screen.getByTestId('webhook-name-input'), 'oncall');
    await user.type(
      screen.getByTestId('webhook-url-input'),
      'https://example.com/hook',
    );
    const headers = screen.getAllByTestId('codemirror')[0];
    const testButton = screen.getByRole('button', { name: 'Test Webhook' });
    const saveButton = screen.getByTestId('add-webhook-button');
    await user.click(headers);
    await user.paste('invalid');
    await user.click(testButton);
    await user.click(saveButton);
    expect(mockTestWebhook).not.toHaveBeenCalled();
    expect(mockSaveWebhook).not.toHaveBeenCalled();

    await user.clear(headers);
    await user.paste('{"X-Test":"value"}');
    await user.click(testButton);
    await user.click(saveButton);
    const expected = expect.objectContaining({
      headers: { 'X-Test': 'value' },
    });
    expect(mockTestWebhook).toHaveBeenCalledWith(expected);
    expect(mockSaveWebhook).toHaveBeenCalledWith(expected);
  });

  it('saves titleEmoji false when the emoji checkbox is cleared', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(screen.getByTestId('webhook-name-input'), 'ops');
    await user.type(
      screen.getByTestId('webhook-url-input'),
      'https://hooks.slack.com/services/T00000000/B00000000/XXXXXXXX',
    );
    await user.click(screen.getByTestId('webhook-title-emoji-checkbox'));
    await user.click(screen.getByTestId('add-webhook-button'));

    expect(mockSaveWebhook).toHaveBeenCalledWith(
      expect.objectContaining({ titleEmoji: false }),
    );
  });

  it('retains titleEmoji false when clearing the headers editor', async () => {
    const user = userEvent.setup();
    renderForm({
      _id: 'wh-1',
      name: 'oncall',
      url: 'https://example.com/****',
      service: WebhookService.Generic,
      body: DEFAULT_GENERIC_WEBHOOK_BODY,
      headers: { Authorization: '****' },
      titleEmoji: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    } as React.ComponentProps<typeof WebhookForm>['webhook']);

    expect(
      screen.getByTestId('webhook-title-emoji-checkbox'),
    ).not.toBeChecked();

    await user.clear(screen.getAllByTestId('codemirror')[0]);
    await user.click(screen.getByTestId('add-webhook-button'));

    expect(mockUpdateWebhook).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'wh-1', titleEmoji: false, headers: {} }),
    );
  });

  it('does not show the template variables for a slack webhook', () => {
    renderForm();

    expect(
      screen.queryByTestId('webhook-template-variables'),
    ).not.toBeInTheDocument();
  });
  describe('body template validation', () => {
    const VALID_BODY =
      '{"status": "{{#if (eq state "ALERT")}}firing{{else}}resolved{{/if}}"}';
    const ESCAPED_QUOTES_BODY =
      '{"status": "{{#if (eq state \\"ALERT\\")}}firing{{else}}resolved{{/if}}"}';

    async function fillIncidentIoWebhook(
      user: ReturnType<typeof userEvent.setup>,
      body: string,
    ) {
      await user.click(screen.getByRole('radio', { name: 'incident.io' }));
      await user.type(screen.getByTestId('webhook-name-input'), 'oncall');
      await user.type(
        screen.getByTestId('webhook-url-input'),
        'https://api.incident.io/v2/alert_events/http/abc?token=xyz',
      );
      // incident.io has no headers editor, so the only editor is the body.
      await user.click(screen.getByTestId('codemirror'));
      await user.paste(body);
    }

    it('shows a compile error inline', async () => {
      const user = userEvent.setup();
      renderForm();
      await fillIncidentIoWebhook(user, ESCAPED_QUOTES_BODY);

      const error = await screen.findByTestId('webhook-body-error');
      expect(error).toHaveTextContent('Template error on line 1, column 29');
      expect(error).toHaveTextContent('Parse error on line 1');
    });

    it('clears the error once the template is fixed', async () => {
      const user = userEvent.setup();
      renderForm();
      await fillIncidentIoWebhook(user, ESCAPED_QUOTES_BODY);
      await screen.findByTestId('webhook-body-error');

      await user.clear(screen.getByTestId('codemirror'));
      await user.paste(VALID_BODY);

      await waitForElementToBeRemoved(() =>
        screen.queryByTestId('webhook-body-error'),
      );
    });

    it('saves a template that is only valid JSON once rendered', async () => {
      const user = userEvent.setup();
      renderForm();
      await fillIncidentIoWebhook(user, VALID_BODY);
      // Outlast the debounce so a false positive would have rendered.
      await act(() => new Promise(resolve => setTimeout(resolve, 400)));
      expect(
        screen.queryByTestId('webhook-body-error'),
      ).not.toBeInTheDocument();

      await user.click(screen.getByTestId('add-webhook-button'));
      expect(mockSaveWebhook).toHaveBeenCalledWith(
        expect.objectContaining({ body: VALID_BODY }),
      );
    });
  });
});
