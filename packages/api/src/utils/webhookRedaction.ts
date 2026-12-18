// Webhook paths and query strings can contain credentials. Only expose the origin.
export const REDACTED_VALUE = '****';

export const maskUrl = (url?: string): string | undefined => {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    return `${parsed.origin}/${REDACTED_VALUE}`;
  } catch {
    return REDACTED_VALUE;
  }
};

// A stale or reformatted mask must not become a new MCP destination.
export const hasMaskedPath = (url: string): boolean =>
  new URL(url).pathname === `/${REDACTED_VALUE}`;

export const isMaskedUrl = (url: string, existingUrl?: string): boolean =>
  !!existingUrl && url === maskUrl(existingUrl);
