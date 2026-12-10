import { findRemovedSourceFields } from '@/mcp/tools/sources/schemas';

const base = {
  kind: 'trace',
  name: 'Traces',
  connection: 'conn-1',
  from: { databaseName: 'default', tableName: 'otel_traces' },
  timestampValueExpression: 'Timestamp',
};

describe('findRemovedSourceFields', () => {
  it('lists stored fields the next save leaves out', () => {
    expect(
      findRemovedSourceFields(
        {
          ...base,
          _id: 'src-1',
          spanLinksValueExpression: 'Links',
          querySettings: [{ setting: 'max_threads', value: '4' }],
        },
        base,
      ),
    ).toEqual(['querySettings', 'spanLinksValueExpression']);
  });

  it('ignores values that only differ from unset by a default or emptiness', () => {
    expect(
      findRemovedSourceFields(
        {
          ...base,
          _id: 'src-1',
          disabled: false,
          durationPrecision: 3,
          querySettings: [],
          section: '',
        },
        base,
      ),
    ).toEqual([]);
  });

  it('reports a non-default value even for a defaulted field', () => {
    expect(
      findRemovedSourceFields(
        { ...base, disabled: true, durationPrecision: 9 },
        base,
      ),
    ).toEqual(['disabled', 'durationPrecision']);
  });
});
