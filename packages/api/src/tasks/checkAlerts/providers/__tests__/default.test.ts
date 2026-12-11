import mongoose from 'mongoose';

import { ClickhouseClient } from '@/clickhouse';
import type { IConnection } from '@/models/connection';
import DefaultAlertProvider, {
  getAlertsMaxOpenConnections,
} from '@/tasks/checkAlerts/providers/default';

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
  ])('reads %p as %p', (value, expected) => {
    if (value === undefined) {
      delete process.env.CHECK_ALERTS_MAX_OPEN_CONNECTIONS;
    } else {
      process.env.CHECK_ALERTS_MAX_OPEN_CONNECTIONS = value;
    }
    expect(getAlertsMaxOpenConnections()).toBe(expected);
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
