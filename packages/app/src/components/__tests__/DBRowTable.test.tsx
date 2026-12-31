import { Provider } from 'jotai';
import type { ComponentProps, ReactElement } from 'react';
import {
  type BuilderChartConfigWithDateRange,
  SourceKind,
  type TSource,
} from '@hyperdx/common-utils/dist/types';
import {
  fireEvent,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fromPartial } from '@total-typescript/shoehorn';

import {
  appendSelectWithAdditionalKeys,
  getPersistedBlockColumns,
  RawLogTable,
  useConfigWithAdditionalSelect,
} from '@/components/DBRowTable';
import * as useChartConfigModule from '@/hooks/useChartConfig';
import { RowWhereResult, WithClause } from '@/hooks/useRowWhere';
import { RowClickAction, UserPreferences } from '@/useUserPreferences';

const mockSetQueryState = jest.fn();

// useConfigWithAdditionalSelect reads table metadata through react-query
// hooks that return a large UseQueryResult; the hook only reads `data`.
// Reading the handles back through `requireMock` keeps them typed as mocks
// without asserting a complete UseQueryResult.
jest.mock('@/hooks/useMetadata', () => ({
  ...jest.requireActual('@/hooks/useMetadata'),
  useTableMetadata: jest.fn(),
  useColumns: jest.fn(),
  useMergeTreeSettings: jest.fn(),
}));

const {
  useTableMetadata: mockUseTableMetadata,
  useColumns: mockUseColumns,
  useMergeTreeSettings: mockUseMergeTreeSettings,
} = jest.requireMock<{
  useTableMetadata: jest.Mock;
  useColumns: jest.Mock;
  useMergeTreeSettings: jest.Mock;
}>('@/hooks/useMetadata');

// The inline expanded row reads the row query params through nuqs, which needs
// a mounted Next router. Routing every setter through one mock lets tests assert
// which param the expanded row's side panel button writes.
jest.mock('nuqs', () => ({
  ...jest.requireActual('nuqs'),
  useQueryState: (key: string) => [
    null,
    (value: unknown) => mockSetQueryState(key, value),
  ],
}));

const mockRowWhereResult: RowWhereResult = { where: '', aliasWith: [] };

