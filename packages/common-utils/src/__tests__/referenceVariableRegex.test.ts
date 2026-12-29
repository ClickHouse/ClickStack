import {
  collectRefinementIssues,
  validateDashboardVariableReferences,
} from '@/dashboardValidation';
import {
  getCyclicReferenceVariables,
  getOptionRegexError,
  getOptionRegexVariables,
  isOfferedByOptionRegex,
  resolveOptionRegex,
  sortReferenceVariableFilters,
  substituteOptionRegex,
} from '@/referenceVariableRegex';
import { buildReferenceChartVariables } from '@/referenceVariables';
import {
  ChartVariable,
  ConnectionDashboardFilter,
  DashboardFilter,
  DashboardFilterSchema,
  DataSourceDashboardFilter,
  SourceKind,
} from '@/types';

type RegexShorthand = { regex?: string };

const withOptionsFilter = <T extends RegexShorthand>({ regex, ...rest }: T) =>
  regex == null
    ? rest
    : {
        ...rest,
        optionsFilter: {
          type: 'regex' as const,
          pattern: regex,
          target: 'label' as const,
        },
      };

const dataSourceFilter = (
  overrides: Partial<DataSourceDashboardFilter> & RegexShorthand = {},
): DataSourceDashboardFilter => ({
  id: 'ds',
  type: 'DATA_SOURCE',
  name: 'Logs source',
  variableName: 'logs',
  allowedSourceKinds: [SourceKind.Log],
  minSelections: 1,
  maxSelections: 1,
  isBroadcastEnabled: false,
  isVariableEnabled: true,
  ...withOptionsFilter(overrides),
});

const connectionFilter = (
  overrides: Partial<ConnectionDashboardFilter> & RegexShorthand = {},
): ConnectionDashboardFilter => ({
  id: 'conn',
  type: 'CONNECTION',
  name: 'Connection',
  variableName: 'conn',
  minSelections: 1,
  maxSelections: 1,
  isBroadcastEnabled: false,
  isVariableEnabled: true,
  ...withOptionsFilter(overrides),
});

const valueVariable = (
  name: string,
  values: string[],
  extra: Partial<ChartVariable> = {},
): ChartVariable => ({ name, values, ...extra });

const regexSource = (resolved: ReturnType<typeof resolveOptionRegex>) =>
  resolved.kind === 'ready' ? resolved.regex.source : undefined;

describe('DashboardFilterSchema regex', () => {
  it('accepts a regex on data source and connection variables', () => {
    expect(
      DashboardFilterSchema.safeParse(dataSourceFilter({ regex: '^prod-' }))
        .success,
    ).toBe(true);
    expect(
      DashboardFilterSchema.safeParse(connectionFilter({ regex: '^prod-' }))
        .success,
    ).toBe(true);
  });

  it('rejects an empty regex', () => {
    expect(
      DashboardFilterSchema.safeParse(dataSourceFilter({ regex: '' })).success,
    ).toBe(false);
  });

  it('caps the regex at 1000 characters', () => {
    const parse = (length: number) =>
      DashboardFilterSchema.safeParse(
        dataSourceFilter({ regex: 'a'.repeat(length) }),
      ).success;
    expect(parse(1000)).toBe(true);
    expect(parse(1001)).toBe(false);
  });
});

describe('substituteOptionRegex', () => {
  it('fills in references without grouping them', () => {
    expect(
      substituteOptionRegex('^$env-', [valueVariable('env', ['prod.us'])]),
    ).toBe('^prod\\.us-');
  });

  it('keeps the slashes of a case-matching regex', () => {
    expect(
      substituteOptionRegex('/^$env/i', [valueVariable('env', ['Prod'])]),
    ).toBe('/^Prod/i');
  });

  it('groups a reference a quantifier follows, as matching does', () => {
    expect(
      substituteOptionRegex('^$env?-', [valueVariable('env', ['prod'])]),
    ).toBe('^(?:prod)?-');
  });

  it('renders an empty value as .*', () => {
    expect(substituteOptionRegex('^$env', [valueVariable('env', [])])).toBe(
      '^.*',
    );
  });
});

