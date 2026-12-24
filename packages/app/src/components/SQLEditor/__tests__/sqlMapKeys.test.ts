import {
  COLUMNS,
  complete,
  completionResult,
  RAW,
  sqlIdentifiers,
  WHERE,
} from '@/components/SQLEditor/__tests__/sqlCompletionHarness';

const keysOf = (column: string) =>
  COLUMNS.filter(c => c.startsWith(`${column}['`)).sort();

/** The shared completions minus labels that would compete with the case. */
const without = (...labels: string[]) =>
  WHERE.filter(c => !labels.includes(c.label));

describe('SQL: Map keys and JSON paths', () => {
  describe('subscripts', () => {
    it.each([
      ["ResourceAttributes['ser|", "ResourceAttributes['service.name']|"],
      ["ResourceAttributes['ser|']", "ResourceAttributes['service.name']|"],
      [
        "ResourceAttributes['service.name|']",
        "ResourceAttributes['service.name']|",
      ],
      [
        "ResourceAttributes['service.na|'] = 'x'",
        "ResourceAttributes['service.name']| = 'x'",
      ],
      // A subscript missing its closing quote.
      [
        "ResourceAttributes['service.na|]",
        "ResourceAttributes['service.name']|",
      ],
      // An unfinished key must not swallow the rest of the query.
      [
        "ResourceAttributes['service.na|, x] -- ']",
        "ResourceAttributes['service.name']|, x] -- ']",
      ],
      ["ResourceAttributes['region|", "ResourceAttributes['cloud.region']|"],
      [
        "ResourceAttributes['app.kubernetes.io/na|",
        "ResourceAttributes['app.kubernetes.io/name']|",
      ],
      [
        "ResourceAttributes['kubernetes.io|']",
        "ResourceAttributes['app.kubernetes.io/name']|",
      ],
      ["resourceattributes['region|", "ResourceAttributes['cloud.region']|"],
      ["LogAttributes['x-forwarded|", "LogAttributes['x-forwarded-for']|"],
      ["LogAttributes['x-forwarded-f|", "LogAttributes['x-forwarded-for']|"],
      [
        "LogAttributes['x-forwarded-f|'] = 'a'",
        "LogAttributes['x-forwarded-for']| = 'a'",
      ],
      [
        "LogAttributes['x-req|'] = 'abc'",
        "LogAttributes['x-request-id']| = 'abc'",
      ],
      ["LogAttributes['user |", "LogAttributes['user agent']|"],
      ["LogAttributes['user ag|", "LogAttributes['user agent']|"],
      [
        "ServiceName = 'a' AND LogAttributes['x-for|",
        "ServiceName = 'a' AND LogAttributes['x-forwarded-for']|",
      ],
      ["SpanAttributes['status|", "SpanAttributes['http.status_code']|"],
      [
        "SpanAttributes['http.ro|'] LIKE '/api/%'",
        "SpanAttributes['http.route']| LIKE '/api/%'",
      ],
      [
        "ServiceName = 'a' AND SpanAttributes['peer|",
        "ServiceName = 'a' AND SpanAttributes['net.peer.ip']|",
      ],
      [
        "ResourceAttributes['service.name'] = 'a' AND SpanAttributes['meth|",
        "ResourceAttributes['service.name'] = 'a' AND SpanAttributes['http.method']|",
      ],
      [
        "ResourceAttributes['service.name'] = SpanAttributes['meth|",
        "ResourceAttributes['service.name'] = SpanAttributes['http.method']|",
      ],
    ])('%j becomes %j', async (input, expected) => {
      expect((await complete(input)).accept()).toBe(expected);
    });

    it.each([
      [
        "ResourceAttributes['namespace|",
        "ResourceAttributes['k8s.namespace.name']|",
      ],
      [
        "lower(ResourceAttributes['namespace|'])",
        "lower(ResourceAttributes['k8s.namespace.name']|)",
      ],
    ])('%j becomes %j', async (input, expected) => {
      const completions = without("ResourceAttributes['service.namespace']");
      expect((await complete(input, completions)).accept()).toBe(expected);
    });

    it('raw SQL: completes a subscript before an alias', async () => {
      expect(
        (
          await complete(
            "SELECT ResourceAttributes['region|'] AS region FROM otel_logs",
            RAW,
          )
        ).accept(),
      ).toBe(
        "SELECT ResourceAttributes['cloud.region']| AS region FROM otel_logs",
      );
    });

    it.each([
      [
        "LogAttributes['C:\\\\d|",
        "LogAttributes['C:\\\\dir']",
        "LogAttributes['C:\\\\dir']|",
      ],
      ["LogAttributes['a]|", "LogAttributes['a]b']", "LogAttributes['a]b']|"],
      [
        "LogAttributes['a]|'] = 1",
        "LogAttributes['a]b']",
        "LogAttributes['a]b']| = 1",
      ],
      [
        "LogAttributes['a[0|",
        "LogAttributes['a[0]']",
        "LogAttributes['a[0]']|",
      ],
      [
        "ServiceName = 'a'\nAND LogAttributes['user ag|",
        "LogAttributes['user agent']",
        "ServiceName = 'a'\nAND LogAttributes['user agent']|",
      ],
      [
        "lower(LogAttributes['x-f|'])",
        "LogAttributes['x-forwarded-for']",
        "lower(LogAttributes['x-forwarded-for']|)",
      ],
      [
        "LogAttributes['x-f|'] IN ('a', 'b')",
        "LogAttributes['x-forwarded-for']",
        "LogAttributes['x-forwarded-for']| IN ('a', 'b')",
      ],
      [
        "LogAttributes['k'] = LogAttributes['x-f|",
        "LogAttributes['x-forwarded-for']",
        "LogAttributes['k'] = LogAttributes['x-forwarded-for']|",
      ],
      [
        "LogAttributes['🔥|",
        "LogAttributes['🔥 hot']",
        "LogAttributes['🔥 hot']|",
      ],
      [
        "LogAttributes['it''|",
        "LogAttributes['it\\'s']",
        "LogAttributes['it\\'s']|",
      ],
    ])('%j accepting %j becomes %j', async (input, label, expected) => {
      expect((await complete(input)).accept(label)).toBe(expected);
    });

    it('lists the column’s keys first after the opening bracket', async () => {
      const { labels } = await complete('LogAttributes[|');
      expect(
        labels.slice(0, 4).every(l => l.startsWith('LogAttributes[')),
      ).toBe(true);
    });

    it('replaces the whole subscript when the cursor is before its closing quote', () => {
      const res = completionResult("ResourceAttributes['host.|']");
      expect(res && { from: res.from, to: res.to }).toEqual({
        from: 0,
        to: 27,
      });
    });

    it('treats a closed subscript as the identifier, as a column name is', async () => {
      expect(
        (await complete("ResourceAttributes['service.name']|")).labels[0],
      ).toBe("ResourceAttributes['service.name']");
    });
  });

  describe('dotted access to a Map column', () => {
    it.each([
      ['ResourceAttributes.service|', "ResourceAttributes['service.name']|"],
      ['ResourceAttributes.pod|', "ResourceAttributes['k8s.pod.name']|"],
      ['ResourceAttributes.reg|', "ResourceAttributes['cloud.region']|"],
      ['ResourceAttributes.service.na|', "ResourceAttributes['service.name']|"],
      ['resourceattributes.cloud|', "ResourceAttributes['cloud.region']|"],
      ['SpanAttributes.http.status|', "SpanAttributes['http.status_code']|"],
      ['SpanAttributes.status_code|', "SpanAttributes['http.status_code']|"],
      [
        'lower(SpanAttributes.http.meth|) = 1',
        "lower(SpanAttributes['http.method']|) = 1",
      ],
      ['LogAttributes.err|', "LogAttributes['error']|"],
      ['LogAttributes.x-forw|', "LogAttributes['x-forwarded-for']|"],
      ['LogAttributes.x-request|', "LogAttributes['x-request-id']|"],
      [
        'ResourceAttributes.app.kubernetes.io/na|',
        "ResourceAttributes['app.kubernetes.io/name']|",
      ],
    ])('%j becomes %j', async (input, expected) => {
      expect((await complete(input)).accept()).toBe(expected);
    });

    it.each([
      ['LogAttributes.http.status|', "LogAttributes['http.status_code']|"],
      // Accepting must not delete what follows the key.
      [
        'LogAttributes.http.sta|/1024',
        "LogAttributes['http.status_code']|/1024",
      ],
      [
        'LogAttributes.http.sta|::String;',
        "LogAttributes['http.status_code']|::String;",
      ],
      ['LogAttributes.http.sta|-1', "LogAttributes['http.status_code']|-1"],
    ])('%j becomes %j', async (input, expected) => {
      const completions = without("LogAttributes['http.status']");
      expect((await complete(input, completions)).accept()).toBe(expected);
    });

    it.each([
      [
        'LogAttributes.it|',
        "LogAttributes['it\\'s']",
        "LogAttributes['it\\'s']|",
      ],
      [
        'LogAttributes.c:|',
        "LogAttributes['C:\\\\dir']",
        "LogAttributes['C:\\\\dir']|",
      ],
      [
        'LogAttributes.FORW|',
        "LogAttributes['x-forwarded-for']",
        "LogAttributes['x-forwarded-for']|",
      ],
      [
        'Body = 1 AND LogAttributes.user| AND x',
        "LogAttributes['user agent']",
        "Body = 1 AND LogAttributes['user agent']| AND x",
      ],
    ])('%j accepting %j becomes %j', async (input, label, expected) => {
      expect((await complete(input)).accept(label)).toBe(expected);
    });

    it.each(['ResourceAttributes', 'SpanAttributes', 'LogAttributes'])(
      'lists every key of %s, and only those, after its dot',
      async column => {
        const { labels } = await complete(`${column}.|`);
        expect([...labels].sort()).toEqual(keysOf(column));
      },
    );

    it('suggests nothing for an unknown Map key', async () => {
      expect((await complete('LogAttributes.zzz|')).labels).toEqual([]);
    });

    it('dotted access with a lower-cased Map name', async () => {
      expect((await complete('logattributes.forw|')).labels[0]).toBe(
        "LogAttributes['x-forwarded-for']",
      );
    });
  });

  describe('JSON paths', () => {
    it.each([
      ['JsonAttrs.http.me|', 'JsonAttrs.`http`.`method`'],
      ['Payload.user|', 'Payload.`user`.`id`'],
      ['Payload.http|', 'Payload.`http`.`status-code`'],
    ])('%j → first %j', async (input, expected) => {
      expect((await complete(input)).labels[0]).toBe(expected);
    });

    it.each([
      ['Payload.user.i|', 'Payload.`user`.`id`|'],
      ['Payload.status|', 'Payload.`http`.`status-code`|'],
    ])('%j becomes %j', async (input, expected) => {
      expect((await complete(input)).accept()).toBe(expected);
    });
  });

  describe('fieldsToSqlIdentifiers', () => {
    it.each([
      [['ServiceName'], 'ServiceName'],
      [['LogAttributes', 'http.method'], "LogAttributes['http.method']"],
      [['LogAttributes', "it's"], "LogAttributes['it\\'s']"],
      [['LogAttributes', "a']b"], "LogAttributes['a\\']b']"],
      [['LogAttributes', 'C:\\dir'], "LogAttributes['C:\\\\dir']"],
      [['LogAttributes', '🔥'], "LogAttributes['🔥']"],
      [['LogAttributes', ''], "LogAttributes['']"],
      [['JsonAttrs', 'http.method'], 'JsonAttrs.`http`.`method`'],
      [['JsonAttrs', 'x-forwarded.for'], 'JsonAttrs.`x-forwarded`.`for`'],
      [['JsonAttrs', '1abc'], 'JsonAttrs.`1abc`'],
      [['JsonAttrs', '@request_id'], 'JsonAttrs.`@request_id`'],
      [['JsonAttrs', 'a b.c'], 'JsonAttrs.`a b`.`c`'],
    ])('%j → %s', (path, expected) => {
      expect(sqlIdentifiers([path])).toEqual([expected]);
    });
  });

  it('escapes a backtick inside a JSON key as the rest of the app does', () => {
    expect(sqlIdentifiers([['JsonAttrs', 'a`b']])).toEqual([
      'JsonAttrs.`a\\`b`',
    ]);
  });

  describe('known failures', () => {
    // A key without its quote is not valid SQL, and reading `Col[word` as a
    // key would break a column used as an array index (`arr[Ser|`).
    it.failing('a Map key typed without its quote', async () => {
      expect((await complete('ResourceAttributes[reg|')).accept()).toBe(
        "ResourceAttributes['cloud.region']|",
      );
    });

    // Keys are labelled as `mergePath` writes them, with a backslash escape
    // (`it\'s`), which the `''` spelling doesn't fuzzy-match past the quotes.
    it.failing('a key with a doubled quote typed past the quote', async () => {
      expect(
        (await complete("LogAttributes['it''s|'] = 1")).accept(
          "LogAttributes['it\\'s']",
        ),
      ).toBe("LogAttributes['it\\'s']| = 1");
    });
  });

  describe('array indexes', () => {
    it('completes a column used as an array index', async () => {
      expect((await complete('arr[Ser|')).labels[0]).toBe('ServiceName');
    });

    it('leaves an index on a column that is not a Map alone', () => {
      // Completes from the cursor, not from `arr` as a Map subscript would.
      expect(completionResult('arr[|1]', { explicit: true })?.from).toBe(
        'arr['.length,
      );
    });
  });

  it('replaces a whole closed key, whatever it holds', () => {
    const input = "LogAttributes['a,|b'] = 1";
    expect(completionResult(input)?.to).toBe(
      input.indexOf("']") + "']".length - 1,
    );
  });

  describe('known failures', () => {
    // `t.Ser` is not a Map, so it falls through to fuzzy matching on the
    // whole dotted prefix.
    it.failing('a column after a table alias', async () => {
      expect((await complete('t.Ser|')).labels[0]).toBe('ServiceName');
    });

    it.failing.each([
      [
        'SELECT l.Servi| FROM otel_logs AS l',
        'SELECT l.ServiceName| FROM otel_logs AS l',
      ],
      [
        'SELECT otel_logs.Servi| FROM otel_logs',
        'SELECT otel_logs.ServiceName| FROM otel_logs',
      ],
    ])('raw SQL: %j becomes %j', async (input, expected) => {
      expect((await complete(input, RAW)).accept()).toBe(expected);
    });

    // A subscript with a space before the quote is not recognised.
    it.failing(
      'Map subscript with whitespace inside the brackets',
      async () => {
        expect((await complete("LogAttributes[ 'x-f|")).labels).toContain(
          "LogAttributes['x-forwarded-for']",
        );
      },
    );

    // A JSON key that is literally backticked loses its backticks.
    it.failing('JSON key that is literally backticked', () => {
      expect(sqlIdentifiers([['JsonAttrs', '`k`']])).toEqual([
        'JsonAttrs.```k```',
      ]);
    });
  });
});