describe('RawLogTable', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .spyOn(useChartConfigModule, 'useAliasMapFromChartConfig')
      .mockReturnValue(
        fromPartial({
          data: {},
          isLoading: false,
          error: null,
        }),
      );

    // Suppress console errors for expected errors in tests. Keeps the test output clean.
    jest.spyOn(console, 'error').mockImplementation(() => {
      /* noop */
    });
  });

  it('should render no results message when no results found', async () => {
    renderWithMantine(
      <RawLogTable
        displayedColumns={['col1', 'col2']}
        rows={[]}
        isLoading={false}
        dedupRows={false}
        hasNextPage={false}
        onRowDetailsClick={() => {}}
        generateRowId={() => mockRowWhereResult}
        columnTypeMap={new Map()}
      />,
    );

    expect(await screen.findByTestId('db-row-table-no-results')).toBeTruthy();
  });

  describe('Row selection', () => {
    // Rows are virtualized and jsdom gives the scroll container no height, so
    // only the header and the action bar are observable here. Checkbox clicks
    // are covered by tests/e2e/features/search/row-multi-select.spec.ts.
    const baseProps = {
      displayedColumns: ['col1', 'col2'],
      rows: [{ col1: 'value1', col2: 'value2' }],
      isLoading: false,
      dedupRows: false,
      hasNextPage: false,
      onRowDetailsClick: () => {},
      generateRowId: () => mockRowWhereResult,
      columnTypeMap: new Map(),
      showExpandButton: false,
    };

    // The table is shared with dashboards, Kubernetes panels and side panels,
    // none of which opt in.
    it('adds no leading column unless selection is enabled', () => {
      const { container } = renderWithMantine(<RawLogTable {...baseProps} />);

      expect(container.querySelectorAll('th')).toHaveLength(2);
    });

    it('adds a leading header cell when selection is enabled', () => {
      const { container } = renderWithMantine(
        <RawLogTable {...baseProps} enableRowSelection />,
      );

      expect(container.querySelectorAll('th')).toHaveLength(3);
    });

    it('shows no selection menu before anything is selected', () => {
      renderWithMantine(<RawLogTable {...baseProps} enableRowSelection />);

      expect(
        screen.queryByTestId('row-selection-count'),
      ).not.toBeInTheDocument();
    });

    it('starts with the checkboxes hidden when that was saved', () => {
      window.localStorage.setItem(
        'row-select-saved-show-row-selection',
        'false',
      );
      const { container } = renderWithMantine(
        <RawLogTable
          {...baseProps}
          tableId="row-select-saved"
          enableRowSelection
        />,
      );

      expect(container.querySelectorAll('th')).toHaveLength(2);
    });

    it('hides the leading column when Show row checkboxes is toggled off', async () => {
      window.localStorage.removeItem('row-select-toggle-show-row-selection');
      const { container } = renderWithMantine(
        <RawLogTable
          {...baseProps}
          tableId="row-select-toggle"
          enableRowSelection
        />,
      );

      expect(container.querySelectorAll('th')).toHaveLength(3);

      await userEvent.click(screen.getByRole('button', { name: 'Options' }));
      const toggle = await screen.findByTestId('row-selection-toggle');
      expect(toggle).toBeChecked();

      await userEvent.click(toggle);
      expect(container.querySelectorAll('th')).toHaveLength(2);

      await userEvent.click(toggle);
      expect(container.querySelectorAll('th')).toHaveLength(3);
    });

    it('does not carry the hidden checkboxes over to another table', async () => {
      window.localStorage.removeItem('source-a-show-row-selection');
      window.localStorage.removeItem('source-b-show-row-selection');
      const renderTable = (tableId: string) => (
        <RawLogTable {...baseProps} tableId={tableId} enableRowSelection />
      );
      const { container, rerender } = renderWithMantine(
        renderTable('source-a'),
      );

      await userEvent.click(screen.getByRole('button', { name: 'Options' }));
      await userEvent.click(await screen.findByTestId('row-selection-toggle'));
      expect(container.querySelectorAll('th')).toHaveLength(2);

      rerender(<TestProviders>{renderTable('source-b')}</TestProviders>);
      expect(container.querySelectorAll('th')).toHaveLength(3);

      rerender(<TestProviders>{renderTable('source-a')}</TestProviders>);
      expect(container.querySelectorAll('th')).toHaveLength(2);
    });

    it('omits the Show row checkboxes toggle when selection is disabled', async () => {
      renderWithMantine(<RawLogTable {...baseProps} />);

      await userEvent.click(screen.getByRole('button', { name: 'Options' }));
      await screen.findByTestId('table-options-menu');

      expect(
        screen.queryByTestId('row-selection-toggle'),
      ).not.toBeInTheDocument();
    });
  });

  describe('Toolbar', () => {
    const baseProps = {
      displayedColumns: ['col1', 'col2'],
      rows: [{ col1: 'value1', col2: 'value2' }],
      isLoading: false,
      dedupRows: false,
      hasNextPage: false,
      onRowDetailsClick: () => {},
      generateRowId: () => mockRowWhereResult,
      columnTypeMap: new Map(),
      showExpandButton: false,
    };

    it('keeps the table actions in the last header cell by default', () => {
      const { container } = renderWithMantine(<RawLogTable {...baseProps} />);

      expect(
        screen.queryByTestId('results-table-toolbar'),
      ).not.toBeInTheDocument();
      const lastHeader = Array.from(container.querySelectorAll('th')).at(-1)!;
      expect(
        within(lastHeader).getByRole('button', { name: 'Options' }),
      ).toBeInTheDocument();
    });

    it('moves the table actions into the bar with toolbarLeading', () => {
      const { container } = renderWithMantine(
        <RawLogTable
          {...baseProps}
          toolbarLeading={<button>Columns</button>}
        />,
      );

      const toolbar = screen.getByTestId('results-table-toolbar');
      expect(
        within(toolbar).getByRole('button', { name: 'Columns' }),
      ).toBeInTheDocument();
      expect(
        within(toolbar).getByRole('button', { name: 'Options' }),
      ).toBeInTheDocument();
      const lastHeader = Array.from(container.querySelectorAll('th')).at(-1)!;
      expect(
        within(lastHeader).queryByRole('button', { name: 'Options' }),
      ).not.toBeInTheDocument();
    });

    it('lists the display toggles and actions in the options menu', async () => {
      renderWithMantine(
        <Provider>
          <RawLogTable
            {...baseProps}
            tableId="options"
            toolbarLeading={<button>Columns</button>}
          />
        </Provider>,
      );
      await userEvent.click(screen.getByRole('button', { name: 'Options' }));
      const menu = await screen.findByTestId('table-options-menu');

      expect(
        within(menu).getByRole('switch', { name: 'Wrap lines', hidden: true }),
      ).not.toBeChecked();
      expect(
        within(menu).getByRole('button', {
          name: /Download as CSV/,
          hidden: true,
        }),
      ).toBeInTheDocument();
      // No severity column, no config, and no resized columns here
      expect(
        within(menu).queryByRole('switch', {
          name: 'Show severity as color bar',
          hidden: true,
        }),
      ).not.toBeInTheDocument();
      expect(
        within(menu).queryByRole('button', {
          name: 'Show generated SQL',
          hidden: true,
        }),
      ).not.toBeInTheDocument();
      expect(
        within(menu).queryByRole('button', {
          name: 'Reset column widths',
          hidden: true,
        }),
      ).not.toBeInTheDocument();

      await userEvent.click(
        within(menu).getByRole('switch', { name: 'Wrap lines', hidden: true }),
      );
      expect(
        within(menu).getByRole('switch', { name: 'Wrap lines', hidden: true }),
      ).toBeChecked();
      expect(
        JSON.parse(
          window.localStorage.getItem('options-wrap-lines') ?? 'false',
        ),
      ).toBe(true);
    });
  });

  describe('Sorting', () => {
    const baseProps = {
      displayedColumns: ['col1', 'col2'],
      rows: [
        {
          col1: 'value1',
          col2: 'value2',
        },
      ],
      isLoading: false,
      dedupRows: false,
      hasNextPage: false,
      onRowDetailsClick: () => {},
      generateRowId: () => mockRowWhereResult,
      columnTypeMap: new Map(),
    };
    it('Should not allow changing sort if disabled', () => {
      renderWithMantine(<RawLogTable {...baseProps} />);

      expect(
        screen.queryByTestId('raw-log-table-sort-button'),
      ).not.toBeInTheDocument();
    });

    it('Should allow changing sort', async () => {
      const callback = jest.fn();

      renderWithMantine(
        <RawLogTable {...baseProps} enableSorting onSortingChange={callback} />,
      );

      const sortElements = await screen.findAllByTestId(
        'raw-log-table-sort-button',
      );
      expect(sortElements).toHaveLength(2);

      await userEvent.click(sortElements.at(0)!);

      expect(callback).toHaveBeenCalledWith([
        {
          desc: false,
          id: 'col1',
        },
      ]);
    });

    it('Should show sort indicator', async () => {
      renderWithMantine(
        <RawLogTable
          {...baseProps}
          enableSorting
          sortOrder={[
            {
              desc: false,
              id: 'col1',
            },
          ]}
        />,
      );

      const sortElements = await screen.findByTestId(
        'raw-log-table-sort-indicator',
      );
      expect(sortElements).toBeInTheDocument();
      expect(sortElements).toHaveClass('sorted-asc');
    });

    it('Should reference alias map when possible', async () => {
      jest
        .spyOn(useChartConfigModule, 'useAliasMapFromChartConfig')
        .mockReturnValue(
          fromPartial({
            data: {
              col1: 'col1_alias',
              col2: 'col2_alias',
            },
            isLoading: false,
            error: null,
          }),
        );

      const callback = jest.fn();
      renderWithMantine(
        <RawLogTable {...baseProps} enableSorting onSortingChange={callback} />,
      );
      const sortElements = await screen.findAllByTestId(
        'raw-log-table-sort-button',
      );
      expect(sortElements).toHaveLength(2);

      await userEvent.click(sortElements.at(0)!);

      expect(callback).toHaveBeenCalledWith([
        {
          desc: false,
          id: '"col1"',
        },
      ]);
    });
  });

  describe('Column width persistence', () => {
    const baseProps = {
      displayedColumns: ['col1', 'col2'],
      rows: [{ col1: 'value1', col2: 'value2' }],
      isLoading: false,
      dedupRows: false,
      hasNextPage: false,
      onRowDetailsClick: () => {},
      generateRowId: () => mockRowWhereResult,
      columnTypeMap: new Map(),
      showExpandButton: false,
    };

    beforeEach(() => {
      window.localStorage.clear();
    });

    it('applies stored column width when tableId is provided', () => {
      // useLocalStorage stringifies under the same key the component reads.
      window.localStorage.setItem(
        't1-column-sizes',
        JSON.stringify({ col1: 250 }),
      );

      const { container } = renderWithMantine(
        <RawLogTable {...baseProps} tableId="t1" />,
      );

      // Two <th> rendered: col1 (non-last, takes stored width) and col2 (last,
      // takes remaining viewport width). Only col1 has a stored size to check.
      const headers = container.querySelectorAll('th');
      expect(headers).toHaveLength(2);
      expect((headers[0] as HTMLElement).style.width).toBe('250px');
    });

    it('isolates stored widths per tableId', () => {
      // A different table's stored widths must not leak into a different
      // scope — this is what guarantees per-saved-search / per-source
      // isolation when widths are persisted across the app.
      window.localStorage.setItem(
        't1-column-sizes',
        JSON.stringify({ col1: 250 }),
      );

      const { container } = renderWithMantine(
        <RawLogTable {...baseProps} tableId="t2" />,
      );

      const headers = container.querySelectorAll('th');
      expect(headers).toHaveLength(2);
      expect((headers[0] as HTMLElement).style.width).not.toBe('250px');
    });

    it('saves the width a column is dragged to', () => {
      const { container } = renderWithMantine(
        <RawLogTable {...baseProps} tableId="t1" />,
      );
      const header = container.querySelector('th[data-column-id="col1"]');
      if (!(header instanceof HTMLElement)) throw new Error('No col1 header');

      // From the default 160px, 40px to the right
      fireEvent.mouseDown(within(header).getByTestId('column-resize-handle'), {
        clientX: 100,
      });
      fireEvent.mouseMove(document, { clientX: 140 });
      fireEvent.mouseUp(document, { clientX: 140 });

      expect(
        JSON.parse(window.localStorage.getItem('t1-column-sizes') ?? '{}'),
      ).toEqual({ col1: 200 });
      expect(header.style.width).toBe('200px');
    });
  });

  describe('Fit column to content', () => {
    const CHAR_WIDTH = 8;
    const VIEWPORT_HEIGHT = 900;
    const TABLE_WIDTH = 1000;

    // jsdom does no layout. Give the scroll container a screenful of height so
    // the virtualizer mounts the rows and a 1000px width, and report the
    // hidden copies the fit measures as 8px per character of text.
    let rectSpy: jest.SpyInstance;
    let clientHeightSpy: jest.SpyInstance;
    let clientWidthSpy: jest.SpyInstance;

    beforeAll(() => {
      rectSpy = jest
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: HTMLElement) {
          const width =
            this.style.visibility === 'hidden'
              ? (this.textContent ?? '').length * CHAR_WIDTH
              : 0;
          const height =
            this.dataset.testid === 'search-results-table'
              ? VIEWPORT_HEIGHT
              : 23;
          return {
            width,
            height,
            top: 0,
            left: 0,
            right: width,
            bottom: height,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          };
        });
      clientHeightSpy = jest
        .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
        .mockReturnValue(VIEWPORT_HEIGHT);
      clientWidthSpy = jest
        .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
        .mockReturnValue(TABLE_WIDTH);
    });

    afterAll(() => {
      rectSpy.mockRestore();
      clientHeightSpy.mockRestore();
      clientWidthSpy.mockRestore();
    });

    beforeEach(() => {
      window.localStorage.clear();
    });

    const baseProps = {
      displayedColumns: ['col1', 'col2'],
      isLoading: false,
      dedupRows: false,
      hasNextPage: false,
      onRowDetailsClick: () => {},
      generateRowId: () => mockRowWhereResult,
      columnTypeMap: new Map(),
      showExpandButton: false,
    };

    const getHeaderCell = (container: HTMLElement, columnId: string) => {
      const header = container.querySelector(
        `th[data-column-id="${columnId}"]`,
      );
      if (!(header instanceof HTMLElement)) {
        throw new Error(`No header cell for ${columnId}`);
      }
      return header;
    };

    const fitColumn = (container: HTMLElement, columnId: string) =>
      userEvent.dblClick(
        within(getHeaderCell(container, columnId)).getByTestId(
          'column-resize-handle',
        ),
      );

    const storedSizes = (): unknown =>
      JSON.parse(window.localStorage.getItem('t1-column-sizes') ?? '{}');

    it('narrows a column to its widest value when its resize handle is double-clicked', async () => {
      const { container } = renderWithMantine(
        <RawLogTable
          {...baseProps}
          tableId="t1"
          rows={[
            { col1: 'abc', col2: 'x' },
            { col1: 'abcdefghij', col2: 'y' },
          ]}
        />,
      );
      expect(getHeaderCell(container, 'col1').style.width).toBe('160px');

      await fitColumn(container, 'col1');

      expect(getHeaderCell(container, 'col1').style.width).toBe(
        `${'abcdefghij'.length * CHAR_WIDTH}px`,
      );
      expect(storedSizes()).toEqual({ col1: 80 });
    });

    it('caps a fitted column at half the visible table width', async () => {
      const { container } = renderWithMantine(
        <RawLogTable
          {...baseProps}
          tableId="t1"
          rows={[{ col1: 'x'.repeat(100), col2: 'y' }]}
        />,
      );

      await fitColumn(container, 'col1');

      expect(storedSizes()).toEqual({ col1: TABLE_WIDTH / 2 });
    });

    it('caps a fitted column by the table width at the time of the double-click', async () => {
      const { container } = renderWithMantine(
        <RawLogTable
          {...baseProps}
          tableId="t1"
          rows={[{ col1: 'x'.repeat(100), col2: 'y' }]}
        />,
      );

      // The table narrowed after the width the component last recorded.
      clientWidthSpy.mockReturnValue(600);
      try {
        await fitColumn(container, 'col1');
      } finally {
        clientWidthSpy.mockReturnValue(TABLE_WIDTH);
      }

      expect(storedSizes()).toEqual({ col1: 300 });
    });

    it('returns the last column to filling the table', async () => {
      window.localStorage.setItem(
        't1-column-sizes',
        JSON.stringify({ col1: 200, col2: 300 }),
      );
      const { container } = renderWithMantine(
        <RawLogTable
          {...baseProps}
          tableId="t1"
          rows={[{ col1: 'a', col2: 'y'.repeat(200) }]}
        />,
      );
      expect(getHeaderCell(container, 'col2').style.width).toBe('300px');

      await fitColumn(container, 'col2');

      expect(storedSizes()).toEqual({ col1: 200 });
      // What col1's 200px leaves of the 1000px table
      expect(getHeaderCell(container, 'col2').style.width).toBe('800px');
    });

    it('does not fit columns of a table that does not save its widths', async () => {
      const { container } = renderWithMantine(
        <RawLogTable
          {...baseProps}
          rows={[{ col1: 'abcdefghij', col2: 'y' }]}
        />,
      );
      const handle = within(getHeaderCell(container, 'col1')).getByTestId(
        'column-resize-handle',
      );
      expect(handle.getAttribute('title')).toBeNull();

      await fitColumn(container, 'col1');

      expect(getHeaderCell(container, 'col1').style.width).toBe('160px');
      expect(getHeaderCell(container, 'col2').style.width).toBe('840px');
    });
  });

  describe('Severity display', () => {
    const VIEWPORT_HEIGHT = 900;

    // jsdom does no layout, so without a viewport height the virtualizer
    // renders no rows.
    let rectSpy: jest.SpyInstance;
    let clientHeightSpy: jest.SpyInstance;

    beforeAll(() => {
      rectSpy = jest
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: HTMLElement) {
          const height =
            this.dataset.testid === 'search-results-table'
              ? VIEWPORT_HEIGHT
              : 23;
          return {
            width: 580,
            height,
            top: 0,
            left: 0,
            right: 580,
            bottom: height,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          };
        });
      clientHeightSpy = jest
        .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
        .mockReturnValue(VIEWPORT_HEIGHT);
    });

    afterAll(() => {
      rectSpy.mockRestore();
      clientHeightSpy.mockRestore();
    });

    const baseProps = {
      tableId: 'severity',
      displayedColumns: ['ServiceName', 'SeverityText', 'Body'],
      rows: [
        { ServiceName: 'api', SeverityText: 'error', Body: 'boom' },
        { ServiceName: 'web', SeverityText: 'info', Body: 'ok' },
      ],
      isLoading: false,
      dedupRows: false,
      hasNextPage: false,
      onRowDetailsClick: () => {},
      generateRowId: (row: Record<string, any>) => ({
        where: `Body = '${row.Body}'`,
        aliasWith: [],
      }),
      columnTypeMap: new Map(),
      showExpandButton: false,
      source: fromPartial<TSource>({
        id: 'logs',
        kind: SourceKind.Log,
        severityTextExpression: 'SeverityText',
      }),
    };

    const renderTable = (
      severityDisplay?: UserPreferences['severityDisplay'],
      columnSizes?: Record<string, number>,
      extraProps: Partial<ComponentProps<typeof RawLogTable>> = {},
    ) => {
      window.localStorage.clear();
      window.localStorage.setItem(
        'hdx-user-preferences',
        JSON.stringify({
          colorMode: 'dark',
          severityDisplay,
        } satisfies Partial<UserPreferences>),
      );
      if (columnSizes) {
        window.localStorage.setItem(
          'severity-column-sizes',
          JSON.stringify(columnSizes),
        );
      }
      return renderWithMantine(
        <Provider>
          <RawLogTable {...baseProps} {...extraProps} />
        </Provider>,
      );
    };

    const getSeverityHeader = (container: HTMLElement) => {
      const header = container.querySelector(
        'th[data-column-id="SeverityText"]',
      );
      if (!(header instanceof HTMLElement)) {
        throw new Error('No SeverityText header');
      }
      return header;
    };

    const getHeaderOrder = (container: HTMLElement) =>
      Array.from(container.querySelectorAll('th[data-column-id]')).map(th =>
        th.getAttribute('data-column-id'),
      );

    it('shows the level as a color bar by default', async () => {
      const { container } = renderTable();

      expect(
        await screen.findByRole('img', { name: 'error' }),
      ).toBeInTheDocument();
      expect(getHeaderOrder(container)).toEqual([
        'SeverityText',
        'ServiceName',
        'Body',
      ]);
    });

    it('shows the level as text when picked', async () => {
      const { container } = renderTable('text');

      expect(await screen.findByText('error')).toBeInTheDocument();
      expect(screen.queryByTestId('log-level-bar')).not.toBeInTheDocument();
      expect(getSeverityHeader(container)).toHaveTextContent('SeverityText');
      expect(getHeaderOrder(container)).toEqual([
        'ServiceName',
        'SeverityText',
        'Body',
      ]);
    });

    const openOptions = async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Options' }));
      await screen.findByTestId('table-options-menu');
    };

    it('toggles the color bar from the options menu', async () => {
      renderTable('text');
      await screen.findByText('error');
      await openOptions();

      const severityToggle = screen.getByRole('switch', {
        name: 'Show severity as color bar',
        hidden: true,
      });
      expect(severityToggle).not.toBeChecked();
      expect(
        within(screen.getByTestId('table-options-menu')).getByTestId(
          'severity-bars-icon',
        ),
      ).toBeInTheDocument();
      await userEvent.click(severityToggle);

      expect(
        await screen.findByRole('img', { name: 'error' }),
      ).toBeInTheDocument();
      expect(
        JSON.parse(window.localStorage.getItem('hdx-user-preferences') ?? '{}')
          .severityDisplay,
      ).toBe('bar');
      // A toggle leaves the menu open, so it can be flipped back
      expect(severityToggle).toBeChecked();

      await userEvent.click(severityToggle);

      expect(await screen.findByText('error')).toBeInTheDocument();
    });

    it('offers no toggle when the table has no severity column', async () => {
      renderWithMantine(
        <Provider>
          <RawLogTable
            {...baseProps}
            displayedColumns={['Body']}
            rows={[{ Body: 'boom' }]}
          />
        </Provider>,
      );
      await screen.findByText('boom');
      await openOptions();

      expect(
        screen.queryByTestId('severity-display-toggle'),
      ).not.toBeInTheDocument();
    });

    it('keeps trace status text and offers no toggle on a trace source', async () => {
      renderTable('bar', undefined, {
        source: fromPartial<TSource>({ id: 'traces', kind: SourceKind.Trace }),
      });

      expect(await screen.findByText('error')).toBeInTheDocument();
      expect(screen.queryByTestId('log-level-bar')).not.toBeInTheDocument();
      await openOptions();
      expect(
        screen.queryByTestId('severity-display-toggle'),
      ).not.toBeInTheDocument();
    });

    it('leaves a message column that reads like levels as text', async () => {
      renderTable('bar', undefined, {
        displayedColumns: ['ServiceName', 'Body'],
        rows: [
          { ServiceName: 'api', Body: 'Error connecting to db' },
          { ServiceName: 'web', Body: 'INFO request served' },
        ],
      });

      expect(
        await screen.findByText('Error connecting to db'),
      ).toBeInTheDocument();
      expect(screen.queryByTestId('log-level-bar')).not.toBeInTheDocument();
      await openOptions();
      expect(
        screen.queryByTestId('severity-display-toggle'),
      ).not.toBeInTheDocument();
    });

    it('shows the bar for an aliased severity column', async () => {
      jest
        .spyOn(useChartConfigModule, 'useAliasMapFromChartConfig')
        .mockReturnValue(
          fromPartial({
            data: { level: 'SeverityText' },
            isLoading: false,
            error: null,
          }),
        );
      const { container } = renderTable('bar', undefined, {
        displayedColumns: ['ServiceName', 'level', 'Body'],
        rows: [
          { ServiceName: 'api', level: 'error', Body: 'boom' },
          { ServiceName: 'web', level: 'info', Body: 'ok' },
        ],
      });

      expect(
        await screen.findByRole('img', { name: 'error' }),
      ).toBeInTheDocument();
      expect(getHeaderOrder(container)).toEqual([
        '"level"',
        'ServiceName',
        'Body',
      ]);
    });

    it('labels an empty severity and leaves it out of the flyout', async () => {
      renderTable('bar', undefined, {
        rows: [
          { ServiceName: 'api', SeverityText: 'error', Body: 'boom' },
          { ServiceName: 'web', SeverityText: '', Body: 'quiet' },
        ],
      });

      const emptyBar = await screen.findByRole('img', { name: 'No severity' });
      await userEvent.hover(emptyBar);
      await screen.findAllByRole('button', {
        name: 'Copy field value',
        hidden: true,
      });
      expect(
        screen.queryByTestId('field-popover-label'),
      ).not.toBeInTheDocument();
    });

    it('offers no toggle when the inferred severity column is not displayed', async () => {
      renderTable(undefined, undefined, { displayedColumns: ['Body'] });
      await screen.findByText('boom');
      await openOptions();

      expect(
        screen.queryByTestId('severity-display-toggle'),
      ).not.toBeInTheDocument();
    });

    it('keeps a sort on the bar column visible and clickable', async () => {
      const onSortingChange = jest.fn();
      const { container } = renderTable('bar', undefined, {
        enableSorting: true,
        onSortingChange,
        sortOrder: [{ id: 'SeverityText', desc: true }],
      });
      await screen.findByRole('img', { name: 'error' });
      expect(onSortingChange).not.toHaveBeenCalled();

      const severityHeader = getSeverityHeader(container);
      expect(
        within(severityHeader).getByTestId('raw-log-table-sort-indicator'),
      ).toBeInTheDocument();

      await userEvent.click(
        within(severityHeader).getByTestId('raw-log-table-sort-button'),
      );
      expect(onSortingChange).toHaveBeenCalled();
    });

    it('shows the level as a labelled color bar in the first column when picked', async () => {
      const { container } = renderTable('bar');

      const errorBar = await screen.findByRole('img', { name: 'error' });
      expect(screen.getByRole('img', { name: 'info' })).toBeInTheDocument();
      expect(screen.queryByText('error')).not.toBeInTheDocument();

      await userEvent.hover(errorBar);
      expect(
        await screen.findByTestId('field-popover-label'),
      ).toHaveTextContent('error');
      await userEvent.unhover(errorBar);

      expect(getHeaderOrder(container)).toEqual([
        'SeverityText',
        'ServiceName',
        'Body',
      ]);
      const header = getSeverityHeader(container);
      expect(header.style.width).toBe('12px');
      expect(header).toHaveTextContent('SeverityText');
      expect(
        within(header).queryByTestId('column-resize-handle'),
      ).not.toBeInTheDocument();
    });

    it('drops the sort and remove actions from the narrow bar header', async () => {
      window.localStorage.setItem(
        'hdx-user-preferences',
        JSON.stringify({
          colorMode: 'dark',
          severityDisplay: 'bar',
        } satisfies Partial<UserPreferences>),
      );
      const { container } = renderWithMantine(
        <Provider>
          <RawLogTable
            {...baseProps}
            enableSorting
            onRemoveColumn={jest.fn()}
          />
        </Provider>,
      );
      await screen.findByRole('img', { name: 'error' });

      const severityHeader = getSeverityHeader(container);
      expect(
        within(severityHeader).queryByTestId('raw-log-table-sort-button'),
      ).not.toBeInTheDocument();
      expect(
        within(severityHeader).queryByRole('button', { name: 'Remove column' }),
      ).not.toBeInTheDocument();

      const bodyHeader = container.querySelector('th[data-column-id="Body"]');
      if (!(bodyHeader instanceof HTMLElement))
        throw new Error('No Body header');
      expect(
        within(bodyHeader).getByTestId('raw-log-table-sort-button'),
      ).toBeInTheDocument();
      expect(
        within(bodyHeader).getByRole('button', { name: 'Remove column' }),
      ).toBeInTheDocument();
    });

    it('drops the separator after the expand caret only when the bar leads', async () => {
      const countSeparators = (container: HTMLElement) =>
        container.querySelectorAll('[class*="expandButtonSeparator"]').length;

      const text = renderTable('text', undefined, { showExpandButton: true });
      await screen.findAllByRole('button', { name: 'Expand log details' });
      const textRows = text.container.querySelectorAll(
        '[data-testid^="table-row-"]',
      ).length;
      expect(textRows).toBeGreaterThan(0);
      expect(countSeparators(text.container)).toBe(textRows);
      text.unmount();

      const bar = renderTable('bar', undefined, { showExpandButton: true });
      await screen.findByRole('img', { name: 'error' });
      await screen.findAllByRole('button', { name: 'Expand log details' });
      expect(countSeparators(bar.container)).toBe(0);
    });

    it('ignores a stored width for the bar column but keeps it for text', async () => {
      const { container, unmount } = renderTable('bar', { SeverityText: 300 });
      await screen.findByRole('img', { name: 'error' });
      expect(getSeverityHeader(container).style.width).toBe('12px');
      unmount();

      const text = renderTable('text', { SeverityText: 300 });
      await screen.findByText('error');
      expect(getSeverityHeader(text.container).style.width).toBe('300px');
    });
  });

  describe('Row click behavior', () => {
    const ROW_ID = 'Timestamp = 1';
    const VIEWPORT_HEIGHT = 900;

    // The table is virtualized and jsdom performs no layout, so every element
    // measures 0px and the virtualizer renders no rows at all. Fake just enough
    // geometry for one screenful. Same approach as the MetricExplorer tests.
    let rectSpy: jest.SpyInstance;
    let clientHeightSpy: jest.SpyInstance;

    beforeAll(() => {
      rectSpy = jest
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: HTMLElement) {
          const height =
            this.dataset.testid === 'search-results-table'
              ? VIEWPORT_HEIGHT
              : 23;
          return {
            width: 580,
            height,
            top: 0,
            left: 0,
            right: 580,
            bottom: height,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          };
        });
      clientHeightSpy = jest
        .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
        .mockReturnValue(VIEWPORT_HEIGHT);
    });

    afterAll(() => {
      rectSpy.mockRestore();
      clientHeightSpy.mockRestore();
    });

    const baseProps = {
      displayedColumns: ['col1'],
      rows: [{ col1: 'value1' }],
      isLoading: false,
      dedupRows: false,
      hasNextPage: false,
      generateRowId: () => ({ where: ROW_ID, aliasWith: [] }),
      getRowWhere: () => ({ where: ROW_ID, aliasWith: [] }),
      columnTypeMap: new Map(),
      renderRowDetails: () => <div>row details</div>,
    };

    // A fresh jotai store per render keeps the stored preference from leaking
    // into the next test through the module-level preferences atom.
    const renderTable = (ui: ReactElement, rowClickAction?: RowClickAction) => {
      window.localStorage.clear();
      if (rowClickAction) {
        window.localStorage.setItem(
          'hdx-user-preferences',
          JSON.stringify({
            colorMode: 'dark',
            rowClickAction,
          } satisfies Partial<UserPreferences>),
        );
      }
      return renderWithMantine(<Provider>{ui}</Provider>);
    };

    it('opens the side panel on row click by default', async () => {
      const onRowDetailsClick = jest.fn();

      renderTable(
        <RawLogTable {...baseProps} onRowDetailsClick={onRowDetailsClick} />,
      );

      await userEvent.click(
        await screen.findByRole('button', {
          name: 'View details for log entry',
        }),
      );

      expect(onRowDetailsClick).toHaveBeenCalledTimes(1);
      expect(
        screen.queryByTestId(`expanded-row-${ROW_ID}`),
      ).not.toBeInTheDocument();
      // A row click already opens the panel, so the hover button would be a
      // second way to do the same thing.
      expect(
        screen.queryByRole('button', { name: 'Open in side panel' }),
      ).not.toBeInTheDocument();
    });

    it('expands the row inline when its body is clicked', async () => {
      const onRowDetailsClick = jest.fn();

      renderTable(
        <RawLogTable {...baseProps} onRowDetailsClick={onRowDetailsClick} />,
        'expand',
      );

      await userEvent.click(
        await screen.findByRole('button', { name: 'Expand log row' }),
      );

      const expandedRow = await screen.findByTestId(`expanded-row-${ROW_ID}`);
      expect(expandedRow).toBeVisible();
      expect(onRowDetailsClick).not.toHaveBeenCalled();

      // The expanded row keeps the side panel one click away, via URL params
      // rather than `onRowDetailsClick`.
      await userEvent.click(
        within(expandedRow).getByRole('button', {
          name: 'Open in side panel',
        }),
      );

      expect(mockSetQueryState).toHaveBeenCalledWith('rowWhere', ROW_ID);
    });

    // A table with its own `id` column must not overwrite the WHERE clause the
    // expanded row queries with (#3370).
    it('passes the row where clause to row details when the row has an id column', async () => {
      const aliasWith: WithClause[] = [
        {
          name: 'body',
          sql: { sql: 'Body', params: {} },
          isSubquery: false,
        },
      ];
      const renderRowDetails = jest.fn(() => <div>row details</div>);

      renderTable(
        <RawLogTable
          {...baseProps}
          rows={[
            { col1: 'value1', id: 'a5c1334f-9b43-44db-abc3-3412220272dd.0.0' },
          ]}
          generateRowId={() => ({ where: ROW_ID, aliasWith })}
          renderRowDetails={renderRowDetails}
          onRowDetailsClick={() => {}}
        />,
        'expand',
      );

      await userEvent.click(
        await screen.findByRole('button', { name: 'Expand log row' }),
      );

      await screen.findByTestId(`expanded-row-${ROW_ID}`);
      expect(renderRowDetails).toHaveBeenLastCalledWith(
        expect.objectContaining({ id: ROW_ID, aliasWith, col1: 'value1' }),
      );
    });

    it('collapses an expanded row when its body is clicked again', async () => {
      renderTable(
        <RawLogTable {...baseProps} onRowDetailsClick={() => {}} />,
        'expand',
      );

      await userEvent.click(
        await screen.findByRole('button', { name: 'Expand log row' }),
      );
      await userEvent.click(
        await screen.findByRole('button', { name: 'Collapse log row' }),
      );

      expect(
        screen.queryByTestId(`expanded-row-${ROW_ID}`),
      ).not.toBeInTheDocument();
    });

    it('opens the side panel from the row hover button', async () => {
      const onRowDetailsClick = jest.fn();

      renderTable(
        <RawLogTable {...baseProps} onRowDetailsClick={onRowDetailsClick} />,
        'expand',
      );

      await userEvent.click(
        await screen.findByRole('button', { name: 'Open in side panel' }),
      );

      expect(onRowDetailsClick).toHaveBeenCalledTimes(1);
      expect(
        screen.queryByTestId(`expanded-row-${ROW_ID}`),
      ).not.toBeInTheDocument();
    });

    // The expanded row is rendered by the expand-button column, so tables that
    // hide it have nowhere to put inline details.
    it('opens the side panel on row click when the expand button is hidden', async () => {
      const onRowDetailsClick = jest.fn();

      renderTable(
        <RawLogTable
          {...baseProps}
          showExpandButton={false}
          onRowDetailsClick={onRowDetailsClick}
        />,
        'expand',
      );

      await userEvent.click(
        await screen.findByRole('button', {
          name: 'View details for log entry',
        }),
      );

      expect(onRowDetailsClick).toHaveBeenCalledTimes(1);
    });

    // The ClickHouse dashboard's slow-query list renders inline details with no
    // side panel behind them.
    it('expands inline regardless of the preference when there is no side panel', async () => {
      renderTable(<RawLogTable {...baseProps} />, 'sidePanel');

      const rowBody = await screen.findByRole('button', {
        name: 'Expand log row',
      });
      expect(
        screen.queryByRole('button', { name: 'Open in side panel' }),
      ).not.toBeInTheDocument();

      await userEvent.click(rowBody);

      expect(await screen.findByTestId(`expanded-row-${ROW_ID}`)).toBeVisible();
      // The expanded row's maximize button would only write URL params nothing
      // reads, so it stays hidden here too.
      expect(
        screen.queryByRole('button', { name: 'Open in side panel' }),
      ).not.toBeInTheDocument();
    });

    // With the panel open it stays the active surface, so a row click moves it
    // rather than expanding rows behind it.
    it('moves the open side panel on row click instead of expanding', async () => {
      const onRowDetailsClick = jest.fn();

      renderTable(
        <RawLogTable
          {...baseProps}
          highlightedLineId="some-other-row"
          onRowDetailsClick={onRowDetailsClick}
        />,
        'expand',
      );

      await userEvent.click(
        await screen.findByRole('button', {
          name: 'View details for log entry',
        }),
      );

      expect(onRowDetailsClick).toHaveBeenCalledTimes(1);
      expect(
        screen.queryByTestId(`expanded-row-${ROW_ID}`),
      ).not.toBeInTheDocument();
    });
  });

  describe('Error state', () => {
    const paginationProps = {
      displayedColumns: ['col1'],
      rows: [] as Record<string, any>[],
      isLoading: false,
      dedupRows: false,
      hasNextPage: true,
      onRowDetailsClick: () => {},
      generateRowId: () => mockRowWhereResult,
      columnTypeMap: new Map(),
    };

    it('should not request another page while the query is in an error state', async () => {
      const fetchNextPage = jest.fn();

      renderWithMantine(
        <RawLogTable
          {...paginationProps}
          isError
          error={new Error('Timeout exceeded')}
          fetchNextPage={fetchNextPage}
        />,
      );

      expect(await screen.findByTestId('chart-error-state')).toBeTruthy();
      expect(fetchNextPage).not.toHaveBeenCalled();
    });

    it('should still request another page when there is no error', async () => {
      const fetchNextPage = jest.fn();

      renderWithMantine(
        <RawLogTable {...paginationProps} fetchNextPage={fetchNextPage} />,
      );

      await waitFor(() => expect(fetchNextPage).toHaveBeenCalled());
    });

    // Looking for a highlighted row that has not been loaded yet also advances
    // pages. Both auto-advance paths are active in jsdom, so these two cases
    // pin the highlighted-line guard alongside the scroll one.
    it('should not look for a highlighted row while the query is in an error state', async () => {
      const fetchNextPage = jest.fn();

      renderWithMantine(
        <RawLogTable
          {...paginationProps}
          rows={[{ col1: 'value1' }]}
          highlightedLineId="a-row-that-is-not-loaded"
          isError
          error={new Error('Timeout exceeded')}
          fetchNextPage={fetchNextPage}
        />,
      );

      expect(await screen.findByTestId('chart-error-state')).toBeTruthy();
      expect(fetchNextPage).not.toHaveBeenCalled();
    });

    it('should look for a highlighted row when there is no error', async () => {
      const fetchNextPage = jest.fn();

      renderWithMantine(
        <RawLogTable
          {...paginationProps}
          rows={[{ col1: 'value1' }]}
          highlightedLineId="a-row-that-is-not-loaded"
          fetchNextPage={fetchNextPage}
        />,
      );

      await waitFor(() => expect(fetchNextPage).toHaveBeenCalled());
    });
  });
});

