import { ResolvedOptionRegex } from '@hyperdx/common-utils/dist/referenceVariableRegex';
import {
  DataSourceDashboardFilter as DataSourceFilter,
  SourceKind,
} from '@hyperdx/common-utils/dist/types';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  ConnectionDashboardFilter,
  DataSourceDashboardFilter,
} from '@/components/ReferenceVariableDashboardFilter';

jest.mock('@/source', () => ({
  useSources: () => ({ data: mockSources }),
}));
jest.mock('@/connection', () => ({
  useConnections: () => ({
    data: [
      { id: 'conn-b', name: 'Secondary' },
      { id: 'conn-a', name: 'Primary' },
    ],
  }),
}));

// Mantine's Combobox calls scrollIntoView when its dropdown opens; jsdom lacks it.
window.HTMLElement.prototype.scrollIntoView = jest.fn();

const makeSource = (
  id: string,
  name: string,
  kind: SourceKind,
  connection = 'conn-a',
) => ({ id, name, kind, connection });

const mockSources = [
  makeSource('logs-a', 'Logs A', SourceKind.Log),
  makeSource('logs-b', 'Logs B', SourceKind.Log),
  makeSource('logs-c', 'Logs C', SourceKind.Log, 'conn-b'),
  makeSource('traces', 'Traces', SourceKind.Trace),
];

const filter: DataSourceFilter = {
  id: 'ds',
  type: 'DATA_SOURCE',
  name: 'Logs source',
  variableName: 'logs',
  allowedSourceKinds: [SourceKind.Log],
  minSelections: 1,
  maxSelections: 1,
  isBroadcastEnabled: false,
  isVariableEnabled: true,
};

const renderFilter = (
  value: string | undefined,
  onChange = jest.fn(),
  overrides: Partial<DataSourceFilter> = {},
  pendingVariables?: string[],
) =>
  renderWithMantine(
    <DataSourceDashboardFilter
      filter={{ ...filter, ...overrides }}
      pendingVariables={pendingVariables}
      value={value}
      onChange={onChange}
      effect={{ hasEffect: true, tooltip: '' }}
      requiredTooltip="Required"
    />,
  );

const select = () => screen.getByTestId('dashboard-filter-select-Logs source');

describe('DataSourceDashboardFilter', () => {
  it('offers only sources of the allowed kinds and reports the picked one', async () => {
    const onChange = jest.fn();
    renderFilter(undefined, onChange);

    await userEvent.click(select());
    expect(await screen.findByText('Logs A')).toBeInTheDocument();
    expect(screen.queryByText('Traces')).not.toBeInTheDocument();

    await userEvent.click(screen.getByText('Logs B'));
    expect(onChange).toHaveBeenCalledWith('logs-b');
  });

  it('shows the selected source and no required caution', () => {
    renderFilter('logs-a');

    expect(select()).toHaveValue('Logs A');
    expect(
      screen.queryByTestId('dashboard-filter-required-Logs source'),
    ).not.toBeInTheDocument();
  });

  it('treats a selection it no longer offers as unselected', () => {
    renderFilter('traces');

    expect(select()).toHaveValue('');
    expect(
      screen.getByTestId('dashboard-filter-required-Logs source'),
    ).toBeInTheDocument();
  });

  it('offers only the sources on its connection', async () => {
    renderFilter(undefined, jest.fn(), { connection: 'conn-b' });

    await userEvent.click(select());
    expect(await screen.findByText('Logs C')).toBeInTheDocument();
    expect(screen.queryByText('Logs A')).not.toBeInTheDocument();
  });

  it('flags a connection variable it is waiting on', () => {
    renderFilter(undefined, jest.fn(), { connection: '$conn' }, ['conn']);

    expect(
      screen.getByTestId('dashboard-filter-pending-variable-Logs source'),
    ).toBeInTheDocument();
  });
});

describe('ConnectionDashboardFilter', () => {
  it('offers the connections and reports the picked one', async () => {
    const onChange = jest.fn();
    renderWithMantine(
      <ConnectionDashboardFilter
        filter={{
          id: 'c',
          type: 'CONNECTION',
          name: 'Cluster',
          variableName: 'conn',
          minSelections: 1,
          maxSelections: 1,
          isBroadcastEnabled: false,
          isVariableEnabled: true,
        }}
        value={undefined}
        onChange={onChange}
        effect={{ hasEffect: true, tooltip: '' }}
        requiredTooltip="Required"
      />,
    );

    await userEvent.click(
      screen.getByTestId('dashboard-filter-select-Cluster'),
    );
    await userEvent.click(await screen.findByText('Secondary'));
    expect(onChange).toHaveBeenCalledWith('conn-b');
  });
});