describe('resolveOptionRegex', () => {
  it('offers everything without a regex', () => {
    const resolved = resolveOptionRegex(undefined, []);
    expect(resolved).toEqual({ kind: 'none' });
    expect(isOfferedByOptionRegex('anything', resolved)).toBe(true);
  });

  it('ignores case unless written as /regex/', () => {
    const insensitive = resolveOptionRegex('^prod', []);
    const sensitive = resolveOptionRegex('/^prod/', []);
    expect(isOfferedByOptionRegex('Prod logs', insensitive)).toBe(true);
    expect(isOfferedByOptionRegex('Prod logs', sensitive)).toBe(false);
    expect(isOfferedByOptionRegex('prod logs', sensitive)).toBe(true);
    expect(
      isOfferedByOptionRegex('Prod logs', resolveOptionRegex('/^prod/i', [])),
    ).toBe(true);
  });

  it('substitutes references inside /regex/', () => {
    const resolved = resolveOptionRegex('/^$env-/', [
      valueVariable('env', ['Prod']),
    ]);
    expect(isOfferedByOptionRegex('Prod-logs', resolved)).toBe(true);
    expect(isOfferedByOptionRegex('prod-logs', resolved)).toBe(false);
  });

  it('matches a name with slashes in it when they are escaped', () => {
    const resolved = resolveOptionRegex('\\/var\\/', []);
    expect(isOfferedByOptionRegex('/var/log', resolved)).toBe(true);
  });

  it('escapes a referenced value by default', () => {
    const resolved = resolveOptionRegex('^$env-logs$', [
      valueVariable('env', ['prod.us']),
    ]);
    expect(regexSource(resolved)).toBe('^(?:prod\\.us)-logs$');
    expect(isOfferedByOptionRegex('prod.us-logs', resolved)).toBe(true);
    expect(isOfferedByOptionRegex('prodXus-logs', resolved)).toBe(false);
  });

  it('inserts the raw value with the csv format', () => {
    const resolved = resolveOptionRegex('^${env:csv}-logs', [
      valueVariable('env', ['prod.*']),
    ]);
    expect(isOfferedByOptionRegex('prod-eu-logs', resolved)).toBe(true);
  });

  it('matches any of a multi-select value', () => {
    const resolved = resolveOptionRegex('^$env-', [
      valueVariable('env', ['prod', 'staging']),
    ]);
    expect(isOfferedByOptionRegex('staging-logs', resolved)).toBe(true);
    expect(isOfferedByOptionRegex('dev-logs', resolved)).toBe(false);
  });

  it('matches anything for an empty value variable in the regex format', () => {
    const resolved = resolveOptionRegex('^$env-logs', [
      valueVariable('env', []),
    ]);
    expect(resolved.kind).toBe('ready');
    expect(isOfferedByOptionRegex('dev-logs', resolved)).toBe(true);
  });

  it('waits on an empty value variable rendered raw', () => {
    const resolved = resolveOptionRegex('^${env:csv}', [
      valueVariable('env', []),
    ]);
    expect(resolved).toEqual({ kind: 'pending', variables: ['env'] });
    expect(isOfferedByOptionRegex('anything', resolved)).toBe(false);
  });

  it("reads a connection variable's selected name", () => {
    const filters = [connectionFilter()];
    const connections = [{ id: 'c1', name: 'prod (eu)' }];
    const resolved = resolveOptionRegex(
      '^${conn.name}/',
      buildReferenceChartVariables(filters, {
        values: new Map([['conn', 'c1']]),
        connections,
      }),
    );
    expect(isOfferedByOptionRegex('prod (eu)/logs', resolved)).toBe(true);
    expect(isOfferedByOptionRegex('prod eu/logs', resolved)).toBe(false);
  });

  it('waits on an unselected connection variable', () => {
    const resolved = resolveOptionRegex(
      '^${conn.name}',
      buildReferenceChartVariables([connectionFilter()]),
    );
    expect(resolved).toEqual({ kind: 'pending', variables: ['conn'] });
  });

  it('leaves end anchors as written', () => {
    const resolved = resolveOptionRegex('logs$', []);
    expect(regexSource(resolved)).toBe('logs$');
  });

  it('flags a reference to a variable that no longer exists', () => {
    expect(resolveOptionRegex('^$env', [])).toEqual({
      kind: 'invalid',
      message: "$env isn't a variable on this dashboard.",
    });
  });

  it('quantifies a whole referenced value, not its last character', () => {
    const resolved = resolveOptionRegex('^x-$env?-logs$', [
      valueVariable('env', ['prod']),
    ]);
    expect(isOfferedByOptionRegex('x--logs', resolved)).toBe(true);
    expect(isOfferedByOptionRegex('x-pro-logs', resolved)).toBe(false);
  });

  it('reports a regex that does not compile once substituted', () => {
    const resolved = resolveOptionRegex('${env:csv}', [
      valueVariable('env', ['(']),
    ]);
    expect(resolved.kind).toBe('invalid');
    expect(isOfferedByOptionRegex('(', resolved)).toBe(false);
  });

  it('refuses a raw value that makes the regex backtrack catastrophically', () => {
    const resolved = resolveOptionRegex('^${env:csv}$', [
      valueVariable('env', ['(a+)+']),
    ]);
    expect(resolved).toEqual({
      kind: 'invalid',
      message: expect.stringContaining('could take too long'),
    });
  });

  it('waits on "All" while its options load', () => {
    const resolved = resolveOptionRegex(
      '^$env-',
      [valueVariable('env', [], { all: true })],
      {
        unavailableVariables: new Map([
          ['env', { isLoading: true, message: '' }],
        ]),
      },
    );
    expect(resolved).toEqual({ kind: 'loading', variables: ['env'] });
    // Not narrowed yet, so a selection survives the load
    expect(isOfferedByOptionRegex('dev-logs', resolved)).toBe(true);
  });

  it('applies once "All" has loaded, even to no options', () => {
    const resolved = resolveOptionRegex('^$env-', [
      valueVariable('env', [], { all: true }),
    ]);
    expect(resolved.kind).toBe('ready');
    expect(isOfferedByOptionRegex('prod-logs', resolved)).toBe(true);
  });

  it('reports an unselected variable as pending even while another loads', () => {
    const resolved = resolveOptionRegex(
      '^${conn.name}-$env',
      [
        valueVariable('env', [], { all: true }),
        ...buildReferenceChartVariables([connectionFilter()]),
      ],
      {
        unavailableVariables: new Map([
          ['env', { isLoading: true, message: '' }],
        ]),
      },
    );
    expect(resolved).toEqual({ kind: 'pending', variables: ['conn'] });
  });

  it('offers nothing when "All" options fail to load', () => {
    const resolved = resolveOptionRegex(
      '^$env-',
      [valueVariable('env', [], { all: true })],
      {
        unavailableVariables: new Map([
          ['env', { isLoading: false, message: 'Too many options.' }],
        ]),
      },
    );
    expect(resolved).toEqual({
      kind: 'unavailable',
      variables: ['env'],
      message: 'Too many options.',
    });
    expect(isOfferedByOptionRegex('prod-logs', resolved)).toBe(false);
  });

  it('waits on a raw reference to "All" that loaded no options', () => {
    // As if no value were picked: an empty raw value would match every name
    const resolved = resolveOptionRegex('^${env:csv}', [
      valueVariable('env', [], { all: true }),
    ]);
    expect(resolved).toEqual({ kind: 'pending', variables: ['env'] });
  });

  it('keeps spaces that are part of the pattern', () => {
    const resolved = resolveOptionRegex('^$env ', [
      valueVariable('env', ['prod']),
    ]);
    expect(isOfferedByOptionRegex('prod logs', resolved)).toBe(true);
    expect(isOfferedByOptionRegex('production logs', resolved)).toBe(false);
  });

  it('matches any of the options "All" expanded to', () => {
    const resolved = resolveOptionRegex('^$env-', [
      valueVariable('env', ['prod', 'staging'], { all: true }),
    ]);
    expect(isOfferedByOptionRegex('staging-logs', resolved)).toBe(true);
    expect(isOfferedByOptionRegex('dev-logs', resolved)).toBe(false);
  });
});

