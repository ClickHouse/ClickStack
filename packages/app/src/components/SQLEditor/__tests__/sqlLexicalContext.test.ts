import {
  complete,
  completionResult,
  RAW,
  type,
  WHERE,
} from '@/components/SQLEditor/__tests__/sqlCompletionHarness';

// `Sev` is ambiguous between the two severity columns; some cases check the
// context, not that tie, so they run without one of them.
const ONE_SEVERITY = WHERE.filter(c => c.label !== 'SeverityNumber');

describe('SQL: what the cursor sits in', () => {
  describe('nothing is suggested in strings, comments or aliases', () => {
    it.each([
      "ServiceName = 'fro|",
      "ServiceName = 'Servi|",
      "ServiceName = 'Servi|'",
      "ServiceName = 'Serv|'",
      "Body = 'Ser|",
      "Body = 'it''s Ser|",
      "Body = 'it''|",
      "Body = 'it\\'s Ser|",
      "Body = 'it''s Servi|",
      "Body = 'it\\'s Servi|",
      "concat('C:\\\\', 'Ser|",
      "Body = 'a\\\\' AND x = 'Ser|",
      "Body LIKE '%err|",
      "Body LIKE '%Ser|%'",
      "Body LIKE '%Dura|%'",
      "Body ILIKE '%Servi|",
      "ServiceName IN ('a', 'Ser|",
      "Body IN ('a', 'b', 'Ser|",
      "ServiceName IN ('frontend', 'Servi|",
      "ServiceName IN ('frontend', 'Servi|')",
      "lower(Body) = 'Ser|'",
      "match(Body, 'Servi|')",
      "has(ResourceAttributes, 'Servi|')",
      "CASE WHEN Body = 'Ser|",
      "SpanName = 'GET /api/users/{Servi|}'",
      "SpanAttributes['http.route'] = '/api/v1/search?q=Servi|'",
      "ResourceAttributes['service.name'] = 'Servi|",
      "ResourceAttributes['service.name'] IN ('a', 'Servi|",
      "LogAttributes['x-forwarded-for'] = 'x-f|",
      'Body = \'{"level":"Servi|',
      "Timestamp > '2026-12-17T10:Servi|",
      "Body = '/* Ser|",
      "Body = '-- Ser|",
      '-- Ser|',
      '-- comment Ser|',
      "Body = 'x' -- Ser|",
      'ServiceName = 1 -- Servi|',
      'SELECT * FROM logs -- Serv|',
      '# Ser|',
      '/* Ser|',
      '/* Serv|',
      '/* a */ /* Ser|',
      "Body = 'x'\n-- note\n/* Ser|",
      'ServiceName = 1 /* Servi|',
      'count() AS Ser|',
      'count() AS Servi|',
      'SELECT Body AS b, count() AS Ser|',
      'ServiceName AS Servi|',
      'ServiceName as Servi|',
      // An AS inside a string doesn't hide the real AS after it.
      "Body = '--' AS Ser|",
    ])('%j', async input => {
      expect((await complete(input)).labels).toEqual([]);
    });

    it.each([
      'SELECT count() AS tot|',
      'SELECT count() AS\n  tot|',
      'SELECT * FROM otel_logs AS lo|',
      "SELECT 'Servi|",
      'SELECT 1 -- Servi|',
    ])('raw SQL: %j', async input => {
      expect((await complete(input, RAW)).labels).toEqual([]);
    });

    it.each([
      'SELECT count(*) AS ali|',
      'SELECT count(*) as ali|',
      'SELECT count(*) AS   ali|',
    ])('the source offers nothing after AS: %j', input => {
      expect(completionResult(input)).toBeNull();
    });

    it('does not suppress when AS is part of a larger word', () => {
      expect(completionResult('SELECT CAST|')).not.toBeNull();
    });
  });

  describe('code after strings and comments', () => {
    it.each([
      ["Body = '' AND Ser|", 'ServiceName'],
      ["Body = 'a\\\\' AND Ser|", 'ServiceName'],
      ["Body = 'it''s' AND Ser|", 'ServiceName'],
      ["Body = 'x' /* c */ AND Ser|", 'ServiceName'],
      ['-- c\nSer|', 'ServiceName'],
      ["-- it's\nSer|", 'ServiceName'],
      ["Body /* it's */ AND Ser|", 'ServiceName'],
      ['Body = "a\'b" AND Ser|', 'ServiceName'],
      ["`we'ird` = 1 AND Ser|", 'ServiceName'],
      ['`we``ird` = 1 AND Ser|', 'ServiceName'],
      ["Body IN ('a', 'b') AND Ser|", 'ServiceName'],
      ["Body = '\\'' AND Ser|", 'ServiceName'],
      ['Body::String AND Ser|', 'ServiceName'],
      ['Timestamp >= {start:DateTime64} AND Ser|', 'ServiceName'],
      ['x = 1\n  AND\tSer|', 'ServiceName'],
      ["Body = 'x' -- same as\nSer|", 'ServiceName'],
      ["ServiceName = 'frontend' AND SeverityT|", 'SeverityText'],
      ["ServiceName IN ('frontend', 'checkout') AND Dura|", 'Duration'],
      ["Body ILIKE '%timeout%' AND TraceI|", 'TraceId'],
      ["Body LIKE '%--%' AND Servi|", 'ServiceName'],
      ["Body LIKE '%#1%' AND Servi|", 'ServiceName'],
      ["Body LIKE '%/*%' AND Servi|", 'ServiceName'],
      ["Body = 'it''s down' AND Servi|", 'ServiceName'],
      ["Body = 'it\\'s down' AND Servi|", 'ServiceName'],
      ["SpanName = 'GET /api/users/{id}' AND Dura|", 'Duration'],
      [
        "SpanAttributes['http.route'] = '/api/v1/search?q=' AND Dura|",
        'Duration',
      ],
      ["SpanAttributes['net.peer.ip'] = '10.0.0.12' OR Servi|", 'ServiceName'],
      ["Timestamp > '2026-12-17T10:15:00Z' AND Servi|", 'ServiceName'],
      ['Body = \'{"level":"error"}\' AND Servi|', 'ServiceName'],
      ["Body LIKE '%🚀%' AND Servi|", 'ServiceName'],
      ['Duration > -1 AND Servi|', 'ServiceName'],
      ['Duration > 1.5e9 AND Servi|', 'ServiceName'],
      ["has(['a', 'b'], Servi|)", 'ServiceName'],
      ['CAST(Duration AS Float64) > 5 AND Servi|', 'ServiceName'],
      ['toFloat64(Duration)/1e6 > 5 AND Servi|', 'ServiceName'],
      ['"my column" = 1 AND Servi|', 'ServiceName'],
      ['`my column` = 1 AND Servi|', 'ServiceName'],
    ])('%j → first %j', async (input, expected) => {
      expect((await complete(input)).labels[0]).toBe(expected);
    });

    it('code after a CASE string', async () => {
      expect(
        (await complete("CASE WHEN Body = 'x' THEN Sev|", ONE_SEVERITY))
          .labels[0],
      ).toBe('SeverityText');
    });

    it.each([
      [
        "-- don't count health checks\nSELECT Servi|",
        "-- don't count health checks\nSELECT ServiceName|",
      ],
      ["/* it's fine */ SELECT Servi|", "/* it's fine */ SELECT ServiceName|"],
      ['-- same as\nServi|', '-- same as\nServiceName|'],
    ])('raw SQL: %j becomes %j', async (input, expected) => {
      expect((await complete(input, RAW)).accept()).toBe(expected);
    });

    it.each([
      "ServiceName = 'it'|",
      "ServiceName = 'x'|",
      "ServiceName = ''|",
      "ServiceName = 'frontend'|",
    ])(
      'Ctrl+Space right after a closed string lists completions: %j',
      async input => {
        expect((await complete(input)).labels.length).toBeGreaterThan(0);
      },
    );

    it.each([true, false])(
      'nothing opens while typing a closed string value (autoclose: %s)',
      async autoclose => {
        const { labels } = await type('ServiceName = |', "'it'", { autoclose });
        expect(labels).toEqual([]);
      },
    );
  });

  describe('typing a string or number never opens the list', () => {
    it.each([
      ['ServiceName = |', "'frontend"],
      ['ServiceName IN (|', "'frontend', 'checkout-service"],
      ['Body ILIKE |', "'%connection refused%"],
      ['SpanName = |', "'GET /api/users/{id}"],
      ["SpanAttributes['http.route'] = |", "'/api/v1/search?q=Time"],
      ['TraceId = |', "'4bf92f3577b34da6a3ce929d0e0e4736"],
      ['Timestamp > |', "'2026-12-17T10:15:00Z"],
      ['StatusCode = |', '500'],
      ['SeverityNumber >= |', '17'],
      ['SeverityNumber >= |', '16'],
      ['Duration > |', '-1'],
      ['Duration > |', '1.5'],
      ['Duration > |', '1000'],
      ['Duration BETWEEN 5 AND |', '10'],
    ])('%s + %j', async (input, keys) => {
      const { steps } = await type(input, keys);
      expect(steps.filter(s => s.labels.length > 0).map(s => s.text)).toEqual(
        [],
      );
    });
  });

  describe('quoted identifiers', () => {
    it.each([
      ['`Ser|', '`ServiceName|'],
      ['`Ser|`', '`ServiceName|`'],
      ['`Serv|`', '`ServiceName|`'],
      ['SELECT `Serv|Name` FROM logs', 'SELECT `ServiceName|` FROM logs'],
    ])('%j becomes %j', async (input, expected) => {
      expect((await complete(input)).accept()).toBe(expected);
    });

    it.each([
      ['"Sev|"', '"SeverityText|"'],
      ['"Sev|" = 1', '"SeverityText|" = 1'],
    ])('%j becomes %j', async (input, expected) => {
      expect((await complete(input, ONE_SEVERITY)).accept()).toBe(expected);
    });

    it('offers only plain columns inside a quoted identifier', async () => {
      const { labels } = await complete('`Ser|');
      expect(labels.length).toBeGreaterThan(0);
      expect(labels.every(l => !/[[('$]/.test(l))).toBe(true);
    });
  });

  describe('variables inside strings', () => {
    it.each(["Body LIKE '%$sv|", "match(Body, '${svc:re|')"])(
      'offers only variables for %j',
      async input => {
        const { labels } = await complete(input);
        expect(labels.length).toBeGreaterThan(0);
        expect(labels.every(l => l.startsWith('$'))).toBe(true);
      },
    );

    it('ranks the variable typed first', async () => {
      expect((await complete("Body LIKE '%$sv|")).labels[0]).toBe('$svc');
    });
  });

  describe('casts and quoted identifiers', () => {
    it.each([
      ['Serv|::String', 'ServiceName|::String'],
      ['x = Serv|::String', 'x = ServiceName|::String'],
      ['`Serv| FROM logs', '`ServiceName| FROM logs'],
      ['"Serv| = 1', '"ServiceName| = 1'],
    ])('%j accepts as %j, keeping what follows', async (input, expected) => {
      expect((await complete(input)).accept('ServiceName')).toBe(expected);
    });

    // Type names aren't offered, so anything matched would only be accepted
    // by mistake on Enter.
    it.each(['Body::Str|', "LogAttributes['user.id']::String|", 'x::|'])(
      'offers nothing after a cast: %j',
      input => {
        expect(completionResult(input, { explicit: true })).toBeNull();
      },
    );
  });

  describe('known failures', () => {
    // lang-sql ends a backtick identifier at an escaped backtick.
    it.failing(
      'replaces a quoted name holding an escaped backtick',
      async () => {
        expect(
          (await complete('`Serv|ice\\`Name` = 1')).accept('ServiceName'),
        ).toBe('`ServiceName|` = 1');
      },
    );
  });
});
