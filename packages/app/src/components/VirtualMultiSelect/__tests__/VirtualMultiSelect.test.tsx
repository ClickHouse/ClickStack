import { useState } from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { VirtualMultiSelect } from '@/components/VirtualMultiSelect/VirtualMultiSelect';

const data = ['a', 'b', 'c', 'd', 'e', 'f'];

const Harness = ({ initial }: { initial: string[] }) => {
  const [values, setValues] = useState(initial);
  return (
    <VirtualMultiSelect
      data={data}
      values={values}
      onChange={setValues}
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
