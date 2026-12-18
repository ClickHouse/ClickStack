import { SourceSchemaNoId } from '@hyperdx/common-utils/dist/types';

import {
  buildMcpSaveSourceSchema,
  SAVE_DEFAULTS,
} from '@/mcp/tools/sources/schemas';
import { Source } from '@/models/source';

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

// Every registered discriminator, so a new source kind is checked too.
const models = Object.entries(Source.discriminators ?? {});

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

  it('finds a Mongoose model for every source kind', () => {
    expect(models.map(([kind]) => kind).sort()).toEqual(
      SourceSchemaNoId.options.map(o => o.shape.kind.value).sort(),
    );
  });

  it.each(models)(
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

  // findRemovedSourceFields ignores a dropped field holding its default, so a
  // default it doesn't know about would be reported as cleared on every save.
  it('mirrors every Zod and Mongoose scalar default in SAVE_DEFAULTS', () => {
    const defaults = new Map<string, unknown>();
    for (const option of SourceSchemaNoId.options) {
      for (const [key, field] of Object.entries(option.shape)) {
        if (field._def.typeName === 'ZodDefault') {
          defaults.set(key, field._def.defaultValue());
        }
      }
    }
    for (const [, model] of models) {
      for (const [path, type] of Object.entries(model.schema.paths)) {
        const value: unknown = type.options?.default;
        if (
          !SYSTEM_PATHS.has(path) &&
          value !== undefined &&
          typeof value !== 'function'
        ) {
          defaults.set(path, value);
        }
      }
    }
    expect(Object.fromEntries(defaults)).toEqual(SAVE_DEFAULTS);
  });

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
