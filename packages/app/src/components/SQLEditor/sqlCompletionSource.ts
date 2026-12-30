import {
  Completion,
  CompletionContext,
  CompletionResult,
} from '@codemirror/autocomplete';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';

import { escapeSqlSingleQuoted } from '@/utils';
import { matchTier } from '@/utils/autocompleteMatch';

import { cursorContext, unescapeSqlString, valueAtCursor } from './sqlCursor';

/** Values seen for one column, named as a field path (`Col.key`). */
export type ColumnValues = { name: string; values: string[] };

// An identifier as typed: word characters and dots, plus `$`, `{`, `}` and a
// single `:` for `$__dateFilter`, `${svc:regex}` and `{name:Type}`; `::` is a
// cast, not part of the name.
const IDENTIFIER_CHAR = '(?:[\\w.${}]|(?<!:):(?!:))';
const IDENTIFIER_BEFORE = new RegExp(`${IDENTIFIER_CHAR}+`);
// The rest of it after the cursor, through a Map subscript (closed, or an
// unfinished key up to whitespace), so accepting inside `Col|['key']` doesn't
// leave the old subscript behind.
const IDENTIFIER_AFTER = new RegExp(
  `^${IDENTIFIER_CHAR}*(?:\\['(?:(?:[^'\\\\\\n]|\\\\.|'')*'\\]|[^\\s'\\],()]*))?`,
);

// A column a Map subscript is applied to: `Col[` or `` `Col`[ ``.
const SUBSCRIPT_COLUMN_BEFORE = /([A-Za-z_]\w*|`[^`]+`)\[$/;
// A subscript whose key isn't open: `Col[` before its quote is typed, or
// `Col['key'` / `Col['key']` once the key is closed, so the whole subscript
// is the identifier, as a plain column name is.
const SUBSCRIPT_OUTSIDE_KEY_BEFORE =
  /([A-Za-z_]\w*|`[^`]+`)\[(?:'(?:[^'\\\n]|\\.|'')*'\]?)?$/;
// What follows it: a key typed before, then the closing bracket.
const SUBSCRIPT_OUTSIDE_KEY_AFTER = /^(?:'(?:[^'\\\n\],()]|\\.|'')*'?)?\]/;
// The rest of a subscript key after the cursor, through its closing `']` or
// `]`. It stops at `,`, `(`, `)` or a newline, so an unfinished key never
// reaches into the SQL that follows; without a closing bracket, only word
// characters after the cursor belong to the key.
const SUBSCRIPT_KEY_AFTER = [/^(?:[^'\\\n\],()]|\\.|'')*'?\]/, /^[\w.-]*/];
// A completion label for a Map key, as `fieldsToSqlIdentifiers` builds it.
const MAP_KEY_LABEL = /^([A-Za-z_]\w*)\['((?:[^'\\]|\\.|'')*)'\]$/;
// A dashboard variable reference being typed, e.g. `$sv` or `${svc:re`.
const VARIABLE_BEFORE = /\$(?:\{[\w:]*\}?|\w*)$/;
const VARIABLE_AFTER = /^[\w:]*\}?/;
const VARIABLE_AFTER_CLOSED = /^\w*/;
// Dotted access the user may type out of Lucene habit: `ResourceAttributes.ser`.
// Map keys may hold `-` and `/` (`x-forwarded-for`, `app.kubernetes.io/name`).
// `:` is allowed in a key (`C:\dir`), but not `::`, which starts a cast.
const MAP_KEY_CHAR = '(?:[^\\s\'"`()[\\],=<>!*+%:;]|:(?!:))';
const DOTTED_BEFORE = new RegExp(
  `(?<![\\w.])([A-Za-z_]\\w*)\\.${MAP_KEY_CHAR}*$`,
);
const MAP_KEY_AFTER = new RegExp(`^${MAP_KEY_CHAR}*`);
// Map key characters are also arithmetic (`/`, `-`), so past the cursor only
// word characters count, unless the longer run spells a known key.
const MAP_KEY_WORD_AFTER = /^[\w.]*/;

/**
 * Creates a custom CodeMirror completion source for SQL identifiers (column names, table
 * names, functions, etc.) that inserts them verbatim, without quoting.
 */
