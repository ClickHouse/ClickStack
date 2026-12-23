import {
  parseCursor,
  termRange,
} from '@/components/SearchInput/__tests__/luceneHarness';
import {
  fieldAtCursor,
  getTermAtCursor,
  splitFieldValue,
} from '@/components/SearchInput/luceneTerm';

describe('Lucene term at the cursor', () => {
  describe('operators, parens and whitespace', () => {
    it.each([
      ['|', '[]'],
      ['Serv|', '[Serv]'],
      ['-Serv|', '-[Serv]'],
      ['+Serv|', '+[Serv]'],
      ['!Serv|', '![Serv]'],
      ['((Serv|', '(([Serv]'],
      ['(Serv|))', '([Serv]))'],
      ['(-Serv|', '(-[Serv]'],
      ['NOT Serv|', 'NOT [Serv]'],
      ['a AND b|', 'a AND [b]'],
      ['a\tSer|', 'a\t[Ser]'],
      ['a\nSer|', 'a\n[Ser]'],
      ['a\r\nSer|', 'a\r\n[Ser]'],
      ['a    Ser|', 'a    [Ser]'],
      ['a |  b', 'a []  b'],
      ['|  a', '[]  a'],
      ['🔥 Ser|', '🔥 [Ser]'],
      ['duration:>100|', '[duration:>100]'],
      ['Body:"x" OR (Service:fro|', 'Body:"x" OR ([Service:fro]'],
      ['url:http://x.io/a|', '[url:http://x.io/a]'],
    ])('%j → %j', (input, expected) => {
      expect(termRange(input)).toBe(expected);
    });
  });

  describe('field part and value part', () => {
    it.each([
      ['|Service:x', '[Service]:x'],
      ['Serv|ice:"x"', '[Service]:"x"'],
      ['Service|:"x"', '[Service]:"x"'],
      ['Service:|', '[Service:]'],
      ['Service:"x"|', '[Service:"x"]'],
      ['Service:"x" |Body', 'Service:"x" [Body]'],
      ['Service:"x" |Body:y', 'Service:"x" [Body]:y'],
      ['Service:"x"| Body:y', '[Service:"x"] Body:y'],
    ])('%j → %j', (input, expected) => {
      expect(termRange(input)).toBe(expected);
    });

    it.each([
      ['Service:|', 'Service:', { field: 'Service', value: '' }],
      ['url:http://x|', 'url:http://x', { field: 'url', value: 'http://x' }],
      ['k8s\\:pod:fo|', 'k8s\\:pod:fo', { field: 'k8s\\:pod', value: 'fo' }],
      [
        'duration:>=1.5|',
        'duration:>=1.5',
        { field: 'duration', value: '>=1.5' },
      ],
      ['-Body:""|', 'Body:""', { field: 'Body', value: '""' }],
    ])('%j splits into field and value', (input, text, split) => {
      const { text: value, cursor } = parseCursor(input);
      const term = getTermAtCursor(value, cursor);
      expect(term.text).toBe(text);
      expect(term.fieldOnly).toBeFalsy();
      expect(splitFieldValue(term.text)).toEqual(split);
      expect(fieldAtCursor(value, cursor)).toEqual({
        name: split.field,
        typedColon: true,
      });
    });

    it('narrows the term to the field when the cursor is in it', () => {
      const { text, cursor } = parseCursor('-Serv|:"x"');
      const term = getTermAtCursor(text, cursor);
      expect(term).toEqual({ from: 1, to: 5, text: 'Serv', fieldOnly: true });
      expect(fieldAtCursor(text, cursor)).toEqual({
        name: 'Serv',
        typedColon: false,
      });
    });

    it.each([
      // An unclosed quote swallowed the next term; its field is fetched.
      ['Body:"oops ServiceName:|', { name: 'ServiceName', typedColon: true }],
      [
        'Body:"oops ServiceName:fro|',
        { name: 'ServiceName', typedColon: true },
      ],
      // A word in the phrase without `:` is still part of the value.
      ['Body:"oops Serv|', { name: 'Body', typedColon: true }],
    ])('reports the field to fetch for %j', (input, field) => {
      const { text, cursor } = parseCursor(input);
      expect(fieldAtCursor(text, cursor)).toEqual(field);
    });
  });

  describe('quotes and escapes', () => {
    it.each([
      ['Service:"fro|")', '[Service:"fro"])'],
      ['(Service:"fro|")', '([Service:"fro"])'],
      ['Service:"a\\"b|', '[Service:"a\\"b]'],
      ['(k:a\\)|', '([k:a\\)]'],
      ['(k:a\\\\)|', '([k:a\\\\])'],
      ['Body:"🔥 fi|', '[Body:"🔥 fi]'],
      ['Body:"x)" Serv|', 'Body:"x)" [Serv]'],
      ['Body:"(paren" Serv|', 'Body:"(paren" [Serv]'],
      ['Body:"a b" Serv|', 'Body:"a b" [Serv]'],
      ['k8s\\:pod:fo|', '[k8s\\:pod:fo]'],
      ['LogAttributes.user\\ ag|', '[LogAttributes.user\\ ag]'],
      ['LogAttributes.user\\ agent:fo|', '[LogAttributes.user\\ agent:fo]'],
      ['Body:say\\"hi Serv|', 'Body:say\\"hi [Serv]'],
      // A closed phrase may hold `word:` ("error code: 500", URLs); that must
      // not read as an abandoned quote, or its closing quote swallows the
      // next term.
      ['Body:"error code: 500" Serv|', 'Body:"error code: 500" [Serv]'],
      ['Body:"GET http://x.io" Serv|', 'Body:"GET http://x.io" [Serv]'],
      ['msg:"see host:a" AND lev|', 'msg:"see host:a" AND [lev]'],
    ])('%j → %j', (input, expected) => {
      expect(termRange(input)).toBe(expected);
    });
  });

  describe('unclosed and abandoned quotes', () => {
    it.each([
      ['Service:"hello wor|', '[Service:"hello wor]'],
      ['Service:"hello wor level:er|', 'Service:"hello wor [level:er]'],
      ['Service:"a b AND level:er|', 'Service:"a b AND [level:er]'],
      ['(msg:"foo)|', '([msg:"foo])'],
      ['Service:"a -level:er|', 'Service:"a -[level:er]'],
      ['Service:"a (level:er|', 'Service:"a ([level:er]'],
      ['Service:"a http-method:G|', 'Service:"a [http-method:G]'],
      ['Service:"hello wor| level:x', '[Service:"hello wor] level:x'],
      ['Service:"hello| world', '[Service:"hello] world'],
      ['(a:"fo|)', '([a:"fo])'],
      ['(a:"fo)|', '([a:"fo])'],
      // A later unfinished quote doesn't split an earlier balanced phrase.
      [
        'Body:"error code:500|" Service:"fro',
        '[Body:"error code:500"] Service:"fro',
      ],
    ])('%j → %j', (input, expected) => {
      expect(termRange(input)).toBe(expected);
    });

    it.each([
      [
        'Body:"error code:|" Service:frontend',
        '[Body:"error code:"] Service:frontend',
      ],
      ['Body:"error co|de:" Service:foo', '[Body:"error code:"] Service:foo'],
      // A cursor touching the next field is in that field's name.
      ['Body:"oops |level:error', 'Body:"oops [level]:error'],
      ['Service:"hello wor |level:x', 'Service:"hello wor [level]:x'],
    ])('balanced phrases and the next field: %j → %j', (input, expected) => {
      expect(termRange(input)).toBe(expected);
    });
  });

  describe('whitespace-separated terms', () => {
    // Each token is checked with the cursor at its end, so the term must be
    // exactly that token. Tokens are separated by one whitespace character.
    it.each([
      {
        name: 'splits a bare whitespace-separated string into tokens',
        input: 'foo bar baz',
        tokens: ['foo', 'bar', 'baz'],
      },
      {
        name: 'returns a single token for input with no whitespace',
        input: 'FieldName',
        tokens: ['FieldName'],
      },
      {
        name: 'returns a single empty token for empty input',
        input: '',
        tokens: [''],
      },
      {
        name: 'produces empty tokens for consecutive spaces',
        input: 'foo  bar',
        tokens: ['foo', '', 'bar'],
      },
      {
        name: 'produces a trailing empty token when input ends in a space',
        input: 'foo ',
        tokens: ['foo', ''],
      },
      {
        name: 'keeps whitespace inside paired quotes as part of one token',
        input: 'Service:"hello world"',
        tokens: ['Service:"hello world"'],
      },
      {
        name: 'splits two paired-quote fields on the space between them',
        input: 'ServiceName:"clickhouse" SeverityText:"debug"',
        tokens: ['ServiceName:"clickhouse"', 'SeverityText:"debug"'],
      },
      {
        name: 'preserves escaped quotes inside a quoted region',
        input: 'Service:"he said \\"hi\\"" other',
        tokens: ['Service:"he said \\"hi\\""', 'other'],
      },
      {
        name: 'treats a colon inside a quoted value as literal text',
        input: 'URL:"http://example.com/x" x',
        tokens: ['URL:"http://example.com/x"', 'x'],
      },
      {
        // `Field:" Other:"v"` (three quotes, the first unclosed) once
        // collapsed into one token.
        name: 'breaks at whitespace when a quote is followed by a new field pattern',
        input: 'ServiceName:" SeverityText:"debug"',
        tokens: ['ServiceName:"', 'SeverityText:"debug"'],
      },
      {
        name: 'treats a single unclosed quote at end of input as a literal',
        input: 'Service:"hel',
        tokens: ['Service:"hel'],
      },
      {
        name: 'keeps an unclosed phrase at the end of input as one token',
        input: 'Service:"hello world',
        tokens: ['Service:"hello world'],
      },
      {
        name: 'splits on newlines and tabs as well as spaces',
        input: 'a:b\nc\td',
        tokens: ['a:b', 'c', 'd'],
      },
      {
        name: 'handles multiple unclosed quotes across fields',
        input: 'A:" B:" C:"done"',
        tokens: ['A:"', 'B:"', 'C:"done"'],
      },
      {
        // `!` after the space is not `ident:`, so the quote can still close.
        name: 'does not bail out on whitespace followed by a non-identifier',
        input: 'Service:"hello !world"',
        tokens: ['Service:"hello !world"'],
      },
      {
        name: 'does not treat whitespace + ident without colon as a new field',
        input: 'Service:"hello world done"',
        tokens: ['Service:"hello world done"'],
      },
      {
        name: 'handles dotted identifiers in the new-field pattern',
        input: 'Foo:" ResourceAttributes.service.name:"x"',
        tokens: ['Foo:"', 'ResourceAttributes.service.name:"x"'],
      },
    ])('$name', ({ input, tokens }) => {
      let from = 0;
      const ranges = tokens.map(token => {
        const to = from + token.length;
        const term = getTermAtCursor(input, to);
        const actual = { from: term.from, to: term.to, text: term.text };
        const expected = { from, to, text: token };
        from = to + 1;
        return { actual, expected };
      });
      expect(ranges.map(r => r.actual)).toEqual(ranges.map(r => r.expected));
    });

    it.each([
      ['|foo bar baz', '[foo] bar baz'],
      ['foo b|ar baz', 'foo [bar] baz'],
      ['Service:"hello w|orld" other', '[Service:"hello world"] other'],
      // The quote is unclosed because `SeverityText:` follows a space.
      [
        'ServiceName:"cl| SeverityText:"info"',
        '[ServiceName:"cl] SeverityText:"info"',
      ],
    ])('cursor inside a term: %j → %j', (input, expected) => {
      expect(termRange(input)).toBe(expected);
    });
  });
});
