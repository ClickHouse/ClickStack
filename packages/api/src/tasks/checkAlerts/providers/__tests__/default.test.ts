import mongoose from 'mongoose';

import { ClickhouseClient } from '@/clickhouse';
import * as config from '@/config';
import type { IConnection } from '@/models/connection';
import DefaultAlertProvider from '@/tasks/checkAlerts/providers/default';

jest.mock('@/clickhouse', () => ({ ClickhouseClient: jest.fn() }));

describe('getClickHouseClient', () => {
  it('passes CHECK_ALERTS_MAX_OPEN_CONNECTIONS to the alert ClickHouse client', async () => {
    jest.replaceProperty(config, 'CHECK_ALERTS_MAX_OPEN_CONNECTIONS', 25);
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
