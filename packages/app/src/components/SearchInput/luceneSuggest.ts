/**
 * Ranking the Lucene search bar's suggestions against the term at the cursor.
 */
import { isQuoteEscapedByBackslash } from '@hyperdx/common-utils/dist/core/utils';

import { matchTier } from '@/utils/autocompleteMatch';

import {
  type FieldAtCursor,
  fieldFor,
  getTermAtCursor,
  type LuceneTerm,
  splitFieldValue,
  wordInPhrase,
} from './luceneTerm';

/**
 * How well a field matches the field typed, both lowercase; lower is better,
 * -1 no match. The field the same ranks first; then one ending in the typed
 * segments at a `.` (`service.name` for `resourceattributes.service.name`),
 * then at `_` or `-` (a materialized mirror like `__hdx_materialized_k8s.pod.name`),
 * then merely ending in the typed text, as Fuse matched it (`name` for
 * `servicename`). Within a tier, fewer segments before the match rank first,
 * so `url.full` prefers `logattributes.url.full` to
 * `logattributes.browser.document.url.full`.
 */
export function fieldMatchRank(field: string, typed: string): number {
  if (field === typed) return 0;
  if (typed === '' || !field.endsWith(typed)) return -1;
  const before = field[field.length - typed.length - 1];
  const tier = before === '.' ? 1 : before === '_' || before === '-' ? 2 : 3;
  const extraSegments = field.split('.').length - typed.split('.').length;
  return tier * 16 + Math.min(Math.max(extraSegments, 0), 15);
}

/**
 * A value as the user means it: unquoted, unescaped and (unless `keepCase`)
 * lowercase, split on its unescaped `*` wildcards.
 */
function valueParts(raw: string, keepCase = false): string[] {
  let v = raw;
  if (v.startsWith('"')) {
    v = v.slice(1);
    if (v.endsWith('"') && !isQuoteEscapedByBackslash(v, v.length - 1)) {
      v = v.slice(0, -1);
    }
  }
  const parts = [''];
  for (let i = 0; i < v.length; i++) {
    if (v[i] === '\\' && i + 1 < v.length) parts[parts.length - 1] += v[++i];
    else if (v[i] === '*') parts.push('');
    else parts[parts.length - 1] += v[i];
  }
  return keepCase ? parts : parts.map(p => p.toLowerCase());
}

/**
 * `matchTier` for a typed value that may hold wildcards. With wildcards its
 * parts must appear in order; the last is still being typed, so it is not
 * anchored to the end.
 */
function matchValue(candidate: string, parts: string[]): number {
  if (parts.length === 1) return matchTier(candidate, parts[0]);
  let pos = 0;
  for (const part of parts) {
    const idx = candidate.indexOf(part, pos);
    if (idx < 0) return -1;
    pos = idx + part.length;
  }
  if (parts[0] === '') return 3;
  return candidate.startsWith(parts[0]) ? 1 : -1;
}

export type Suggestion = { value: string; label: string };

type ParsedOption<T extends Suggestion> = {
  option: T;
  lower: string;
  /** Present for `field:value` pairs */
  field?: string;
  value?: string;
  /** `value` in its original case, to prefer the exact casing typed */
  valueCased?: string;
};

export function parseSuggestions<T extends Suggestion>(
  options: readonly T[],
): ParsedOption<T>[] {
  return options.map(option => {
    const split = splitFieldValue(option.value);
    if (split == null) return { option, lower: option.value.toLowerCase() };
    // `*` inside a quoted option value is literal text.
    const valueCased = valueParts(split.value, true).join('*');
    return {
      option,
      lower: option.value.toLowerCase(),
      field: split.field.toLowerCase(),
      value: valueCased.toLowerCase(),
      valueCased,
    };
  });
}

/** The `limit` options with the lowest keys, lowest first. */
function lowestKeys<T>(keys: number[], items: T[], limit: number): T[] {
  const order = keys.map((_, i) => i);
  if (limit >= keys.length) {
    return order.sort((a, b) => keys[a] - keys[b]).map(i => items[i]);
  }
  // A short insertion-sorted list: the dropdown shows ten of many thousands.
  const best: number[] = [];
  for (const i of order) {
    if (best.length === limit && keys[i] >= keys[best[limit - 1]]) continue;
    let j = best.length === limit ? limit - 1 : best.length;
    while (j > 0 && keys[best[j - 1]] > keys[i]) {
      best[j] = best[j - 1];
      j--;
    }
    best[j] = i;
  }
  return best.map(i => items[i]);
}

/**
 * Options matching `query`, best first, at most `limit`.
 *
 * A bare query matches field names and `field:value` pairs anywhere in their
 * text, fields first. A `field:value` query matches only pairs for that field
 * (see `fieldMatchRank`), comparing the value with quotes and escapes removed,
 * so `Service:fro`, `Service:"fro` and `Service:"fro"` all find
 * `Service:"frontend"`.
 */
