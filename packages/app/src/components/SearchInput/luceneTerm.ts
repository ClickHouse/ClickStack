/**
 * Finding the Lucene term under the cursor, and splicing a suggestion back in.
 *
 * Hand-written rather than built on the query parser: autocomplete runs on
 * half-typed input (`Service:"hello wor`, `a:`), which the parser rejects.
 */
import { isQuoteEscapedByBackslash } from '@hyperdx/common-utils/dist/core/utils';

const IDENT_START_RE = /[A-Za-z_]/;
const IDENT_RE = /[A-Za-z0-9_./-]/;
const WHITESPACE_RE = /\s/;

/** Unescaped `"` from each offset to the end, for every offset. */
function quotesFrom(value: string): number[] {
  const counts = new Array<number>(value.length + 1).fill(0);
  for (let i = value.length - 1; i >= 0; i--) {
    const isQuote = value[i] === '"' && !isQuoteEscapedByBackslash(value, i);
    counts[i] = counts[i + 1] + (isQuote ? 1 : 0);
  }
  return counts;
}

function hasUnclosedQuote(text: string): boolean {
  let open = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '"') open = !open;
  }
  return open;
}

/**
 * Where the quote at `startIdx` ends: at its closing quote, or earlier at
 * whitespace followed by a new term, which shows the quote was abandoned.
 * `null` when it runs to the end of the input.
 *
 * A phrase may itself hold `word:` (`"error code: 500"`, `"see http://x"`), so
 * only `field:"` opening a value starts a new term regardless. A new `"phrase"` does when an odd
 * number of quotes remain (`a:"x "y z"`), and `field:value` only when this is
 * the last quote, so a later unfinished quote can't split an earlier
 * balanced phrase (`b:"code:500" c:"fro`).
 */
function scanQuote(
  value: string,
  startIdx: number,
  quotesAfter: number[],
): { close: number } | { bail: number; bailEnd: number } | null {
  const oddOut = quotesAfter[startIdx] % 2 === 1;
  const lastQuote = quotesAfter[startIdx] === 1;
  let i = startIdx + 1;
  while (i < value.length) {
    const ch = value[i];
    if (ch === '\\' && i + 1 < value.length) {
      i += 2;
      continue;
    }
    if (ch === '"') return { close: i };
    if (WHITESPACE_RE.test(ch)) {
      let k = i;
      while (k < value.length && WHITESPACE_RE.test(value[k])) k++;
      const bailEnd = k;
      if (oddOut && value[k] === '"') return { bail: i, bailEnd };
      while (k < value.length && /[-+!(]/.test(value[k])) k++;
      if (IDENT_START_RE.test(value[k] ?? '')) {
        // Field names may hold escapes: `user\ agent`.
        while (
          k < value.length &&
          (IDENT_RE.test(value[k]) ||
            (value[k] === '\\' && k + 1 < value.length))
        ) {
          k += value[k] === '\\' ? 2 : 1;
        }
        const next = value[k + 1] ?? '';
        // A balanced `"error code:"` closes the phrase at `code:"`; that quote
        // only opens a new value when text follows it, or another quoted
        // `field:"` value does (`A:" B:" C:"x"`).
        const opensValue =
          next === '"' &&
          (/[^\s)]/.test(value[k + 2] ?? ' ') ||
            /^\s+[-+!(]*[A-Za-z_][\w.-]*:"/.test(value.slice(k + 2)));
        if (
          value[k] === ':' &&
          (opensValue || (lastQuote && /[\w*]/.test(next)))
        ) {
          return { bail: i, bailEnd };
        }
      }
      i = bailEnd;
      continue;
    }
    i++;
  }
  return null;
}

/**
 * The whitespace-separated token holding the cursor, with quoted phrases kept
 * whole. A token covers [start, start + length], so a cursor at either edge is
 * in it; a cursor in whitespace gets an empty token.
 */
function tokenAtCursor(
  value: string,
  cursor: number,
): { token: string; start: number } {
  let start = -1;
  let inQuotes = false;
  // Where an unclosed phrase stops, since no quote will end it.
  let quoteEnd: number | null = null;
  let quotesAfter: number[] | null = null;

  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (inQuotes && quoteEnd != null && i >= quoteEnd) {
      inQuotes = false;
      quoteEnd = null;
    }
    if (!inQuotes && WHITESPACE_RE.test(ch)) {
      if (start !== -1 && cursor <= i)
        return { token: value.slice(start, i), start };
      if (cursor <= i) return { token: '', start: i };
      start = -1;
      continue;
    }
    if (start === -1) start = i;
    // Outside quotes too: `\ ` is an escaped space in a field name.
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch !== '"') continue;
    if (inQuotes) {
      inQuotes = false;
      continue;
    }
    quotesAfter ??= quotesFrom(value);
    const scan = scanQuote(value, i, quotesAfter);
    if (scan != null && 'close' in scan) {
      inQuotes = true;
      continue;
    }
    // An unclosed quote is a phrase still being typed (`Service:"hello wor`),
    // so its spaces stay in the token. It ends where a new field starts, and
    // when the cursor is in it, at the first whitespace after the cursor:
    // text past that was there before and belongs to the terms after it.
    let end = scan?.bail ?? value.length;
    // A space just typed before the next field is part of the phrase; a
    // cursor touching that field is in the field.
    if (scan != null && cursor > scan.bail && cursor < scan.bailEnd) {
      end = cursor;
    } else if (cursor > i && cursor <= end) {
      const ws = value.slice(cursor, end).search(WHITESPACE_RE);
      if (ws >= 0) end = cursor + ws;
    }
    if (end > i + 1) {
      inQuotes = true;
      quoteEnd = end;
    }
  }
  return start === -1
    ? { token: '', start: value.length }
    : { token: value.slice(start), start };
}

