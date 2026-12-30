/**
 * How well `candidate` matches what the user typed. Lower is better: 0
 * exact, 1 prefix, 2 starts a word, 3 substring, -1 no match. Both arguments
 * must already be lowercase.
 */
export function matchTier(candidate: string, query: string): number {
  if (query === '' || candidate.startsWith(query)) {
    return candidate === query ? 0 : 1;
  }
  let idx = candidate.indexOf(query);
  if (idx < 0) return -1;
  while (idx >= 0) {
    if (/[^\p{L}\p{N}]/u.test(candidate[idx - 1])) return 2;
    idx = candidate.indexOf(query, idx + 1);
  }
  return 3;
}
