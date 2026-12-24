import React from 'react';
import { enableMapSet } from 'immer';
import { JSDataType } from '@hyperdx/common-utils/dist/clickhouse';
import { Field } from '@hyperdx/common-utils/dist/core/metadata';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { fromAny, fromPartial } from '@total-typescript/shoehorn';

import { fieldAtCursor } from '@/components/SearchInput/luceneTerm';
import { LuceneLanguageFormatter } from '@/components/SearchInput/SearchInputV2';
import {
  deriveMapColumnsFromFields,
  useAutoCompleteOptions,
} from '@/hooks/useAutoCompleteOptions';
import {
  useAllFields,
  useGetKeyValues,
  useMetadataWithSettings,
} from '@/hooks/useMetadata';

enableMapSet();

// The hook transitively pulls in `useFetchFacets`, which touches almost
// every hook in `useMetadata` plus `usePinnedFilters` and `api.useMe`.
// Mocking each direct dependency is cheaper than wiring up a live
// QueryClient + source config just to render the tree.
jest.mock('@/api', () => ({
  __esModule: true,
  default: {
    useMe: jest
      .fn()
      .mockReturnValue({ data: null, isFetched: true, isLoading: false }),
  },
}));

jest.mock('@/searchFilters', () => ({
  __esModule: true,
  usePinnedFilters: jest.fn().mockReturnValue({
    isFieldPinned: () => false,
    isSharedFieldPinned: () => false,
  }),
  escapeFilterStateKeys: (state: unknown) => state,
}));

jest.mock('../useMetadata', () => {
  const actual = jest.requireActual('../useMetadata.tsx');
  return {
    __esModule: true,
    ...actual,
    useMetadataWithSettings: jest.fn().mockReturnValue({
      getKeyValuesWithMVs: jest.fn(),
      getAllKeyValues: jest.fn(),
    }),
    useAllFields: jest.fn(),
    useMultipleAllFields: jest.fn(),
    useGetKeyValues: jest.fn(),
    useColumns: jest.fn().mockReturnValue({ data: [], isLoading: false }),
    useDateTimeColumns: jest.fn().mockReturnValue(new Map()),
    useJsonColumns: jest.fn().mockReturnValue({ data: [] }),
    useMapColumns: jest.fn().mockReturnValue({ data: [] }),
  };
});

jest.mock('../../source', () => ({
  __esModule: true,
  useSource: jest.fn().mockReturnValue({ data: undefined }),
  useSources: jest.fn().mockReturnValue({ data: [], isLoading: false }),
}));

function makeWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return wrapper;
}

const luceneFormatter = new LuceneLanguageFormatter();

/** The field the input reports for `value` with the cursor at its end. */
const fieldOf = (value: string) => fieldAtCursor(value, value.length);

const mockFields: Field[] = [
  {
    path: ['ResourceAttributes'],
    jsType: JSDataType.Map,
    type: 'map',
  },
  {
    path: ['ResourceAttributes', 'service.name'],
    jsType: JSDataType.String,
    type: 'string',
  },
  {
    path: ['TraceAttributes', 'trace.id'],
    jsType: JSDataType.String,
    type: 'string',
  },
];

const mockTableConnection = {
  databaseName: 'test_db',
  tableName: 'traces',
  connectionId: 'conn1',
};

