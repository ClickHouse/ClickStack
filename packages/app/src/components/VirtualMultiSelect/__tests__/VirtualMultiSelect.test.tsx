import { useState } from 'react';
import { isAllSelection } from '@hyperdx/common-utils/dist/variableSelection';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { VirtualMultiSelect } from '@/components/VirtualMultiSelect/VirtualMultiSelect';

// Mantine's Combobox calls scrollIntoView when its dropdown opens; jsdom lacks it.
window.HTMLElement.prototype.scrollIntoView = jest.fn();

const data = ['a', 'b', 'c', 'd', 'e', 'f'];

const Harness = ({ initial }: { initial: string[] }) => {
  const [values, setValues] = useState(initial);
  return (
    <VirtualMultiSelect
      data={data}
      values={values}
      onChange={next => setValues(isAllSelection(next) ? [] : next)}
      data-testid="multi-select"
    />
  );
};

const pills = () =>
  screen.getByTestId('multi-select').querySelectorAll('.mantine-Pill-root');

describe('VirtualMultiSelect', () => {
  it('collapses selected values past the first three until expanded', async () => {
    renderWithMantine(<Harness initial={['a', 'b', 'c', 'd', 'e']} />);
    const toggle = screen.getByTestId('multi-select-toggle-more');

    expect(pills()).toHaveLength(3);
    expect(toggle).toHaveTextContent('+2 more');

    await userEvent.click(toggle);
    expect(pills()).toHaveLength(5);
    expect(toggle).toHaveTextContent('Show less');

    await userEvent.click(toggle);
    expect(pills()).toHaveLength(3);
  });

  it('shows no toggle for three values or fewer', () => {
    renderWithMantine(<Harness initial={['a', 'b', 'c']} />);
    expect(
      screen.queryByTestId('multi-select-toggle-more'),
    ).not.toBeInTheDocument();
    expect(pills()).toHaveLength(3);
  });
});

const renderSelect = (
  props: Partial<React.ComponentProps<typeof VirtualMultiSelect>> = {},
) => {
  const onChange = jest.fn();
  renderWithMantine(
    <VirtualMultiSelect
      data={['prod', 'staging']}
      values={[]}
      onChange={onChange}
      data-testid="select"
      {...props}
    />,
  );
  return { onChange, user: userEvent.setup() };
};

describe('VirtualMultiSelect "All" option', () => {
  it('is not offered unless enabled', async () => {
    const { user } = renderSelect();

    await user.click(screen.getByRole('textbox'));

    expect(screen.queryByText('All')).toBeNull();
  });

  it('selects "All" from the dropdown', async () => {
    const { onChange, user } = renderSelect({ enableAllOption: true });

    await user.click(screen.getByRole('textbox'));
    await user.click(await screen.findByText('All'));

    expect(onChange).toHaveBeenCalledWith({ all: true });
  });

  it('shows "All" as a pill that clears the selection when removed', async () => {
    const { onChange, user } = renderSelect({
      enableAllOption: true,
      isAllOptionSelected: true,
    });

    const pill = within(screen.getByTestId('select'))
      .getByText('All')
      .closest<HTMLElement>('.mantine-Pill-root');
    if (!pill) throw new Error('expected an "All" pill');
    await user.click(within(pill).getByRole('button', { hidden: true }));

    expect(onChange).toHaveBeenCalledWith([]);
  });
});