describe('getOptionRegexVariables', () => {
  it('lists each referenced variable once', () => {
    expect(getOptionRegexVariables('^$env-${env}-${conn.name}$')).toEqual([
      'env',
      'conn',
    ]);
  });

  it("doesn't read # or -- as comments", () => {
    expect(getOptionRegexVariables('#--$env')).toEqual(['env']);
  });
});

describe('getOptionRegexError', () => {
  it('accepts a valid regex with references', () => {
    expect(getOptionRegexError('^$env-(logs|traces)$')).toBeUndefined();
    expect(getOptionRegexError('^$env-\\d+$')).toBeUndefined();
  });

  it('rejects a quantified reference, which fails once its value is empty', () => {
    // An empty value renders .*, so these become .** and .*+
    expect(getOptionRegexError('$env*')).toBeDefined();
    expect(getOptionRegexError('${env}+')).toBeDefined();
    // csv renders the value as written, so its emptiness is left to the dashboard
    expect(getOptionRegexError('${env:csv}*')).toBeUndefined();
  });

  it('rejects nested quantifiers', () => {
    expect(getOptionRegexError('^(a+)+$')).toContain('could take too long');
    // (.*)+ once $env is empty
    expect(getOptionRegexError('^($env)+$')).toContain('could take too long');
  });

  it('rejects invalid syntax', () => {
    expect(getOptionRegexError('^(prod')).toBeDefined();
  });

  it('rejects an unknown format', () => {
    expect(getOptionRegexError('${env:nope}')).toContain('unknown format');
  });

  it('accepts only the i flag after /regex/', () => {
    expect(getOptionRegexError('/^Prod/')).toBeUndefined();
    expect(getOptionRegexError('/^prod/i')).toBeUndefined();
    expect(getOptionRegexError('/^prod/g')).toContain('Only the i flag');
    expect(getOptionRegexError('/(prod/')).toBeDefined();
  });
});

