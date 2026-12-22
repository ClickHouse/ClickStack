import { useForm } from 'react-hook-form';
import { DashboardFilter, SourceKind } from '@hyperdx/common-utils/dist/types';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { DataSourceFilterEditForm } from '@/components/DashboardFiltersModal/DataSourceFilterEditForm';
import {
  FilterFormValues,
  toFormValues,
  toSavedFilter,
} from '@/components/DashboardFiltersModal/filterFormState';

jest.mock('@/source', () => ({ useSources: () => ({ data: [] }) }));
jest.mock('@/connection', () => ({
  useConnections: () => ({ data: [{ id: 'conn-1', name: 'Primary' }] }),
}));

const NO_FILTERS: DashboardFilter[] = [];

function Harness({
  allowedSourceKinds,
  connection,
  onSave,
  otherFilters = NO_FILTERS,
}: {
  allowedSourceKinds: SourceKind[];
  connection?: string;
  onSave?: (values: FilterFormValues) => void;
  otherFilters?: DashboardFilter[];
}) {
  const { control, getValues, trigger } = useForm<FilterFormValues>({
    defaultValues: {
      ...toFormValues(),
      type: 'DATA_SOURCE',
      name: 'Logs source',
      variableName: 'logs',
      allowedSourceKinds,
      connection,
    },
  });
  return (
    <>
      <DataSourceFilterEditForm control={control} otherFilters={otherFilters} />
      <button type="button" onClick={() => onSave?.(getValues())}>
        Save
      </button>
      <button type="button" onClick={() => trigger()}>
        Validate
      </button>
    </>
  );
}

const warning = () => screen.queryByTestId('filter-mixed-source-kinds-warning');

describe('DataSourceFilterEditForm', () => {
  it('reports a loop closed by the connection on the connection field', async () => {
    const clusterFilter: DashboardFilter = {
      id: 'conn',
      type: 'CONNECTION',
      name: 'Cluster',
      variableName: 'cluster',
      optionsFilter: {
        type: 'regex',
        pattern: '${logs.name}',
        target: 'label',
      },
      minSelections: 1,
      maxSelections: 1,
      isBroadcastEnabled: false,
      isVariableEnabled: true,
    };
    renderWithMantine(
      <Harness
        allowedSourceKinds={[SourceKind.Log]}
        connection="$cluster"
        otherFilters={[clusterFilter]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Validate' }));

    expect(
      await screen.findByText(
        'This variable would depend on its own selection',
      ),
    ).toBeInTheDocument();
  });

  it('warns when the kinds support different chart options', () => {
    renderWithMantine(
      <Harness allowedSourceKinds={[SourceKind.Log, SourceKind.Metric]} />,
    );
    expect(warning()).toBeInTheDocument();
  });

  it('does not warn for kinds that charts treat alike', () => {
    renderWithMantine(
      <Harness allowedSourceKinds={[SourceKind.Log, SourceKind.Trace]} />,
    );
    expect(warning()).not.toBeInTheDocument();
  });

  it('saves no connection once the connection is cleared', async () => {
    const onSave = jest.fn();
    renderWithMantine(
      <Harness
        allowedSourceKinds={[SourceKind.Log]}
        connection="conn-1"
        onSave={onSave}
      />,
    );

    const input = screen.getByTestId('filter-data-source-connection-input');
    expect(input).toHaveValue('Primary');
    const clearButton = input.parentElement?.querySelector('button');
    if (!clearButton) throw new Error('Expected a clear button');
    await userEvent.click(clearButton);
    expect(input).toHaveValue('');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(toSavedFilter(onSave.mock.calls[0][0])).toMatchObject({
      connection: undefined,
    });
  });
});