describe('useAutoCompleteOptions', () => {
  let wrapper: React.FC<{ children: React.ReactNode }>;

  beforeEach(() => {
    jest.clearAllMocks();

    jest.mocked(useAllFields).mockReturnValue(
      fromPartial({
        data: mockFields,
        isLoading: false,
        error: null,
      }),
    );

    jest.mocked(useGetKeyValues).mockReturnValue(
      fromPartial({
        data: undefined,
        isFetching: false,
      }),
    );

    wrapper = makeWrapper();
  });

  it('should return field options with correct lucene formatting', () => {
    const { result } = renderHook(
      () =>
        useAutoCompleteOptions(luceneFormatter, {
          fieldAtCursor: fieldOf('ResourceAttributes'),
          tableConnection: mockTableConnection,
        }),
      { wrapper },
    );

    expect(result.current.options).toEqual([
      {
        value: 'ResourceAttributes',
        label: 'ResourceAttributes (map)',
      },
      {
        value: 'ResourceAttributes.service.name',
        label: 'ResourceAttributes.service.name (string)',
      },
      {
        value: 'TraceAttributes.trace.id',
        label: 'TraceAttributes.trace.id (string)',
      },
    ]);
  });

  it('should return key value options with correct lucene formatting', () => {
    jest.mocked(useGetKeyValues).mockReturnValue(
      fromPartial({
        data: [
          {
            key: 'ResourceAttributes.service.name',
            value: ['frontend', 'backend'],
          },
        ],
        isFetching: false,
      }),
    );

    const { result } = renderHook(
      () =>
        useAutoCompleteOptions(luceneFormatter, {
          fieldAtCursor: fieldOf('ResourceAttributes.service.name'),
          tableConnection: mockTableConnection,
        }),
      { wrapper },
    );

    expect(result.current.options).toEqual([
      {
        value: 'ResourceAttributes',
        label: 'ResourceAttributes (map)',
      },
      {
        value: 'ResourceAttributes.service.name',
        label: 'ResourceAttributes.service.name (string)',
      },
      {
        value: 'TraceAttributes.trace.id',
        label: 'TraceAttributes.trace.id (string)',
      },
      {
        value: 'ResourceAttributes.service.name:"frontend"',
        label: 'ResourceAttributes.service.name:"frontend"',
      },
      {
        value: 'ResourceAttributes.service.name:"backend"',
        label: 'ResourceAttributes.service.name:"backend"',
      },
    ]);
  });

  it('should handle nested key value options', () => {
    // Map-typed keys can return object values at runtime, which Facet's
    // string[] type does not model.
    jest.mocked(useGetKeyValues).mockReturnValue(
      fromAny({
        data: [
          {
            key: 'ResourceAttributes',
            value: [
              {
                'service.name': 'frontend',
                'deployment.environment': 'production',
              },
            ],
          },
        ],
        isFetching: false,
      }),
    );

    const { result } = renderHook(
      () =>
        useAutoCompleteOptions(luceneFormatter, {
          fieldAtCursor: fieldOf('ResourceAttributes'),
          tableConnection: mockTableConnection,
        }),
      { wrapper },
    );

    expect(result.current.options).toEqual([
      {
        value: 'ResourceAttributes',
        label: 'ResourceAttributes (map)',
      },
      {
        value: 'ResourceAttributes.service.name',
        label: 'ResourceAttributes.service.name (string)',
      },
      {
        value: 'TraceAttributes.trace.id',
        label: 'TraceAttributes.trace.id (string)',
      },
      {
        value: 'ResourceAttributes.service.name:"frontend"',
        label: 'ResourceAttributes.service.name:"frontend"',
      },
      {
        value: 'ResourceAttributes.deployment.environment:"production"',
        label: 'ResourceAttributes.deployment.environment:"production"',
      },
    ]);
  });

  it('should handle additional suggestions', () => {
    const { result } = renderHook(
      () =>
        useAutoCompleteOptions(luceneFormatter, {
          fieldAtCursor: fieldOf('ResourceAttributes'),
          tableConnection: mockTableConnection,
          additionalSuggestions: ['custom.field'],
        }),
      { wrapper },
    );

    expect(result.current.options).toEqual([
      {
        value: 'ResourceAttributes',
        label: 'ResourceAttributes (map)',
      },
      {
        value: 'ResourceAttributes.service.name',
        label: 'ResourceAttributes.service.name (string)',
      },
      {
        value: 'TraceAttributes.trace.id',
        label: 'TraceAttributes.trace.id (string)',
      },
      {
        value: 'custom.field',
        label: 'custom.field',
      },
    ]);
  });

  // The hook has to hand the table connection down to field discovery, or
  // callers a source id can't serve — the dashboard-wide WHERE, metric
  // sources — get an empty field list. Asserted on the call args rather than
  // on `options` because `useAllFields` is mocked to return `mockFields`
  // unconditionally, which is exactly what hid the bug.
  it('discovers fields from the tableConnection when no sourceId is given', () => {
    renderHook(
      () =>
        useAutoCompleteOptions(luceneFormatter, {
          fieldAtCursor: fieldOf('ResourceAttributes'),
          tableConnection: mockTableConnection,
        }),
      { wrapper },
    );

    expect(jest.mocked(useAllFields).mock.calls.at(-1)?.[0]).toEqual(
      mockTableConnection,
    );
  });

  it('uses the first table connection when given an array', () => {
    renderHook(
      () =>
        useAutoCompleteOptions(luceneFormatter, {
          fieldAtCursor: fieldOf('ResourceAttributes'),
          tableConnection: [
            mockTableConnection,
            {
              databaseName: 'other_db',
              tableName: 'logs',
              connectionId: 'conn2',
            },
          ],
        }),
      { wrapper },
    );

    expect(jest.mocked(useAllFields).mock.calls.at(-1)?.[0]).toEqual(
      mockTableConnection,
    );
  });
});

