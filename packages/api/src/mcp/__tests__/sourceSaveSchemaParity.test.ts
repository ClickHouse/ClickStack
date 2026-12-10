import { SourceSchemaNoId } from '@hyperdx/common-utils/dist/types';

import { buildMcpSaveSourceSchema } from '@/mcp/tools/sources/schemas';
import {
  LogSource,
  MetricSource,
  PromqlSource,
  SessionSource,
  TraceSource,
} from '@/models/source';

// clickstack_save_source is a full replace, and describe_source's `config` is
// keyed off the MCP save schema. A stored field missing from that schema is
// never shown to the agent and is wiped by its next update, so every field the
// canonical Zod schema or the Mongoose model knows about must be in it.
const mcpKeys = new Set(Object.keys(buildMcpSaveSourceSchema(true).shape));

// The MCP schema flattens from.{databaseName,tableName} to the top level.
function toMcpKeys(key: string): string[] {
  return key === 'from' ? ['databaseName', 'tableName'] : [key];
}

const SYSTEM_PATHS = new Set([
  '_id',
  '__v',
  'team',
  'createdAt',
  'updatedAt',
  'kind',
]);

const models = {
  log: LogSource,
  trace: TraceSource,
  session: SessionSource,
  metric: MetricSource,
  promql: PromqlSource,
};

describe('clickstack_save_source schema parity', () => {
  it.each(SourceSchemaNoId.options.map(o => [o.shape.kind.value, o] as const))(
    'covers every SourceSchemaNoId field for %s sources',
    (_kind, option) => {
      const missing = Object.keys(option.shape)
        .flatMap(toMcpKeys)
        .filter(key => !mcpKeys.has(key));
      expect(missing).toEqual([]);
    },
  );

  it.each(Object.entries(models))(
    'covers every stored path on the %s Mongoose model',
    (_kind, model) => {
      const paths = Object.keys(model.schema.paths).filter(
        path => !SYSTEM_PATHS.has(path) && !path.startsWith('from.'),
      );
      expect(paths.length).toBeGreaterThan(0);
      const missing = paths
        .map(path => path.split('.')[0])
        .filter(key => !mcpKeys.has(key));
      expect(missing).toEqual([]);
    },
  );

  it('has no MCP field that no source kind accepts', () => {
    const accepted = new Set(
      SourceSchemaNoId.options.flatMap(o =>
        Object.keys(o.shape).flatMap(toMcpKeys),
      ),
    );
    const unknown = [...mcpKeys].filter(
      key => key !== 'id' && !accepted.has(key),
    );
    expect(unknown).toEqual([]);
  });
});
