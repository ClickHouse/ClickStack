import {
  MacroExpansionError,
  VariableFieldReferenceError,
} from '@/macroErrors';
import {
  buildReferenceChartVariables,
  getEmptyDashboardVariables,
  ReferenceVariableSource,
} from '@/referenceVariables';
import {
  ChartVariable,
  DashboardFilter,
  MetricsDataType,
  MetricTable,
  SourceKind,
} from '@/types';
import {
  formatVariableValues,
  getReferenceFieldReferences,
  getVariableReferences,
  substituteVariables,
  TemplateLanguage,
  validateVariableReferencesInTemplate,
} from '@/variables';

const referenceFilterFields = {
  minSelections: 1,
  maxSelections: 1,
  isBroadcastEnabled: false,
  isVariableEnabled: true,
} as const;

const sourceFilter = (
  variableName: string,
  allowedSourceKinds: SourceKind[],
): DashboardFilter => ({
  ...referenceFilterFields,
  id: `${variableName}-filter`,
  type: 'DATA_SOURCE',
  name: variableName,
  variableName,
  allowedSourceKinds,
});

const connectionFilter = (variableName: string): DashboardFilter => ({
  ...referenceFilterFields,
  id: `${variableName}-filter`,
  type: 'CONNECTION',
  name: variableName,
  variableName,
});

/** A data source variable selecting `source`, or nothing when it is undefined. */
const sourceVariable = (
  variableName: string,
  source: Omit<ReferenceVariableSource, 'id'> | undefined,
  allowedSourceKinds: SourceKind[] = [SourceKind.Log],
): ChartVariable => {
  const [variable] = buildReferenceChartVariables(
    [sourceFilter(variableName, allowedSourceKinds)],
    {
      values: new Map([[variableName, source && 'selected']]),
      sources: source ? [{ id: 'selected', ...source }] : [],
    },
  );
  return variable;
};

const connectionVariable = (
  variableName: string,
  connectionName: string | undefined,
): ChartVariable => {
  const [variable] = buildReferenceChartVariables(
    [connectionFilter(variableName)],
    {
      values: new Map([[variableName, connectionName && 'selected']]),
      connections: connectionName
        ? [{ id: 'selected', name: connectionName }]
        : [],
    },
  );
  return variable;
};

const LOGS_SOURCE = {
  name: 'My Logs',
  kind: SourceKind.Log,
  from: { databaseName: 'default', tableName: 'otel_logs' },
  defaultTableSelectExpression: 'Timestamp, ServiceName, Body',
};

const LOGS = sourceVariable('src', LOGS_SOURCE);
const UNSELECTED_SOURCE = sourceVariable('src', undefined);
const ODD_NAMES = sourceVariable('src', {
  name: 'Odd',
  kind: SourceKind.Log,
  from: { databaseName: 'my-db', tableName: 'logs v2' },
});

const NO_METRIC_TABLES: MetricTable = {
  [MetricsDataType.Gauge]: '',
  [MetricsDataType.Histogram]: '',
  [MetricsDataType.Sum]: '',
  [MetricsDataType.Summary]: '',
  [MetricsDataType.ExponentialHistogram]: '',
};

const metricVariable = (
  metricTables: Partial<MetricTable>,
  allowedSourceKinds: SourceKind[] = [SourceKind.Metric],
) =>
  sourceVariable(
    'm',
    {
      name: 'Metrics',
      kind: SourceKind.Metric,
      from: { databaseName: 'default', tableName: '' },
      metricTables: { ...NO_METRIC_TABLES, ...metricTables },
    },
    allowedSourceKinds,
  );

const ONE_TABLE_METRICS = metricVariable({
  [MetricsDataType.Gauge]: 'otel_metrics_gauge',
});
const MANY_TABLE_METRICS = metricVariable({
  [MetricsDataType.Gauge]: 'otel_metrics_gauge',
  [MetricsDataType.Sum]: 'otel_metrics_sum',
  [MetricsDataType.ExponentialHistogram]: 'otel_metrics_exp',
});

const CONNECTION = connectionVariable('conn', 'Prod');

const SERVICE: ChartVariable = { name: 'svc', values: ['api', 'web'] };

const expand = (
  input: string,
  variables: ChartVariable[],
  inputLanguage: TemplateLanguage = 'sql',
) => substituteVariables(input, { variables, inputLanguage });

