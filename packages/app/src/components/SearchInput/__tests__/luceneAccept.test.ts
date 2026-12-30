import {
  OPTION_VALUES,
  optionsFrom,
  replay,
  type ReplayScenario,
  run,
} from '@/components/SearchInput/__tests__/luceneHarness';

const accept = (input: string, pick?: string) => run(input).accept(pick);

/** The shared fixture minus options that would compete with the case. */
const without = (...values: string[]) =>
  optionsFrom(OPTION_VALUES.filter(v => !values.includes(v)));

describe('Lucene: accepting a suggestion', () => {
  describe('operators and grouping around the term', () => {
    it.each([
      ['Ser|', 'ServiceName|'],
      ['Serv|', 'ServiceName|'],
      ['-Serv|', '-ServiceName|'],
      ['!Serv|', '!ServiceName|'],
      ['+sev|', '+SeverityText|'],
      ['!sev|', '!SeverityText|'],
      ['(Serv|)', '(ServiceName|)'],
      ['((Serv|))', '((ServiceName|))'],
      ['ServiceName:fro|', 'ServiceName:"frontend"|'],
      ['-ServiceName:fro|', '-ServiceName:"frontend"|'],
      ['!ServiceName:fro|', '!ServiceName:"frontend"|'],
      ['+ServiceName:"fro|', '+ServiceName:"frontend"|'],
      ['NOT ServiceName:fro|', 'NOT ServiceName:"frontend"|'],
      ['(ServiceName:fro|', '(ServiceName:"frontend"|'],
      ['(ServiceName:fro|)', '(ServiceName:"frontend"|)'],
      ['((ServiceName:fro|))', '((ServiceName:"frontend"|))'],
      ['(a OR ServiceName:fro|)', '(a OR ServiceName:"frontend"|)'],
      ['(ServiceName:"fro|)', '(ServiceName:"frontend"|)'],
      ['(ServiceName:"fro|")', '(ServiceName:"frontend"|)'],
      // A group closed after an unfinished value.
      ['(ServiceName:"fro)|', '(ServiceName:"frontend"|)'],
      [
        'foo AND (ServiceName:"fro|") OR bar',
        'foo AND (ServiceName:"frontend"|) OR bar',
      ],
      ['(SpanName:"render(|)', '(SpanName:"render(App)"|)'],
    ])('%j becomes %j', (input, expected) => {
      expect(accept(input)).toBe(expected);
    });

    it('completes a value inside a group between other terms', () => {
      expect(
        run(
          '(ServiceName:frontend OR ServiceName:che|) AND SeverityText:error',
          without('ServiceName:"checkout"'),
        ).accept(),
      ).toBe(
        '(ServiceName:frontend OR ServiceName:"checkout-service"|) AND SeverityText:error',
      );
    });
  });

  describe('values', () => {
    it.each([
      ['ServiceName:"fro|', 'ServiceName:"frontend"|'],
      // The closing quote is replaced too, instead of doubled.
      ['ServiceName:"fro|"', 'ServiceName:"frontend"|'],
      ['ServiceName:"api g|', 'ServiceName:"api gateway"|'],
      ['ServiceName:"api g|"', 'ServiceName:"api gateway"|'],
      ['ServiceName:"payment ser|', 'ServiceName:"payment service"|'],
      ['ServiceName:fr|ont', 'ServiceName:"front"|'],
      ['ServiceName:fr|onte', 'ServiceName:"frontend"|'],
      // Matching uses the text before the cursor; the whole term is replaced.
      ['ServiceName:"fro|backend"', 'ServiceName:"frontend"|'],
      ['Body:"GET /api|', 'Body:"GET /api/cart"|'],
      ['Body:"error \\"connect|', 'Body:"error \\"connection refused\\""|'],
      ['Body:"timeout AND ret|', 'Body:"timeout AND retry"|'],
      ['url:"https://api.exa|', 'url:"https://api.example.com"|'],
      [
        'TraceId:4bf92f3577b34da6a3ce929d0e0e4736|',
        'TraceId:"4bf92f3577b34da6a3ce929d0e0e4736"|',
      ],
      ['-service.name:check|', '-ResourceAttributes.service.name:"checkout"|'],
      ['LogAttributes.user\\ ag|', 'LogAttributes.user\\ agent|'],
      ['ResourceAttributes.service.na|', 'ResourceAttributes.service.name|'],
      [
        'ServiceName:"x" OR fronte|',
        'ServiceName:"x" OR ServiceName:"frontend"|',
      ],
    ])('%j becomes %j', (input, expected) => {
      expect(accept(input)).toBe(expected);
    });
  });

  describe('cases that need competing options left out', () => {
    it.each([
      [
        'ServiceName:"fro|nt"',
        'ServiceName:"frontend"|',
        ['ServiceName:"front"'],
      ],
      // A field typed by the end of its name, as Fuse matched it.
      [
        'Name:"fro|',
        'ServiceName:"frontend"|',
        [
          'ResourceAttributes.service.name:"frontend"',
          'ResourceAttributes.k8s.pod.name:"frontend-7d9f8b6c5-x2x4z"',
        ],
      ],
      // An unclosed quote the user abandoned: the word at the cursor is
      // completed on its own.
      [
        'ServiceName:"fro AND error|',
        'ServiceName:"fro" AND SeverityText:"error"|',
        ['LogAttributes.error'],
      ],
    ])('%j becomes %j without %j', (input, expected, excluded) => {
      expect(run(input, without(...excluded)).accept()).toBe(expected);
    });
  });

  describe('renaming a field in front of its value', () => {
    it.each([
      ['Serv|ice:"frontend"', 'SeverityText', 'SeverityText|:"frontend"'],
      ['|Body:x', 'Body', 'Body|:x'],
      ['Serv|Name:"frontend"', 'ServiceName', 'ServiceName|:"frontend"'],
      [
        'Service:"a b level:x" Severity|Text:err',
        'SeverityText',
        'Service:"a b level:x" SeverityText|:err',
      ],
    ])('%j accepting %j becomes %j', (input, pick, expected) => {
      expect(accept(input, pick)).toBe(expected);
    });

    it.each([
      [
        'Sev|:"error" ServiceName:frontend',
        'SeverityText|:"error" ServiceName:frontend',
      ],
      ['Sev|:error', 'SeverityText|:error'],
      ['Serv|OldName:"frontend"', 'ServiceName|:"frontend"'],
    ])('%j becomes %j', (input, expected) => {
      expect(accept(input)).toBe(expected);
    });
  });

  describe('mid-query edits', () => {
    it.each([
      [
        'SeverityText:"error"   serv| Body:"x"',
        'SeverityText:"error"   ServiceName| Body:"x"',
      ],
      ['SeverityText:"error"\nserv|', 'SeverityText:"error"\nServiceName|'],
      ['Service|Na Body:"x"', 'ServiceName| Body:"x"'],
      ['Serv| AND Body:x', 'ServiceName| AND Body:x'],
      ['🔥 Body:"x" Serv|', '🔥 Body:"x" ServiceName|'],
      ['a\tb\nServ|  c', 'a\tb\nServiceName|  c'],
      ['ServiceName:frontend  Sev|', 'ServiceName:frontend  SeverityText|'],
      [
        'ServiceName:frontend Sev| Body:"timed out"',
        'ServiceName:frontend SeverityText| Body:"timed out"',
      ],
      ['Body:"error code: 500" Serv|', 'Body:"error code: 500" ServiceName|'],
      [
        'ServiceName:"api"\r\nAND StatusCode:ER|',
        'ServiceName:"api"\r\nAND StatusCode:"ERROR"|',
      ],
      [
        'ServiceName:frontend\nSeverityText:err|\nBody:"timeout"',
        'ServiceName:frontend\nSeverityText:"error"|\nBody:"timeout"',
      ],
      [
        'ServiceName:fro| SeverityText:error',
        'ServiceName:"frontend"| SeverityText:error',
      ],
      ['ServiceName:fro| "timed out"', 'ServiceName:"frontend"| "timed out"'],
      [
        'service.name:fro| SeverityText:error',
        'ResourceAttributes.service.name:"frontend"| SeverityText:error',
      ],
      [
        'ServiceName:"frontend" AND Body:"connection ref|"',
        'ServiceName:"frontend" AND Body:"connection refused"|',
      ],
    ])('%j becomes %j', (input, expected) => {
      expect(accept(input)).toBe(expected);
    });

    it('swaps one value for another when editing a saved search', () => {
      expect(
        accept(
          'ServiceName:"che|" SeverityText:error',
          'ServiceName:"checkout-service"',
        ),
      ).toBe('ServiceName:"checkout-service"| SeverityText:error');
    });
  });

  describe('unclosed quotes before the next term', () => {
    it.each([
      [
        'ServiceName:"fro| SeverityText:"info"',
        'ServiceName:"frontend"| SeverityText:"info"',
      ],
      [
        'ServiceName:"fro| SeverityText:error',
        'ServiceName:"frontend"| SeverityText:error',
      ],
      [
        'ServiceName:"api g| SeverityText:"error"',
        'ServiceName:"api gateway"| SeverityText:"error"',
      ],
      [
        'ServiceName:"api g| AND SeverityText:"error"',
        'ServiceName:"api gateway"| AND SeverityText:"error"',
      ],
      [
        'ServiceName:"api g| -SeverityText:debug',
        'ServiceName:"api gateway"| -SeverityText:debug',
      ],
      [
        'SeverityText:error ServiceName:"api g| Body:"timed out"',
        'SeverityText:error ServiceName:"api gateway"| Body:"timed out"',
      ],
      [
        'ServiceName:"api g| (SeverityText:error OR SeverityText:warn)',
        'ServiceName:"api gateway"| (SeverityText:error OR SeverityText:warn)',
      ],
      [
        'ServiceName:"api g| NOT SeverityText:error',
        'ServiceName:"api gateway"| NOT SeverityText:error',
      ],
      ['ServiceName:"api g| timeout', 'ServiceName:"api gateway"| timeout'],
      [
        'ServiceName:"api g| "timed out"',
        'ServiceName:"api gateway"| "timed out"',
      ],
      [
        'ServiceName:"fro| ResourceAttributes.k8s.pod.labels.app.kubernetes.io/name:"nginx"',
        'ServiceName:"frontend"| ResourceAttributes.k8s.pod.labels.app.kubernetes.io/name:"nginx"',
      ],
      [
        'ServiceName:"api g| SpanAttributes.user\\ agent:"curl"',
        'ServiceName:"api gateway"| SpanAttributes.user\\ agent:"curl"',
      ],
      [
        'SpanName:"GET /api| ServiceName:frontend',
        'SpanName:"GET /api/users/{id}"| ServiceName:frontend',
      ],
      [
        'LogAttributes.exception.message:"error code: 5| ServiceName:frontend',
        'LogAttributes.exception.message:"error code: 500 upstream"| ServiceName:frontend',
      ],
      [
        'SpanAttributes.user\\ agent:"Mozilla/5.0 (X| SeverityText:error',
        'SpanAttributes.user\\ agent:"Mozilla/5.0 (X11; Linux x86_64)"| SeverityText:error',
      ],
    ])('%j becomes %j', (input, expected) => {
      expect(accept(input)).toBe(expected);
    });

    // An unclosed quote the user abandoned for new terms: the word at the
    // cursor is completed on its own, and the phrase is closed before it so
    // it can't swallow the suggestion.
    it.each([
      ['ServiceName:"fro SeverityTe|', 'ServiceName:"fro" SeverityText|'],
      ['Body:"oops  -SeverityTe|', 'Body:"oops"  -SeverityText|'],
      ['Body:"oops OR SeverityTe|', 'Body:"oops" OR SeverityText|'],
      // The phrase ends at the new field by itself; it is closed all the same.
      ['Body:"oops ServiceName:fro|', 'Body:"oops" ServiceName:"frontend"|'],
      ['Body:"oops ServiceNa|', 'Body:"oops" ServiceName|'],
      ['ServiceName:"fro Duration:-1|', 'ServiceName:"fro" Duration:"-1"|'],
    ])('abandoned quote: %j becomes %j', (input, expected) => {
      expect(accept(input)).toBe(expected);
    });
  });

  describe('a multi-word phrase being typed', () => {
    // Its last word alone matches another value; completing that would split
    // the phrase into two terms.
    it.each(['ServiceName:"front prox|', 'ServiceName:"pay serv|'])(
      '%j offers no value pair for its last word',
      input => {
        expect(run(input).suggestions.filter(s => s.includes(':"'))).toEqual(
          [],
        );
      },
    );
  });

  describe('typing and backspacing through a quoted value', () => {
    const typed = 'ServiceName:"api gateway"';
    const prefixes = Array.from(
      { length: typed.length - 'ServiceName:'.length + 1 },
      (_, i) => typed.slice(0, 'ServiceName:'.length + i),
    );

    it.each(prefixes)('%s| still offers the value', prefix => {
      expect(run(prefix + '|').suggestions).toContain(
        'ServiceName:"api gateway"',
      );
    });

    it.each(prefixes)(
      '%s| before another term still offers the value',
      prefix => {
        const input = `${prefix}| SeverityText:error`;
        expect(run(input).suggestions).toContain('ServiceName:"api gateway"');
        expect(accept(input, 'ServiceName:"api gateway"')).toBe(
          'ServiceName:"api gateway"| SeverityText:error',
        );
      },
    );
  });

  it('offers what the text before the cursor matches when the whole term matches nothing', () => {
    expect(
      run('ServiceName:"che|frontend" SeverityText:error').suggestions,
    ).toContain('ServiceName:"checkout-service"');
  });

  describe('known failures', () => {
    it.failing.each([
      // A phrase holding `host:port` reads as a new `field:value` term when
      // the quote has no partner; telling them apart needs the field list.
      [
        'LogAttributes.exception.message:"dial tcp redis:6379 conn|',
        'LogAttributes.exception.message:"dial tcp redis:6379 connection refused"|',
      ],
      ['ServiceName: fro|', 'ServiceName:"frontend"|'],
      // Value groups `field:(a OR b)` are not tied to their field.
      [
        'ServiceName:(frontend OR che|)',
        'ServiceName:(frontend OR "checkout-service"|)',
      ],
      ['SeverityText:(error OR wa|)', 'SeverityText:(error OR "warn"|)'],
      [
        'LogAttributes.path:"C:\\Us|',
        'LogAttributes.path:"C:\\\\Users\\\\app"|',
      ],
      // camelCase is not a word boundary.
      ['name|', 'SpanName|'],
    ])('%j becomes %j', (input, expected) => {
      expect(accept(input)).toBe(expected);
    });
  });
});