describe('option regex', () => {
  const renderWithRegex = (optionRegex: ResolvedOptionRegex) =>
    renderWithMantine(
      <DataSourceDashboardFilter
        filter={filter}
        value={undefined}
        onChange={jest.fn()}
        effect={{ hasEffect: true, tooltip: '' }}
        requiredTooltip="Required"
        optionRegex={optionRegex}
      />,
    );

  it('offers only the sources whose name matches', async () => {
    renderWithRegex({ kind: 'ready', regex: /B$/ });

    await userEvent.click(select());
    expect(await screen.findByText('Logs B')).toBeInTheDocument();
    expect(screen.queryByText('Logs A')).not.toBeInTheDocument();
  });

  it('flags the variables a pending regex waits on', () => {
    renderWithRegex({ kind: 'pending', variables: ['env'] });

    expect(
      screen.getByTestId('dashboard-filter-pending-variable-Logs source'),
    ).toBeInTheDocument();
  });

  it('flags "All" options it waits on as loading, not unselected', () => {
    renderWithRegex({ kind: 'loading', variables: ['env'] });

    expect(
      screen.getByTestId('dashboard-filter-loading-variable-Logs source'),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('dashboard-filter-pending-variable-Logs source'),
    ).not.toBeInTheDocument();
  });

  it('flags "All" options that failed to load', () => {
    renderWithRegex({
      kind: 'unavailable',
      variables: ['env'],
      message: 'Too many options.',
    });

    expect(
      screen.getByTestId('dashboard-filter-unavailable-variable-Logs source'),
    ).toBeInTheDocument();
  });

  it('flags a regex that does not compile', () => {
    renderWithRegex({ kind: 'invalid', message: 'Unterminated group' });

    expect(
      screen.getByTestId('dashboard-filter-invalid-regex-Logs source'),
    ).toBeInTheDocument();
  });

  it('offers only the connections whose name matches', async () => {
    renderWithMantine(
      <ConnectionDashboardFilter
        filter={{
          id: 'c',
          type: 'CONNECTION',
          name: 'Cluster',
          variableName: 'conn',
          minSelections: 1,
          maxSelections: 1,
          isBroadcastEnabled: false,
          isVariableEnabled: true,
        }}
        value={undefined}
        onChange={jest.fn()}
        effect={{ hasEffect: true, tooltip: '' }}
        requiredTooltip="Required"
        optionRegex={{ kind: 'ready', regex: /^Prim/ }}
      />,
    );

    await userEvent.click(
      screen.getByTestId('dashboard-filter-select-Cluster'),
    );
    expect(await screen.findByText('Primary')).toBeInTheDocument();
    expect(screen.queryByText('Secondary')).not.toBeInTheDocument();
  });
});

describe('autoSelectOnlyOption', () => {
  const renderAutoSelect = (
    props: Partial<React.ComponentProps<typeof DataSourceDashboardFilter>>,
  ) => {
    const onChange = jest.fn();
    renderWithMantine(
      <DataSourceDashboardFilter
        filter={filter}
        value={undefined}
        onChange={onChange}
        effect={{ hasEffect: true, tooltip: '' }}
        requiredTooltip="Required"
        autoSelectOnlyOption
        {...props}
      />,
    );
    return onChange;
  };
  const onlyLogsB: ResolvedOptionRegex = { kind: 'ready', regex: /B$/ };

  it('selects the only source its regex offers', () => {
    expect(renderAutoSelect({ optionRegex: onlyLogsB })).toHaveBeenCalledWith(
      'logs-b',
    );
  });

  it('replaces a selection it no longer offers', () => {
    expect(
      renderAutoSelect({ optionRegex: onlyLogsB, value: 'logs-a' }),
    ).toHaveBeenCalledWith('logs-b');
  });

  it.each<
    [string, Partial<React.ComponentProps<typeof DataSourceDashboardFilter>>]
  >([
    ['the variable has not opted in', { autoSelectOnlyOption: false }],
    ['the source is already selected', { value: 'logs-b' }],
    ['several sources are offered', { optionRegex: undefined }],
    [
      'its regex is waiting on a variable',
      { optionRegex: { kind: 'pending', variables: ['env'] } },
    ],
    [
      'its regex is waiting on "All" options, with one source on the connection',
      {
        filter: { ...filter, connection: 'conn-b' },
        optionRegex: { kind: 'loading', variables: ['env'] },
      },
    ],
  ])('does not select when %s', (_case, props) => {
    expect(
      renderAutoSelect({ optionRegex: onlyLogsB, ...props }),
    ).not.toHaveBeenCalled();
  });

  it('selects the only connection its regex offers', () => {
    const onChange = jest.fn();
    renderWithMantine(
      <ConnectionDashboardFilter
        filter={{
          id: 'c',
          type: 'CONNECTION',
          name: 'Cluster',
          variableName: 'conn',
          minSelections: 1,
          maxSelections: 1,
          isBroadcastEnabled: false,
          isVariableEnabled: true,
        }}
        value={undefined}
        onChange={onChange}
        effect={{ hasEffect: true, tooltip: '' }}
        requiredTooltip="Required"
        optionRegex={{ kind: 'ready', regex: /^Primary$/ }}
        autoSelectOnlyOption
      />,
    );

    expect(onChange).toHaveBeenCalledWith('conn-a');
  });
});
