import type { IncomingMessage } from 'node:http';

import { type Attributes, context } from '@opentelemetry/api';

/**
 * Keeps credentials in URLs out of request logs and spans. telemetry.ts
 * preloads this module, so it must not import app code or instrumented
 * libraries.
 */

const REDACTED = '[REDACTED]';

// An invite link carries a standalone bearer token as a path segment.
const INVITE_PATH_RE = /\/(team\/setup)\/[^/?#]+/gi;

export const scrubUrlTokens = (url: string): string =>
  url.replace(INVITE_PATH_RE, `/$1/${REDACTED}`);

/** Overrides the URL attributes of an incoming request span when it needs it. */
export const scrubbedIncomingSpanAttributes = ({
  url = '',
}: Pick<IncomingMessage, 'url'>): Attributes => {
  const scrubbed = scrubUrlTokens(url);
  if (scrubbed === url) {
    return {};
  }
  const [path, ...query] = scrubbed.split('?');
  return {
    'url.path': path,
    ...(query.length > 0 && { 'url.query': query.join('?') }),
  };
};

// What createContextKey() returns. Not called here because the logger loads this
// module, including in tests that mock the OpenTelemetry API.
const SECRET_URL_KEY = Symbol.for('hyperdx.secret_url');

/**
 * Hides the URL on spans for requests `fn` sends. For webhooks, where the whole
 * URL is the credential. `server.address` still identifies the host.
 */
export const withSecretUrl = <T>(fn: () => T): T =>
  context.with(context.active().setValue(SECRET_URL_KEY, true), fn);

export const scrubbedOutgoingSpanAttributes = (): Attributes =>
  context.active().getValue(SECRET_URL_KEY)
    ? { 'url.full': REDACTED, 'url.path': REDACTED, 'url.query': REDACTED }
    : {};