describe('appendSelectWithAdditionalKeys', () => {
  it('should extract columns from partition key with nested function call', () => {
    const result = appendSelectWithAdditionalKeys(
      'col1, col2',
      'id, created_at',
      ' toStartOfInterval(timestamp, toIntervalDay(3))',
    );
    expect(result).toEqual({
      additionalKeysLength: 4,
      select:
        'col1,col2,timestamp,id,created_at,toStartOfInterval(timestamp, toIntervalDay(3))',
    });
  });

  it('should extract no columns from empty primary key and partition key', () => {
    const result = appendSelectWithAdditionalKeys('col1, col2', '', '', []);
    expect(result).toEqual({
      additionalKeysLength: 0,
      select: 'col1,col2',
    });
  });

  it('should extract columns from complex primary key', () => {
    const result = appendSelectWithAdditionalKeys(
      'col1, col2',
      'id, timestamp, toStartOfInterval(timestamp2, toIntervalDay(3))',
      "toStartOfInterval(timestamp, toIntervalDay(3)), date_diff('DAY', col3, col4), now(), toDate(col5 + INTERVAL 1 DAY)",
    );
    expect(result).toEqual({
      additionalKeysLength: 11,
      select:
        "col1,col2,timestamp,col3,col4,col5,id,timestamp2,toStartOfInterval(timestamp, toIntervalDay(3)),date_diff('DAY', col3, col4),now(),toDate(col5 + INTERVAL 1 DAY),toStartOfInterval(timestamp2, toIntervalDay(3))",
    });
  });

  it('should extract map columns', () => {
    const result = appendSelectWithAdditionalKeys(
      'col1, col2',
      `map['key']`,
      `map2['key'], map1['key3 ']`,
    );
    expect(result).toEqual({
      additionalKeysLength: 3,
      select: `col1,col2,map2['key'],map1['key3 '],map['key']`,
    });
  });

  it('should extract map columns', () => {
    const result = appendSelectWithAdditionalKeys(
      'col1, col2',
      ``,
      `map2['key.2']`,
    );
    expect(result).toEqual({
      additionalKeysLength: 1,
      select: `col1,col2,map2['key.2']`,
    });
  });

  it('should extract array columns', () => {
    const result = appendSelectWithAdditionalKeys(
      'col1, col2',
      `array[1]`,
      `array[2], array[3]`,
    );
    expect(result).toEqual({
      additionalKeysLength: 3,
      select: `col1,col2,array[2],array[3],array[1]`,
    });
  });

  it('should extract json columns', () => {
    const result = appendSelectWithAdditionalKeys(
      'col1, col2',
      `json.b`,
      `json.a, json.b.c, toStartOfDay(timestamp, json_2.d)`,
    );
    expect(result).toEqual({
      additionalKeysLength: 6,
      select: `col1,col2,json.a,json.b.c,timestamp,json_2.d,json.b,toStartOfDay(timestamp, json_2.d)`,
    });
  });

  it('should extract json columns with type specifiers', () => {
    const result = appendSelectWithAdditionalKeys(
      'col1, col2',
      `json.b.:Int64`,
      `toStartOfDay(json.a.b.:DateTime)`,
    );
    expect(result).toEqual({
      additionalKeysLength: 4,
      select: `col1,col2,json.a.b,json.b,toStartOfDay(json.a.b.:DateTime),json.b.:Int64`,
    });
  });

  it('should skip json columns with hard-to-parse type specifiers', () => {
    const result = appendSelectWithAdditionalKeys(
      'col1, col2',
      `json.b.:Array(String), col3`,
      ``,
    );
    expect(result).toEqual({
      additionalKeysLength: 2,
      select: `col1,col2,col3,json.b.:Array(String)`,
    });
  });

  it('should skip nested map references', () => {
    const result = appendSelectWithAdditionalKeys(
      'col1, col2',
      `map['key']['key2'], col3`,
      ``,
    );
    expect(result).toEqual({
      additionalKeysLength: 2,
      select: `col1,col2,col3,map['key']['key2']`,
    });
  });

  it('should append extraKeys to string select', () => {
    const result = appendSelectWithAdditionalKeys('col1, col2', 'id', '', [
      '__hdx_id',
    ]);
    expect(result).toEqual({
      additionalKeysLength: 2,
      select: 'col1,col2,id,__hdx_id',
    });
  });

  it('should not duplicate extraKeys already in select', () => {
    const result = appendSelectWithAdditionalKeys('col1, __hdx_id', 'id', '', [
      '__hdx_id',
    ]);
    expect(result).toEqual({
      additionalKeysLength: 1,
      select: 'col1,__hdx_id,id',
    });
  });

  it('should deduplicate extraKeys that overlap with primary/partition keys', () => {
    const result = appendSelectWithAdditionalKeys('col1, col2', 'id', '', [
      'id',
      '__hdx_id',
    ]);
    expect(result).toEqual({
      additionalKeysLength: 2,
      select: 'col1,col2,id,__hdx_id',
    });
  });

  it('should append extraKeys to array-style select', () => {
    const result = appendSelectWithAdditionalKeys(
      [{ valueExpression: 'col1' }, { valueExpression: 'col2' }],
      'id',
      '',
      ['__hdx_id'],
    );
    expect(result).toEqual({
      additionalKeysLength: 2,
      select: [
        { valueExpression: 'col1' },
        { valueExpression: 'col2' },
        { valueExpression: 'id' },
        { valueExpression: '__hdx_id' },
      ],
    });
  });

  // Tests matching the actual ClickHouse schemas in docker/otel-collector/schema/seed/

  it('otel_logs schema: ORDER BY (toStartOfFiveMinutes(Timestamp), ServiceName, Timestamp), PARTITION BY toDate(Timestamp)', () => {
    const result = appendSelectWithAdditionalKeys(
      'Timestamp, ServiceName, SeverityText, Body',
      'toStartOfFiveMinutes(Timestamp), ServiceName, Timestamp',
      'toDate(Timestamp)',
      ['_block_number', '_block_offset'],
    );
    // Raw expressions (toStartOfFiveMinutes(Timestamp), toDate(Timestamp)) are
    // appended alongside bare column references so the row WHERE clause can
    // filter on PK expressions directly.
    // Timestamp and ServiceName are already in select so they aren't added again.
    expect(result).toEqual({
      additionalKeysLength: 4,
      select:
        'Timestamp,ServiceName,SeverityText,Body,toDate(Timestamp),toStartOfFiveMinutes(Timestamp),_block_number,_block_offset',
    });
  });

  it('otel_traces schema: ORDER BY (ServiceName, SpanName, toDateTime(Timestamp)), PARTITION BY toDate(Timestamp)', () => {
    const result = appendSelectWithAdditionalKeys(
      'Timestamp, ServiceName, SpanName, Duration',
      'ServiceName, SpanName, toDateTime(Timestamp)',
      'toDate(Timestamp)',
      ['_block_number', '_block_offset'],
    );
    expect(result).toEqual({
      additionalKeysLength: 4,
      select:
        'Timestamp,ServiceName,SpanName,Duration,toDate(Timestamp),toDateTime(Timestamp),_block_number,_block_offset',
    });
  });

  it('otel_logs schema with __hdx_id after ServiceName in PK', () => {
    // represents some potential hash
    const result = appendSelectWithAdditionalKeys(
      'Timestamp, ServiceName, Body',
      'toStartOfFiveMinutes(Timestamp), ServiceName, __hdx_id, Timestamp',
      'toDate(Timestamp)',
      ['_block_number', '_block_offset'],
    );
    expect(result).toEqual({
      additionalKeysLength: 5,
      select:
        'Timestamp,ServiceName,Body,__hdx_id,toDate(Timestamp),toStartOfFiveMinutes(Timestamp),_block_number,_block_offset',
    });
  });
});

