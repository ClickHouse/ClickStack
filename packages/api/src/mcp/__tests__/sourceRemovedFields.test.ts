import { SourceSchemaNoId } from '@hyperdx/common-utils/dist/types';

import { findRemovedSourceFields } from '@/mcp/tools/sources/schemas';

const input = {
  kind: 'trace',
  name: 'Traces',
  connection: 'conn-1',
  from: { databaseName: 'default', tableName: 'otel_traces' },
  timestampValueExpression: 'Timestamp',
  defaultTableSelectExpression: 'Timestamp, SpanName',
  durationExpression: 'Duration',
  traceIdExpression: 'TraceId',
  spanIdExpression: 'SpanId',
  parentSpanIdExpression: 'ParentSpanId',
  spanNameExpression: 'SpanName',
  spanKindExpression: 'SpanKind',
};

// Mirrors saveSource: the agent's input, and what SourceSchemaNoId makes of it.
function removed(
  existing: Record<string, unknown>,
  next: Record<string, unknown> = input,
) {
  return findRemovedSourceFields(existing, next, SourceSchemaNoId.parse(next));
}

const NONE = { omitted: [], droppedByKind: [] };

describe('findRemovedSourceFields', () => {
  it('lists stored fields the next save leaves out', () => {
    expect(
      removed({
        ...input,
        _id: 'src-1',
        spanLinksValueExpression: 'Links',
        querySettings: [{ setting: 'max_threads', value: '4' }],
      }),
    ).toEqual({
      omitted: ['querySettings', 'spanLinksValueExpression'],
      droppedByKind: [],
    });
  });

  it('ignores values that only differ from unset by a default or emptiness', () => {
    expect(
      removed({
        ...input,
        _id: 'src-1',
        disabled: false,
        durationPrecision: 3,
        querySettings: [],
        section: '',
      }),
    ).toEqual(NONE);
  });

  it('reports a non-default value the parse would reset to its default', () => {
    expect(removed({ ...input, disabled: true, durationPrecision: 9 })).toEqual(
      { omitted: ['disabled', 'durationPrecision'], droppedByKind: [] },
    );
  });

  it('keeps a non-default value the save sends again', () => {
    expect(
      removed(
        { ...input, durationPrecision: 9 },
        { ...input, durationPrecision: 9 },
      ),
    ).toEqual(NONE);
  });

  it('reports subkeys lost from a kept object field as paths', () => {
    const rollups = {
      kvRollupTable: 'otel_traces_kv_rollup_15m',
      granularity: '15 minute',
    };
    expect(
      removed(
        {
          ...input,
          metadataMaterializedViews: {
            ...rollups,
            keyRollupTable: 'otel_traces_key_rollup_15m',
          },
        },
        { ...input, metadataMaterializedViews: rollups },
      ),
    ).toEqual({
      omitted: ['metadataMaterializedViews.keyRollupTable'],
      droppedByKind: [],
    });
  });

  it('separates fields the new kind drops, sent or not, from omitted ones', () => {
    expect(
      removed(
        {
          ...input,
          kind: 'log',
          serviceNameExpression: 'ServiceName',
          bodyExpression: 'Body',
          severityTextExpression: 'SeverityText',
        },
        { ...input, bodyExpression: 'Body' },
      ),
    ).toEqual({
      omitted: ['serviceNameExpression'],
      droppedByKind: ['bodyExpression', 'severityTextExpression'],
    });
  });
});
