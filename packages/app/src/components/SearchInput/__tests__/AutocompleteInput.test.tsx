import React, { useRef, useState } from 'react';
import { MantineProvider } from '@mantine/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import AutocompleteInput from '@/components/SearchInput/AutocompleteInput';

const OPTIONS = [
  'ServiceName',
  'SeverityText',
  'Body',
  'ServiceName:"frontend"',
  'ServiceName:"checkout"',
  'SeverityText:"error"',
].map(value => ({ value, label: value }));

function Harness({
  initialValue = '',
  options = OPTIONS,
  onSubmit,
  onFieldAtCursorChange,
}: {
  initialValue?: string;
  options?: { value: string; label: string }[];
  onSubmit?: () => void;
  onFieldAtCursorChange?: (field: {
    name: string;
    typedColon: boolean;
  }) => void;
}) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(initialValue);
  return (
    <MantineProvider>
      <AutocompleteInput
        inputRef={inputRef}
        value={value}
        onChange={setValue}
        onSubmit={onSubmit}
        onFieldAtCursorChange={onFieldAtCursorChange}
        autocompleteOptions={options}
        variableOptions={[
          { value: '$svc', label: '$svc', description: 'Service' },
        ]}
        data-testid="input"
      />
      {/* Stands in for the examples and history, which set the query
          without typing in the textarea. */}
      <button
        type="button"
        onMouseDown={e => e.preventDefault()}
        onClick={() => setValue(v => `${v} SeverityText:err`)}
      >
        append example
      </button>
    </MantineProvider>
  );
}

const highlighted = () =>
  screen
    .queryAllByTestId('autocomplete-suggestion')
    .filter(s => s.className.includes('selected'))
    .map(s => s.textContent);

const input = () => screen.getByTestId('input') as HTMLTextAreaElement;
const suggestions = () =>
  screen.queryAllByTestId('autocomplete-suggestion').map(s => s.textContent);
/** Waits out the dropdown's open transition. */
const expectSuggestions = (expected: string[]) =>
  waitFor(() => expect(suggestions()).toEqual(expected));

/** Moves the cursor without typing, as a click or arrow key would. */
function moveCursor(pos: number) {
  input().setSelectionRange(pos, pos);
  fireEvent.select(input());
}