describe('getPersistedBlockColumns', () => {
  const engine = (settings: string) =>
    `MergeTree PARTITION BY toDate(Timestamp) ORDER BY (ServiceName, Timestamp) SETTINGS index_granularity = 8192${settings}`;

  it('returns both block columns when both are persisted', () => {
    expect(
      getPersistedBlockColumns(
        engine(
          ', enable_block_number_column = 1, enable_block_offset_column = 1',
        ),
      ),
    ).toEqual(['_block_number', '_block_offset']);
  });

  it('returns only _block_offset when only enable_block_offset_column is set', () => {
    expect(
      getPersistedBlockColumns(engine(', enable_block_offset_column = 1')),
    ).toEqual(['_block_offset']);
  });

  it('returns only _block_number when only enable_block_number_column is set', () => {
    expect(
      getPersistedBlockColumns(engine(', enable_block_number_column = 1')),
    ).toEqual(['_block_number']);
  });

  it('returns nothing when neither setting is present', () => {
    expect(getPersistedBlockColumns(engine(''))).toEqual([]);
    expect(getPersistedBlockColumns('')).toEqual([]);
  });

  it('accepts true as an enabled value', () => {
    expect(
      getPersistedBlockColumns(engine(', enable_block_offset_column = true')),
    ).toEqual(['_block_offset']);
  });

  it('falls back to the server setting when the table does not set it', () => {
    const serverSettings = new Map([
      ['enable_block_number_column', '1'],
      ['enable_block_offset_column', '1'],
    ]);
    expect(getPersistedBlockColumns(engine(''), serverSettings)).toEqual([
      '_block_number',
      '_block_offset',
    ]);
    expect(
      getPersistedBlockColumns(
        engine(', enable_block_number_column = 1'),
        new Map([['enable_block_offset_column', '1']]),
      ),
    ).toEqual(['_block_number', '_block_offset']);
  });

  it('prefers the table setting over the server setting', () => {
    expect(
      getPersistedBlockColumns(
        engine(', enable_block_number_column = 0'),
        new Map([
          ['enable_block_number_column', '1'],
          ['enable_block_offset_column', '0'],
        ]),
      ),
    ).toEqual([]);
  });
});

