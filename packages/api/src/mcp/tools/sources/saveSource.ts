import { SourceSchemaNoId } from '@hyperdx/common-utils/dist/types';
import { trace } from '@opentelemetry/api';
import mongoose from 'mongoose';

import * as config from '@/config';
import { createSource, updateSource } from '@/controllers/sources';
import { UPSERT_TOOL } from '@/mcp/tools/annotations';
import type { McpContext, ToolRegistrar } from '@/mcp/tools/types';
import { validateMcpConnectionId } from '@/mcp/utils/connections';
import {
  mcpServerError,
  mcpUserError,
  validateObjectId,
} from '@/mcp/utils/errors';
import { isPromqlEnabled } from '@/mcp/utils/promql';
import { getMcpSource } from '@/mcp/utils/sources';
import { isDuplicateKeyError } from '@/utils/errors';

import {
  buildMcpSaveSourceSchema,
  buildSourceInput,
  findRemovedSourceFields,
  type RemovedSourceFields,
} from './schemas';

export function registerSaveSource({
  context,
  registerTool,
}: ToolRegistrar): void {
  const { teamId } = context;
  const frontendUrl = config.FRONTEND_URL;

  registerTool(
    'clickstack_save_source',
    {
      title: 'Create or Update Source',
      annotations: UPSERT_TOOL,
      description:
        'Create a new data source (omit id) or update an existing one ' +
        '(provide id) so shipped telemetry becomes queryable. Update is a ' +
        'full replace of the source definition: start from the `config` ' +
        'returned by clickstack_describe_source and change only what you need. ' +
        'Omit a field to clear it; the response lists removedFields. ' +
        'tableFilterExpression can only be kept or cleared, so drop it when ' +
        'cloning. ' +
        'Required for all kinds: kind, ' +
        'name, connection, databaseName, tableName, timestampValueExpression. ' +
        'Kind-specific requirements: log & trace need ' +
        'defaultTableSelectExpression; trace also needs durationExpression, ' +
        'traceIdExpression, spanIdExpression, parentSpanIdExpression, ' +
        'spanNameExpression, spanKindExpression; session needs traceSourceId; ' +
        'metric needs metricTables and resourceAttributesExpression. Get ' +
        'connection and source IDs from clickstack_list_sources.',
      inputSchema: buildMcpSaveSourceSchema(isPromqlEnabled(context)),
    },
    async input => {
      const sourceId = input.id;
      if (sourceId != null) {
        const idError = validateObjectId(sourceId, 'source ID');
        if (idError) return idError;
      }

      // Reject a connection that isn't a valid ObjectId owned by this team
      // (createSource/updateSource don't check, so this avoids a 500 CastError
      // or a cross-team credential reference).
      const connectionCheck = await validateMcpConnectionId(
        context,
        input.connection,
      );
      if (!connectionCheck.ok) {
        return mcpUserError(connectionCheck.message);
      }

      // Re-validate against the canonical per-kind schema.
      const assembled = buildSourceInput(input);
      const parsed = SourceSchemaNoId.safeParse(assembled);
      if (!parsed.success) {
        return mcpUserError(
          parsed.error.errors
            .map(e => `${e.path.join('.') || 'input'}: ${e.message}`)
            .join('; '),
        );
      }
      const sourceData = parsed.data as Parameters<typeof createSource>[1];

      const correlatedIdError = await validateCorrelatedSourceIds(
        context,
        parsed.data as Record<string, unknown>,
        sourceId,
      );
      if (correlatedIdError) {
        return mcpUserError(correlatedIdError);
      }

      try {
        if (sourceId != null) {
          const existing = await getMcpSource(context, sourceId);
          if (!existing) {
            return mcpUserError('Source not found');
          }
          const filterError = checkTableFilterExpression(
            parsed.data,
            existing.get('tableFilterExpression'),
          );
          if (filterError) return mcpUserError(filterError);

          const removed = findRemovedSourceFields(
            existing.toObject(),
            assembled,
            parsed.data,
          );

          const updated = await updateSource(teamId, sourceId, sourceData);
          if (!updated) {
            return mcpUserError('Source not found');
          }
          trace.getActiveSpan()?.setAttributes({
            'mcp.save_source.removed_fields_count':
              removed.omitted.length + removed.droppedByKind.length,
            'mcp.save_source.dropped_by_kind_count':
              removed.droppedByKind.length,
          });
          return sourceResult(updated, frontendUrl, {
            ...removed,
            kind: parsed.data.kind,
          });
        }

        const filterError = checkTableFilterExpression(parsed.data, undefined);
        if (filterError) return mcpUserError(filterError);

        const created = await createSource(teamId, sourceData);
        return sourceResult(created, frontendUrl);
      } catch (e) {
        // Caller-payload errors (validation/cast/duplicate-key, and
        // updateSource's kind-change throw) are user errors; anything else is a
        // server error returned without leaking raw internal detail.
        const message = e instanceof Error ? e.message : String(e);
        if (
          e instanceof mongoose.Error.ValidationError ||
          e instanceof mongoose.Error.CastError ||
          isDuplicateKeyError(e) ||
          message.startsWith('Invalid source data')
        ) {
          return mcpUserError(message);
        }
        return mcpServerError('Failed to save source');
      }
    },
  );
}

