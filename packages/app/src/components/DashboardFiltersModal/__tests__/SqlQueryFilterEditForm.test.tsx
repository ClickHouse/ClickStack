import { RegisterOptions, useForm } from 'react-hook-form';
import {
  ChartVariable,
  DashboardFilter,
  SourceKind,
  TSource,
} from '@hyperdx/common-utils/dist/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  FilterFormControl,
  FilterFormValues,
  toFormValues,
} from '@/components/DashboardFiltersModal/filterFormState';
import { SqlQueryFilterEditForm } from '@/components/DashboardFiltersModal/SqlQueryFilterEditForm';
import { ReferenceVariablesProvider } from '@/components/sourceSelectUtils';
import { SqlVariablesProvider } from '@/components/SQLEditor/variableCompletions';
import { UnavailableVariable } from '@/hooks/allOptionsOutcomes';

const mockUseSqlQueryFilterValues = jest.fn();
const mockUseSqlQueryFilterGeneratedSql = jest.fn();
const mockCompletionLabels: string[] = [];
const mockTables: string[] = [];
let mockSources: TSource[] = [];

const logSource = (id: string, connection: string): TSource => ({
  id,
  name: id,
  kind: SourceKind.Log,
  connection,
  from: { databaseName: 'default', tableName: 'otel_logs' },
  timestampValueExpression: 'Timestamp',
  defaultTableSelectExpression: '',
});

jest.mock('@/source', () => ({
  ...jest.requireActual('@/source'),
  useSources: () => ({ data: mockSources }),
}));
jest.mock('@/components/SourceSelect', () => ({
  SourceSelectControlled: ({
    control,
    name,
    disabled,
  }: {
    control: FilterFormControl;
    name: 'source';
    disabled?: boolean;
  }) => (
    <input
      data-testid="source-input"
      disabled={disabled}
      {...control.register(name)}
    />
  ),
}));

jest.mock('@/hooks/useSqlQueryFilterValues', () => ({
  SQL_QUERY_FILTER_VALUES_QUERY_KEY: 'sql-values',
  useSqlQueryFilterValues: (...args: unknown[]) =>
    mockUseSqlQueryFilterValues(...args),
}));
jest.mock('@/hooks/useSqlQueryFilterGeneratedSql', () => ({
  useSqlQueryFilterGeneratedSql: (...args: unknown[]) =>
    mockUseSqlQueryFilterGeneratedSql(...args),
}));
// CodeMirror doesn't render meaningfully in jsdom.
jest.mock('@/components/ChartSQLPreview', () => ({
  SQLPreview: ({ data }: { data?: string }) => <pre>{data}</pre>,
}));
// The real selector fetches connections, and the real editor is CodeMirror;
// plain inputs bound to the same fields are enough to drive the preview.
jest.mock('@/components/ConnectionSelect', () => ({
  ConnectionSelectControlled: ({
    control,
    name,
  }: {
    control: FilterFormControl;
    name: 'connection';
  }) => <input data-testid="connection-input" {...control.register(name)} />,
}));
jest.mock('@/components/SQLEditor/SQLEditor', () => ({
  SQLEditorControlled: ({
    control,
    name,
    rules,
    additionalCompletions,
    tableConnections,
  }: {
    control: FilterFormControl;
    name: 'sqlTemplate';
    rules?: RegisterOptions<FilterFormValues, 'sqlTemplate'>;
    additionalCompletions?: { label: string }[];
    tableConnections?: {
      connectionId: string;
      databaseName: string;
      tableName: string;
    }[];
  }) => {
    mockCompletionLabels.splice(
      0,
      mockCompletionLabels.length,
      ...(additionalCompletions ?? []).map(c => c.label),
    );
    mockTables.splice(
      0,
      mockTables.length,
      ...(tableConnections ?? []).map(
        tc => `${tc.connectionId}:${tc.databaseName}.${tc.tableName}`,
      ),
    );
    return (
      <textarea data-testid="sql-input" {...control.register(name, rules)} />
    );
  },
}));

const valuesResult = ({
  values = [],
  error,
  isFetching = false,
}: {
  values?: string[];
  error?: string;
  isFetching?: boolean;
}) => ({
  data: new Map([['preview', { values, isLoading: false }]]),
  filterErrorMessages: new Map(error ? [['preview', error]] : []),
  isLoading: false,
  isFetching,
  isError: !!error,
});

const cloudVariable = { name: 'cloud', expression: 'cloud', values: [] };

const NO_REFERENCE_VALUES = new Map<string, string>();
const NO_FILTERS: DashboardFilter[] = [];
const DEFAULT_VARIABLES = [cloudVariable];
let queryClient: QueryClient;

