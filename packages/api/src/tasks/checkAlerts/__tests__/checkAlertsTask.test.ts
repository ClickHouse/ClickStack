import { ClickhouseClient } from '@hyperdx/common-utils/dist/clickhouse/node';
import { fromAny, fromPartial } from '@total-typescript/shoehorn';
import mongoose from 'mongoose';

import * as config from '@/config';
import { ObjectId } from '@/models';
import {
  AlertSource,
  AlertState,
  AlertThresholdType,
  IAlert,
} from '@/models/alert';
import { ISource } from '@/models/source';
import { IWebhook } from '@/models/webhook';
import * as checkAlerts from '@/tasks/checkAlerts';
import CheckAlertTask, {
  AggregatedAlertHistory,
  partitionPreviousMapsByAlert,
} from '@/tasks/checkAlerts';
import {
  AlertDetails,
  AlertProvider,
  AlertTask,
  AlertTaskType,
  loadProvider,
} from '@/tasks/checkAlerts/providers';
import { CheckAlertsTaskArgs, TaskName } from '@/tasks/types';

jest.mock('@/tasks/checkAlerts/providers', () => {
  return {
    ...jest.requireActual('@/tasks/checkAlerts/providers'),
    loadProvider: jest.fn(),
  };
});

type TestHistory = Omit<AggregatedAlertHistory, '_id'>;

const buildHistory = (group?: string): TestHistory => ({
  createdAt: new Date('2026-01-01T00:00:00Z'),
  state: AlertState.OK,
  group,
});

const buildPartitionTask = (
  alerts: { id: string; previousMap: Map<string, TestHistory> }[],
  teamId = new mongoose.Types.ObjectId(),
): AlertTask =>
  fromPartial({
    alerts: alerts.map(({ id, previousMap }) => ({
      alert: {
        id,
        team: { _id: teamId },
        source: AlertSource.SAVED_SEARCH,
        threshold: 10,
        thresholdType: AlertThresholdType.ABOVE,
        interval: '1m',
        channel: { type: 'webhook', webhookId: 'webhook-123' },
      },
      taskType: AlertTaskType.SAVED_SEARCH,
      previousMap,
    })),
    conn: {
      id: 'conn-123',
      _id: new mongoose.Types.ObjectId(),
      host: config.CLICKHOUSE_HOST,
      username: config.CLICKHOUSE_USER,
      password: config.CLICKHOUSE_PASSWORD,
      name: '',
      team: teamId,
    },
    now: new Date(),
  });

describe('partitionPreviousMapsByAlert', () => {
  it('gives each alert only its own entries from a shared map, keys unchanged', () => {
    const groupedA = buildHistory('service:api');
    const groupedB = buildHistory('service:web');
    const ungrouped = buildHistory();
    const otherAlert = buildHistory();
    const shared = new Map([
      ['grouped||service:api', groupedA],
      ['grouped||service:web', groupedB],
      ['ungrouped', ungrouped],
      ['not-in-tick', otherAlert],
    ]);

    const [task] = partitionPreviousMapsByAlert([
      buildPartitionTask([
        { id: 'grouped', previousMap: shared },
        { id: 'ungrouped', previousMap: shared },
        { id: 'no-history', previousMap: shared },
      ]),
    ]);

    expect(task.alerts[0].previousMap).toEqual(
      new Map([
        ['grouped||service:api', groupedA],
        ['grouped||service:web', groupedB],
      ]),
    );
    expect(task.alerts[1].previousMap).toEqual(
      new Map([['ungrouped', ungrouped]]),
    );
    expect(task.alerts[2].previousMap.size).toBe(0);
  });

  it('keeps a group name that contains the delimiter with its alert', () => {
    const history = buildHistory('path:a||b');
    const shared = new Map([['alert-1||path:a||b', history]]);

    const [task] = partitionPreviousMapsByAlert([
      buildPartitionTask([{ id: 'alert-1', previousMap: shared }]),
    ]);

    expect(task.alerts[0].previousMap).toEqual(
      new Map([['alert-1||path:a||b', history]]),
    );
  });

  it('splits maps shared across tasks and keeps already separate maps', () => {
    const shared = new Map([
      ['alert-1', buildHistory()],
      ['alert-2||g:1', buildHistory('g:1')],
    ]);
    const own = new Map([['alert-3', buildHistory()]]);

    const tasks = partitionPreviousMapsByAlert([
      buildPartitionTask([{ id: 'alert-1', previousMap: shared }]),
      buildPartitionTask([
        { id: 'alert-2', previousMap: shared },
        { id: 'alert-3', previousMap: own },
      ]),
    ]);

    expect([...tasks[0].alerts[0].previousMap.keys()]).toEqual(['alert-1']);
    expect([...tasks[1].alerts[0].previousMap.keys()]).toEqual([
      'alert-2||g:1',
    ]);
    expect([...tasks[1].alerts[1].previousMap.keys()]).toEqual(['alert-3']);
  });

  it('does not mutate the input tasks or maps', () => {
    const shared = new Map([
      ['alert-1', buildHistory()],
      ['alert-2', buildHistory()],
    ]);
    const input = buildPartitionTask([
      { id: 'alert-1', previousMap: shared },
      { id: 'alert-2', previousMap: shared },
    ]);

    partitionPreviousMapsByAlert([input]);

    expect(shared.size).toBe(2);
    expect(input.alerts[0].previousMap).toBe(shared);
    expect(input.alerts[1].previousMap).toBe(shared);
  });
});

