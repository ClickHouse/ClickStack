import { completionStatus, startCompletion } from '@codemirror/autocomplete';
import { EditorView } from '@codemirror/view';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';

import RegexInput from '@/components/RegexInput/RegexInput';

const content = () => {
  const node = screen
    .getByTestId('regex-input')
    .querySelector<HTMLElement>('.cm-content');
  if (node == null) throw new Error('editor did not mount');
  return node;
};

const editorView = () => {
  const view = EditorView.findFromDOM(content());
  if (view == null) throw new Error('editor did not mount');
  return view;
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

  it('accepts an open suggestion on Enter', async () => {
    const onChange = jest.fn();
    renderWithMantine(
      <RegexInput
        value=""
        onChange={onChange}
        completions={[{ label: '$env' }]}
        data-testid="regex-input"
      />,
    );
    const view = editorView();
    act(() => {
      view.dispatch({
        changes: { from: 0, insert: '^$' },
        selection: { anchor: 2 },
      });
      startCompletion(view);
    });
    await waitFor(() => expect(completionStatus(view.state)).toBe('active'));
    // CodeMirror ignores accepting within its 75 ms interactionDelay
    await act(() => new Promise(resolve => setTimeout(resolve, 100)));

    fireEvent.keyDown(content(), { key: 'Enter', code: 'Enter', keyCode: 13 });

    expect(view.state.doc.toString()).toBe('^$env');
  });

  it('drops line breaks from pasted text', () => {
    const onChange = jest.fn();
    renderWithMantine(
      <RegexInput
        value=""
        onChange={onChange}
        completions={[]}
        data-testid="regex-input"
      />,
    );
    const view = editorView();
    act(() => {
      view.dispatch({ changes: { from: 0, insert: '^prod\n' } });
    });

    expect(view.state.doc.toString()).toBe('^prod');
  });

  it('focuses the editor through its ref', () => {
    const ref: { current: { focus: () => void } | null } = { current: null };
    renderWithMantine(
      <RegexInput
        ref={ref}
        value=""
        onChange={jest.fn()}
        completions={[]}
        data-testid="regex-input"
      />,
    );

    act(() => ref.current?.focus());

    expect(editorView().hasFocus).toBe(true);
  });
});