describe('useConfigWithAdditionalSelect', () => {
  const config: BuilderChartConfigWithDateRange = {
    connection: 'conn',
    from: { databaseName: 'default', tableName: 'otel_logs' },
    select: 'Timestamp, ServiceName, Body',
    where: '',
    whereLanguage: 'sql',
    timestampValueExpression: 'Timestamp',
    dateRange: [new Date(0), new Date(1)],
  };

  const mockMetadata = ({
    engine = 'MergeTree',
    engineFull,
    columns = [],
    mergeTreeSettings = new Map(),
    isMergeTreeSettingsLoading = false,
  }: {
    engine?: string;
    engineFull: string;
    columns?: { name: string; type: string }[];
    mergeTreeSettings?: Map<string, string>;
    isMergeTreeSettingsLoading?: boolean;
  }) => {
    mockUseTableMetadata.mockReturnValue({
      data: {
        primary_key: 'toStartOfFiveMinutes(Timestamp), ServiceName, Timestamp',
        partition_key: 'toDate(Timestamp)',
        engine,
        engine_full: engineFull,
      },
    });
    mockUseColumns.mockReturnValue({ data: columns });
    // react-query never reports a disabled query as loading
    mockUseMergeTreeSettings.mockImplementation(
      (_connectionId: string, { enabled }: { enabled: boolean }) => ({
        data: isMergeTreeSettingsLoading ? undefined : mergeTreeSettings,
        isLoading: enabled && isMergeTreeSettingsLoading,
      }),
    );
  };

  afterEach(() => {
    mockUseTableMetadata.mockReset();
    mockUseColumns.mockReset();
    mockUseMergeTreeSettings.mockReset();
  });

  it('keeps the full-row lookup, with _block_offset as a tiebreaker, when only the offset column is persisted', () => {
    mockMetadata({
      engineFull:
        'MergeTree PARTITION BY toDate(Timestamp) ORDER BY (toStartOfFiveMinutes(Timestamp), ServiceName, Timestamp) SETTINGS index_granularity = 8192, enable_block_offset_column = 1',
    });

    const { result } = renderHook(() =>
      useConfigWithAdditionalSelect(config, 'source-id'),
    );

    expect(result.current?.select).toBe(
      'Timestamp,ServiceName,Body,toDate(Timestamp),toStartOfFiveMinutes(Timestamp),_block_offset',
    );
    expect(result.current?.additionalKeysLength).toBe(3);
    expect(result.current?.rowKeyColumns).toBeUndefined();
  });

  it('keeps the full-row lookup, with _block_number as a tiebreaker, when only the number column is persisted', () => {
    mockMetadata({
      engineFull:
        'MergeTree ORDER BY Timestamp SETTINGS enable_block_number_column = 1',
    });

    const { result } = renderHook(() =>
      useConfigWithAdditionalSelect(config, 'source-id'),
    );

    expect(result.current?.select).toBe(
      'Timestamp,ServiceName,Body,toDate(Timestamp),toStartOfFiveMinutes(Timestamp),_block_number',
    );
    expect(result.current?.rowKeyColumns).toBeUndefined();
  });

  it('restricts the row lookup to PK + both block columns when both are persisted', () => {
    mockMetadata({
      engineFull:
        'MergeTree ORDER BY Timestamp SETTINGS enable_block_number_column = 1, enable_block_offset_column = 1',
    });

    const { result } = renderHook(() =>
      useConfigWithAdditionalSelect(config, 'source-id'),
    );

    expect(result.current?.select).toBe(
      'Timestamp,ServiceName,Body,toDate(Timestamp),toStartOfFiveMinutes(Timestamp),_block_number,_block_offset',
    );
    expect(result.current?.rowKeyColumns).toEqual(
      new Set([
        'toDate(Timestamp)',
        'toStartOfFiveMinutes(Timestamp)',
        'ServiceName',
        'Timestamp',
        '_block_number',
        '_block_offset',
      ]),
    );
    expect(result.current?.rowKeyColumns?.has('Body')).toBe(false);
  });

  // The OTel exporter's default otel_logs omits both settings and keys on a
  // second-precision TimestampTime, so PK + a server-enabled _block_offset is
  // not unique.
  it('keeps the full-row lookup when only the server enables _block_offset', () => {
    mockUseTableMetadata.mockReturnValue({
      data: {
        primary_key: 'ServiceName, TimestampTime',
        partition_key: 'toDate(TimestampTime)',
        engine: 'SharedMergeTree',
        engine_full:
          "SharedMergeTree('/clickhouse/tables/{uuid}/{shard}', '{replica}') PARTITION BY toDate(TimestampTime) PRIMARY KEY (ServiceName, TimestampTime) ORDER BY (ServiceName, TimestampTime, Timestamp) SETTINGS index_granularity = 8192, ttl_only_drop_parts = 1",
      },
    });
    mockUseColumns.mockReturnValue({ data: [] });
    mockUseMergeTreeSettings.mockReturnValue({
      data: new Map([
        ['enable_block_number_column', '0'],
        ['enable_block_offset_column', '1'],
      ]),
      isLoading: false,
    });

    const { result } = renderHook(() =>
      useConfigWithAdditionalSelect(config, 'source-id'),
    );

    expect(mockUseMergeTreeSettings).toHaveBeenCalledWith('conn', {
      enabled: true,
    });
    expect(result.current?.select).toBe(
      'Timestamp,ServiceName,Body,TimestampTime,toDate(TimestampTime),_block_offset',
    );
    expect(result.current?.rowKeyColumns).toBeUndefined();
  });

  it('keeps __hdx_id alongside a lone block column in the full-row lookup', () => {
    mockMetadata({
      engineFull:
        'MergeTree ORDER BY Timestamp SETTINGS enable_block_offset_column = 1',
      columns: [{ name: '__hdx_id', type: 'String' }],
    });

    const { result } = renderHook(() =>
      useConfigWithAdditionalSelect(config, 'source-id'),
    );

    expect(result.current?.select).toBe(
      'Timestamp,ServiceName,Body,toDate(Timestamp),toStartOfFiveMinutes(Timestamp),_block_offset,__hdx_id',
    );
    expect(result.current?.rowKeyColumns).toBeUndefined();
  });

  it('does not add __hdx_id when both block columns are persisted', () => {
    mockMetadata({
      engineFull:
        'MergeTree ORDER BY Timestamp SETTINGS enable_block_number_column = 1, enable_block_offset_column = 1',
      columns: [{ name: '__hdx_id', type: 'String' }],
    });

    const { result } = renderHook(() =>
      useConfigWithAdditionalSelect(config, 'source-id'),
    );

    expect(result.current?.select).toBe(
      'Timestamp,ServiceName,Body,toDate(Timestamp),toStartOfFiveMinutes(Timestamp),_block_number,_block_offset',
    );
    expect(result.current?.rowKeyColumns?.has('__hdx_id')).toBe(false);
  });

  it('falls back to __hdx_id and the full row when no block column is persisted', () => {
    mockMetadata({
      engineFull:
        'MergeTree ORDER BY Timestamp SETTINGS index_granularity = 8192',
      columns: [{ name: '__hdx_id', type: 'String' }],
    });

    const { result } = renderHook(() =>
      useConfigWithAdditionalSelect(config, 'source-id'),
    );

    expect(result.current?.select).toBe(
      'Timestamp,ServiceName,Body,toDate(Timestamp),toStartOfFiveMinutes(Timestamp),__hdx_id',
    );
    expect(result.current?.rowKeyColumns).toBeUndefined();
  });

  it('ignores block columns for aggregate queries without a sourceId', () => {
    mockMetadata({
      engineFull:
        'MergeTree ORDER BY Timestamp SETTINGS enable_block_offset_column = 1',
    });

    const { result } = renderHook(() => useConfigWithAdditionalSelect(config));

    expect(result.current?.select).toBe(
      'Timestamp,ServiceName,Body,toDate(Timestamp),toStartOfFiveMinutes(Timestamp)',
    );
    expect(result.current?.rowKeyColumns).toBeUndefined();
  });

  it('uses the server MergeTree settings when the table does not set them', () => {
    mockMetadata({
      engine: 'SharedMergeTree',
      engineFull:
        'SharedMergeTree ORDER BY Timestamp SETTINGS index_granularity = 8192',
      mergeTreeSettings: new Map([
        ['enable_block_number_column', '1'],
        ['enable_block_offset_column', '1'],
      ]),
    });

    const { result } = renderHook(() =>
      useConfigWithAdditionalSelect(config, 'source-id'),
    );

    expect(result.current?.select).toBe(
      'Timestamp,ServiceName,Body,toDate(Timestamp),toStartOfFiveMinutes(Timestamp),_block_number,_block_offset',
    );
    expect(result.current?.rowKeyColumns?.has('_block_number')).toBe(true);
    expect(result.current?.rowKeyColumns?.has('_block_offset')).toBe(true);
  });

  it('ignores the server MergeTree settings for non-MergeTree engines', () => {
    mockMetadata({
      engine: 'Merge',
      engineFull: "Merge('default', '^otel_logs')",
      mergeTreeSettings: new Map([['enable_block_number_column', '1']]),
    });

    const { result } = renderHook(() =>
      useConfigWithAdditionalSelect(config, 'source-id'),
    );

    expect(mockUseMergeTreeSettings).toHaveBeenCalledWith('conn', {
      enabled: false,
    });
    expect(result.current?.select).toBe(
      'Timestamp,ServiceName,Body,toDate(Timestamp),toStartOfFiveMinutes(Timestamp)',
    );
    expect(result.current?.rowKeyColumns).toBeUndefined();
  });

  it('skips the server MergeTree settings when the table sets both', () => {
    mockMetadata({
      engineFull:
        'MergeTree ORDER BY Timestamp SETTINGS enable_block_number_column = 0, enable_block_offset_column = 0',
      mergeTreeSettings: new Map([
        ['enable_block_number_column', '1'],
        ['enable_block_offset_column', '1'],
      ]),
      isMergeTreeSettingsLoading: true,
    });

    const { result } = renderHook(() =>
      useConfigWithAdditionalSelect(config, 'source-id'),
    );

    expect(mockUseMergeTreeSettings).toHaveBeenCalledWith('conn', {
      enabled: false,
    });
    expect(result.current?.select).toBe(
      'Timestamp,ServiceName,Body,toDate(Timestamp),toStartOfFiveMinutes(Timestamp)',
    );
  });

  it('waits for the server MergeTree settings before returning a config', () => {
    mockMetadata({
      engineFull: 'MergeTree ORDER BY Timestamp',
      isMergeTreeSettingsLoading: true,
    });

    const { result, rerender } = renderHook(() =>
      useConfigWithAdditionalSelect(config, 'source-id'),
    );

    expect(mockUseMergeTreeSettings).toHaveBeenCalledWith('conn', {
      enabled: true,
    });
    expect(result.current).toBeUndefined();

    mockMetadata({
      engineFull: 'MergeTree ORDER BY Timestamp',
      mergeTreeSettings: new Map([['enable_block_offset_column', '1']]),
    });
    rerender();

    expect(result.current?.select).toBe(
      'Timestamp,ServiceName,Body,toDate(Timestamp),toStartOfFiveMinutes(Timestamp),_block_offset',
    );
  });

  describe('with a row key expression', () => {
    const metadataLoading = () => {
      mockUseTableMetadata.mockReturnValue({ data: undefined });
      mockUseColumns.mockReturnValue({ data: undefined });
      mockUseMergeTreeSettings.mockReturnValue({
        data: undefined,
        isLoading: true,
      });
    };

    it('restricts the row lookup to the listed columns', () => {
      metadataLoading();

      const { result } = renderHook(() =>
        useConfigWithAdditionalSelect(
          config,
          'source-id',
          'ServiceName, Timestamp, _block_number, _block_offset',
        ),
      );

      expect(result.current?.select).toBe(
        'Timestamp,ServiceName,Body,_block_number,_block_offset',
      );
      expect(result.current?.additionalKeysLength).toBe(2);
      expect(result.current?.rowKeyColumns).toEqual(
        new Set(['ServiceName', 'Timestamp', '_block_number', '_block_offset']),
      );
      expect(result.current?.rowKeyColumns?.has('Body')).toBe(false);
    });

    it('returns a config without waiting for table metadata or settings', () => {
      metadataLoading();

      const { result } = renderHook(() =>
        useConfigWithAdditionalSelect(
          config,
          'source-id',
          'Timestamp, _block_number, _block_offset',
        ),
      );

      expect(mockUseTableMetadata).toHaveBeenCalledWith(expect.anything(), {
        enabled: false,
      });
      expect(mockUseColumns).toHaveBeenCalledWith(expect.anything(), {
        enabled: false,
      });
      expect(mockUseMergeTreeSettings).toHaveBeenCalledWith('conn', {
        enabled: false,
      });
      expect(result.current).toBeDefined();
    });

    it('does not split inside function calls', () => {
      metadataLoading();

      const { result } = renderHook(() =>
        useConfigWithAdditionalSelect(
          config,
          'source-id',
          'toYYYYMM(event_date), service, _block_number, _block_offset',
        ),
      );

      expect(result.current?.select).toBe(
        'Timestamp,ServiceName,Body,event_date,service,_block_number,_block_offset,toYYYYMM(event_date)',
      );
      expect(result.current?.additionalKeysLength).toBe(5);
      expect(result.current?.rowKeyColumns).toEqual(
        new Set([
          'toYYYYMM(event_date)',
          'service',
          '_block_number',
          '_block_offset',
          'event_date',
        ]),
      );
    });
  });
});
