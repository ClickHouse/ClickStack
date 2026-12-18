import { fireEvent, screen } from '@testing-library/react';

import RegexInput from '@/components/RegexInput/RegexInput';

const content = () => {
  const node = screen
    .getByTestId('regex-input')
    .querySelector<HTMLElement>('.cm-content');
  if (node == null) throw new Error('editor did not mount');
  return node;
};

describe('RegexInput', () => {
  it('shows the value and the right section', () => {
    renderWithMantine(
      <RegexInput
        value="^prod"
        onChange={jest.fn()}
        completions={[]}
        rightSection={<span>help</span>}
        data-testid="regex-input"
      />,
    );

    expect(content()).toHaveTextContent('^prod');
    expect(screen.getByText('help')).toBeInTheDocument();
  });

  it("doesn't insert a newline on Enter", () => {
    const onChange = jest.fn();
    renderWithMantine(
      <RegexInput
        value="^prod"
        onChange={onChange}
        completions={[{ label: '$env' }]}
        data-testid="regex-input"
      />,
    );

    fireEvent.keyDown(content(), { key: 'Enter', code: 'Enter', keyCode: 13 });

    expect(onChange).not.toHaveBeenCalled();
  });
});