export function createIdentifierCompletionSource(
  completions: Completion[],
  // Read on each query rather than baked in: a new source would mean
  // reconfiguring the editor whenever values are refetched, and an open list
  // can't be accepted from once its source is replaced.
  getValues?: () => ColumnValues | null,
) {
  let valuesFor: ColumnValues | null = null;
  let valueOptions: { value: string; lower: string; completion: Completion }[] =
    [];
  // Ranked as the Lucene input ranks values: by how the typed text matches,
  // then in the order fetched, rather than by CodeMirror's fuzzy score.
  const rankValues = (values: ColumnValues, typed: string): Completion[] => {
    if (values !== valuesFor) {
      valuesFor = values;
      valueOptions = values.values.map(v => ({
        value: v,
        lower: v.toLowerCase(),
        completion: { label: `'${escapeSqlSingleQuoted(v)}'`, type: 'text' },
      }));
    }
    const query = unescapeSqlString(typed.replace(/^'|'$/g, ''));
    const lower = query.toLowerCase();
    // Within a tier, the case typed first (`'INFO'` over `'info'`).
    return valueOptions
      .map((o, i) => ({
        o,
        i,
        tier: matchTier(o.lower, lower),
        caseMiss: o.value.includes(query) ? 0 : 1,
      }))
      .filter(r => r.tier >= 0)
      .sort((a, b) => a.tier - b.tier || a.caseMiss - b.caseMiss || a.i - b.i)
      .map(r => r.o.completion);
  };

  // Each Map key is also offered under its dotted name (`Col.key`), which
  // inserts the subscript (`Col['key']`): `Col.key` is how users type it out
  // of Lucene habit, and fuzzy matching can't relate it to `Col['key']`.
  const mapKeys = new Map<string, Completion[]>();
  const keywords = new Map<string, Completion>();
  const functionNames = new Set<string>();
  for (const completion of completions) {
    if (completion.type === 'keyword') {
      keywords.set(completion.label.toLowerCase(), completion);
    } else if (completion.type === 'function') {
      functionNames.add(completion.label.toLowerCase());
    }
    const m = completion.label.match(MAP_KEY_LABEL);
    if (m == null) continue;
    // Keyed lowercase: `logattributes.forw` should still find the keys.
    const column = m[1].toLowerCase();
    const keys = mapKeys.get(column) ?? [];
    keys.push({
      ...completion,
      label: `${m[1]}.${unescapeSqlString(m[2])}`,
      displayLabel: completion.label,
      apply: completion.apply ?? completion.label,
    });
    mapKeys.set(column, keys);
  }
  // Subscripts are completed on Map columns only; `arr[|1]` is an index.
  const isMapColumn = (column: string) =>
    mapKeys.has(column.replace(/^`|`$/g, '').toLowerCase());

  const plainIdentifiers = completions.filter(
    c => c.type === 'variable' && /^[A-Za-z_][\w.]*$/.test(c.label),
  );
  const variables = completions.filter(c => c.label.startsWith('$'));

  // CodeMirror penalises a case mismatch more than it rewards a whole word,
  // so `from` ranks `fromDaysSinceYearZero(` above `FROM`, and `an` ranks
  // `and(` above `AND`. A keyword typed in full, or part-typed when a function
  // shares its name, is offered under the typed spelling instead.
  const shadowed = [...keywords.values()].filter(k =>
    functionNames.has(k.label.toLowerCase()),
  );
  const keywordFor = (text: string): Completion | undefined => {
    const lower = text.toLowerCase();
    return (
      keywords.get(lower) ??
      (lower.length >= 2
        ? shadowed.find(k => k.label.toLowerCase().startsWith(lower))
        : undefined)
    );
  };

  return (context: CompletionContext): CompletionResult | null => {
    const { doc } = context.state;
    const line = doc.lineAt(context.pos);
    const textBefore = doc.sliceString(line.from, context.pos);
    const textAfter = doc.sliceString(context.pos, line.to);
    const where = cursorContext(context.state, context.pos);

    if (where.kind === 'none') return null;

    const values = getValues?.();
    if (values != null) {
      const value = valueAtCursor(context.state, context.pos, where);
      // A dashboard variable typed in the value completes as a variable.
      const variable =
        where.kind === 'string' &&
        VARIABLE_BEFORE.test(
          doc.sliceString(Math.max(where.start + 1, line.from), context.pos),
        );
      if (value?.name === values.name && !variable) {
        return {
          from: value.from,
          to: value.to,
          // Matched on the whole value, not only the part before the
          // cursor: editing inside `'checkout'` should still rank it first.
          options: rankValues(values, doc.sliceString(value.from, value.to)),
          filter: false,
        };
      }
    }

    if (where.kind === 'identifier') {
      // Inside `` `…` `` or `"…"` only plain column names fit; the quotes stay
      // where they are, so only the text between them is replaced. Unclosed,
      // only the word at the cursor is the name.
      return {
        from: where.start + 1,
        to:
          where.end ??
          context.pos + (textAfter.match(/^[\w.]*/)?.[0].length ?? 0),
        options: plainIdentifiers,
      };
    }

    if (where.kind === 'string') {
      // Inside a string literal only a Map subscript key or a variable is
      // completable. A subscript key may hold any character
      // (`x-forwarded-for`), so its range is found from the brackets rather
      // than from identifier characters.
      const column = doc
        .sliceString(Math.max(line.from, where.start - 200), where.start)
        .match(SUBSCRIPT_COLUMN_BEFORE);
      if (column != null && isMapColumn(column[1])) {
        // A closed key ends at its closing quote, whatever it holds
        // (`'a,b'`), unless a `]` comes first: then that quote belongs to
        // later SQL and the key is unfinished, read from the text after.
        const closedAt =
          where.end != null &&
          !doc.sliceString(context.pos, where.end).includes(']')
            ? where.end
            : null;
        const keyAfter = SUBSCRIPT_KEY_AFTER.map(re =>
          textAfter.match(re),
        ).find(m => m != null);
        const to =
          closedAt != null
            ? closedAt +
              (doc.sliceString(closedAt, closedAt + 1) === ']' ? 1 : 0)
            : context.pos + (keyAfter?.[0].length ?? 0);
        return {
          from: where.start - 1 - column[1].length,
          to,
          options: completions,
        };
      }
      // Some variable formats are meant to sit in a string:
      // `match(Body, '${svc:regex}')`.
      const variable = doc
        .sliceString(Math.max(where.start + 1, line.from), context.pos)
        .match(VARIABLE_BEFORE);
      if (variable == null) return null;
      // Past a `}` the reference is closed, so a `}` after the cursor is
      // not part of it.
      const after = textAfter.match(
        /^\$\{[\w:]*$/.test(variable[0])
          ? VARIABLE_AFTER
          : VARIABLE_AFTER_CLOSED,
      );
      return {
        from: context.pos - variable[0].length,
        to: context.pos + (after?.[0].length ?? 0),
        options: variables,
      };
    }

    // Around a subscript's key but not in it (`Col[|`, `Col['key'|]`,
    // `Col['key']|`): the whole subscript is what gets completed.
    const subscript = textBefore.match(SUBSCRIPT_OUTSIDE_KEY_BEFORE);
    if (subscript != null && isMapColumn(subscript[1])) {
      return {
        from: context.pos - subscript[0].length,
        to:
          context.pos +
          (textAfter.match(SUBSCRIPT_OUTSIDE_KEY_AFTER)?.[0].length ?? 0),
        options: completions,
      };
    }

    const dotted = textBefore.match(DOTTED_BEFORE);
    const keys =
      dotted != null ? mapKeys.get(dotted[1].toLowerCase()) : undefined;
    if (dotted != null && keys != null) {
      const longest = textAfter.match(MAP_KEY_AFTER)?.[0] ?? '';
      const spelled = (dotted[0] + longest).toLowerCase();
      const after = keys.some(k => k.label.toLowerCase().startsWith(spelled))
        ? longest
        : (textAfter.match(MAP_KEY_WORD_AFTER)?.[0] ?? '');
      return {
        from: context.pos - dotted[0].length,
        to: context.pos + after.length,
        options: keys,
      };
    }

    const prefix = context.matchBefore(IDENTIFIER_BEFORE);
    if (!prefix && !context.explicit) return null;
    const from = prefix?.from ?? context.pos;
    // After a cast the user is typing a type name, which isn't offered, so
    // anything fuzzy-matched would only be accepted by mistake on Enter.
    if (/::\s*$/.test(doc.sliceString(Math.max(0, from - 20), from))) {
      return null;
    }

    // After an AS keyword the user is naming an alias. Read from the parse,
    // so an "as" ending a comment or a string doesn't count.
    const as = doc
      .sliceString(Math.max(0, from - 100), from)
      .match(/\bas\s*$/i);
    if (as?.index != null) {
      const asAt = from - as[0].length;
      const node = (
        ensureSyntaxTree(context.state, from, 50) ?? syntaxTree(context.state)
      ).resolveInner(asAt + 1, 1);
      if (node.name === 'Keyword') return null;
    }

    const to =
      context.pos + (textAfter.match(IDENTIFIER_AFTER)?.[0].length ?? 0);
    // Matched as CodeMirror matches it: the whole word, cursor anywhere in it.
    const word = doc.sliceString(from, to);
    const keyword = prefix != null ? keywordFor(word) : undefined;
    const options =
      keyword != null && !keyword.label.startsWith(word)
        ? completions.map(c =>
            c === keyword
              ? {
                  ...c,
                  label: word + c.label.slice(word.length).toLowerCase(),
                  displayLabel: c.label,
                  apply: c.apply ?? c.label,
                  // Enough to win the tie with a same-named function.
                  boost: 1,
                }
              : c,
          )
        : completions;

    // In front of an existing `(` (`lower|(x)`), a function is inserted
    // without another one.
    if (doc.sliceString(to, to + 1) === '(') {
      return {
        from,
        to,
        options: options.map(c =>
          typeof c.apply === 'string' && c.apply.endsWith('(')
            ? { ...c, apply: c.apply.slice(0, -1) }
            : c,
        ),
      };
    }
    return { from, to, options };
  };
}
