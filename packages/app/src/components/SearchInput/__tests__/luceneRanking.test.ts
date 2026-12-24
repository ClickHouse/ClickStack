import {
  LONG_VALUE,
  OPTION_VALUES,
  optionsFrom,
  pair,
  run,
} from '@/components/SearchInput/__tests__/luceneHarness';

const suggest = (input: string) => run(input).suggestions;

/** The shared fixture minus options that would compete with the case. */
const without = (...values: string[]) =>
  optionsFrom(OPTION_VALUES.filter(v => !values.includes(v)));

describe('Lucene suggestion ranking', () => {
  describe('field names', () => {
    it.each([
      ['Ser|', 'ServiceName'],
      ['ser|', 'ServiceName'],
      ['serv|', 'ServiceName'],
      ['SERVICEN|', 'ServiceName'],
      ['sev|', 'SeverityText'],
      ['SEV|', 'SeverityText'],
      ['status|', 'StatusCode'],
      ['trace|', 'TraceId'],
      ['forwarded|', 'LogAttributes.x-forwarded-for'],
      ['pod.name|', 'ResourceAttributes.k8s.pod.name'],
      ['namespace|', 'ResourceAttributes.k8s.namespace.name'],
      ['region|', 'ResourceAttributes.cloud.region'],
      ['http.route|', 'SpanAttributes.http.route'],
      ['x-req|', 'LogAttributes.x-request-id'],
      ['request-id|', 'LogAttributes.x-request-id'],
      ['peer.ip|', 'SpanAttributes.net.peer.ip'],
      [
        'kubernetes.io/na|',
        'ResourceAttributes.k8s.pod.labels.app.kubernetes.io/name',
      ],
      ['LogAttributes.weird\\:k|', 'LogAttributes.weird\\:key'],
      ['ResourceAttributes.service.na|', 'ResourceAttributes.service.name'],
      ['ServiceName:frontend AND Sev|', 'SeverityText'],
      ['ServiceName:frontend\nSev|', 'SeverityText'],
      ['-Sev|', 'SeverityText'],
      ['NOT (Sev|', 'SeverityText'],
    ])('%j suggests %j first', (input, expected) => {
      expect(suggest(input)[0]).toBe(expected);
    });

    // Exact and prefix matches outrank matches inside longer paths.
    it.each([
      ['level|', ['level', 'ResourceAttributes.level']],
      ['Lev|', ['level', 'ResourceAttributes.level']],
      ['serv|', ['ServiceName', 'ResourceAttributes.service.name']],
    ])('%j suggests %j first', (input, expected) => {
      expect(suggest(input).slice(0, expected.length)).toEqual(expected);
    });

    it('finds an attribute by a word inside its path', () => {
      expect(run('status|', without('StatusCode')).suggestions[0]).toBe(
        'LogAttributes.http.status_code',
      );
    });

    it('finds a field with an escaped space by its last segment', () => {
      const options = without('LogAttributes.user\\ agent');
      expect(run('user\\ ag|', options).suggestions[0]).toBe(
        'SpanAttributes.user\\ agent',
      );
    });

    it('ranks the exact field above its own values', () => {
      const [first, second] = suggest('ServiceName|');
      expect(first).toBe('ServiceName');
      expect(second).toMatch(/^ServiceName:"/);
    });

    it('lists a field’s values most frequent first once its name is complete', () => {
      expect(suggest('ServiceName|').slice(0, 2)).toEqual([
        'ServiceName',
        'ServiceName:"frontend"',
      ]);
    });

    it('ranks the column above attributes that merely contain the word', () => {
      const ranked = suggest('service|');
      expect(ranked[0]).toBe('ServiceName');
      expect(ranked).toContain('ResourceAttributes.service.name');
    });

    it('ranks every field above every pair for a bare word', () => {
      const serv = suggest('serv|');
      const firstPair = serv.findIndex(v => v.includes(':"'));
      expect(firstPair).toBeGreaterThan(0);
      expect(serv.slice(firstPair).every(v => v.includes(':"'))).toBe(true);
    });

    // Fuse matched substrings, so these worked before and must still work.
    it.each([
      ['viceNa|', 'ServiceName'],
      ['front|', 'ServiceName:"frontend"'],
    ])('substring %j still finds %j', (input, expected) => {
      expect(suggest(input)).toContain(expected);
    });

    it.each(['Serv|:"x"', '|ServiceName:"x"', 'Sev|erityText:err'])(
      '%j suggests only field names',
      input => {
        const out = suggest(input);
        expect(out.length).toBeGreaterThan(0);
        expect(out.every(v => !v.includes(':"'))).toBe(true);
      },
    );

    // Fuse used to split patterns over 32 chars into chunks and accept a
    // match on any one chunk.
    it('rejects a long field that matches nothing', () => {
      expect(suggest('ResourceAttributes.service.namezzz|')).toEqual([]);
    });
  });

  describe('values: quoting and case do not change what matches', () => {
    it.each([
      ['ServiceName:|', 'ServiceName:"frontend"'],
      ['ServiceName:fro|', 'ServiceName:"frontend"'],
      ['ServiceName:"|', 'ServiceName:"frontend"'],
      ['ServiceName:"fro|', 'ServiceName:"frontend"'],
      ['ServiceName:"fro|"', 'ServiceName:"frontend"'],
      ['ServiceName:"fro"|', 'ServiceName:"frontend"'],
      ['ServiceName:"FRO|', 'ServiceName:"frontend"'],
      ['ServiceName:*fro|', 'ServiceName:"frontend"'],
      ['servicename:fro|', 'ServiceName:"frontend"'],
      ['serviceName:CHECK|', 'ServiceName:"checkout"'],
      ['-ServiceName:fro|', 'ServiceName:"frontend"'],
      ['(ServiceName:"fro|")', 'ServiceName:"frontend"'],
      ['ServiceName:fro*|', 'ServiceName:"frontend"'],
      ['ServiceName:"fro*"|', 'ServiceName:"frontend"'],
      ['ServiceName:front|', 'ServiceName:"front"'],
      ['ServiceName:"front"|', 'ServiceName:"front"'],
    ])('%j suggests %j first', (input, expected) => {
      expect(suggest(input)[0]).toBe(expected);
    });

    it('matches a value typed in another case', () => {
      const options = without('ServiceName:"front"');
      expect(run('ServiceName:FRONT|', options).suggestions[0]).toBe(
        'ServiceName:"frontend"',
      );
    });

    it.each([
      'ServiceName:fro|',
      'ServiceName:"fro|',
      'ServiceName:"fro|"',
      'ServiceName:"FRO|',
      'ServiceName:*fro|',
    ])('%j matches the same values', input => {
      const options = without(
        'ServiceName:"front-proxy"',
        'ServiceName:"front"',
      );
      expect(run(input, options).suggestions.slice(0, 3)).toEqual([
        'ServiceName:"frontend"',
        'ServiceName:"frontend-proxy"',
      ]);
    });

    it('keeps frequency order among equal prefix matches', () => {
      const options = without('ServiceName:"frontend-proxy"');
      expect(run('ServiceName:fro|', options).suggestions).toEqual([
        'ServiceName:"frontend"',
        'ServiceName:"front-proxy"',
        'ServiceName:"front"',
      ]);
    });

    it.each(['ServiceName:|', 'ServiceName:"|', 'servicename:|'])(
      '%j lists every value of the field, most frequent first',
      input => {
        expect(suggest(input)).toEqual(
          OPTION_VALUES.filter(v => v.startsWith('ServiceName:')),
        );
      },
    );

    it('never offers another field’s values', () => {
      expect(
        suggest('SeverityText:|').every(s => s.startsWith('SeverityText:')),
      ).toBe(true);
      expect(suggest('SeverityText:fro|')).toEqual([]);
    });

    it('ranks the exact field above one that only ends in it', () => {
      const options = optionsFrom([
        'ResourceAttributes.level:"error"',
        'level:"error"',
      ]);
      expect(run('level:err|', options).suggestions).toEqual([
        'level:"error"',
        'ResourceAttributes.level:"error"',
      ]);
    });

    it('prefers the casing typed among values that differ only by case', () => {
      const options = optionsFrom([
        'SeverityText:"WARNING"',
        'SeverityText:"Warning"',
        'SeverityText:"warn"',
      ]);
      const rank = (input: string) => run(input, options).suggestions;
      expect(rank('SeverityText:"Warning"|')[0]).toBe('SeverityText:"Warning"');
      expect(rank('SeverityText:WARNI|')).toEqual([
        'SeverityText:"WARNING"',
        'SeverityText:"Warning"',
      ]);
      // An exact match, ignoring case, still beats a longer value.
      expect(rank('SeverityText:WARN|')[0]).toBe('SeverityText:"warn"');
      expect(rank('SeverityText:warn|')[0]).toBe('SeverityText:"warn"');
    });

    it('prefers the casing typed inside a value too', () => {
      const options = optionsFrom([
        'ServiceName:"my-ERROR"',
        'ServiceName:"my-Error"',
      ]);
      expect(run('ServiceName:Error|', options).suggestions[0]).toBe(
        'ServiceName:"my-Error"',
      );
    });
  });

  describe('values: wildcards, words and substrings', () => {
    it.each([
      ['ServiceName:front*|', 'ServiceName:"frontend"'],
      ['ServiceName:*mesh|', 'ServiceName:"service-mesh"'],
      ['ServiceName:check*serv|', 'ServiceName:"checkout-service"'],
    ])('%j suggests %j first', (input, expected) => {
      expect(suggest(input)[0]).toBe(expected);
    });

    it('matches an inner wildcard', () => {
      expect(suggest('ServiceName:fr*end|')).toContain(
        'ServiceName:"frontend"',
      );
    });

    it('orders values by prefix, then word start, then substring', () => {
      const options = without('ServiceName:"payment service"');
      expect(run('ServiceName:service|', options).suggestions).toEqual([
        'ServiceName:"service-mesh"',
        'ServiceName:"checkout-service"',
        'ServiceName:"microservices"',
      ]);
    });

    it('ranks a word inside the value above a plain substring', () => {
      const options = without(
        'ResourceAttributes.service.name:"checkout-service"',
      );
      expect(
        run('ResourceAttributes.service.name:serv|', options).suggestions,
      ).toEqual(['ResourceAttributes.service.name:"payment-service"']);
    });

    it('keeps frequency order among equally good values', () => {
      expect(suggest('SpanAttributes.http.status_code:"|').slice(0, 3)).toEqual(
        [
          'SpanAttributes.http.status_code:"200"',
          'SpanAttributes.http.status_code:"205"',
          'SpanAttributes.http.status_code:"500"',
        ],
      );
    });

    it('prefers a status code that starts with the digit over one containing it', () => {
      expect(suggest('SpanAttributes.http.status_code:5|').slice(0, 3)).toEqual(
        [
          'SpanAttributes.http.status_code:"500"',
          'SpanAttributes.http.status_code:"503"',
          'SpanAttributes.http.status_code:"205"',
        ],
      );
    });
  });

  describe('values: special characters', () => {
    it.each([
      ['ServiceName:"checkout-s|', 'ServiceName:"checkout-service"'],
      ['ServiceName:"api g|', 'ServiceName:"api gateway"'],
      ['ServiceName:gate|', 'ServiceName:"api gateway"'],
      ['ServiceName:caf|', 'ServiceName:"café"'],
      ['ServiceName:CAFÉ|', 'ServiceName:"café"'],
      ['SeverityText:err|', 'SeverityText:"error"'],
      ['SeverityText:"deb|', 'SeverityText:"debug"'],
      ['TraceId:4bf92f|', 'TraceId:"4bf92f3577b34da6a3ce929d0e0e4736"'],
      [
        'TraceId:4bf92f3577b34da6a3ce929d0e0e4736|',
        'TraceId:"4bf92f3577b34da6a3ce929d0e0e4736"',
      ],
      ['SpanName:"GET /api|', 'SpanName:"GET /api/users/{id}"'],
      ['SpanName:"GET /api/users/{|', 'SpanName:"GET /api/users/{id}"'],
      ['SpanName:render(|', 'SpanName:"render(App)"'],
      ['SpanName:"render(App|', 'SpanName:"render(App)"'],
      [
        'SpanAttributes.http.route:/api/us|',
        'SpanAttributes.http.route:"/api/users/{id}"',
      ],
      [
        'SpanAttributes.http.route:"/api/users/{id|',
        'SpanAttributes.http.route:"/api/users/{id}"',
      ],
      [
        'SpanAttributes.http.route:"/api/v1/search?|',
        'SpanAttributes.http.route:"/api/v1/search?q="',
      ],
      [
        'SpanAttributes.http.route:search?q|',
        'SpanAttributes.http.route:"/api/v1/search?q="',
      ],
      [
        'SpanAttributes.http.route:/static/|',
        'SpanAttributes.http.route:"/static/*"',
      ],
      [
        'SpanAttributes.http.status_code:5|',
        'SpanAttributes.http.status_code:"500"',
      ],
      [
        'SpanAttributes.http.status_code:"40|',
        'SpanAttributes.http.status_code:"404"',
      ],
      [
        'SpanAttributes.net.peer.ip:10.0|',
        'SpanAttributes.net.peer.ip:"10.0.0.12"',
      ],
      [
        'SpanAttributes.net.peer.ip:"192.168.|',
        'SpanAttributes.net.peer.ip:"192.168.1.1"',
      ],
      ['SpanAttributes.net.peer.ip:::|', 'SpanAttributes.net.peer.ip:"::1"'],
      ['SpanAttributes.net.peer.ip:"::|', 'SpanAttributes.net.peer.ip:"::1"'],
      [
        'SpanAttributes.http.url:https://api.ex|',
        'SpanAttributes.http.url:"https://api.example.com/v1/users?id=1&x=2"',
      ],
      [
        'SpanAttributes.http.url:"https://api.example.com/v1/users?id=1&|',
        'SpanAttributes.http.url:"https://api.example.com/v1/users?id=1&x=2"',
      ],
      [
        'SpanAttributes.user\\ agent:Moz|',
        'SpanAttributes.user\\ agent:"Mozilla/5.0 (X11; Linux x86_64)"',
      ],
      [
        'SpanAttributes.user\\ agent:"Mozilla/5.0 (X11; Li|',
        'SpanAttributes.user\\ agent:"Mozilla/5.0 (X11; Linux x86_64)"',
      ],
      ['LogAttributes.error:tr|', 'LogAttributes.error:"true"'],
      ['LogAttributes.error:f|', 'LogAttributes.error:"false"'],
      ['LogAttributes.retry_delta:-|', 'LogAttributes.retry_delta:"-5"'],
      ['LogAttributes.retry_delta:"-5|', 'LogAttributes.retry_delta:"-5"'],
      [
        'LogAttributes.started_at:2026-12-17T|',
        'LogAttributes.started_at:"2026-12-17T10:15:00Z"',
      ],
      [
        'LogAttributes.started_at:2026-12-17T10:15|',
        'LogAttributes.started_at:"2026-12-17T10:15:00Z"',
      ],
      [
        'LogAttributes.started_at:"2026-12-17T10:|',
        'LogAttributes.started_at:"2026-12-17T10:15:00Z"',
      ],
      [
        'LogAttributes.message:"deploy 🚀|',
        'LogAttributes.message:"deploy 🚀 done"',
      ],
      ['LogAttributes.message:🚀|', 'LogAttributes.message:"deploy 🚀 done"'],
      [
        'LogAttributes.message:"say \\"h|',
        'LogAttributes.message:"say \\"hi\\" to ops"',
      ],
      [
        'LogAttributes.exception.message:"error code: 5|',
        'LogAttributes.exception.message:"error code: 500 upstream"',
      ],
      [
        'LogAttributes.path:"C:\\\\Us|',
        'LogAttributes.path:"C:\\\\Users\\\\app"',
      ],
      [
        'Body:"{\\"level\\":\\"err|',
        'Body:"{\\"level\\":\\"error\\",\\"msg\\":\\"timeout\\"}"',
      ],
      ['Body:"connection ref|', 'Body:"connection refused"'],
      ['Body:"say \\"h|', 'Body:"say \\"hi\\""'],
      ['Body:say|', 'Body:"say \\"hi\\""'],
      ['Body:http://x|', 'Body:"GET http://x.io/a?b=c"'],
      ['Body:"🔥|', 'Body:"🔥 fire"'],
      ['Body:"(par|', 'Body:"(paren)"'],
      ['Body:(par|', 'Body:"(paren)"'],
      ['Body:""|', 'Body:""'],
      ['Body:needle|', pair('Body', LONG_VALUE)],
      ['Body:"error code:"|', 'Body:"error code:"'],
      [
        'ResourceAttributes.k8s\\:pod:web|',
        'ResourceAttributes.k8s\\:pod:"web-1"',
      ],
      [
        'ResourceAttributes.k8s.pod.name:frontend-7d|',
        'ResourceAttributes.k8s.pod.name:"frontend-7d9f8b6c5-x2x4z"',
      ],
      [
        'ResourceAttributes.k8s.pod.labels.app.kubernetes.io/name:ng|',
        'ResourceAttributes.k8s.pod.labels.app.kubernetes.io/name:"nginx"',
      ],
      ['k:"a\\\\b"|', 'k:"a\\\\b"'],
      // A value ending in a backslash is an exact match.
      ['k:a\\\\|', 'k:"a\\\\"'],
      ['-SeverityText:deb|', 'SeverityText:"debug"'],
      ['NOT SeverityText:"deb|', 'SeverityText:"debug"'],
    ])('%j suggests %j first', (input, expected) => {
      expect(suggest(input)[0]).toBe(expected);
    });

    it.each([
      ['ServiceName:check|', 'ServiceName:"checkout-service"'],
      [
        'ServiceName:frontend OR ServiceName:che|',
        'ServiceName:"checkout-service"',
      ],
    ])('%j suggests %j first', (input, expected) => {
      const options = without('ServiceName:"checkout"');
      expect(run(input, options).suggestions[0]).toBe(expected);
    });

    it('matches a phrase with spaces while it is still being typed', () => {
      expect(suggest('Body:"GET /api|')).toEqual(['Body:"GET /api/cart"']);
      expect(suggest('Body:"connection \\"re|')).toEqual([
        'Body:"connection \\"reset\\" by peer"',
      ]);
    });

    it('rejects a value that matches no option (over 32 chars)', () => {
      expect(suggest('ResourceAttributes.service.name:"zzz|')).toEqual([]);
    });
  });

  describe('fields typed by their trailing segments', () => {
    it.each([
      ['service.name:fro|', 'ResourceAttributes.service.name:"frontend"'],
      [
        'pod.name:"front|',
        'ResourceAttributes.k8s.pod.name:"frontend-7d9f8b6c5-x2x4z"',
      ],
      ['http.status_code:50|', 'SpanAttributes.http.status_code:"500"'],
      ['request-id:abc|', 'LogAttributes.x-request-id:"abc-123"'],
      ['cloud.region:eu|', 'ResourceAttributes.cloud.region:"eu-west-1"'],
      [
        'kubernetes.io/name:ng|',
        'ResourceAttributes.k8s.pod.labels.app.kubernetes.io/name:"nginx"',
      ],
    ])('%j suggests %j first', (input, expected) => {
      expect(suggest(input)[0]).toBe(expected);
    });

    it('prefers the field ending in the typed segments with the fewest before it', () => {
      const options = optionsFrom([
        'LogAttributes.browser.document.url.full:"https://a/x"',
        'LogAttributes.url.full:"https://a/y"',
        '__hdx_materialized_k8s.pod.name:"web-1"',
        'ResourceAttributes.k8s.pod.name:"web-1"',
      ]);
      const rank = (input: string) => run(input, options).suggestions;
      expect(rank('url.full:http|')[0]).toBe(
        'LogAttributes.url.full:"https://a/y"',
      );
      // A `.` boundary beats the `_` of a materialized mirror column.
      expect(rank('k8s.pod.name:web|')[0]).toBe(
        'ResourceAttributes.k8s.pod.name:"web-1"',
      );
    });

    it('matches only the pairs of the field it ends', () => {
      expect(suggest('service.name:fro|')).toEqual([
        'ResourceAttributes.service.name:"frontend"',
      ]);
    });

    // Fuse matched any substring, so `ice.name:fro` found these before.
    it('ranks a field that only ends mid-word in the typed text last', () => {
      expect(suggest('ice.name:fro|')).toEqual([
        'ResourceAttributes.service.name:"frontend"',
      ]);
    });
  });

  describe('a bare value with no field', () => {
    it.each([
      [
        '4bf92f3577b34da6a3ce929d0e0e4736|',
        'TraceId:"4bf92f3577b34da6a3ce929d0e0e4736"',
      ],
      [
        'frontend-7d9f8b6c5|',
        'ResourceAttributes.k8s.pod.name:"frontend-7d9f8b6c5-x2x4z"',
      ],
      ['192.168.1|', 'SpanAttributes.net.peer.ip:"192.168.1.1"'],
      ['us-east|', 'ResourceAttributes.cloud.region:"us-east-1"'],
      ['503|', 'SpanAttributes.http.status_code:"503"'],
      ['/api/v1/sea|', 'SpanAttributes.http.route:"/api/v1/search?q="'],
      ['"connection ref|', 'Body:"connection refused"'],
      // Closing the quote doesn't change what a quoted word finds.
      ['"connection ref"|', 'Body:"connection refused"'],
      ['"connection refused"|', 'Body:"connection refused"'],
      ['🚀|', 'LogAttributes.message:"deploy 🚀 done"'],
      ['2026-12-17T10|', 'LogAttributes.started_at:"2026-12-17T10:15:00Z"'],
      ['checkout-serv|', 'ServiceName:"checkout-service"'],
      ['fire|', 'Body:"🔥 fire"'],
    ])('%j suggests %j first', (input, expected) => {
      expect(suggest(input)[0]).toBe(expected);
    });

    it('matches values of every field', () => {
      const options = without(
        'ServiceName:"checkout-service"',
        'ResourceAttributes.service.name:"checkout-service"',
        'SpanName:"POST /checkout"',
      );
      expect(run('checkout|', options).suggestions.slice(0, 3)).toEqual([
        'ServiceName:"checkout"',
        'ResourceAttributes.service.name:"checkout"',
      ]);
    });

    it('offers only pairs when no field contains the word', () => {
      const out = suggest('front|');
      expect(out.length).toBeGreaterThan(0);
      expect(out.every(v => v.includes(':'))).toBe(true);
    });
  });

  describe('nothing to suggest', () => {
    it.each([
      '|',
      '-|',
      '(|)',
      'a |',
      'ServiceName:"cart" |',
      'ServiceName:"frontend" |',
      'ServiceName:frontend | SeverityText:error',
      'Unknown:fro|',
      'duration:>100|',
      'Duration:>10|',
      'ServiceName:nosuchservice|',
      // A `${var:format}` reference is left alone.
      'ServiceName:${svc:reg|ex}',
    ])('%j', input => {
      expect(suggest(input)).toEqual([]);
    });

    it('shows everything on an empty term when asked', () => {
      expect(
        run('a |', undefined, { showAllOnEmpty: true }).suggestions,
      ).toHaveLength(OPTION_VALUES.length);
    });
  });

  describe('known failures', () => {
    // A field typed without escaping its colon is ambiguous with `field:value`.
    it.failing('unescaped colon in field name', () => {
      expect(suggest('ResourceAttributes.k8s:pod:web|')).toContain(
        'ResourceAttributes.k8s\\:pod:"web-1"',
      );
    });

    // Fuse ran with `threshold: 0`, which allowed no typos either.
    it.failing('tolerates a typo', () => {
      expect(suggest('ServceName|')).toContain('ServiceName');
    });

    it.failing.each(['Duration:[100 TO 2|', 'duration:[1 TO 5|]'])(
      'offers nothing inside a range: %j',
      input => {
        expect(suggest(input)).toEqual([]);
      },
    );
  });
});