type HarnessProps = {
  defaultValues?: Partial<FilterFormValues>;
  referenceValues?: Map<string, string>;
  otherFilters?: DashboardFilter[];
  variables?: ChartVariable[];
  unavailableVariables?: ReadonlyMap<string, UnavailableVariable>;
};

function Harness({
  defaultValues,
  referenceValues = NO_REFERENCE_VALUES,
  otherFilters = NO_FILTERS,
  variables = DEFAULT_VARIABLES,
  unavailableVariables,
}: HarnessProps) {
  const { control, handleSubmit, setValue } = useForm<FilterFormValues>({
    defaultValues: { ...toFormValues(), type: 'SQL_QUERY', ...defaultValues },
  });
  return (
    <QueryClientProvider client={queryClient}>
      <ReferenceVariablesProvider filters={[]} values={referenceValues}>
        <SqlVariablesProvider variables={variables}>
          <SqlQueryFilterEditForm
            control={control}
            setValue={setValue}
            otherFilters={otherFilters}
            unavailableVariables={unavailableVariables}
          />
          <button type="button" onClick={handleSubmit(() => {})}>
            Save
          </button>
        </SqlVariablesProvider>
      </ReferenceVariablesProvider>
    </QueryClientProvider>
  );
}

const renderForm = async (
  sql = 'SELECT env FROM envs',
  {
    connection = 'conn1',
    ...props
  }: HarnessProps & { connection?: string } = {},
) => {
  renderWithMantine(<Harness {...props} />);
  const user = userEvent.setup();
  await user.type(screen.getByTestId('connection-input'), connection);
  // `{` starts a user-event key descriptor, so it must be doubled.
  await user.type(screen.getByTestId('sql-input'), sql.replace(/{/g, '{{'));
  return user;
};

describe('SqlQueryFilterEditForm', () => {
  beforeEach(() => {
    queryClient = new QueryClient();
    mockSources = [];
    mockUseSqlQueryFilterValues.mockReset();
    mockUseSqlQueryFilterValues.mockReturnValue(
      valuesResult({ values: ['prod', 'dev'] }),
    );
    mockUseSqlQueryFilterGeneratedSql.mockReset();
    mockUseSqlQueryFilterGeneratedSql.mockReturnValue({ data: undefined });
  });

  it.each([false, true])(
    'explains SQL All dependencies with single-select=%s',
    isSingleSelect => {
      renderWithMantine(
        <Harness defaultValues={{ allowAll: false, isSingleSelect }} />,
      );

      const help = screen.getByText(/In this options query,/);
      expect(help).toBeVisible();
      expect(help).toHaveTextContent(
        '"All" on another filter gives every option that filter offers, and the dropdown waits for them to load. $__conditionalAll becomes 1=1 instead, without waiting.',
      );
    },
  );

  describe('with another filter offering "All"', () => {
    const sql = 'SELECT env FROM envs WHERE $__filter(cloud, $cloud)';
    const cloudFilter: DashboardFilter = {
      id: 'cloud-filter',
      type: 'SQL_QUERY',
      name: 'Cloud',
      connection: 'conn1',
      sqlTemplate: 'SELECT cloud FROM clouds WHERE $__filter(env, $env)',
      allowAll: true,
      isBroadcastEnabled: false,
      isVariableEnabled: true,
      variableName: 'cloud',
    };
    it('rejects a query that would form a loop with it', async () => {
      const user = await renderForm(sql, {
        defaultValues: { name: 'Env', variableName: 'env' },
        otherFilters: [cloudFilter],
      });

      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(
        await screen.findByText(
          'Cloud and Env reference each other in their options queries, which "All" doesn\'t support. Remove one of the references.',
        ),
      ).toBeInTheDocument();
    });

    it('accepts the same queries when neither filter offers "All"', async () => {
      const user = await renderForm(sql, {
        defaultValues: { name: 'Env', variableName: 'env' },
        otherFilters: [{ ...cloudFilter, allowAll: false }],
      });

      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(
        screen.queryByText(/reference each other/),
      ).not.toBeInTheDocument();
    });

    it('previews a discarded condition without waiting on its variables', async () => {
      const user = await renderForm(
        'SELECT env FROM envs WHERE $__conditionalAll(cloud IN ($cloud), $env)',
        {
          variables: [
            { ...cloudVariable, values: [], all: true },
            { name: 'env', values: ['prod'], all: true },
          ],
          unavailableVariables: new Map([
            ['cloud', { isLoading: false, message: 'Cloud query failed.' }],
          ]),
        },
      );

      await user.click(screen.getByTestId('filter-sql-preview-button'));

      expect(
        screen.queryByTestId('filter-sql-preview-unavailable'),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId('filter-sql-preview')).toHaveTextContent(
        '2 values',
      );
    });

    it('waits for the dashboard to load the options it uses', async () => {
      const user = await renderForm(sql, {
        variables: [{ ...cloudVariable, values: [], all: true }],
        unavailableVariables: new Map([
          [
            'cloud',
            { isLoading: true, message: 'Loading the options for Cloud…' },
          ],
        ]),
      });

      await user.click(screen.getByTestId('filter-sql-preview-button'));

      expect(
        screen.getByTestId('filter-sql-preview-unavailable'),
      ).toHaveTextContent('Loading the options for Cloud…');
      expect(
        screen.queryByTestId('filter-sql-preview'),
      ).not.toBeInTheDocument();
    });
  });

  it('suggests time macros but not source or interval macros', () => {
    renderWithMantine(<Harness />);

    expect(mockCompletionLabels).toContain('$__timeFilter');
    expect(
      mockCompletionLabels.filter(label =>
        /^\$__(sourceTable|filters|timeInterval|timeInterval_ms|interval_s)(\(|$)/.test(
          label,
        ),
      ),
    ).toEqual([]);
  });

  it("suggests the tables of the selected connection's sources", async () => {
    mockSources = [logSource('logs1', 'conn1'), logSource('logs2', 'conn2')];
    renderWithMantine(<Harness defaultValues={{ connection: 'conn1' }} />);

    expect(mockTables).toEqual(['conn1:default.otel_logs']);

    fireEvent.change(screen.getByTestId('connection-input'), {
      target: { value: 'conn2' },
    });

    await waitFor(() =>
      expect(mockTables).toEqual(['conn2:default.otel_logs']),
    );
  });

  it('suggests the tables of the connection a connection variable selects', () => {
    mockSources = [logSource('logs1', 'conn1'), logSource('logs2', 'conn2')];
    renderWithMantine(
      <Harness
        defaultValues={{ connection: '$conn' }}
        referenceValues={new Map([['conn', 'conn2']])}
      />,
    );

    expect(mockTables).toEqual(['conn2:default.otel_logs']);
  });

  it('accepts a query that references a known variable', async () => {
    const user = await renderForm(
      'SELECT env FROM envs WHERE $__filter(cloud, $cloud)',
    );

    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.queryByText(/unknown variable/)).not.toBeInTheDocument();
  });

  it.each([
    ['an unknown variable', 'SELECT env FROM envs WHERE $__filter(env, $own)'],
    ['a source macro', 'SELECT env FROM $__sourceTable'],
    ['an interval macro', 'SELECT $__interval_s FROM envs'],
  ])('rejects a query that uses %s', async (_, sql) => {
    const user = await renderForm(sql);

    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText(
        /unknown variable|cannot be used|no source is selected/,
      ),
    ).toBeInTheDocument();
  });

  describe('with a source', () => {
    const renderWithSource = async (sql: string) => {
      mockSources = [logSource('logs', 'conn1'), logSource('other', 'conn2')];
      renderWithMantine(
        <Harness defaultValues={{ connection: 'conn1', source: 'logs' }} />,
      );
      const user = userEvent.setup();
      await user.type(screen.getByTestId('sql-input'), sql);
      return user;
    };

    it('suggests and accepts the source macros', async () => {
      const user = await renderWithSource(
        'SELECT ServiceName FROM $__sourceTable WHERE $__filters',
      );

      expect(mockCompletionLabels).toContain('$__sourceTable');
      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(
        screen.queryByText(/no source is selected|cannot be used/),
      ).not.toBeInTheDocument();
    });

    it('previews with the source', async () => {
      const user = await renderWithSource(
        'SELECT ServiceName FROM $__sourceTable',
      );

      await user.click(screen.getByTestId('filter-sql-preview-button'));

      expect(mockUseSqlQueryFilterValues).toHaveBeenLastCalledWith(
        expect.objectContaining({
          filters: [expect.objectContaining({ source: 'logs' })],
        }),
      );
    });

    it('clears the source when the connection changes to one it is not on', async () => {
      await renderWithSource('SELECT 1');

      fireEvent.change(screen.getByTestId('connection-input'), {
        target: { value: 'conn2' },
      });

      await waitFor(() =>
        expect(screen.getByTestId('source-input')).toHaveValue(''),
      );
    });

    it('keeps the source when the connection becomes a variable', async () => {
      await renderWithSource('SELECT 1');

      fireEvent.change(screen.getByTestId('connection-input'), {
        target: { value: '$conn' },
      });

      expect(screen.getByTestId('connection-input')).toHaveValue('$conn');
      expect(screen.getByTestId('source-input')).toHaveValue('logs');
      expect(screen.getByTestId('source-input')).toBeEnabled();
    });

    it('keeps a connection variable when a source is picked', async () => {
      mockSources = [logSource('logs', 'conn1')];
      renderWithMantine(<Harness defaultValues={{ connection: '$conn' }} />);

      fireEvent.change(screen.getByTestId('source-input'), {
        target: { value: 'logs' },
      });

      expect(screen.getByTestId('source-input')).toHaveValue('logs');
      expect(screen.getByTestId('connection-input')).toHaveValue('$conn');
    });

    it('runs a new preview, not a re-run, when only the source changed', async () => {
      const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
      const user = await renderWithSource('SELECT 1');

      await user.click(screen.getByTestId('filter-sql-preview-button'));
      fireEvent.change(screen.getByTestId('source-input'), {
        target: { value: '' },
      });
      await user.click(screen.getByTestId('filter-sql-preview-button'));

      expect(invalidate).not.toHaveBeenCalled();
      expect(mockUseSqlQueryFilterValues).toHaveBeenLastCalledWith(
        expect.objectContaining({
          filters: [expect.objectContaining({ source: undefined })],
        }),
      );
    });

    it('clears a source of a kind the filter cannot use', async () => {
      mockSources = [
        {
          id: 'prom',
          name: 'prom',
          kind: SourceKind.Promql,
          connection: 'conn1',
          from: { databaseName: 'default', tableName: 'ts' },
          timestampValueExpression: 'Timestamp',
        },
      ];
      renderWithMantine(
        <Harness defaultValues={{ connection: 'conn1', source: 'prom' }} />,
      );

      await waitFor(() =>
        expect(screen.getByTestId('source-input')).toHaveValue(''),
      );
    });
  });

  it('shows the loader, not the last values, while a re-run fetches', async () => {
    mockUseSqlQueryFilterValues.mockReturnValue(
      valuesResult({ values: ['prod', 'dev'], isFetching: true }),
    );
    const user = await renderForm();

    await user.click(screen.getByTestId('filter-sql-preview-button'));

    expect(screen.getByTestId('filter-sql-preview')).toHaveTextContent(
      'Running query',
    );
    expect(
      screen.queryByTestId('filter-sql-preview-values'),
    ).not.toBeInTheDocument();
  });

  it('disables the preview until there is a connection and a query', async () => {
    renderWithMantine(<Harness />);

    expect(screen.getByTestId('filter-sql-preview-button')).toBeDisabled();
  });

  it('previews the values the query returns', async () => {
    const user = await renderForm();

    expect(screen.queryByTestId('filter-sql-preview')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('filter-sql-preview-button'));

    expect(screen.getByTestId('filter-sql-preview')).toHaveTextContent(
      '2 values',
    );
    expect(screen.getByTestId('filter-sql-preview-values')).toHaveTextContent(
      /^prod, dev$/,
    );
    expect(mockUseSqlQueryFilterValues).toHaveBeenLastCalledWith(
      expect.objectContaining({
        filters: [
          expect.objectContaining({
            connection: 'conn1',
            sqlTemplate: 'SELECT env FROM envs',
          }),
        ],
      }),
    );
  });

  it('re-runs the same query when previewed again', async () => {
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
    const user = await renderForm();

    await user.click(screen.getByTestId('filter-sql-preview-button'));
    expect(invalidate).not.toHaveBeenCalled();

    await user.click(screen.getByTestId('filter-sql-preview-button'));
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ['sql-values', 'conn1'],
    });
  });

  it('previews a connection variable as the connection it selects', async () => {
    const user = await renderForm(undefined, {
      connection: '$conn',
      referenceValues: new Map([['conn', 'conn2']]),
    });

    await user.click(screen.getByTestId('filter-sql-preview-button'));

    expect(mockUseSqlQueryFilterValues).toHaveBeenLastCalledWith(
      expect.objectContaining({
        filters: [expect.objectContaining({ connection: 'conn2' })],
      }),
    );
  });

  it('disables the preview while a connection variable has no value', async () => {
    await renderForm(undefined, { connection: '$conn' });

    expect(screen.getByTestId('filter-sql-preview-button')).toBeDisabled();
    expect(
      screen.getByText('Select a value for $conn to preview'),
    ).toBeInTheDocument();
  });

  describe('with a source variable', () => {
    const renderWithSourceVariable = async (
      sql: string,
      referenceValues?: Map<string, string>,
    ) => {
      mockSources = [logSource('logs', 'conn1')];
      renderWithMantine(
        <Harness
          defaultValues={{ connection: '$conn', source: '$logs' }}
          referenceValues={referenceValues}
        />,
      );
      const user = userEvent.setup();
      await user.type(screen.getByTestId('sql-input'), sql);
      return user;
    };

    it('accepts the source macros and keeps both variables', async () => {
      const user = await renderWithSourceVariable(
        'SELECT ServiceName FROM $__sourceTable WHERE $__filters',
      );

      expect(mockCompletionLabels).toContain('$__sourceTable');
      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(
        screen.queryByText(/no source is selected|cannot be used/),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId('source-input')).toHaveValue('$logs');
      expect(screen.getByTestId('connection-input')).toHaveValue('$conn');
    });

    it('previews as the source and connection the variables select', async () => {
      const user = await renderWithSourceVariable(
        'SELECT ServiceName FROM $__sourceTable',
        new Map([
          ['conn', 'conn1'],
          ['logs', 'logs'],
        ]),
      );

      await user.click(screen.getByTestId('filter-sql-preview-button'));

      expect(mockUseSqlQueryFilterValues).toHaveBeenLastCalledWith(
        expect.objectContaining({
          filters: [
            expect.objectContaining({ connection: 'conn1', source: 'logs' }),
          ],
        }),
      );
    });

    it('disables the preview while the variables have no value', async () => {
      await renderWithSourceVariable('SELECT 1');

      expect(screen.getByTestId('filter-sql-preview-button')).toBeDisabled();
      expect(
        screen.getByText('Select a value for $conn and $logs to preview'),
      ).toBeInTheDocument();
    });
  });

  it('lists the first twenty values and counts the rest', async () => {
    mockUseSqlQueryFilterValues.mockReturnValue(
      valuesResult({ values: Array.from({ length: 25 }, (_, i) => `v${i}`) }),
    );
    const user = await renderForm();

    await user.click(screen.getByTestId('filter-sql-preview-button'));

    const list = screen.getByTestId('filter-sql-preview-values');
    expect(list).toHaveTextContent(/^v0, v1, .*, v19, and 5 more$/);
    expect(list).not.toHaveTextContent('v20');
  });

  it('truncates a long value and keeps it whole in its title', async () => {
    const long = 'eu-west-1-production-blue';
    mockUseSqlQueryFilterValues.mockReturnValue(
      valuesResult({ values: [long, 'exactly-twenty-chars'] }),
    );
    const user = await renderForm();

    await user.click(screen.getByTestId('filter-sql-preview-button'));

    expect(screen.getByTestId('filter-sql-preview-values')).toHaveTextContent(
      'eu-west-1-production…, exactly-twenty-chars',
    );
    expect(screen.getByTitle(long)).toBeInTheDocument();
  });

  it("shows the query's error", async () => {
    mockUseSqlQueryFilterValues.mockReturnValue(
      valuesResult({ error: 'Unknown table default.envs' }),
    );
    const user = await renderForm();

    await user.click(screen.getByTestId('filter-sql-preview-button'));

    expect(screen.getByTestId('filter-sql-preview')).toHaveTextContent(
      'Unknown table default.envs',
    );
  });

  describe('generated SQL', () => {
    const sql = 'SELECT env FROM envs WHERE $__filter(cloud, $cloud)';
    const generated = 'SELECT env FROM envs WHERE (1=1)';

    it('shows the previewed SQL with its variables filled in', async () => {
      mockUseSqlQueryFilterGeneratedSql.mockReturnValue({ data: generated });
      const user = await renderForm(sql);

      expect(
        screen.queryByTestId('filter-sql-generated-sql'),
      ).not.toBeInTheDocument();
      await user.click(screen.getByTestId('filter-sql-preview-button'));

      expect(screen.getByTestId('filter-sql-generated-sql')).toHaveTextContent(
        generated,
      );
      expect(mockUseSqlQueryFilterGeneratedSql).toHaveBeenLastCalledWith(
        expect.objectContaining({
          filter: expect.objectContaining({
            connection: 'conn1',
            sqlTemplate: sql,
          }),
          variables: [cloudVariable],
        }),
      );
    });

    it('shows it when the values query fails', async () => {
      mockUseSqlQueryFilterValues.mockReturnValue(
        valuesResult({ error: 'Unknown table default.envs' }),
      );
      mockUseSqlQueryFilterGeneratedSql.mockReturnValue({ data: generated });
      const user = await renderForm(sql);

      await user.click(screen.getByTestId('filter-sql-preview-button'));

      expect(screen.getByTestId('filter-sql-generated-sql')).toHaveTextContent(
        generated,
      );
    });
  });
});
