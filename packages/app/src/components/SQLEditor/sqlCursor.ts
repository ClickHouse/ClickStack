import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import { isQuoteEscapedByBackslash } from '@hyperdx/common-utils/dist/core/utils';

/** A quoted token whose closing quote has been typed. */
const isClosed = (token: string) =>
  token.length >= 2 &&
  token.endsWith(token[0]) &&
  !isQuoteEscapedByBackslash(token, token.length - 1);

export type CursorContext =
  | { kind: 'code' }
  | { kind: 'none' }
  | { kind: 'string'; start: number; end: number | null }
  | { kind: 'identifier'; start: number; end: number | null };

/**
 * What the cursor sits in, read from the editor's own SQL parse: code, a
 * string or quoted identifier (with the offset of its opening quote), or
 * something nothing completes in (a comment or a number).
 */
export function cursorContext(state: EditorState, pos: number): CursorContext {
  const tree = ensureSyntaxTree(state, pos, 50) ?? syntaxTree(state);
  const node = tree.resolveInner(pos, -1);
  const token = state.doc.sliceString(node.from, node.to);
  switch (node.name) {
    case 'LineComment':
      return { kind: 'none' };
    case 'BlockComment':
      return pos < node.to || !token.endsWith('*/') || token.length < 4
        ? { kind: 'none' }
        : { kind: 'code' };
    case 'Number':
      return { kind: 'none' };
    case 'QuotedIdentifier': {
      const closed = isClosed(token);
      if (pos === node.to && closed) return { kind: 'code' };
      // The closing quote, from the parse, so an escaped one inside
      // (`` `a\`b` ``) isn't taken for it.
      return {
        kind: 'identifier',
        start: node.from,
        end: closed ? node.to - 1 : null,
      };
    }
    case 'String': {
      // Just past a closing quote, unless it is the first half of an escaped
      // `''` (`'it'|'s'`).
      if (
        pos === node.to &&
        isClosed(token) &&
        state.doc.sliceString(pos, pos + 1) !== "'"
      ) {
        return { kind: 'code' };
      }
      // A doubled `''` splits a string into adjacent String nodes.
      let start = node;
      while (
        start.prevSibling?.name === 'String' &&
        start.prevSibling.to === start.from
      ) {
        start = start.prevSibling;
      }
      let last = node;
      while (
        last.nextSibling?.name === 'String' &&
        last.nextSibling.from === last.to
      ) {
        last = last.nextSibling;
      }
      const lastToken = state.doc.sliceString(last.from, last.to);
      return {
        kind: 'string',
        start: start.from,
        end: isClosed(lastToken) ? last.to : null,
      };
    }
    default:
      return { kind: 'code' };
  }
}

const STRING_LITERAL = "'(?:[^'\\\\\\n]|\\\\.|'')*'";
const NAME = '(?:[A-Za-z_]\\w*|`[^`\\n]+`|"[^"\\n]+")';
// A column compared with a value still to be typed: `Col = `, `Col != `,
// `Col['key'] LIKE `, `Col IN ('a', `, also after a cast (`Json.id::String`,
// `Json.id.:String`). Whitespace includes newlines: a filter may be wrapped.
const COMPARED_COLUMN = new RegExp(
  `(?<![\\w.\`'"\\]])(${NAME}(?:\\.${NAME})*)((?:\\[${STRING_LITERAL}\\])*)` +
    `(?:\\.:\\w+|::\\w+(?:\\([^()]*\\))?)?\\s*` +
    `(==?|!=|<>|(?:NOT\\s+)?I?LIKE|(?:GLOBAL\\s+)?(?:NOT\\s+)?IN\\s*\\((?:\\s*${STRING_LITERAL}\\s*,)*)\\s*$`,
  'i',
);
// How far back the comparison is looked for: room for a long `IN` list.
const LOOKBEHIND = 2000;

export const unescapeSqlString = (s: string) =>
  s.replace(/''/g, "'").replace(/\\(.)/g, '$1');

/** A column's field path, dotted as fields are named elsewhere. */
function columnName(names: string, subscripts: string): string {
  const parts = [...names.matchAll(/`([^`]+)`|"([^"]+)"|([^.`"]+)/g)].map(
    m => m[1] ?? m[2] ?? m[3],
  );
  const keys = [...subscripts.matchAll(/\['((?:[^'\\]|\\.|'')*)'\]/g)].map(m =>
    unescapeSqlString(m[1]),
  );
  return [...parts, ...keys].join('.');
}

/**
 * The value being typed for a column, and the text a suggestion replaces.
 * `like` is set for LIKE/ILIKE, where `%` is a wildcard rather than text.
 */
export type ValueAtCursor = {
  name: string;
  from: number;
  to: number;
  like: boolean;
};

function comparedColumn(text: string) {
  const m = text.match(COMPARED_COLUMN);
  return m == null
    ? null
    : { name: columnName(m[1], m[2]), like: /like/i.test(m[3]) };
}

/**
 * The value the cursor is on in a comparison with a column (`Col = '|`), or
 * where one is about to be typed (`Col = |`).
 */
export function valueAtCursor(
  state: EditorState,
  pos: number,
  where: CursorContext = cursorContext(state, pos),
): ValueAtCursor | null {
  const { doc } = state;
  if (where.kind === 'string') {
    const column = comparedColumn(
      doc.sliceString(Math.max(0, where.start - LOOKBEHIND), where.start),
    );
    if (column == null) return null;
    // An unfinished value is "closed" by the parse at the next literal's
    // opening quote (`'fro| AND b = 'x'`), so a closing quote with a word
    // right after it isn't this value's.
    const end =
      where.end != null &&
      !/[\w$]/.test(doc.sliceString(where.end, where.end + 1))
        ? where.end
        : null;
    // Unclosed, the value runs to whitespace, `,` or `)`, plus a quote the
    // editor closed that a typed backslash escaped (`'a\|'`).
    const rest = doc
      .sliceString(pos, Math.min(doc.length, pos + 500))
      .match(/^[^'\s),]*(?:'(?![\w$]))?/)![0];
    return {
      ...column,
      from: where.start,
      to: end ?? pos + rest.length,
    };
  }
  if (where.kind !== 'code') return null;
  // Not in front of an operand already there (`= |'x'`, `= |$var`, `= |(…)`);
  // a keyword after a gap is fine (`= | AND …`).
  const after = doc.sliceString(pos, Math.min(doc.length, pos + 100));
  if (/^\w/.test(after) || /^\s*['"`$([\d]/.test(after)) return null;
  const column = comparedColumn(
    doc.sliceString(Math.max(0, pos - LOOKBEHIND), pos),
  );
  if (column == null) return null;
  return { ...column, from: pos, to: pos };
}