describe('CheckAlertTask', () => {
  describe('execute', () => {
    let mockAlertProvider: jest.Mocked<AlertProvider>;
    let mockProcessAlert: jest.SpyInstance;

    beforeEach(() => {
      jest.clearAllMocks();

      mockAlertProvider = {
        init: jest.fn(),
        getAlertTasks: jest.fn(),
        getWebhooks: jest.fn(),
        updateAlertState: jest.fn(),
        recordAlertErrors: jest.fn(),
        asyncDispose: jest.fn(),
        buildChartLink: jest.fn(),
        buildAlertDetailsLink: jest.fn(),
        buildLogSearchLink: jest.fn(),
        getClickHouseClient: jest
          .fn()
          .mockResolvedValue(fromPartial<ClickhouseClient>({})),
      };

      jest.mocked(loadProvider).mockResolvedValue(mockAlertProvider);

      mockProcessAlert = jest
        .spyOn(checkAlerts, 'processAlert')
        .mockResolvedValue(undefined);
    });

    afterEach(async () => {
      jest.clearAllMocks();
    });

    it('should throw error for invalid task name', async () => {
      const args = fromAny<CheckAlertsTaskArgs, { taskName: string }>({
        taskName: 'invalid-task',
      });
      const task = new CheckAlertTask(args);

      await expect(task.execute()).rejects.toThrow(
        `CheckAlertTask can only handle 'check-alerts' tasks, received: invalid-task`,
      );
    });

    it('should execute successfully with no alert tasks', async () => {
      const args: CheckAlertsTaskArgs = { taskName: TaskName.CHECK_ALERTS };
      const task = new CheckAlertTask(args);

      mockAlertProvider.getAlertTasks.mockResolvedValue([]);
      mockAlertProvider.getWebhooks.mockResolvedValue(new Map());

      await task.execute();

      const mockLoadProvider = jest.mocked(loadProvider);
      expect(mockLoadProvider).toHaveBeenCalledWith(undefined);
      expect(mockAlertProvider.init).toHaveBeenCalled();
      expect(mockAlertProvider.getAlertTasks).toHaveBeenCalled();
      expect(mockAlertProvider.getWebhooks).not.toHaveBeenCalled();
      expect(mockProcessAlert).not.toHaveBeenCalled();
    });

    it('should execute successfully with custom provider', async () => {
      const args: CheckAlertsTaskArgs = {
        taskName: TaskName.CHECK_ALERTS,
        provider: 'custom-provider',
      };
      const task = new CheckAlertTask(args);

      mockAlertProvider.getAlertTasks.mockResolvedValue([]);
      mockAlertProvider.getWebhooks.mockResolvedValue(new Map());

      await task.execute();

      const mockLoadProvider = jest.mocked(loadProvider);
      expect(mockLoadProvider).toHaveBeenCalledWith('custom-provider');
      expect(mockAlertProvider.init).toHaveBeenCalled();
    });

    it('should process alert tasks', async () => {
      const args: CheckAlertsTaskArgs = { taskName: TaskName.CHECK_ALERTS };
      const task = new CheckAlertTask(args);

      const mockAlert: IAlert = fromPartial({
        id: 'alert-123',
        team: { _id: new mongoose.Types.ObjectId() },
        source: AlertSource.SAVED_SEARCH,
        threshold: 10,
        thresholdType: AlertThresholdType.ABOVE,
        interval: '5m',
        channel: { type: 'webhook', webhookId: 'webhook-123' },
      });

      const mockSource: ISource = fromPartial({
        id: 'source-123',
        from: { databaseName: 'default', tableName: 'otel_logs' },
        timestampValueExpression: 'Timestamp',
      });

      const mockAlertTask = {
        alerts: [
          fromPartial<AlertDetails>({
            alert: mockAlert,
            source: mockSource,
            taskType: AlertTaskType.SAVED_SEARCH,
            previousMap: new Map(),
          }),
        ],
        conn: {
          id: 'conn-123',
          _id: new mongoose.Types.ObjectId(),
          host: config.CLICKHOUSE_HOST,
          username: config.CLICKHOUSE_USER,
          password: config.CLICKHOUSE_PASSWORD,
          name: '',
          team: new mongoose.Types.ObjectId(),
        },
        now: new Date(),
      };

      const teamWebhooksById = new Map<string, IWebhook>([
        [
          'webhook-123',
          fromAny({
            _id: 'webhook-123',
            url: 'http://example.com/webhook',
          }),
        ],
      ]);

      mockAlertProvider.getAlertTasks.mockResolvedValue([mockAlertTask]);
      mockAlertProvider.getWebhooks.mockResolvedValue(teamWebhooksById);
      mockAlertProvider.getClickHouseClient.mockResolvedValue(
        new ClickhouseClient({}),
      );

      await task.execute();

      expect(mockAlertProvider.getAlertTasks).toHaveBeenCalled();
      expect(mockProcessAlert).toHaveBeenCalledWith(
        mockAlertTask.now,
        mockAlertTask.alerts[0],
        expect.any(ClickhouseClient),
        'conn-123',
        mockAlertProvider,
        teamWebhooksById,
      );

      mockProcessAlert.mockRestore();
    });

    it("should ensure that the correct team's webhooks are passed to processAlert", async () => {
      const args: CheckAlertsTaskArgs = { taskName: TaskName.CHECK_ALERTS };
      const task = new CheckAlertTask(args);

      // Create two teams
      const team1Id = new mongoose.Types.ObjectId();
      const team2Id = new mongoose.Types.ObjectId();

      const mockAlert1: IAlert = fromPartial({
        id: 'alert-123',
        team: { _id: team1Id },
        source: AlertSource.SAVED_SEARCH,
        threshold: 10,
        thresholdType: AlertThresholdType.ABOVE,
        interval: '5m',
        channel: { type: 'webhook', webhookId: 'webhook-team1' },
      });

      const mockAlert2: IAlert = fromPartial({
        id: 'alert-456',
        team: { _id: team2Id },
        source: AlertSource.SAVED_SEARCH,
        threshold: 5,
        thresholdType: AlertThresholdType.BELOW,
        interval: '1m',
        channel: { type: 'webhook', webhookId: 'webhook-team2' },
      });

      const mockSource: ISource = fromPartial({
        id: 'source-123',
        from: { databaseName: 'default', tableName: 'otel_logs' },
        timestampValueExpression: 'Timestamp',
      });

      const mockAlertTask1 = {
        alerts: [
          fromPartial<AlertDetails>({
            alert: mockAlert1,
            source: mockSource,
            taskType: AlertTaskType.SAVED_SEARCH,
            previousMap: new Map(),
          }),
        ],
        conn: {
          id: 'conn-123',
          _id: new mongoose.Types.ObjectId(),
          host: config.CLICKHOUSE_HOST,
          username: config.CLICKHOUSE_USER,
          password: config.CLICKHOUSE_PASSWORD,
          name: 'Team1 Connection',
          team: team1Id,
        },
        now: new Date(),
      };

      const mockAlertTask2 = {
        alerts: [
          fromPartial<AlertDetails>({
            alert: mockAlert2,
            source: mockSource,
            taskType: AlertTaskType.SAVED_SEARCH,
            previousMap: new Map(),
          }),
        ],
        conn: {
          id: 'conn-456',
          _id: new mongoose.Types.ObjectId(),
          host: config.CLICKHOUSE_HOST,
          username: config.CLICKHOUSE_USER,
          password: config.CLICKHOUSE_PASSWORD,
          name: 'Team2 Connection',
          team: team2Id,
        },
        now: new Date(),
      };

      // Create team-specific webhooks
      const team1WebhooksById = new Map<string, IWebhook>([
        [
          'webhook-team1',
          fromAny({
            _id: 'webhook-team1',
            name: 'Team1 Webhook',
            url: 'http://team1.example.com/webhook',
            team: team1Id,
          }),
        ],
      ]);

      const team2WebhooksById = new Map<string, IWebhook>([
        [
          'webhook-team2',
          fromAny({
            _id: 'webhook-team2',
            name: 'Team2 Webhook',
            url: 'http://team2.example.com/webhook',
            team: team2Id,
          }),
        ],
      ]);

      mockAlertProvider.getAlertTasks.mockResolvedValue([
        mockAlertTask1,
        mockAlertTask2,
      ]);

      mockAlertProvider.getClickHouseClient.mockResolvedValue(
        new ClickhouseClient({}),
      );

      // Mock getWebhooks to return team-specific webhooks
      mockAlertProvider.getWebhooks.mockImplementation(
        (teamId: string | ObjectId): Promise<Map<string, IWebhook>> => {
          if (teamId === team1Id.toString()) {
            return Promise.resolve(team1WebhooksById);
          } else if (teamId === team2Id.toString()) {
            return Promise.resolve(team2WebhooksById);
          }
          return Promise.resolve(new Map());
        },
      );

      await task.execute();

      // Verify processAlert was called twice with correct team-specific webhooks
      expect(mockProcessAlert).toHaveBeenCalledTimes(2);

      // First call should use team1's webhooks
      expect(mockProcessAlert).toHaveBeenNthCalledWith(
        1,
        mockAlertTask1.now,
        mockAlertTask1.alerts[0],
        expect.any(ClickhouseClient),
        'conn-123',
        mockAlertProvider,
        team1WebhooksById,
      );

      // Second call should use team2's webhooks
      expect(mockProcessAlert).toHaveBeenNthCalledWith(
        2,
        mockAlertTask2.now,
        mockAlertTask2.alerts[0],
        expect.any(ClickhouseClient),
        'conn-456',
        mockAlertProvider,
        team2WebhooksById,
      );

      // Verify getWebhooks was called for each team
      expect(mockAlertProvider.getWebhooks).toHaveBeenCalledWith(
        team1Id.toString(),
      );
      expect(mockAlertProvider.getWebhooks).toHaveBeenCalledWith(
        team2Id.toString(),
      );
    });

    it('should pass each alert only its own previous history', async () => {
      const args: CheckAlertsTaskArgs = { taskName: TaskName.CHECK_ALERTS };
      const task = new CheckAlertTask(args);

      const groupA = buildHistory('g:a');
      const groupB = buildHistory('g:b');
      const ungrouped = buildHistory();
      const shared = new Map([
        ['alert-1||g:a', groupA],
        ['alert-1||g:b', groupB],
        ['alert-2', ungrouped],
      ]);

      mockAlertProvider.getAlertTasks.mockResolvedValue([
        buildPartitionTask([
          { id: 'alert-1', previousMap: shared },
          { id: 'alert-2', previousMap: shared },
        ]),
      ]);
      mockAlertProvider.getWebhooks.mockResolvedValue(new Map());
      mockAlertProvider.getClickHouseClient.mockResolvedValue(
        new ClickhouseClient({}),
      );
      const receivedMaps = new Map<string, Map<string, unknown>>();
      mockProcessAlert.mockImplementation(
        async (_now: Date, details: AlertDetails) => {
          receivedMaps.set(details.alert.id, details.previousMap);
        },
      );

      await task.execute();

      expect(receivedMaps).toEqual(
        new Map([
          [
            'alert-1',
            new Map([
              ['alert-1||g:a', groupA],
              ['alert-1||g:b', groupB],
            ]),
          ],
          ['alert-2', new Map([['alert-2', ungrouped]])],
        ]),
      );
      expect(shared.size).toBe(3);
    });

    describe('when a connection fails', () => {
      // The task queue runs batches fire-and-forget, and the worker's global
      // unhandledRejection handler exits the process, so a single failing
      // ClickHouse connection must not escape as a rejected promise.
      let unhandledRejections: unknown[];
      let onUnhandledRejection: (reason: unknown) => void;

      const buildAlertTask = (
        connId: string,
        alertId: string,
        teamId: mongoose.Types.ObjectId,
      ) =>
        fromPartial<AlertTask>({
          alerts: [
            {
              alert: {
                id: alertId,
                team: { _id: teamId },
                source: AlertSource.SAVED_SEARCH,
                threshold: 10,
                thresholdType: AlertThresholdType.ABOVE,
                interval: '5m',
                channel: { type: 'webhook', webhookId: 'webhook-123' },
              },
              source: {
                id: 'source-123',
                from: { databaseName: 'default', tableName: 'otel_logs' },
                timestampValueExpression: 'Timestamp',
              },
              taskType: AlertTaskType.SAVED_SEARCH,
              previousMap: new Map(),
            },
          ],
          conn: {
            id: connId,
            _id: new mongoose.Types.ObjectId(),
            host: config.CLICKHOUSE_HOST,
            username: config.CLICKHOUSE_USER,
            password: config.CLICKHOUSE_PASSWORD,
            name: '',
            team: teamId,
          },
          now: new Date(),
        });

      beforeEach(() => {
        unhandledRejections = [];
        onUnhandledRejection = reason => unhandledRejections.push(reason);
        process.on('unhandledRejection', onUnhandledRejection);

        const teamId = new mongoose.Types.ObjectId();
        mockAlertProvider.getAlertTasks.mockResolvedValue([
          buildAlertTask('conn-broken', 'alert-broken', teamId),
          buildAlertTask('conn-healthy', 'alert-healthy', teamId),
        ]);
        mockAlertProvider.getWebhooks.mockResolvedValue(new Map());
        mockAlertProvider.getClickHouseClient.mockImplementation(
          async (conn: any) => {
            if (conn.id === 'conn-broken') {
              throw new Error('connect ECONNREFUSED');
            }
            return new ClickhouseClient({});
          },
        );
      });

      afterEach(() => {
        process.off('unhandledRejection', onUnhandledRejection);
      });

      it('should not produce an unhandled rejection', async () => {
        const args: CheckAlertsTaskArgs = { taskName: TaskName.CHECK_ALERTS };
        const task = new CheckAlertTask(args);

        await task.execute();
        // Let node emit any rejection that is still without a handler.
        await new Promise(resolve => setImmediate(resolve));

        expect(unhandledRejections).toEqual([]);
      });

      it('should still evaluate alerts on the healthy connections', async () => {
        const args: CheckAlertsTaskArgs = { taskName: TaskName.CHECK_ALERTS };
        const task = new CheckAlertTask(args);

        await task.execute();

        expect(mockProcessAlert).toHaveBeenCalledTimes(1);
        expect(mockProcessAlert).toHaveBeenCalledWith(
          expect.any(Date),
          expect.objectContaining({
            alert: expect.objectContaining({ id: 'alert-healthy' }),
          }),
          expect.any(ClickhouseClient),
          'conn-healthy',
          mockAlertProvider,
          expect.any(Map),
        );
      });

      it('should not persist an alert error for the failed batch', async () => {
        const args: CheckAlertsTaskArgs = { taskName: TaskName.CHECK_ALERTS };
        const task = new CheckAlertTask(args);

        await task.execute();

        expect(mockAlertProvider.recordAlertErrors).not.toHaveBeenCalled();
      });
    });
  });
});