// Which field's values the hook asks ClickHouse for, given what is typed.
describe('useAutoCompleteOptions value fetch', () => {
  const getAllKeyValues = () =>
    jest.mocked(jest.mocked(useMetadataWithSettings)().getAllKeyValues);

  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .mocked(useAllFields)
      .mockReturnValue(
        fromPartial({ data: mockFields, isLoading: false, error: null }),
      );
    jest
      .mocked(useGetKeyValues)
      .mockReturnValue(fromPartial({ data: undefined, isFetching: false }));
    getAllKeyValues().mockResolvedValue([]);
  });

  const render = (value: string) =>
    renderHook(
      () =>
        useAutoCompleteOptions(luceneFormatter, {
          fieldAtCursor: fieldOf(value),
          tableConnection: mockTableConnection,
        }),
      { wrapper: makeWrapper() },
    );
  const fetchedKeys = () =>
    getAllKeyValues().mock.calls.flatMap(([arg]) => arg.keyExpressions);

  it('fetches again for the same field when the time range changes', async () => {
    const field = fieldOf('ResourceAttributes.service.name:');
    const { rerender } = renderHook(
      ({ dateRange }: { dateRange: [Date, Date] }) =>
        useAutoCompleteOptions(luceneFormatter, {
          fieldAtCursor: field,
          tableConnection: mockTableConnection,
          dateRange,
        }),
      {
        wrapper: makeWrapper(),
        initialProps: { dateRange: [new Date(0), new Date(1000)] },
      },
    );
    await waitFor(() => expect(getAllKeyValues()).toHaveBeenCalledTimes(1));
    rerender({ dateRange: [new Date(0), new Date(2000)] });
    await waitFor(() => expect(getAllKeyValues()).toHaveBeenCalledTimes(2));
  });

  it.each([
    // A `.` boundary beats the `_` of a materialized mirror column.
    ['k8s.pod.name:', "ResourceAttributes['k8s.pod.name']"],
    // Fewer segments before the match win.
    ['url.full:', "LogAttributes['url.full']"],
  ])('resolves %j to one field to fetch', async (value, key) => {
    jest.mocked(useAllFields).mockReturnValue(
      fromPartial({
        data: [
          { path: ['ResourceAttributes'], jsType: JSDataType.Map, type: 'map' },
          { path: ['LogAttributes'], jsType: JSDataType.Map, type: 'map' },
          ...[
            ['ResourceAttributes', 'k8s.pod.name'],
            ['__hdx_materialized_k8s.pod.name'],
            ['LogAttributes', 'url.full'],
            ['LogAttributes', 'browser.document.url.full'],
          ].map(path => ({ path, jsType: JSDataType.String, type: 'String' })),
        ],
        isLoading: false,
        error: null,
      }),
    );
    render(value);
    await waitFor(() =>
      expect(fetchedKeys()).toEqual([expect.stringContaining(key)]),
    );
  });

  it('keeps the last values while a new time range refetches them', async () => {
    getAllKeyValues().mockResolvedValue([
      { key: "ResourceAttributes['service.name']", value: ['frontend'] },
    ]);
    const field = fieldOf('ResourceAttributes.service.name:');
    const pair = {
      value: 'ResourceAttributes.service.name:"frontend"',
      label: 'ResourceAttributes.service.name:"frontend"',
    };
    const { result, rerender } = renderHook(
      ({ dateRange }: { dateRange: [Date, Date] }) =>
        useAutoCompleteOptions(luceneFormatter, {
          fieldAtCursor: field,
          tableConnection: mockTableConnection,
          dateRange,
        }),
      {
        wrapper: makeWrapper(),
        initialProps: { dateRange: [new Date(0), new Date(1000)] },
      },
    );
    await waitFor(() => expect(result.current.options).toContainEqual(pair));
    // Live Tail moves the range; the values are cleared and fetched again.
    rerender({ dateRange: [new Date(0), new Date(2000)] });
    expect(result.current.options).toContainEqual(pair);
    await waitFor(() => expect(getAllKeyValues()).toHaveBeenCalledTimes(2));
    expect(result.current.options).toContainEqual(pair);
  });

  it('returns the values of the field at the cursor, stable across refetches', async () => {
    getAllKeyValues().mockResolvedValue([
      { key: "ResourceAttributes['service.name']", value: ['frontend'] },
    ]);
    const field = {
      name: 'ResourceAttributes.service.name',
      typedColon: false,
    };
    const { result, rerender } = renderHook(
      ({ dateRange }: { dateRange: [Date, Date] }) =>
        useAutoCompleteOptions(luceneFormatter, {
          fieldAtCursor: field,
          tableConnection: mockTableConnection,
          dateRange,
        }),
      {
        wrapper: makeWrapper(),
        initialProps: { dateRange: [new Date(0), new Date(1000)] },
      },
    );
    await waitFor(() =>
      expect(result.current.fieldValues).toEqual({
        name: 'ResourceAttributes.service.name',
        values: ['frontend'],
      }),
    );
    const first = result.current.fieldValues;
    rerender({ dateRange: [new Date(0), new Date(2000)] });
    await waitFor(() => expect(getAllKeyValues()).toHaveBeenCalledTimes(2));
    expect(result.current.fieldValues).toBe(first);
  });

  it('keeps values looked up earlier for bare-word suggestions, per table', async () => {
    getAllKeyValues().mockResolvedValue([
      { key: "ResourceAttributes['service.name']", value: ['frontend'] },
    ]);
    const pair = {
      value: 'ResourceAttributes.service.name:"frontend"',
      label: 'ResourceAttributes.service.name:"frontend"',
    };
    const { result, rerender } = renderHook(
      ({
        field,
        dateRange,
        table,
      }: {
        field: string;
        dateRange: [Date, Date];
        table: string;
      }) =>
        useAutoCompleteOptions(luceneFormatter, {
          fieldAtCursor: fieldOf(field),
          tableConnection: { ...mockTableConnection, tableName: table },
          dateRange,
        }),
      {
        wrapper: makeWrapper(),
        initialProps: {
          field: 'ResourceAttributes.service.name:',
          dateRange: [new Date(0), new Date(1000)],
          table: 'traces',
        },
      },
    );
    await waitFor(() => expect(result.current.options).toContainEqual(pair));
    // The cursor moves to a bare word and Live Tail moves the range: the
    // looked-up values are dropped upstream but still suggested here.
    rerender({
      field: 'front',
      dateRange: [new Date(0), new Date(2000)],
      table: 'traces',
    });
    await new Promise(r => setTimeout(r, 50));
    expect(result.current.options).toContainEqual(pair);
    // Another table starts afresh.
    rerender({
      field: 'front',
      dateRange: [new Date(0), new Date(2000)],
      table: 'logs',
    });
    await waitFor(() =>
      expect(result.current.options).not.toContainEqual(pair),
    );
  });

  it('keeps the fields while a new time range reloads them', async () => {
    const { result, rerender } = renderHook(
      ({ dateRange }: { dateRange: [Date, Date] }) =>
        useAutoCompleteOptions(luceneFormatter, {
          tableConnection: mockTableConnection,
          dateRange,
        }),
      {
        wrapper: makeWrapper(),
        initialProps: { dateRange: [new Date(0), new Date(1000)] },
      },
    );
    const field = {
      value: 'ResourceAttributes.service.name',
      label: 'ResourceAttributes.service.name (string)',
    };
    await waitFor(() => expect(result.current.options).toContainEqual(field));
    jest
      .mocked(useAllFields)
      .mockReturnValue(
        fromPartial({ data: undefined, isLoading: true, error: null }),
      );
    rerender({ dateRange: [new Date(0), new Date(2000)] });
    expect(result.current.options).toContainEqual(field);
  });

  it('does not retry a failed fetch in a loop', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    getAllKeyValues().mockRejectedValue(new Error('ClickHouse is down'));
    render('ResourceAttributes.service.name:');
    await waitFor(() => expect(getAllKeyValues()).toHaveBeenCalled());
    // Long enough for a loop to show: each attempt fails within a tick.
    await new Promise(r => setTimeout(r, 100));
    expect(getAllKeyValues()).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the exact field', 'ResourceAttributes.service.name:'],
    [
      'the exact field behind an operator',
      '-(ResourceAttributes.service.name:',
    ],
    ['the only field ending in the typed segments', 'service.name:fro'],
    ['the field typed in another case', 'resourceattributes.service.name:'],
    ['the only field ending in the typed text', 'ice.name:fro'],
  ])('fetches values for %s', async (_, value) => {
    render(value);
    await waitFor(() =>
      expect(fetchedKeys()).toEqual([expect.stringContaining('service.name')]),
    );
  });

  it.each([
    ['a field ending no field has', 'xyz.name:fro'],
    ['segments without a colon yet', 'service.name'],
  ])('fetches nothing for %s', async (_, value) => {
    render(value);
    // Give a fetch the chance to start before asserting it didn't.
    await new Promise(r => setTimeout(r, 50));
    expect(getAllKeyValues()).not.toHaveBeenCalled();
  });
});

