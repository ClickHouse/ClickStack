import { PromqlReducer } from '@hyperdx/common-utils/dist/types';

import {
  getQueryShape,
  stripClientSideConfigFields,
} from '@/utils/chartConfig';

describe('stripClientSideConfigFields', () => {
  const promqlConfig = {
    configType: 'promql' as const,
    connection: 'conn',
    source: 'source-promql',
    promqlExpression: [
      {
        expression: 'up',
        queryType: 'range' as const,
        reducer: PromqlReducer.Max,
      },
      { expression: 'rate(http[5m])', alias: 'requests' },
    ],
  };

  it('drops the reducer from every expression', () => {
    expect(stripClientSideConfigFields(promqlConfig)).toEqual({
      ...promqlConfig,
      promqlExpression: [
        { expression: 'up', queryType: 'range' },
        { expression: 'rate(http[5m])', alias: 'requests' },
      ],
    });
  });

  it('normalizes the bare-string expression shape', () => {
    expect(
      stripClientSideConfigFields({ ...promqlConfig, promqlExpression: 'up' }),
    ).toEqual({ ...promqlConfig, promqlExpression: [{ expression: 'up' }] });
  });

  it('returns a non-PromQL config unchanged', () => {
    const config = {
      select: 'count()',
      from: { databaseName: 'db', tableName: 'logs' },
      where: '',
      connection: 'conn',
    };

    expect(stripClientSideConfigFields(config)).toBe(config);
  });
});

describe('getQueryShape', () => {
  const config = {
    configType: 'promql' as const,
    connection: 'conn',
    source: 'source-promql',
    promqlExpression: [{ expression: 'up' }],
  };

  it('is the same for every time window', () => {
    expect(
      getQueryShape({
        ...config,
        dateRange: [new Date(0), new Date(1000)],
        granularity: '1 minute',
        dateRangeEndInclusive: true,
      }),
    ).toEqual(
      getQueryShape({
        ...config,
        dateRange: [new Date(5000), new Date(9000)],
        granularity: 'auto',
      }),
    );
  });

  it('changes with the query', () => {
    expect(getQueryShape(config)).not.toEqual(
      getQueryShape({ ...config, promqlExpression: [{ expression: 'down' }] }),
    );
  });
});