describe('sortReferenceVariableFilters', () => {
  it('puts each variable after those it depends on', () => {
    const filters: DashboardFilter[] = [
      dataSourceFilter({ id: 'a', variableName: 'a', regex: '${b.name}' }),
      dataSourceFilter({ id: 'b', variableName: 'b', connection: '$conn' }),
      connectionFilter(),
    ];
    expect(sortReferenceVariableFilters(filters).map(e => e.name)).toEqual([
      'conn',
      'b',
      'a',
    ]);
  });

  it('terminates on a cycle through three variables', () => {
    const filters: DashboardFilter[] = [
      dataSourceFilter({ id: 'a', variableName: 'a', regex: '${b.name}' }),
      dataSourceFilter({ id: 'b', variableName: 'b', regex: '${c.name}' }),
      dataSourceFilter({ id: 'c', variableName: 'c', regex: '${a.name}' }),
    ];
    expect(sortReferenceVariableFilters(filters).map(e => e.name)).toEqual([
      'c',
      'b',
      'a',
    ]);
  });

  it('keeps filter order without dependencies', () => {
    const filters = [
      dataSourceFilter({ id: 'a', variableName: 'a' }),
      connectionFilter(),
    ];
    expect(sortReferenceVariableFilters(filters).map(e => e.name)).toEqual([
      'a',
      'conn',
    ]);
  });
});