describe('processAlert scheduled bucket offset alignment', () => {
  beforeAll(() => {
    jest.restoreAllMocks();
  });

  const buildSavedSearchDetails = (
    alertOverrides: Partial<IAlert>,
  ): AlertDetails => {
    const teamId = new mongoose.Types.ObjectId();
    const alertId = new mongoose.Types.ObjectId().toString();
    return fromPartial({
      alert: {
        id: alertId,
        team: { _id: teamId },
        source: AlertSource.SAVED_SEARCH,
        threshold: 10,
        thresholdType: AlertThresholdType.ABOVE,
        interval: '5m',
        state: AlertState.OK,
        channel: { type: null },
        ...alertOverrides,
      },
      savedSearch: {
        id: 'search-1',
        name: 'Error logs',
        where: 'SeverityText:ERROR',
        whereLanguage: 'lucene',
        filters: [],
      },
      source: {
        id: 'source-1',
        from: { databaseName: 'default', tableName: 'otel_logs' },
        timestampValueExpression: 'TimestampTime',
      },
      taskType: AlertTaskType.SAVED_SEARCH,
      previousMap: new Map(),
    });
  };

  const buildProviderMock = () =>
    fromPartial<AlertProvider>({
      updateAlertState: jest.fn().mockResolvedValue(undefined),
      recordAlertErrors: jest.fn().mockResolvedValue(undefined),
    });

  it('aligns query and expected buckets for scheduleOffsetMinutes alerts', async () => {
    const details = buildSavedSearchDetails({
      interval: '5m',
      scheduleOffsetMinutes: 2,
    });
    const provider = buildProviderMock();
    const queryChartConfig = jest.fn().mockResolvedValue({
      data: [
        {
          __hdx_time_bucket: '2026-01-01T09:02:00.000Z',
          'count()': 15,
        },
      ],
      meta: [
        { name: '__hdx_time_bucket', type: 'DateTime' },
        { name: 'count()', type: 'UInt64' },
      ],
    });
    const clickhouseClient = fromPartial<ClickhouseClient>({
      queryChartConfig,
    });

    await checkAlerts.processAlert(
      new Date('2026-01-01T09:07:30.000Z'),
      details,
      clickhouseClient,
      'conn-1',
      provider,
      new Map(),
    );

    expect(queryChartConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({
          granularity: '5 minute',
          bucketOffsetSeconds: 120,
          dateRange: [
            new Date('2026-01-01T09:02:00.000Z'),
            new Date('2026-01-01T09:07:00.000Z'),
          ],
        }),
      }),
    );
    expect(provider.recordAlertErrors).not.toHaveBeenCalled();
    expect(provider.updateAlertState).toHaveBeenCalledWith(
      details.alert.id,
      [
        expect.objectContaining({
          counts: 1,
          state: AlertState.ALERT,
          lastValues: [
            {
              count: 15,
              startTime: new Date('2026-01-01T09:02:00.000Z'),
            },
          ],
        }),
      ],
      expect.any(Array),
      [
        new Date('2026-01-01T09:02:00.000Z'),
        new Date('2026-01-01T09:07:00.000Z'),
      ],
    );
  });

  it('aligns query and expected buckets for anchored daily scheduleStartAt alerts', async () => {
    const details = buildSavedSearchDetails({
      interval: '1d',
      scheduleStartAt: new Date('2026-01-01T09:30:00.000Z'),
    });
    const provider = buildProviderMock();
    const queryChartConfig = jest.fn().mockResolvedValue({
      data: [
        {
          __hdx_time_bucket: '2026-01-01T09:30:00.000Z',
          'count()': 12,
        },
      ],
      meta: [
        { name: '__hdx_time_bucket', type: 'DateTime' },
        { name: 'count()', type: 'UInt64' },
      ],
    });
    const clickhouseClient = fromPartial<ClickhouseClient>({
      queryChartConfig,
    });

    await checkAlerts.processAlert(
      new Date('2026-01-02T09:30:15.000Z'),
      details,
      clickhouseClient,
      'conn-1',
      provider,
      new Map(),
    );

    expect(queryChartConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({
          granularity: '1440 minute',
          bucketOffsetSeconds: 9 * 3600 + 30 * 60,
          dateRange: [
            new Date('2026-01-01T09:30:00.000Z'),
            new Date('2026-01-02T09:30:00.000Z'),
          ],
        }),
      }),
    );
    expect(provider.recordAlertErrors).not.toHaveBeenCalled();
    expect(provider.updateAlertState).toHaveBeenCalledWith(
      details.alert.id,
      [
        expect.objectContaining({
          counts: 1,
          state: AlertState.ALERT,
          lastValues: [
            {
              count: 12,
              startTime: new Date('2026-01-01T09:30:00.000Z'),
            },
          ],
        }),
      ],
      expect.any(Array),
      [
        new Date('2026-01-01T09:30:00.000Z'),
        new Date('2026-01-02T09:30:00.000Z'),
      ],
    );
  });

  it('omits bucketOffsetSeconds for epoch-aligned schedules', async () => {
    const details = buildSavedSearchDetails({
      interval: '5m',
    });
    const provider = buildProviderMock();
    const queryChartConfig = jest.fn().mockResolvedValue({
      data: [
        {
          __hdx_time_bucket: '2026-01-01T09:00:00.000Z',
          'count()': 1,
        },
      ],
      meta: [
        { name: '__hdx_time_bucket', type: 'DateTime' },
        { name: 'count()', type: 'UInt64' },
      ],
    });
    const clickhouseClient = fromPartial<ClickhouseClient>({
      queryChartConfig,
    });

    await checkAlerts.processAlert(
      new Date('2026-01-01T09:05:10.000Z'),
      details,
      clickhouseClient,
      'conn-1',
      provider,
      new Map(),
    );

    const passedConfig = queryChartConfig.mock.calls[0][0].config;
    expect(passedConfig.bucketOffsetSeconds).toBeUndefined();
  });
});
