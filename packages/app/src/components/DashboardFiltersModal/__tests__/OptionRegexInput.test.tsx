import { useForm } from 'react-hook-form';
import {
  ChartVariable,
  DashboardFilter,
  SourceKind,
} from '@hyperdx/common-utils/dist/types';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  FilterFormValues,
  toFormValues,
} from '@/components/DashboardFiltersModal/filterFormState';
import { OptionRegexInput } from '@/components/DashboardFiltersModal/OptionRegexInput';

jest.mock('@/source', () => ({
  useSources: () => ({
    data: [
      { id: 's1', name: 'prod logs', kind: 'log', connection: 'c1' },
      { id: 's2', name: 'Prod traces', kind: 'trace', connection: 'c1' },
      { id: 's3', name: 'dev logs', kind: 'log', connection: 'c2' },
    ],
  }),
}));
jest.mock('@/connection', () => ({
  useConnections: () => ({ data: [{ id: 'c1', name: 'Primary' }] }),
}));
// CodeMirror doesn't run in jsdom; RegexInput has its own tests
jest.mock('@/components/RegexInput/RegexInput', () => ({
  __esModule: true,
  default: ({
    value,
    onChange,
    onBlur,
    completions,
    rightSection,
    'data-testid': testId,
  }: {
    value: string;
    onChange: (value: string) => void;
    onBlur?: () => void;
    completions: { label: string }[];
    rightSection?: React.ReactNode;
    'data-testid'?: string;
  }) => (
    <div>
      <input
        data-testid={testId}
        data-completions={completions.map(({ label }) => label).join(' ')}
        value={value}
        onChange={e => onChange(e.target.value)}
        onBlur={onBlur}
      />
      {rightSection}
    </div>
  ),
}));

const connectionFilter: DashboardFilter = {
  id: 'conn',
  type: 'CONNECTION',
  name: 'Cluster',
  variableName: 'cluster',
  optionsFilter: { type: 'regex', pattern: '${logs.name}', target: 'label' },
  minSelections: 1,
  maxSelections: 1,
  isBroadcastEnabled: false,
  isVariableEnabled: true,
};

const NO_FILTERS: DashboardFilter[] = [];

function Harness({
  otherFilters = NO_FILTERS,
  connection = '',
  variables,
  unavailableVariables,
}: {
  otherFilters?: DashboardFilter[];
  connection?: string;
  variables?: ChartVariable[];
  unavailableVariables?: ReadonlyMap<
    string,
    { isLoading: boolean; message: string }
  >;
}) {
  const { control, trigger } = useForm<FilterFormValues>({
    defaultValues: {
      ...toFormValues(),
      type: 'DATA_SOURCE',
      name: 'Logs source',
      variableName: 'logs',
      allowedSourceKinds: [SourceKind.Log, SourceKind.Trace],
      connection,
    },
  });
  return (
    <>
      <OptionRegexInput
        control={control}
        otherFilters={otherFilters}
        target="sources"
        variables={variables}
        unavailableVariables={unavailableVariables}
      />
      <button type="button" onClick={() => trigger('regex')}>
        Validate
      </button>
    </>
  );
}

const typeRegex = (regex: string) =>
  userEvent.type(screen.getByTestId('filter-option-regex-input'), regex);

const typeAndValidate = async (regex: string) => {
  await typeRegex(regex);
  await userEvent.click(screen.getByRole('button', { name: 'Validate' }));
};

const preview = () => screen.getByTestId('filter-option-regex-preview');