describe('getCyclicReferenceVariables', () => {
  it('finds variables that depend on themselves', () => {
    const filters = [
      dataSourceFilter({ id: 'a', variableName: 'a', connection: '$conn' }),
      connectionFilter({ regex: '${a.name}' }),
      dataSourceFilter({ id: 'b', variableName: 'b', regex: '$b' }),
      dataSourceFilter({ id: 'c', variableName: 'c', regex: '$a' }),
    ];
    expect(getCyclicReferenceVariables(filters).map(e => e.name)).toEqual([
      'a',
      'conn',
      'b',
    ]);
  });

  it('finds a cycle through three variables', () => {
    const filters = [
      dataSourceFilter({ id: 'a', variableName: 'a', connection: '$conn' }),
      dataSourceFilter({ id: 'b', variableName: 'b', regex: '${a.name}' }),
      connectionFilter({ regex: '${b.name}' }),
      dataSourceFilter({ id: 'd', variableName: 'd', regex: '${a.name}' }),
    ];
    expect(getCyclicReferenceVariables(filters).map(e => e.name)).toEqual([
      'a',
      'b',
      'conn',
    ]);
  });

  it('finds a cycle through a SQL query variable', () => {
    const env: DashboardFilter = {
      id: 'env',
      type: 'SQL_QUERY',
      name: 'Env',
      variableName: 'env',
      connection: 'c1',
      sqlTemplate: 'SELECT env FROM $logs',
      isBroadcastEnabled: false,
      isVariableEnabled: true,
    };
    const viaTemplate = [env, dataSourceFilter({ regex: '^$env' })];
    const viaConnection = [
      { ...env, sqlTemplate: 'SELECT env', connection: '$conn' },
      connectionFilter({ regex: '^$env' }),
    ];
    expect(getCyclicReferenceVariables(viaTemplate).map(e => e.name)).toEqual([
      'logs',
    ]);
    expect(getCyclicReferenceVariables(viaConnection).map(e => e.name)).toEqual(
      ['conn'],
    );
  });

  it('ignores references to value variables', () => {
    expect(
      getCyclicReferenceVariables([dataSourceFilter({ regex: '$env' })]),
    ).toEqual([]);
  });
});

describe('validateDashboardVariableReferences regex checks', () => {
  const collectIssues = (filters: DashboardFilter[]) =>
    collectRefinementIssues(ctx =>
      validateDashboardVariableReferences([], filters, ctx),
    );

  it('accepts a valid regex', () => {
    expect(
      collectIssues([
        connectionFilter(),
        dataSourceFilter({ regex: '^$conn' }),
      ]),
    ).toEqual([]);
  });

  it('rejects an invalid regex', () => {
    expect(collectIssues([connectionFilter({ regex: '[a-' })])).toEqual([
      expect.objectContaining({
        path: ['filters', 0, 'optionsFilter', 'pattern'],
        message: expect.stringContaining('invalid regex'),
      }),
    ]);
  });

  it('allows saving a stored regex left reading a deleted variable', () => {
    const regexFilter = dataSourceFilter({ regex: '^$env' });
    const env: DashboardFilter = {
      id: 'env',
      type: 'STATIC_LIST',
      name: 'Env',
      variableName: 'env',
      options: ['prod'],
      isBroadcastEnabled: false,
      isVariableEnabled: true,
    };
    const issues = collectRefinementIssues(ctx =>
      validateDashboardVariableReferences([], [regexFilter], ctx, {
        existing: { tiles: [], filters: [env, regexFilter] },
      }),
    );
    expect(issues).toEqual([]);
  });

  it('flags a macro in a regex with a regex-specific message', () => {
    expect(
      collectIssues([dataSourceFilter({ regex: '$__filter(x, env)' })]).map(
        issue => issue.message,
      ),
    ).toContainEqual(expect.stringContaining('no meaning in a regex'));
  });

  it('rejects references to unknown variables and fields', () => {
    const messages = (regex: string) =>
      collectIssues([connectionFilter(), dataSourceFilter({ regex })]).map(
        issue => issue.message,
      );
    expect(messages('^$evn-')).toEqual([
      expect.stringContaining('unknown variable'),
    ]);
    expect(messages('${conn.foo}')).toHaveLength(1);
    expect(messages('^${conn.name}-$env')).toEqual([
      expect.stringContaining('unknown variable'),
    ]);
  });

  it('rejects a dependency cycle', () => {
    const issues = collectIssues([
      dataSourceFilter({ connection: '$conn' }),
      connectionFilter({ regex: '${logs.name}' }),
    ]);
    expect(issues.map(issue => issue.path)).toEqual([
      ['filters', 0, 'optionsFilter'],
      ['filters', 1, 'optionsFilter'],
    ]);
  });
});