/** Splits `field:value` on the first `:` that is neither escaped nor quoted. */
export function splitFieldValue(
  text: string,
): { field: string; value: string } | null {
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ':' && !inQuotes) {
      return { field: text.slice(0, i), value: text.slice(i + 1) };
    }
  }
  return null;
}

/** Unescaped `)` at the end of `text`; `\)` belongs to a field or value. */
function trailingParens(text: string): number {
  let n = 0;
  while (
    text[text.length - 1 - n] === ')' &&
    !isQuoteEscapedByBackslash(text, text.length - 1 - n)
  ) {
    n++;
  }
  return n;
}

export type LuceneTerm = {
  /** Offsets of the replaceable term, excluding operators and parens */
  from: number;
  to: number;
  text: string;
  /**
   * The cursor is in the field part of `field:value`, so the term is narrowed
   * to the field and only field names are suggested.
   */
  fieldOnly?: boolean;
  /**
   * When the term follows a quote that was abandoned (`Body:"oops
   * ServiceName:fro`): where that phrase's text ends, so accepting closes it
   * there instead of leaving it to swallow the suggestion.
   */
  closePhraseAt?: number;
};

/**
 * Where to close a quote the text before `from` leaves open: after its last
 * word, before the gap and any operator joining it to the term (`"fro AND
 * -err` closes as `"fro" AND -err`).
 */
