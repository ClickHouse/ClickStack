import { getCategoricalSeriesFilters } from '@/components/charts/useCategoricalChartFilters';

const countColumn = { name: 'count()', type: 'UInt64' };
const stringColumn = (name: string) => ({ name, type: 'String' });

describe('getCategoricalSeriesFilters', () => {
  it('filters on each group-by value', () => {
    expect(
      getCategoricalSeriesFilters({
        entry: { groupValues: ['checkout', 'prod'] },
        meta: [countColumn, stringColumn('svc'), stringColumn('env')],
        filterKeyByColumn: new Map([
          ['svc', 'ServiceName'],
          ['env', "ResourceAttributes['env']"],
        ]),
      }),
    ).toEqual([
      { key: 'ServiceName', value: 'checkout' },
      { key: "ResourceAttributes['env']", value: 'prod' },
    ]);
  });

  it('filters a PromQL series on its labels other than __name__', () => {
    expect(
      getCategoricalSeriesFilters({
        entry: { groupValues: ['up{service="api"}'] },
        meta: [stringColumn('series_name'), { name: 'value', type: 'Float64' }],
        filterKeyByColumn: new Map(),
        promqlSeriesLabels: {
          'up{service="api"}': { __name__: 'up', service: 'api' },
        },
      }),
    ).toEqual([{ key: 'service', value: 'api' }]);
  });

  it.each([
    ['numeric', { name: 'StatusCode', type: 'UInt16' }],
    ['DateTime', { name: 'hour', type: 'DateTime' }],
  ])(
    'is undefined when a %s group-by is not part of the label',
    (_, column) => {
      expect(
        getCategoricalSeriesFilters({
          entry: { groupValues: ['checkout'] },
          meta: [countColumn, stringColumn('ServiceName'), column],
          filterKeyByColumn: new Map([['ServiceName', 'ServiceName']]),
        }),
      ).toBeUndefined();
    },
  );

  it('is undefined when a group column has no filter key', () => {
    expect(
      getCategoricalSeriesFilters({
        entry: { groupValues: ['checkout', 'prod'] },
        meta: [countColumn, stringColumn('ServiceName'), stringColumn('env')],
        filterKeyByColumn: new Map([['ServiceName', 'ServiceName']]),
      }),
    ).toBeUndefined();
  });

  it.each([
    ['NULL', null],
    ['Map', { a: '1' }],
    ['Array', ['a']],
  ])('is undefined for a %s group value', (_, value) => {
    expect(
      getCategoricalSeriesFilters({
        entry: { groupValues: [value] },
        meta: [countColumn, stringColumn('col')],
        filterKeyByColumn: new Map([['col', 'col']]),
      }),
    ).toBeUndefined();
  });

  it('is undefined without group columns', () => {
    expect(
      getCategoricalSeriesFilters({
        entry: { groupValues: [] },
        meta: [countColumn],
        filterKeyByColumn: new Map(),
      }),
    ).toBeUndefined();
  });
});