describe('sqlidentifier format', () => {
  it('backtick-quotes every value', () => {
    expect(
      formatVariableValues({ values: ['a', 'limit', 'b c'] }, 'sqlidentifier'),
    ).toBe('`a`, `limit`, `b c`');
  });

  it('escapes backticks and backslashes, taking the value literally', () => {
    expect(
      formatVariableValues({ values: ['d`e', '`a b`'] }, 'sqlidentifier'),
    ).toBe('`d\\`e`, `\\`a b\\``');
  });

  it('keeps a value that tries to close the identifier inside it', () => {
    const injected: ChartVariable = {
      name: 'svc',
      values: ['a\\`) OR 1=1 --'],
    };
    expect(expand('WHERE ${svc:sqlidentifier} = 1', [injected])).toBe(
      'WHERE `a\\\\\\`) OR 1=1 --` = 1',
    );
  });

  it('renders nothing for an empty selection', () => {
    expect(formatVariableValues({ values: [] }, 'sqlidentifier')).toBe('');
  });

  it('applies to a value variable', () => {
    expect(expand('SELECT ${svc:sqlidentifier}', [SERVICE])).toBe(
      'SELECT `api`, `web`',
    );
  });
});

describe('data source variable references', () => {
  it.each([
    ['$src', '`default`.`otel_logs`'],
    ['${src}', '`default`.`otel_logs`'],
    ['${src.table}', '`otel_logs`'],
    ['${src.database}', '`default`'],
    ['${src.name}', "'My Logs'"],
    ['${src.id}', "'selected'"],
  ])('expands %s in SQL as %s', (reference, expected) => {
    expect(expand(`SELECT * FROM ${reference}`, [LOGS])).toBe(
      `SELECT * FROM ${expected}`,
    );
  });

  it('quotes each segment separately', () => {
    expect(expand('FROM $src', [ODD_NAMES])).toBe('FROM `my-db`.`logs v2`');
    expect(expand('FROM ${src.table}', [ODD_NAMES])).toBe('FROM `logs v2`');
  });

  it('escapes a backslash ending a table name', () => {
    const trailingBackslash = sourceVariable('src', {
      name: 'Odd',
      kind: SourceKind.Log,
      from: { databaseName: 'd', tableName: 't\\' },
    });
    expect(expand('FROM $src', [trailingBackslash])).toBe('FROM `d`.`t\\\\`');
  });

  it('applies a requested format to the field', () => {
    expect(expand('WHERE t = ${src.table:sqlstring}', [LOGS])).toBe(
      "WHERE t = 'otel_logs'",
    );
    expect(expand("WHERE n = '${src.name:csv}'", [LOGS])).toBe(
      "WHERE n = 'My Logs'",
    );
    expect(expand('${src:csv}', [LOGS])).toBe('default.otel_logs');
    expect(expand('SELECT ${src.name:sqlidentifier}', [LOGS])).toBe(
      'SELECT `My Logs`',
    );
  });

  it('renders the name as plain text in markdown', () => {
    expect(expand('# ${src.name}', [LOGS], 'markdown')).toBe('# My Logs');
    expect(expand('Table: $src', [LOGS], 'markdown')).toBe(
      'Table: default\\.otel\\_logs',
    );
  });

  it('renders nothing while unselected', () => {
    expect(expand('FROM $src', [UNSELECTED_SOURCE])).toBe('FROM ');
    expect(expand('${src.name}', [UNSELECTED_SOURCE], 'markdown')).toBe('');
  });

  it('renders nothing when the selection is not a known source', () => {
    const [variable] = buildReferenceChartVariables(
      [sourceFilter('src', [SourceKind.Log])],
      {
        values: new Map([['src', 'missing']]),
        sources: [{ id: 'other', ...LOGS_SOURCE }],
      },
    );
    expect(expand('FROM $src', [variable])).toBe('FROM ');
  });

  it('still rejects an unknown field while unselected', () => {
    expect(() => expand('${src.nope}', [UNSELECTED_SOURCE])).toThrow(
      VariableFieldReferenceError,
    );
  });

  it('rejects an unknown field, listing the fields it has', () => {
    expect(() => expand('${src.columns}', [LOGS])).toThrow(
      "'${src.columns}' reads a field $src doesn't have. Expected one of: " +
        '$src, ${src.table}, ${src.database}, ${src.select}, ${src.name}, ${src.id}.',
    );
    expect(() => expand('${src.name.first}', [LOGS])).toThrow(
      VariableFieldReferenceError,
    );
  });

  it('leaves a field on an unknown variable as written', () => {
    expect(expand('SELECT ${other.table}', [LOGS])).toBe(
      'SELECT ${other.table}',
    );
  });

  it('expands an exact match in lucene', () => {
    expect(expand('SourceName:"${src.name}"', [LOGS], 'lucene')).toBe(
      '(SourceName:"My Logs")',
    );
  });

  it('matches everything in lucene while unselected', () => {
    expect(
      expand('SourceName:"${src.name}"', [UNSELECTED_SOURCE], 'lucene'),
    ).toBe('SourceName:("")');
  });

  it('escapes the name for the promql string it sits in', () => {
    const quoted = sourceVariable('src', {
      name: 'a"b',
      kind: SourceKind.Log,
      from: { databaseName: 'd', tableName: 't' },
    });
    expect(expand('up{source="${src.name}"}', [quoted], 'promql')).toBe(
      'up{source="a\\"b"}',
    );
  });

  describe('default select', () => {
    it('renders as written in SQL', () => {
      expect(expand('SELECT ${src.select} FROM $src', [LOGS])).toBe(
        'SELECT Timestamp, ServiceName, Body FROM `default`.`otel_logs`',
      );
    });

    it('preserves the newline that ends a SQL line comment', () => {
      const logs = sourceVariable('src', {
        ...LOGS_SOURCE,
        defaultTableSelectExpression: 'count() AS n -- rows\n',
      });
      expect(expand('SELECT ${src.select} FROM $src WHERE 0', [logs])).toBe(
        'SELECT count() AS n -- rows\n FROM `default`.`otel_logs` WHERE 0',
      );
    });

    it("renders a trace source's default select", () => {
      const traces = sourceVariable(
        'src',
        {
          name: 'Traces',
          kind: SourceKind.Trace,
          from: { databaseName: 'default', tableName: 'otel_traces' },
          defaultTableSelectExpression: 'Timestamp, SpanName',
        },
        [SourceKind.Log, SourceKind.Trace],
      );
      expect(expand('SELECT ${src.select}', [traces])).toBe(
        'SELECT Timestamp, SpanName',
      );
    });

    it('applies a requested format', () => {
      expect(expand('SELECT ${src.select:sqlstring}', [LOGS])).toBe(
        "SELECT 'Timestamp, ServiceName, Body'",
      );
    });

    it('renders as plain text in markdown', () => {
      expect(expand('${src.select}', [LOGS], 'markdown')).toBe(
        'Timestamp\\, ServiceName\\, Body',
      );
    });

    it('does not expand variable references in the default select', () => {
      const withReference = sourceVariable('src', {
        ...LOGS_SOURCE,
        defaultTableSelectExpression: '$svc AS s',
      });
      expect(expand('SELECT ${src.select}', [withReference, SERVICE])).toBe(
        'SELECT $svc AS s',
      );
    });

    it('renders nothing while unselected', () => {
      expect(expand('SELECT ${src.select}', [UNSELECTED_SOURCE])).toBe(
        'SELECT ',
      );
    });

    it.each([undefined, '', '  '])(
      'rejects a selected source whose default select is %p',
      defaultTableSelectExpression => {
        const variable = sourceVariable('src', {
          ...LOGS_SOURCE,
          defaultTableSelectExpression,
        });
        expect(() => expand('SELECT ${src.select}', [variable])).toThrow(
          "'${src.select}' can't render for the selected data source.",
        );
      },
    );

    it('rejects a selected metric source on a variable that also allows logs', () => {
      const mixed = metricVariable({}, [SourceKind.Log, SourceKind.Metric]);
      expect(() => expand('SELECT ${m.select}', [mixed])).toThrow(
        "'${m.select}' can't render for the selected data source.",
      );
    });

    it('has no select field on a variable that allows no log or trace source', () => {
      expect(() => expand('SELECT ${m.select}', [ONE_TABLE_METRICS])).toThrow(
        "'${m.select}' reads a field $m doesn't have.",
      );
    });
  });

  describe('metric sources', () => {
    it('has no bare or table field on a variable that allows only metric sources', () => {
      const unselected = sourceVariable('m', undefined, [SourceKind.Metric]);
      for (const variable of [unselected, ONE_TABLE_METRICS]) {
        expect(() => expand('FROM $m', [variable])).toThrow(
          "'$m' reads a field $m doesn't have.",
        );
        expect(() => expand('FROM ${m.table}', [variable])).toThrow(
          "'${m.table}' reads a field $m doesn't have.",
        );
      }
    });

    it('requires the table to be named even when only one is configured', () => {
      const mixed = metricVariable(
        { [MetricsDataType.Gauge]: 'otel_metrics_gauge' },
        [SourceKind.Log, SourceKind.Metric],
      );
      const message =
        "can't render for the selected data source. Use one of: ${m.table.gauge}, ${m.database}, ${m.name}, ${m.id}.";
      expect(() => expand('FROM $m', [mixed])).toThrow(`'$m' ${message}`);
      expect(() => expand('FROM ${m.table}', [mixed])).toThrow(
        `'\${m.table}' ${message}`,
      );
    });

    it('renders no table for a metric source with no tables configured', () => {
      const mixed = metricVariable({}, [SourceKind.Log, SourceKind.Metric]);
      expect(() => expand('FROM $m', [mixed])).toThrow(
        "'$m' can't render for the selected data source.",
      );
    });

    it('picks a named table', () => {
      expect(expand('FROM ${m.table.sum}', [MANY_TABLE_METRICS])).toBe(
        'FROM `otel_metrics_sum`',
      );
      expect(
        expand('FROM ${m.table.exponential_histogram}', [MANY_TABLE_METRICS]),
      ).toBe('FROM `otel_metrics_exp`');
    });

    it('rejects a table the source does not configure, listing the fields that render', () => {
      expect(() =>
        expand('FROM ${m.table.histogram}', [ONE_TABLE_METRICS]),
      ).toThrow(
        "'${m.table.histogram}' can't render for the selected data source. Use one of: " +
          '${m.table.gauge}, ${m.database}, ${m.name}, ${m.id}.',
      );
    });

    it('rejects a metric table on a selected non-metric source', () => {
      const mixed = sourceVariable('src', LOGS_SOURCE, [
        SourceKind.Log,
        SourceKind.Metric,
      ]);
      expect(() => expand('FROM ${src.table.gauge}', [mixed])).toThrow(
        "'${src.table.gauge}' can't render for the selected data source.",
      );
    });

    it('has no metric table fields on a variable that allows no metric source', () => {
      expect(() => expand('FROM ${src.table.gauge}', [LOGS])).toThrow(
        "'${src.table.gauge}' reads a field $src doesn't have.",
      );
    });
  });
});

