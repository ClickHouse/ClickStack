import mongoose from 'mongoose';

import { ClickhouseClient } from '@/clickhouse';
import type { IConnection } from '@/models/connection';
import DefaultAlertProvider, {
  getAlertsMaxOpenConnections,
} from '@/tasks/checkAlerts/providers/default';
import logger from '@/utils/logger';

jest.mock('@/clickhouse', () => ({ ClickhouseClient: jest.fn() }));

describe('CHECK_ALERTS_MAX_OPEN_CONNECTIONS', () => {
  const original = process.env.CHECK_ALERTS_MAX_OPEN_CONNECTIONS;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.CHECK_ALERTS_MAX_OPEN_CONNECTIONS;
    } else {
      process.env.CHECK_ALERTS_MAX_OPEN_CONNECTIONS = original;
    }
  });

  it.each([
    [undefined, undefined],
    ['', undefined],
    ['25', 25],
    [' 25 ', 25],
    ['0', undefined],
    ['-3', undefined],
    ['1.5', undefined],
    ['1e2', undefined],
    ['0x10', undefined],
    ['abc', undefined],
    ['1024', 1024],
    ['5000', 1024],
    ['99999999999999999999', 1024],
  ])('reads %p as %p', (value, expected) => {
    if (value === undefined) {
      delete process.env.CHECK_ALERTS_MAX_OPEN_CONNECTIONS;
    } else {
      process.env.CHECK_ALERTS_MAX_OPEN_CONNECTIONS = value;
    }
    expect(getAlertsMaxOpenConnections()).toBe(expected);
  });

  it('logs a bad value once, and again when it changes', () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    try {
      for (const value of ['not-a-number', 'not-a-number', '4096', '4096']) {
        process.env.CHECK_ALERTS_MAX_OPEN_CONNECTIONS = value;
        getAlertsMaxOpenConnections();
      }
      expect(warn.mock.calls.map(([arg]) => arg)).toEqual([
        expect.objectContaining({
          value: 'not-a-number',
          message: expect.stringContaining('positive integer'),
        }),
        expect.objectContaining({
          value: '4096',
          message: expect.stringContaining('above 1024'),
        }),
      ]);

      process.env.CHECK_ALERTS_MAX_OPEN_CONNECTIONS = '25';
      getAlertsMaxOpenConnections();
      expect(warn).toHaveBeenCalledTimes(2);
    } finally {
      warn.mockRestore();
    }
  });

  it('passes the setting to the alert ClickHouse client', async () => {
    process.env.CHECK_ALERTS_MAX_OPEN_CONNECTIONS = '25';
    const id = new mongoose.Types.ObjectId();
    const connection: IConnection = {
      _id: id,
      id: id.toString(),
      name: 'conn',
      host: 'http://localhost:8123',
      username: 'default',
      password: '',
      team: new mongoose.Types.ObjectId(),
    };
    await new DefaultAlertProvider().getClickHouseClient(connection);
    expect(ClickhouseClient).toHaveBeenCalledWith(
      expect.objectContaining({ maxOpenConnections: 25 }),
    );
  });
});