// HDX-4369: pins the threading from "field list" -> "mapColumns" inside
// useAutoCompleteOptions. The hook uses the derived array as the third
// argument to mergePath when computing `searchKeys`, so a regression here
// silently re-introduces the illegal `Map[N+1]` SQL.
describe('deriveMapColumnsFromFields', () => {
  it('returns top-level Map column names', () => {
    const fields: Field[] = [
      { path: ['LogAttributes'], jsType: JSDataType.Map, type: 'map' },
      { path: ['ResourceAttributes'], jsType: JSDataType.Map, type: 'map' },
      {
        path: ['ServiceName'],
        jsType: JSDataType.String,
        type: 'String',
      },
    ];
    expect(deriveMapColumnsFromFields(fields)).toEqual([
      'LogAttributes',
      'ResourceAttributes',
    ]);
  });

  it('matches wrapped Map types via the canonical jsType', () => {
    // convertCHDataTypeToJSType peels off LowCardinality(...) and
    // Nullable(...) before classifying, so jsType is the canonical signal.
    // A raw-string check on f.type would miss these wrappers and silently
    // fall through to the array-index path in mergePath.
    const fields: Field[] = [
      {
        path: ['LowCardMap'],
        jsType: JSDataType.Map,
        type: 'LowCardinality(Map(String, String))',
      },
      {
        path: ['NullableMap'],
        jsType: JSDataType.Map,
        type: 'Nullable(Map(String, UInt8))',
      },
    ];
    expect(deriveMapColumnsFromFields(fields)).toEqual([
      'LowCardMap',
      'NullableMap',
    ]);
  });

  it('excludes nested fields (path.length > 1)', () => {
    // Sub-keys under a Map (e.g. ResourceAttributes.service.name) are not
    // themselves Map-typed parents; including them would change mergePath's
    // semantics for the outer column.
    const fields: Field[] = [
      { path: ['ResourceAttributes'], jsType: JSDataType.Map, type: 'Map' },
      {
        path: ['ResourceAttributes', 'service.name'],
        jsType: JSDataType.String,
        type: 'String',
      },
    ];
    expect(deriveMapColumnsFromFields(fields)).toEqual(['ResourceAttributes']);
  });

  it('excludes non-Map columns even when path.length === 1', () => {
    const fields: Field[] = [
      { path: ['BodyJson'], jsType: JSDataType.JSON, type: 'JSON' },
      { path: ['Timestamp'], jsType: JSDataType.Date, type: 'DateTime64(9)' },
      { path: ['Body'], jsType: JSDataType.String, type: 'String' },
    ];
    expect(deriveMapColumnsFromFields(fields)).toEqual([]);
  });

  it('handles undefined and empty inputs without throwing', () => {
    expect(deriveMapColumnsFromFields(undefined)).toEqual([]);
    expect(deriveMapColumnsFromFields([])).toEqual([]);
  });
});
