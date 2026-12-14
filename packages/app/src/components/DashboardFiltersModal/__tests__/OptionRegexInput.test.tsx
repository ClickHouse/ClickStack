import { useForm } from 'react-hook-form';
import { DashboardFilter, SourceKind } from '@hyperdx/common-utils/dist/types';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  FilterFormValues,
  toFormValues,
} from '@/components/DashboardFiltersModal/filterFormState';
import { OptionRegexInput } from '@/components/DashboardFiltersModal/OptionRegexInput';

const connectionFilter: DashboardFilter = {
  id: 'conn',
  type: 'CONNECTION',
  name: 'Cluster',
  variableName: 'cluster',
  regex: '${logs.name}',
  minSelections: 1,
  maxSelections: 1,
  isBroadcastEnabled: false,
  isVariableEnabled: true,
};

const NO_FILTERS: DashboardFilter[] = [];

function Harness({
  otherFilters = NO_FILTERS,
}: {
  otherFilters?: DashboardFilter[];
}) {
  const { control, trigger } = useForm<FilterFormValues>({
    defaultValues: {
      ...toFormValues(),
      type: 'DATA_SOURCE',
      name: 'Logs source',
      variableName: 'logs',
      allowedSourceKinds: [SourceKind.Log],
      connection: '$cluster',
    },
  });
  return (
    <>
      <OptionRegexInput
        control={control}
        otherFilters={otherFilters}
        noun="sources"
      />
      <button type="button" onClick={() => trigger('regex')}>
        Validate
      </button>
    </>
  );
}

const typeAndValidate = async (regex: string) => {
  await userEvent.type(screen.getByTestId('filter-option-regex-input'), regex);
  await userEvent.click(screen.getByRole('button', { name: 'Validate' }));
};

describe('OptionRegexInput', () => {
  it('accepts a regex referencing other variables', async () => {
    renderWithMantine(<Harness />);
    await typeAndValidate('^$env-');

    expect(screen.queryByText(/Invalid regex/)).not.toBeInTheDocument();
  });

  it('rejects a regex that does not compile', async () => {
    renderWithMantine(<Harness />);
    await typeAndValidate('^(prod');

    expect(await screen.findByText(/Invalid regex/)).toBeInTheDocument();
  });

  it('rejects a regex that makes the variable depend on itself', async () => {
    renderWithMantine(<Harness otherFilters={[connectionFilter]} />);
    await typeAndValidate('^prod');

    expect(
      await screen.findByText(
        'This variable would depend on its own selection',
      ),
    ).toBeInTheDocument();
  });
});
