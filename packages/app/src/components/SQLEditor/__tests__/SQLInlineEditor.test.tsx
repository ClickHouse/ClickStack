import { JSDataType } from '@hyperdx/common-utils/dist/clickhouse';
import { MantineProvider } from '@mantine/core';
import { fireEvent, render } from '@testing-library/react';
import { fromPartial } from '@total-typescript/shoehorn';

import SQLInlineEditor from '@/components/SQLEditor/SQLInlineEditor';
import { createCodeMirrorSqlDialect } from '@/components/SQLEditor/utils';
import { useMultipleAllFields } from '@/hooks/useMetadata';

jest.mock('@/hooks/useMetadata', () => ({
  useMultipleAllFields: jest
    .fn()
    .mockReturnValue({ data: [], columnsByTableConnection: new Map() }),
}));
jest.mock('@/components/SQLEditor/utils', () => {
  const actual = jest.requireActual('@/components/SQLEditor/utils');
  return {
    ...actual,
    createCodeMirrorSqlDialect: jest.fn(actual.createCodeMirrorSqlDialect),
  };
});
jest.mock('@/source', () => ({
  useSource: jest.fn().mockReturnValue({ data: undefined }),
}));

const noop = () => {};
const connection = { databaseName: 'db', tableName: 't', connectionId: 'c' };

const countCssRules = () =>
  [...document.styleSheets].reduce((n, s) => n + s.cssRules.length, 0);

describe('SQLInlineEditor', () => {
  it('submits with the latest onSubmit without reconfiguring the editor', () => {
    const first = jest.fn();
    const second = jest.fn();
    const editor = (onSubmit: () => void) => (
      <SQLInlineEditor
        tableConnection={connection}
        value="Timestamp"
        onChange={noop}
        onSubmit={onSubmit}
      />
    );
    const { container, rerender } = render(editor(first), {
      wrapper: MantineProvider,
    });
    const rulesAfterMount = countCssRules();

    const builds = jest.mocked(createCodeMirrorSqlDialect).mock.calls.length;

    rerender(editor(second));
    rerender(editor(first));
    rerender(editor(second));

    expect(countCssRules()).toBe(rulesAfterMount);
    // A rebuilt completion config would drop a suggestion picked meanwhile.
    expect(jest.mocked(createCodeMirrorSqlDialect).mock.calls.length).toBe(
      builds,
    );

    const content = container.querySelector('.cm-content');
    if (content == null) throw new Error('editor did not mount');
    fireEvent.keyDown(content, { key: 'Enter', code: 'Enter', keyCode: 13 });

    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it('keeps its completions while the fields reload, without reconfiguring', () => {
    const fields = (paths: string[][]) =>
      fromPartial<ReturnType<typeof useMultipleAllFields>>({
        data: paths.map(path => ({
          path,
          type: 'String',
          jsType: JSDataType.String,
        })),
        columnsByTableConnection: new Map(),
      });
    jest
      .mocked(useMultipleAllFields)
      .mockReturnValue(fields([['ServiceName']]));
    const editor = (
      <SQLInlineEditor
        tableConnection={connection}
        value="Serv"
        onChange={noop}
      />
    );
    const { rerender } = render(editor, { wrapper: MantineProvider });
    const dialect = jest.mocked(createCodeMirrorSqlDialect);
    const builds = dialect.mock.calls.length;
    expect(dialect.mock.lastCall?.[0].identifiers).toEqual(['ServiceName']);

    // A Live Tail tick: the fields refetch for the new range, then return.
    jest
      .mocked(useMultipleAllFields)
      .mockReturnValue(
        fromPartial({ data: undefined, columnsByTableConnection: new Map() }),
      );
    rerender(editor);
    jest
      .mocked(useMultipleAllFields)
      .mockReturnValue(fields([['ServiceName']]));
    rerender(editor);

    expect(dialect.mock.calls.length).toBe(builds);
  });
});
