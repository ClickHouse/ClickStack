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

export const mapHasRedactedValues = (map?: Record<string, string>) =>
  map != null && Object.values(map).includes(REDACTED_VALUE);

/** The settings form submits the keys to keep, with **** for unchanged values. */
export function mergeRedactedMap(
  existing: ReadonlyMap<string, string> | undefined,
  incoming: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (incoming == null) return existing && Object.fromEntries(existing);
  if (!mapHasRedactedValues(incoming)) return incoming;

  const resolved = new Map<string, string>();
  for (const [key, value] of Object.entries(incoming)) {
    const resolvedValue = value === REDACTED_VALUE ? existing?.get(key) : value;
    if (resolvedValue !== undefined) resolved.set(key, resolvedValue);
  }
  // If every mask refers to a missing key, don't treat it as an explicit {} clear.
  return resolved.size
    ? Object.fromEntries(resolved)
    : existing && Object.fromEntries(existing);
}