describe('OptionRegexInput', () => {
  it('accepts a regex referencing other variables', async () => {
    renderWithMantine(
      <Harness variables={[{ name: 'env', values: ['prod'] }]} />,
    );
    await typeAndValidate('^$env-');

    expect(screen.queryByText(/Invalid regex/)).not.toBeInTheDocument();
  });

  it('rejects a regex that does not compile, saying so once', async () => {
    renderWithMantine(<Harness />);
    await typeAndValidate('^(prod');

    expect(await screen.findAllByText(/Invalid regex/)).toHaveLength(1);
    expect(
      screen.queryByTestId('filter-option-regex-preview'),
    ).not.toBeInTheDocument();
  });

  it('rejects a regex that makes the variable depend on itself', async () => {
    renderWithMantine(<Harness otherFilters={[connectionFilter]} />);
    // user-event reads `{{` as a literal brace
    await typeAndValidate('^${{cluster.name}');

    expect(
      await screen.findByText(
        'This variable would depend on its own selection',
      ),
    ).toBeInTheDocument();
  });

  it('rejects a reference to an unknown variable', async () => {
    renderWithMantine(
      <Harness variables={[{ name: 'env', values: ['dev'] }]} />,
    );
    await typeAndValidate('^$evn');

    expect(await screen.findByText(/unknown variable/)).toBeInTheDocument();
  });

  it('says when it waits for "All" options to load', async () => {
    renderWithMantine(
      <Harness
        variables={[{ name: 'env', values: [], all: true }]}
        unavailableVariables={
          new Map([['env', { isLoading: true, message: '' }]])
        }
      />,
    );
    await typeRegex('^$env');

    expect(preview()).toHaveTextContent('Loading the options of $env');
  });

  it('says when no options fit the other settings', async () => {
    renderWithMantine(<Harness connection="c-none" />);
    await typeRegex('^prod');

    expect(preview()).toHaveTextContent('No sources fit the settings above');
  });

  it('shows only the input until a regex is entered or help is opened', async () => {
    renderWithMantine(<Harness />);

    expect(
      screen.queryByTestId('filter-option-regex-preview'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('filter-option-regex-examples'),
    ).not.toBeInTheDocument();

    await userEvent.click(
      screen.getByTestId('filter-option-regex-examples-button'),
    );
    expect(
      await screen.findByTestId('filter-option-regex-examples'),
    ).toHaveTextContent('Wrap the regex in slashes to match case');
  });

  it('previews matches, ignoring case unless written as /regex/', async () => {
    renderWithMantine(<Harness />);
    await typeRegex('^prod');

    expect(preview()).toHaveTextContent(
      'Matches 2 of 3 sources: prod logs, Prod traces',
    );

    await userEvent.clear(screen.getByTestId('filter-option-regex-input'));
    await typeRegex('/^prod/');
    expect(preview()).toHaveTextContent('Matches 1 of 3 sources: prod logs');
  });

  it("previews with the other variables' current selections", async () => {
    renderWithMantine(
      <Harness variables={[{ name: 'env', values: ['dev'] }]} />,
    );
    await typeRegex('^$env ');

    expect(preview()).toHaveTextContent('Matches 1 of 3 sources: dev logs');
    expect(
      screen.getByTestId('filter-option-regex-values-used'),
    ).toHaveTextContent('With $env = "dev", the regex is ^dev');
  });

  it('says when a variable it reads has no value, and so matches anything', async () => {
    renderWithMantine(<Harness variables={[{ name: 'env', values: [] }]} />);
    await typeRegex('^$env');

    expect(preview()).toHaveTextContent('Matches 3 of 3 sources');
    expect(
      screen.getByTestId('filter-option-regex-values-used'),
    ).toHaveTextContent('With $env empty, the regex is ^.*');
  });

  it("suggests the dashboard's variables in their regex forms", () => {
    renderWithMantine(
      <Harness variables={[{ name: 'env', values: ['dev'] }]} />,
    );

    expect(
      screen
        .getByTestId('filter-option-regex-input')
        .getAttribute('data-completions')
        ?.split(' '),
    ).toEqual(['$env', '${env}', '${env:regex}', '${env:csv}']);
  });

  it('names no values for a regex that reads no variables', async () => {
    renderWithMantine(<Harness />);
    await typeRegex('^prod');

    expect(
      screen.queryByTestId('filter-option-regex-values-used'),
    ).not.toBeInTheDocument();
  });

  it('says when nothing matches', async () => {
    renderWithMantine(<Harness />);
    await typeRegex('^staging');

    expect(preview()).toHaveTextContent('None of the 3 sources match.');
  });

  it('asks for a selection on a connection variable it is limited to', async () => {
    renderWithMantine(<Harness connection="$cluster" />);
    await typeRegex('^prod');

    expect(preview()).toHaveTextContent(
      'Select $cluster on the dashboard to preview which sources match.',
    );
  });
});
