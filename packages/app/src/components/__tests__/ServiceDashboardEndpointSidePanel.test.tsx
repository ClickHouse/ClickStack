import type { Filter } from '@hyperdx/common-utils/dist/types';
import { SourceKind } from '@hyperdx/common-utils/dist/types';
import { MantineProvider } from '@mantine/core';
import { render } from '@testing-library/react';

import ServiceDashboardEndpointSidePanel from '@/components/ServiceDashboardEndpointSidePanel';

const ENDPOINT = "GET /x' OR '1'='1 \\";
const SERVICE = "svc' OR '1'='1";

jest.mock('nuqs', () => ({
  __esModule: true,
  parseAsString: {},
  useQueryState: () => [ENDPOINT, jest.fn()],
}));

jest.mock('@/source', () => ({
  useSource: () => ({
    data: {
      id: 'src',
      kind: SourceKind.Trace,
      connection: 'conn',
      from: { databaseName: 'd`b', tableName: 'spans` --' },
      timestampValueExpression: 'Timestamp',
    },
  }),
}));

jest.mock('@/hooks/useMetadata', () => ({
  useJsonColumns: () => ({ data: [] }),
}));

jest.mock('@/serviceDashboard', () => ({
  ...jest.requireActual('@/serviceDashboard'),
  useServiceDashboardExpressions: () => ({
    expressions: {
      service: 'ServiceName',
      spanName: 'SpanName',
      endpoint: 'SpanName',
      isSpanKindServer: "SpanKind = 'Server'",
      isError: "StatusCode = 'Error'",
      traceId: 'TraceId',
      duration: 'Duration',
      durationInMillis: 'Duration / 1e6',
      serverAddress: "SpanAttributes['server.address']",
      httpHost: "SpanAttributes['http.host']",
    },
  }),
}));

const mockListBarChart = jest.fn((_props: any) => null);
jest.mock('@/components/DBListBarChart', () => ({
  __esModule: true,
  default: (props: any) => mockListBarChart(props),
}));

const mockSlowestEvents = jest.fn((_props: any) => null);
jest.mock('@/components/ServiceDashboardSlowestEventsTile', () => ({
  __esModule: true,
  default: (props: any) => mockSlowestEvents(props),
}));

jest.mock('@/components/DBTimeChart', () => ({ DBTimeChart: () => null }));
jest.mock('@/ServicesDashboardPage', () => ({
  EndpointLatencyChart: () => null,
}));

const conditions = (filters: Filter[]) =>
  filters.map(f => ('condition' in f ? f.condition : ''));

describe('ServiceDashboardEndpointSidePanel', () => {
  beforeEach(() => {
    render(
      <MantineProvider>
        <ServiceDashboardEndpointSidePanel
          sourceId="src"
          service={SERVICE}
          searchedTimeRange={[new Date(0), new Date(1000)]}
        />
      </MantineProvider>,
    );
  });

  it('escapes endpoint and service values in panel filters', () => {
    const { extraFilters } = mockSlowestEvents.mock.calls[0][0];
    expect(conditions(extraFilters)).toEqual([
      "SpanName IN ('GET /x'' OR ''1''=''1 \\\\') AND SpanKind = 'Server'",
      "ServiceName IN ('svc'' OR ''1''=''1')",
    ]);
  });

  it('escapes values and quotes the table in the performance chart', () => {
    const { config } = mockListBarChart.mock.calls[0][0];
    const [serviceFilter, traceIdsFilter, spanNameFilter] = conditions(
      config.filters,
    );
    expect(serviceFilter).toBe("ServiceName = 'svc'' OR ''1''=''1'");
    expect(traceIdsFilter).toContain('FROM `d\\`b`.`spans\\` --`');
    expect(traceIdsFilter).toContain(
      "ServiceName = 'svc'' OR ''1''=''1' AND SpanName = 'GET /x'' OR ''1''=''1 \\\\'",
    );
    expect(spanNameFilter).toBe(
      "Duration >= 0 AND SpanName != 'GET /x'' OR ''1''=''1 \\\\'",
    );
  });
});