describe('connection variable references', () => {
  it('expands to the connection name', () => {
    expect(expand('$conn', [CONNECTION])).toBe("'Prod'");
    expect(expand('${conn.name}', [CONNECTION], 'markdown')).toBe('Prod');
  });

  it('expands the connection id', () => {
    expect(expand('${conn.id}', [CONNECTION])).toBe("'selected'");
  });

  it('renders nothing while unselected', () => {
    expect(expand('$conn', [connectionVariable('conn', undefined)])).toBe('');
  });

  it('rejects a field a connection does not have', () => {
    expect(() => expand('${conn.table}', [CONNECTION])).toThrow(
      "'${conn.table}' reads a field $conn doesn't have. Expected one of: $conn, ${conn.name}, ${conn.id}.",
    );
  });
});

describe('fields on a value variable', () => {
  it('are rejected', () => {
    expect(() => expand('${svc.table}', [SERVICE])).toThrow(
      VariableFieldReferenceError,
    );
  });
});

describe('variable macros on a reference variable', () => {
  it.each(['$__filter(SourceName, $src)', '$__conditionalAll(1 = 1, $src)'])(
    'reject %s',
    template => {
      expect(() => expand(template, [LOGS])).toThrow(MacroExpansionError);
    },
  );
});

describe('getReferenceFieldReferences', () => {
  const references = (variable: ChartVariable) =>
    variable.reference
      ? getReferenceFieldReferences(variable.name, variable.reference).map(
          ({ reference }) => reference,
        )
      : [];

  it('offers every field while nothing is selected', () => {
    expect(
      references(
        sourceVariable('m', undefined, [SourceKind.Log, SourceKind.Metric]),
      ),
    ).toContain('${m.table.summary}');
  });

  it('offers only the fields the selection renders', () => {
    expect(references(MANY_TABLE_METRICS)).toEqual([
      '${m.table.gauge}',
      '${m.table.sum}',
      '${m.table.exponential_histogram}',
      '${m.database}',
      '${m.name}',
      '${m.id}',
    ]);
  });
});

