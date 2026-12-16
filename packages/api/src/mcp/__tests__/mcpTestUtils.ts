import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  type CallToolResult,
  CallToolResultSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type { ErrorObject } from 'ajv';
import Ajv2020 from 'ajv/dist/2020';

import { createServer } from '@/mcp/mcpServer';
import { McpContext } from '@/mcp/tools/types';

/**
 * Connect an MCP server to an in-process Client via InMemoryTransport and
 * return the client. This is the officially supported way to test MCP servers
 * without accessing private SDK internals.
 */
export async function createTestClient(context: McpContext): Promise<Client> {
  const mcpServer = createServer(context);
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await mcpServer.connect(serverTransport);
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(clientTransport);
  return client;
}

/**
 * Call a named MCP tool and return a properly-typed result.
 *
 * The SDK's `Client.callTool()` return type carries an index signature
 * `[x: string]: unknown` that widens all property accesses to `unknown`.
 * Re-parsing through `CallToolResultSchema` gives the concrete named type
 * needed for clean test assertions.
 */
export async function callTool(
  c: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<CallToolResult> {
  const raw = await c.callTool({ name, arguments: args });
  return CallToolResultSchema.parse(raw);
}

/**
 * Extract the text from the first content item of a tool result.
 * Throws if the item is not a text block.
 */
export function getFirstText(result: CallToolResult): string {
  const item = result.content[0];
  if (!item || item.type !== 'text') {
    throw new Error(`Expected text content, got: ${JSON.stringify(item)}`);
  }
  return item.text;
}

/**
 * Errors a client raises when it checks `args` against the tool's advertised
 * input schema before calling it. The server drops unknown nested keys
 * without an error, so calling the tool can't catch these.
 */
export async function getToolSchemaErrors(
  c: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<ErrorObject[]> {
  const { tools } = await c.listTools();
  const tool = tools.find(t => t.name === name);
  if (!tool) throw new Error(`Unknown tool: ${name}`);
  // Ajv2020 can't resolve the draft-07 `$schema` the SDK stamps on.
  const { $schema: _$schema, ...schema } = tool.inputSchema;
  const validate = new Ajv2020({ strict: false }).compile(schema);
  validate(args);
  return validate.errors ?? [];
}