function rankQuery<T extends Suggestion>(
  query: string,
  fieldOnly: boolean,
  options: readonly ParsedOption<T>[],
  limit: number,
): T[] {
  // Keys pack the ranking into one number; the option's index breaks ties,
  // so values keep their most-frequent-first order.
  const keys: number[] = [];
  const items: T[] = [];
  const split = fieldOnly ? null : splitFieldValue(query);

  if (split != null) {
    const field = split.field.toLowerCase();
    const value = valueParts(split.value);
    const typedCased = valueParts(split.value, true);
    options.forEach((o, i) => {
      if (o.field == null || o.value == null) return;
      const fieldRank = fieldMatchRank(o.field, field);
      if (fieldRank < 0) return;
      const tier = matchValue(o.value, value);
      if (tier < 0) return;
      // `Warning` typed ranks `Warning` above `WARNING`.
      const caseMiss =
        typedCased.length === 1 && !(o.valueCased ?? '').includes(typedCased[0])
          ? 1
          : 0;
      keys.push(((fieldRank * 4 + tier) * 2 + caseMiss) * 2 ** 32 + i);
      items.push(o.option);
    });
  } else if (query.startsWith('"') && !fieldOnly) {
    // A quoted bare word matches values the way `field:value` does, so
    // `"front` and `"front"` find the same pairs.
    const value = valueParts(query);
    options.forEach((o, i) => {
      if (o.value == null) return;
      const tier = matchValue(o.value, value);
      if (tier < 0) return;
      keys.push(tier * 2 ** 32 + i);
      items.push(o.option);
    });
  } else {
    const lower = query.toLowerCase();
    options.forEach((o, i) => {
      if (fieldOnly && o.field != null) return;
      const tier = matchTier(o.lower, lower);
      if (tier < 0) return;
      // A bare word is most often the start of a field name, so every field
      // ranks above every pair. Fields then go closest (shortest) first;
      // pairs keep their order, most frequent value first.
      const isPair = o.field != null ? 1 : 0;
      const caseMiss = o.option.value.includes(query) ? 0 : 1;
      const length = isPair ? 0 : Math.min(o.lower.length, 0xffff);
      keys.push(
        (((isPair * 4 + tier) * 2 + caseMiss) * 0x10000 + length) * 2 ** 24 + i,
      );
      items.push(o.option);
    });
  }
  return lowestKeys(keys, items, limit);
}

/**
 * The term at the cursor and its suggestions, at most `limit`.
 *
 * Tries, in order, until one matches: the whole term; the part typed before
 * the cursor (`ServiceName:"fro|backend"` still finds `frontend`); and, when
 * an unclosed quote made the term a phrase (`Body:"oops ServiceNa|`), the word
 * at the cursor, since the quote was most likely abandoned.
 */
export function suggestAtCursor<T extends Suggestion>(
  value: string,
  cursor: number,
  options: readonly ParsedOption<T>[],
  {
    showAllOnEmpty = false,
    limit = Infinity,
  }: { showAllOnEmpty?: boolean; limit?: number } = {},
): { term: LuceneTerm; suggestions: T[]; field: FieldAtCursor } {
  const term = getTermAtCursor(value, cursor);
  const word = wordInPhrase(value, cursor, term);
  // Reported with the suggestions so the input tokenizes once per change.
  const field = fieldFor(term, word);
  if (term.text === '') {
    const all = showAllOnEmpty
      ? options.slice(0, limit).map(o => o.option)
      : [];
    return { term, suggestions: all, field };
  }
  const typed = term.text.slice(0, Math.max(0, cursor - term.from));
  const candidates: [LuceneTerm, string][] = [[term, term.text]];
  if (typed !== '' && typed !== term.text) candidates.push([term, typed]);
  // A word in an unclosed phrase is completed on its own when it is clearly a
  // new term: `field:value`, or after an operator (`Body:"oops AND err`).
  // Otherwise it may just be the phrase's next word (`ServiceName:"api serv`):
  // only field names are offered, never a value pair, which would read as
  // completing the phrase but split it in two.
  if (word != null && word.text !== '') {
    const newTerm =
      splitFieldValue(word.text) != null ||
      /(?:^|\s)(?:AND|OR|NOT|[-+!(])\s*$/.test(value.slice(0, word.from)) ||
      /^[-+!(]/.test(value.slice(word.from - 1, word.from));
    candidates.push([newTerm ? word : { ...word, fieldOnly: true }, word.text]);
  }

  for (const [range, query] of candidates) {
    const suggestions = rankQuery(query, !!range.fieldOnly, options, limit);
    if (suggestions.length > 0) return { term: range, suggestions, field };
  }
  return { term, suggestions: [], field };
}
