import { SourceKind } from '@hyperdx/common-utils/dist/types';
import Ajv2020 from 'ajv/dist/2020';

import { callTool, getFirstText } from '@/mcp/__tests__/mcpTestUtils';
import Dashboard from '@/models/dashboard';
import { Source } from '@/models/source';

import { setupDashboardTests } from './setup';

describe('MCP Dashboard Tools - clickstack_get_dashboard', () => {
  const ctx = setupDashboardTests();

  // Inside each test, use ctx.team, ctx.traceSource, ctx.connection, ctx.client
  // Replace bare `team` with `ctx.team`, `client` with `ctx.client!`, etc.

  it('should list all dashboards when no id provided', async () => {
    await new Dashboard({
      name: 'Dashboard 1',
      tiles: [],
      team: ctx.team._id,
      tags: ['tag1'],
    }).save();
    await new Dashboard({
      name: 'Dashboard 2',
      tiles: [],
      team: ctx.team._id,
      tags: ['tag2'],
    }).save();

    const result = await callTool(ctx.client!, 'clickstack_get_dashboard', {});

    expect(result.isError).toBeFalsy();
    const output = JSON.parse(getFirstText(result));
    expect(output).toHaveLength(2);
    expect(output[0]).toHaveProperty('id');
    expect(output[0]).toHaveProperty('name');
    expect(output[0]).toHaveProperty('tags');
  });

  it('should get dashboard detail when id is provided', async () => {
    const dashboard = await new Dashboard({
      name: 'My Dashboard',
      tiles: [],
      team: ctx.team._id,
      tags: ['test'],
    }).save();

    const result = await callTool(ctx.client!, 'clickstack_get_dashboard', {
      id: dashboard._id.toString(),
    });

    expect(result.isError).toBeFalsy();
    const output = JSON.parse(getFirstText(result));
    expect(output.id).toBe(dashboard._id.toString());
    expect(output.name).toBe('My Dashboard');
    expect(output.tags).toEqual(['test']);
    expect(output.tiles).toEqual([]);
  });

  it('returns a static list filter saved outside MCP, with a derived variable name', async () => {
    // Seeded directly through the model, i.e. as the UI/REST API persists it,
    // to prove readability does not depend on the MCP save path.
    const dashboard = await new Dashboard({
      name: 'Static filter dashboard',
      tiles: [],
      team: ctx.team._id,
      filters: [
        {
          id: 'static-1',
          type: 'STATIC_LIST',
          name: 'Deploy Env',
          options: ['prod', 'staging'],
          isBroadcastEnabled: false,
          isVariableEnabled: true,
        },
      ],
    }).save();

    const result = await callTool(ctx.client!, 'clickstack_get_dashboard', {
      id: dashboard._id.toString(),
    });

    expect(result.isError).toBeFalsy();
    const output = JSON.parse(getFirstText(result));
    expect(output.filters[0]).toMatchObject({
      id: 'static-1',
      type: 'STATIC_LIST',
      options: ['prod', 'staging'],
      variableName: 'Deploy_Env',
    });
  });

  describe('filter round trip', () => {
    beforeEach(() => ctx.reconnect({ promqlEnabled: true }));

    /** Creates a dashboard with one filter of each type and returns its get output. */
    const createWithEveryFilterType = async () => {
      const traceSourceId = ctx.traceSource._id.toString();
      const promqlSource = await Source.create({
        kind: SourceKind.Promql,
        team: ctx.team._id,
        connection: ctx.connection._id,
        name: 'Metrics',
        from: { databaseName: 'default', tableName: 'promql_metrics' },
        timestampValueExpression: 'timestamp',
      });
      const created = await callTool(ctx.client!, 'clickstack_save_dashboard', {
        name: 'Every filter type',
        tiles: [],
        // Explicit variable names, so saving the derived ones back changes nothing.
        filters: [
          {
            type: 'QUERY_EXPRESSION',
            name: 'Service',
            expression: 'ServiceName',
            sourceId: traceSourceId,
            whereLanguage: 'sql',
            isBroadcastEnabled: false,
            isVariableEnabled: true,
            variableName: 'service',
          },
          {
            type: 'STATIC_LIST',
            name: 'Environment',
            options: ['prod', 'staging'],
            variableName: 'env',
          },
          {
            type: 'SQL_QUERY',
            name: 'Region',
            connectionId: ctx.connection._id.toString(),
            sqlTemplate: 'SELECT 1',
            variableName: 'region',
          },
          {
            type: 'PROMETHEUS_LABEL',
            name: 'Job',
            sourceId: promqlSource._id.toString(),
            label: 'job',
            variableName: 'job',
          },
          {
            type: 'ADHOC',
            name: 'Conditions',
            sourceType: 'sql',
            sources: [traceSourceId],
            variableName: 'conditions',
          },
          { type: 'CONNECTION', name: 'Connection', variableName: 'conn' },
          {
            type: 'DATA_SOURCE',
            name: 'Traces source',
            allowedSourceKinds: [SourceKind.Trace],
            variableName: 'traces',
          },
        ],
      });
      expect(created.isError).toBeFalsy();
      const { id } = JSON.parse(getFirstText(created));
      return JSON.parse(
        getFirstText(
          await callTool(ctx.client!, 'clickstack_get_dashboard', { id }),
        ),
      );
    };

    it('returns filters that clickstack_save_dashboard accepts unchanged', async () => {
      const fetched = await createWithEveryFilterType();
      const saveArgs = {
        id: fetched.id,
        name: fetched.name,
        tiles: fetched.tiles,
        filters: fetched.filters,
      };

      // The server drops unknown nested keys, but clients check arguments
      // against the advertised schema, which forbids them.
      const { tools } = await ctx.client!.listTools();
      const { $schema: _$schema, ...saveSchema } = tools.find(
        tool => tool.name === 'clickstack_save_dashboard',
      )!.inputSchema;
      const validate = new Ajv2020({ strict: false }).compile(saveSchema);
      validate(saveArgs);
      expect(validate.errors ?? []).toEqual([]);

      const storedBefore = await Dashboard.findById(fetched.id).lean();
      const saved = await callTool(
        ctx.client!,
        'clickstack_save_dashboard',
        saveArgs,
      );
      expect(saved.isError).toBeFalsy();
      expect(JSON.parse(getFirstText(saved)).filters).toEqual(fetched.filters);
      const storedAfter = await Dashboard.findById(fetched.id).lean();
      expect(storedAfter?.filters).toEqual(storedBefore?.filters);
    });

    it('omits fixed mode flags but keeps those a query expression filter sets', async () => {
      const { filters } = await createWithEveryFilterType();
      const byType = new Map(
        filters.map((f: { type: string }) => [f.type, f] as const),
      );

      expect(byType.get('QUERY_EXPRESSION')).toMatchObject({
        isBroadcastEnabled: false,
        isVariableEnabled: true,
      });
      expect(byType.get('STATIC_LIST')).not.toHaveProperty(
        'isBroadcastEnabled',
      );
      expect(byType.get('STATIC_LIST')).not.toHaveProperty('isVariableEnabled');
    });
  });

  it('should return error for non-existent dashboard id', async () => {
    const fakeId = '000000000000000000000000';
    const result = await callTool(ctx.client!, 'clickstack_get_dashboard', {
      id: fakeId,
    });

    expect(result.isError).toBe(true);
    expect(getFirstText(result)).toContain('not found');
  });
});