describe('AutocompleteInput', () => {
  it('suggests as the user types and accepts with Tab', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(input());
    await user.type(input(), 'serv');
    expect(suggestions()[0]).toBe('ServiceName');

    await user.keyboard('{ArrowDown}{Tab}');
    expect(input().value).toBe('ServiceName:');
    // Its values are suggested next, not the field again.
    await expectSuggestions([
      'ServiceName:"frontend"',
      'ServiceName:"checkout"',
    ]);
  });

  it('accepts the top suggestion with Tab when none is picked', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(input());
    await user.type(input(), 'serv');
    await user.keyboard('{Tab}');
    expect(input().value).toBe('ServiceName:');
    expect(input()).toHaveFocus();
  });

  it('follows the cursor into an earlier term without typing', async () => {
    const user = userEvent.setup();
    render(<Harness initialValue={'ServiceName:"fro" SeverityText:"err"'} />);
    await user.click(input());

    moveCursor('ServiceName:"fro'.length);
    await expectSuggestions(['ServiceName:"frontend"']);

    moveCursor(input().value.length);
    await expectSuggestions(['SeverityText:"error"']);
  });

  it('replaces only the edited term when accepting with Enter', async () => {
    const user = userEvent.setup();
    render(<Harness initialValue={'ServiceName:"fro" SeverityText:"err"'} />);
    await user.click(input());
    moveCursor('ServiceName:"fro'.length);

    await user.keyboard('{ArrowDown}{Enter}');
    expect(input().value).toBe('ServiceName:"frontend" SeverityText:"err"');
    expect(input().selectionStart).toBe('ServiceName:"frontend"'.length);
  });

  it('renames a field in front of its value', async () => {
    const user = userEvent.setup();
    render(<Harness initialValue={'Sev:"error"'} />);
    await user.click(input());
    moveCursor('Sev'.length);
    await expectSuggestions(['SeverityText']);

    await user.click(screen.getByText('SeverityText'));
    expect(input().value).toBe('SeverityText:"error"');
  });

  it('follows a query changed from outside the textarea', async () => {
    const user = userEvent.setup();
    render(<Harness initialValue="ServiceName:fro" />);
    await user.click(input());
    moveCursor('Ser'.length);
    await expectSuggestions(['ServiceName']);

    // The browser puts the cursor at the end of a value set from outside.
    await user.click(screen.getByText('append example'));
    expect(input().value).toBe('ServiceName:fro SeverityText:err');
    await expectSuggestions(['SeverityText:"error"']);
  });

  it('reports the field at the cursor, once per field', async () => {
    const onField = jest.fn();
    const user = userEvent.setup();
    render(
      <Harness
        initialValue={'ServiceName:"fro" SeverityText:"err"'}
        onFieldAtCursorChange={onField}
      />,
    );
    await user.click(input());
    moveCursor('Ser'.length);
    moveCursor('Servi'.length);
    moveCursor('ServiceName:"fr'.length);
    await waitFor(() =>
      expect(onField).toHaveBeenLastCalledWith({
        name: 'ServiceName',
        typedColon: true,
      }),
    );
    const calls = onField.mock.calls.map(([f]) => `${f.name}:${f.typedColon}`);
    // Moving within the field name, then into its value, reports each once.
    expect(calls.slice(-2)).toEqual(['ServiceName:false', 'ServiceName:true']);
  });

  it('drops a stale selection once the user types again', async () => {
    const onSubmit = jest.fn();
    const user = userEvent.setup();
    render(<Harness onSubmit={onSubmit} />);
    await user.click(input());
    await user.type(input(), 'serv');
    await user.keyboard('{ArrowDown}');
    await user.type(input(), 'x');
    await user.keyboard('{Enter}');

    expect(input().value).toBe('servx');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('keeps the highlight when a select event fires without moving the cursor', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(input());
    await user.type(input(), 'ServiceName:');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    fireEvent.select(input());
    expect(highlighted()).toEqual(['ServiceName:"checkout"']);
  });

  it('keeps the highlight on its value when the list reorders, drops it when gone', async () => {
    const user = userEvent.setup();
    const reordered = [...OPTIONS].reverse();
    const { rerender } = render(<Harness />);
    await user.click(input());
    await user.type(input(), 'ServiceName:');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(highlighted()).toEqual(['ServiceName:"checkout"']);

    rerender(<Harness options={reordered} />);
    expect(suggestions()).toEqual([
      'ServiceName:"checkout"',
      'ServiceName:"frontend"',
    ]);
    expect(highlighted()).toEqual(['ServiceName:"checkout"']);

    rerender(
      <Harness
        options={OPTIONS.filter(o => o.value !== 'ServiceName:"checkout"')}
      />,
    );
    expect(highlighted()).toEqual([]);
  });

  it('submits what was typed on Enter when a row is only hovered', async () => {
    const onSubmit = jest.fn();
    const user = userEvent.setup();
    render(<Harness onSubmit={onSubmit} />);
    await user.click(input());
    await user.type(input(), 'ServiceName:');
    await expectSuggestions([
      'ServiceName:"frontend"',
      'ServiceName:"checkout"',
    ]);
    fireEvent.mouseOver(screen.getAllByTestId('autocomplete-suggestion')[1]);
    expect(highlighted()).toEqual(['ServiceName:"checkout"']);
    await user.keyboard('{Enter}');
    expect(input().value).toBe('ServiceName:');
    expect(onSubmit).toHaveBeenCalledTimes(1);

    // Picked with the keyboard (moving on from the hovered row), Enter
    // accepts it.
    await user.keyboard('{ArrowUp}{Enter}');
    expect(input().value).toBe('ServiceName:"frontend"');
  });

  it('completes a variable without replacing the field it is scoped to', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(input());
    await user.type(input(), '-ServiceName:$s');
    expect(suggestions()[0]).toContain('$svc');

    await user.keyboard('{ArrowDown}{Tab}');
    expect(input().value).toBe('-ServiceName:$svc');
  });
});