describe('getVariableReferences', () => {
  it('reports the field path', () => {
    expect(getVariableReferences('${src.table.gauge:sqlidentifier}')).toEqual([
      expect.objectContaining({
        name: 'src',
        path: ['table', 'gauge'],
        format: 'sqlidentifier',
      }),
    ]);
  });
});

describe('validateVariableReferencesInTemplate with reference variables', () => {
  const validate = (template: string, language: TemplateLanguage = 'sql') =>
    validateVariableReferencesInTemplate(template, [LOGS, CONNECTION], {
      language,
    });

  it('accepts a valid reference without the value-variable warnings', () => {
    expect(validate('SELECT * FROM $src WHERE x = ${src.name}')).toEqual({
      errors: [],
      warnings: [],
    });
  });

  it('reports an unknown field', () => {
    expect(validate('SELECT ${src.columns}').errors).toEqual([
      expect.stringContaining(
        "'${src.columns}' reads a field $src doesn't have",
      ),
    ]);
  });

  it('reports a quoted name', () => {
    expect(validate("WHERE n = '${src.name}'").errors).toEqual([
      '${src.name} is wrapped in quotes, but the sqlstring format already quotes the value. Remove the quotes, or use ${src.name:csv} inside them.',
    ]);
  });

  it.each([
    ["WHERE t = '${src.table}'", '${src.table}', '${src.table:csv}'],
    ["WHERE t = '$src'", '$src', '${src:csv}'],
    ["WHERE s = '${svc:sqlidentifier}'", '${svc:sqlidentifier}', '${svc:csv}'],
  ])('reports a quoted identifier in %s', (template, reference, suggestion) => {
    expect(
      validateVariableReferencesInTemplate(template, [LOGS, SERVICE], {
        language: 'sql',
      }).errors,
    ).toEqual([
      `${reference} is wrapped in quotes, but the sqlidentifier format renders a backtick-quoted identifier. Remove the quotes, or use ${suggestion} inside them.`,
    ]);
  });

  it('accepts a quoted identifier field in the csv format', () => {
    expect(validate("WHERE t = '${src.table:csv}'").errors).toEqual([]);
  });

  it('reports a quoted name while unselected', () => {
    expect(
      validateVariableReferencesInTemplate("WHERE n = '${src.name}'", [
        UNSELECTED_SOURCE,
      ]).errors,
    ).toHaveLength(1);
  });

  it('reports an unknown field in markdown', () => {
    expect(validate('${conn.database}', 'markdown').errors).toEqual([
      expect.stringContaining(
        "'${conn.database}' reads a field $conn doesn't have",
      ),
    ]);
  });

  it('reports a field on a value variable', () => {
    expect(
      validateVariableReferencesInTemplate('SELECT ${svc.table}', [SERVICE])
        .errors,
    ).toEqual([
      "'${svc.table}' reads a field, but $svc is not a data source or connection variable, so it has none.",
    ]);
  });

  it('reports a metric source reference that names no table', () => {
    expect(
      validateVariableReferencesInTemplate('FROM $m', [ONE_TABLE_METRICS])
        .errors,
    ).toEqual([expect.stringContaining("'$m' reads a field $m doesn't have")]);
  });

  it('reports a metric-only reference that names no table while unselected', () => {
    expect(
      validateVariableReferencesInTemplate('FROM ${m.table}', [
        sourceVariable('m', undefined, [SourceKind.Metric]),
      ]).errors,
    ).toEqual([
      expect.stringContaining("'${m.table}' reads a field $m doesn't have"),
    ]);
  });
});

describe('getEmptyDashboardVariables', () => {
  it('includes the reference variables, unselected', () => {
    const variables = getEmptyDashboardVariables([
      sourceFilter('src', [SourceKind.Log]),
      connectionFilter('conn'),
    ]);
    expect(variables.map(variable => variable.name)).toEqual(['src', 'conn']);
    expect(expand('FROM $src WHERE c = $conn', variables)).toBe(
      'FROM  WHERE c = ',
    );
  });
});