const CORRELATED_SOURCE_ID_FIELDS = [
  'logSourceId',
  'traceSourceId',
  'metricSourceId',
  'sessionSourceId',
] as const;

/**
 * Reject a correlated-source id that doesn't reference a source owned by this
 * team (SourceSchemaNoId only checks it's a non-empty string). Returns a
 * user-facing error string, or null when all references are valid.
 */
async function validateCorrelatedSourceIds(
  context: McpContext,
  parsed: Record<string, unknown>,
  selfId: string | undefined,
): Promise<string | null> {
  for (const field of CORRELATED_SOURCE_ID_FIELDS) {
    const value = parsed[field];
    if (typeof value !== 'string' || value.length === 0) continue;
    if (selfId != null && value === selfId) continue;
    const referenced = await getMcpSource(context, value);
    if (!referenced) {
      return `${field} must reference an existing source in this team`;
    }
  }
  return null;
}

/**
 * tableFilterExpression is deprecated, so a save may keep the stored value or
 * clear it, but never introduce or change one. Returns a user-facing error
 * string, or null when the value is allowed.
 */
function checkTableFilterExpression(
  parsed: object,
  stored: unknown,
): string | null {
  const next =
    'tableFilterExpression' in parsed ? parsed.tableFilterExpression : null;
  if (typeof next !== 'string' || next.length === 0 || next === stored) {
    return null;
  }
  const rowPolicy =
    'Use a ClickHouse row policy to restrict the data a source returns.';
  if (stored == null || stored === '') {
    return (
      'tableFilterExpression is deprecated and cannot be added to a source ' +
      'that does not already have one. Remove it from the input, including ' +
      `when cloning a source from clickstack_describe_source config. ${rowPolicy}`
    );
  }
  return (
    'tableFilterExpression is deprecated and cannot be changed: keep the ' +
    `existing value or omit it to clear it. ${rowPolicy}`
  );
}

/**
 * removedFields lists everything the update lost; droppedByKind repeats the
 * subset the source's kind doesn't accept, since resending those won't help.
 */
function removedFieldsResult({
  omitted,
  droppedByKind,
  kind,
}: RemovedSourceFields & { kind: string }) {
  const removedFields = [...omitted, ...droppedByKind];
  if (removedFields.length === 0) return {};
  // Clearing the deprecated filter is the intended way out of it, so it gets
  // no "save again" advice.
  const restorable = omitted.filter(f => f !== 'tableFilterExpression');
  const warnings = [
    ...(restorable.length > 0
      ? [
          `This update cleared ${restorable.join(', ')} because the input ` +
            'omitted them. If that was unintended, save again including ' +
            'their previous values.',
        ]
      : []),
    ...(omitted.includes('tableFilterExpression')
      ? [
          'This update cleared the deprecated tableFilterExpression, so the ' +
            'source no longer filters its rows. Use a ClickHouse row policy ' +
            'if they still need restricting.',
        ]
      : []),
    ...(droppedByKind.length > 0
      ? [
          `${kind} sources don't support ${droppedByKind.join(', ')}, so ` +
            'this update dropped them. Resending them will not keep them.',
        ]
      : []),
  ];
  return {
    removedFields,
    ...(droppedByKind.length > 0 && { droppedByKind }),
    warning: warnings.join(' '),
  };
}

function sourceResult(
  source: { toJSON(opts: { getters: boolean }): unknown } | null | undefined,
  frontendUrl: string | undefined,
  removed?: RemovedSourceFields & { kind: string },
) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          {
            ...(source?.toJSON({ getters: true }) as Record<string, unknown>),
            ...(frontendUrl ? { url: `${frontendUrl}/team#sources` } : {}),
            ...(removed && removedFieldsResult(removed)),
          },
          null,
          2,
        ),
      },
    ],
  };
}