function abandonedPhraseEnd(value: string, from: number): number | undefined {
  if (!hasUnclosedQuote(value.slice(0, from))) return undefined;
  let end = from;
  for (;;) {
    while (/[-+!(]/.test(value[end - 1] ?? '')) end--;
    while (WHITESPACE_RE.test(value[end - 1] ?? '')) end--;
    const op = value.slice(0, end).match(/\s(AND|OR|NOT)$/);
    if (op == null) return end;
    end -= op[1].length;
  }
}

/**
 * The term under the cursor, stripped of the operators and grouping parens
 * around it (`-`, `+`, `!`, `(`, `)`), which a suggestion must not replace.
 */
export function getTermAtCursor(value: string, cursor: number): LuceneTerm {
  const { token, start } = tokenAtCursor(value, cursor);

  const lead = token.match(/^[-+!(]*/)?.[0].length ?? 0;
  const from = start + lead;
  let text = token.slice(lead);
  let trail = trailingParens(text);
  if (hasUnclosedQuote(text)) {
    // In an unfinished phrase a `)` may be part of the value. One after the
    // cursor closes a group typed earlier (`(a:"fo|)`), and so does one that
    // balances a `(` in front of the term (`(a:"fo)|`).
    const leadParens = token.slice(0, lead).split('(').length - 1;
    const afterCursor = Math.max(0, from + text.length - cursor);
    trail = Math.min(
      trail,
      Math.max(afterCursor, text.includes('(') ? 0 : leadParens),
    );
  }
  text = text.slice(0, text.length - trail);

  const closePhraseAt = abandonedPhraseEnd(value, from);
  const split = splitFieldValue(text);
  if (split != null && cursor <= from + split.field.length) {
    return {
      from,
      to: from + split.field.length,
      text: split.field,
      fieldOnly: true,
      closePhraseAt,
    };
  }
  return { from, to: from + text.length, text, closePhraseAt };
}

/**
 * The word at the cursor inside a term that an unclosed quote made a phrase
 * (`Body:"oops ServiceNa|`), as a term of its own; null otherwise.
 */
export function wordInPhrase(
  value: string,
  cursor: number,
  term: LuceneTerm,
): LuceneTerm | null {
  if (!hasUnclosedQuote(term.text)) return null;
  const before = value.slice(term.from, Math.min(cursor, term.to));
  const ws = before.search(/\s\S*$/);
  if (ws < 0) return null;
  const wordStart = term.from + ws + 1;
  const afterWs = value.slice(cursor, term.to).search(/\s/);
  const wordEnd = afterWs < 0 ? term.to : cursor + afterWs;
  const inner = getTermAtCursor(
    value.slice(wordStart, wordEnd),
    cursor - wordStart,
  );
  const from = inner.from + wordStart;
  return {
    ...inner,
    from,
    to: inner.to + wordStart,
    closePhraseAt: abandonedPhraseEnd(value, from),
  };
}

/** The field a term names, and whether its `:` has been typed yet. */
export type FieldAtCursor = { name: string; typedColon: boolean };

function fieldOf(term: LuceneTerm): FieldAtCursor {
  const split = term.fieldOnly ? null : splitFieldValue(term.text);
  return { name: split?.field ?? term.text, typedColon: split != null };
}

/**
 * The field whose values to fetch, given the term at the cursor and the word
 * in its abandoned phrase. A `field:` typed in such a phrase
 * (`Body:"oops ServiceName:|`) wins: suggestions fall back to it.
 */
export function fieldFor(
  term: LuceneTerm,
  word: LuceneTerm | null,
): FieldAtCursor {
  const inWord = word != null ? fieldOf(word) : null;
  return inWord?.typedColon ? inWord : fieldOf(term);
}

export function fieldAtCursor(value: string, cursor: number): FieldAtCursor {
  const term = getTermAtCursor(value, cursor);
  return fieldFor(term, wordInPhrase(value, cursor, term));
}

/**
 * Replaces `value[from, to)` with `insert`, putting the cursor after it, and
 * closes an abandoned phrase before it (see `closePhraseAt`).
 */
export function applySuggestion(
  value: string,
  {
    from,
    to,
    closePhraseAt,
  }: { from: number; to: number; closePhraseAt?: number },
  insert: string,
): { value: string; cursor: number } {
  const before =
    closePhraseAt == null
      ? value.slice(0, from)
      : `${value.slice(0, closePhraseAt)}"${value.slice(closePhraseAt, from)}`;
  return {
    value: before + insert + value.slice(to),
    cursor: before.length + insert.length,
  };
}
