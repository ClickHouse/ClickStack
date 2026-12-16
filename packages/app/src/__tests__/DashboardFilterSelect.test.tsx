import { DashboardFilter } from '@hyperdx/common-utils/dist/types';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { FilterCaution } from '@/components/DashboardFilterLabel';
import { DashboardFilterSelect } from '@/DashboardFilters';

// Mantine's Combobox calls scrollIntoView when its dropdown opens; jsdom lacks it.
window.HTMLElement.prototype.scrollIntoView = jest.fn();

const filter: DashboardFilter = {
  id: 'env',
  type: 'STATIC_LIST',
  name: 'Environment',
  options: ['prod', 'staging'],
  allowAll: true,
  isBroadcastEnabled: false,
  isVariableEnabled: true,
  variableName: 'env',
};

const renderSelect = (
  props: Partial<React.ComponentProps<typeof DashboardFilterSelect>> = {},
) => {
  renderWithMantine(
    <DashboardFilterSelect
      filter={filter}
      onChange={jest.fn()}
      value={[]}
      values={['prod', 'staging']}
      {...props}
    />,
  );
  return userEvent.setup();
};

describe('DashboardFilterSelect', () => {
  it('explains the filter effect and offers "All" by default', async () => {
    const user = renderSelect();

    await user.hover(screen.getByTestId('dashboard-filter-help-Environment'));
    expect(
      await screen.findByText('Available as variable ($env)'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('textbox'));
    expect(await screen.findByText('All')).toBeInTheDocument();
  });

  it('shows the given effect instead of the derived one', async () => {
    const user = renderSelect({
      effect: { hasEffect: true, tooltip: 'Filters the cluster' },
    });

    await user.hover(screen.getByTestId('dashboard-filter-help-Environment'));
    expect(await screen.findByText('Filters the cluster')).toBeInTheDocument();
    expect(screen.queryByText('Available as variable ($env)')).toBeNull();
  });

  it('locks the dropdown and explains why', async () => {
    const user = renderSelect({ disabledReason: 'Select a cluster first' });

    expect(screen.getByRole('textbox')).toBeDisabled();
    await user.hover(
      screen.getByTestId('dashboard-filter-blocked-Environment'),
    );
    expect(
      await screen.findByText('Select a cluster first'),
    ).toBeInTheDocument();
  });

  it('is enabled without a disabled reason', () => {
    renderSelect();

    expect(screen.getByRole('textbox')).toBeEnabled();
    expect(
      screen.queryByTestId('dashboard-filter-blocked-Environment'),
    ).toBeNull();
  });

  it('withholds "All" when it cannot be selected', async () => {
    const user = renderSelect({ canSelectAll: false });

    await user.click(screen.getByRole('textbox'));
    expect(screen.queryByText('All')).toBeNull();
  });

  it('renders extra cautions in the label row', () => {
    renderSelect({
      cautions: <FilterCaution label="Extra caution" testId="extra-caution" />,
    });

    expect(screen.getByTestId('extra-caution')).toBeInTheDocument();
  });
});

describe('autoSelectOnlyOption', () => {
  const autoSelectFilter = { ...filter, autoSelectOnlyOption: true };
  const renderAutoSelect = (
    props: Partial<React.ComponentProps<typeof DashboardFilterSelect>> = {},
  ) => {
    const onChange = jest.fn();
    renderSelect({
      filter: autoSelectFilter,
      values: ['prod'],
      onChange,
      ...props,
    });
    return onChange;
  };

  it('selects the only option', () => {
    expect(renderAutoSelect()).toHaveBeenCalledWith(['prod']);
  });

  it('replaces a selection the dropdown no longer offers', () => {
    expect(renderAutoSelect({ value: ['staging'] })).toHaveBeenCalledWith([
      'prod',
    ]);
  });

  it.each<
    [string, Partial<React.ComponentProps<typeof DashboardFilterSelect>>]
  >([
    ['the filter has not opted in', { filter }],
    ['there are several options', { values: ['prod', 'staging'] }],
    ['the option is already selected', { value: ['prod'] }],
    ['"All" is selected', { isAllSelected: true }],
    ['the values are loading', { isLoading: true }],
    ['the values are from a previous query', { isValuesPlaceholder: true }],
    ['the values were cut off', { isValuesCutOff: true }],
    ['the values query failed', { isError: true }],
    ['the dropdown is locked', { disabledReason: 'Select a cluster first' }],
  ])('does not select when %s', (_case, props) => {
    expect(renderAutoSelect(props)).not.toHaveBeenCalled();
  });
});