const REPLAY_SCENARIOS: ReplayScenario[] = [
  {
    name: 'a pair from scratch',
    type: 'ServiceName:"frontend"',
    fieldTarget: 'ServiceName',
    target: 'ServiceName:"frontend"',
    result: 'ServiceName:"frontend"|',
  },
  {
    name: 'a pair typed without quotes',
    type: 'ServiceName:frontend',
    fieldTarget: 'ServiceName',
    target: 'ServiceName:"frontend"',
    result: 'ServiceName:"frontend"|',
  },
  {
    name: 'a pair in a different case',
    type: 'servicename:FRONT',
    fieldTarget: 'ServiceName',
    target: 'ServiceName:"frontend"',
    result: 'ServiceName:"frontend"|',
  },
  {
    name: 'a second term',
    before: 'SeverityText:"error" ',
    type: 'ServiceName:"checkout"',
    fieldTarget: 'ServiceName',
    target: 'ServiceName:"checkout"',
    result: 'SeverityText:"error" ServiceName:"checkout"|',
  },
  {
    name: 'a negated term',
    type: '-ServiceName:"checkout"',
    fieldTarget: 'ServiceName',
    target: 'ServiceName:"checkout"',
    result: '-ServiceName:"checkout"|',
  },
  {
    name: 'a term after NOT',
    before: 'NOT ',
    type: 'ServiceName:che',
    fieldTarget: 'ServiceName',
    target: 'ServiceName:"checkout"',
    result: 'NOT ServiceName:"checkout"|',
  },
  {
    name: 'a term inside a group',
    before: '(SeverityText:"error" OR ',
    type: 'ServiceName:cart',
    after: ')',
    fieldTarget: 'ServiceName',
    target: 'ServiceName:"cart"',
    result: '(SeverityText:"error" OR ServiceName:"cart"|)',
  },
  {
    name: 'a term inserted between two others',
    before: 'SeverityText:"error" ',
    type: 'ServiceName:che',
    after: ' Body:"x"',
    fieldTarget: 'ServiceName',
    target: 'ServiceName:"checkout"',
    result: 'SeverityText:"error" ServiceName:"checkout"| Body:"x"',
  },
  {
    name: 'a value retyped inside its existing quotes',
    before: 'SeverityText:"error" ServiceName:"',
    type: 'checkout',
    after: '" Body:"x"',
    target: 'ServiceName:"checkout"',
    result: 'SeverityText:"error" ServiceName:"checkout"| Body:"x"',
  },
  {
    name: 'a value retyped after deleting its closing quote',
    before: 'ServiceName:"',
    type: 'che',
    after: ' Body:"x"',
    target: 'ServiceName:"checkout"',
    result: 'ServiceName:"checkout"| Body:"x"',
  },
  {
    name: 'a field renamed in front of its value',
    type: 'Sever',
    after: ':"error"',
    target: 'SeverityText',
    result: 'SeverityText|:"error"',
  },
  {
    name: 'a term on a new line',
    before: 'SeverityText:"error"\n',
    type: 'ServiceName:"cart"',
    fieldTarget: 'ServiceName',
    target: 'ServiceName:"cart"',
    result: 'SeverityText:"error"\nServiceName:"cart"|',
  },
  {
    name: 'a phrase with spaces',
    type: 'Body:"GET /api/cart"',
    fieldTarget: 'Body',
    target: 'Body:"GET /api/cart"',
    result: 'Body:"GET /api/cart"|',
  },
  {
    name: 'a Map attribute path',
    type: 'ResourceAttributes.service.name:"payment-service"',
    fieldTarget: 'ResourceAttributes.service.name',
    target: 'ResourceAttributes.service.name:"payment-service"',
    result: 'ResourceAttributes.service.name:"payment-service"|',
  },
];

describe('Lucene: keystroke replay', () => {
  it.each(REPLAY_SCENARIOS)('$name', scenario => {
    const { misses, accepted } = replay(scenario);
    expect(misses).toEqual([]);
    expect(accepted).toBe(scenario.result);
  });
});
