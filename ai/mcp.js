/*
 * MCP over streamable HTTP, without sessions: every POST carries one JSON-RPC
 * message or a batch, and the reply is plain JSON. The two tools take the same
 * commands as the HTTP API, and so the engine's help covers both.
 */

const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const READ_TOOL = {
  name: 'read',
  title: 'Read TaskCentral',
  description: `Reads the user's TaskCentral tasks, recorded time, plans and settings. One command per line:
now: running timer, time today, plans, due dates and recent tasks
find <words> [#project] [is:open|done|all|running|stream] [due:<date>] [plan:week] [active:7d] [sort:recent|due] [limit:n]
get <id> [log|sessions]: a task as JSON; get <path>: any stored value, such as projects/gs or settings
report [today|week|month|7d|<date>..<date>] [by:project|area|kind|task|day] [#project]
projects [pattern]
help [find|write|report|data|js]: full syntax
A task line reads: id, status (- open, > running, x done), name, #project, !due, ^start, recorded time, flags.`,
  inputSchema: {
    type: 'object',
    properties: { command: { type: 'string', description: 'One or more read commands, one per line, such as "now" or "find lit review #gs"' } },
    required: ['command'],
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
};

const WRITE_TOOL = {
  name: 'write',
  title: 'Change TaskCentral',
  description: `Changes TaskCentral data. One command per line, and every line is saved together or none is.
add <name> [#project] [!due] [^start]: a new task, called $ on later lines
start <id>, stop, and done/reopen/delete/hide/pin <id>...
set <id> key=value... with name, project, due, priority, notes, area, kind, stream and others
log <id> 1h30m, log <id> yesterday 9:00 to 10:30, unlog <id> last
plan/unplan <id> [today|week|month]
patch <path> <json>, merge <path> <json>, unset <path>: edit any stored value
undo: revert the last change made with this tool
Ids are those shown by read. Run read with "help write" for examples.`,
  inputSchema: {
    type: 'object',
    properties: { commands: { type: 'string', description: 'Write commands, one per line' } },
    required: ['commands'],
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
};

const INSTRUCTIONS = 'TaskCentral is a task list and time tracker. Start with read "now" or a find, and refer to tasks by the short ids in task lines. Batch several commands into one call, one per line.';

function rpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}

/**
 * Handles one JSON-RPC message for an authenticated token. `call` runs a
 * tool as call(tool, input) and resolves to { ok, text }. Notifications get
 * no reply.
 */
async function handle(message, token, call) {
  if (!message || message.jsonrpc != '2.0' || typeof message.method != 'string')
    return rpcError(message?.id, -32600, 'Invalid request');
  if (message.id === undefined) return null;

  const params = message.params || {};
  switch (message.method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      return rpcResult(message.id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'taskcentral', title: 'TaskCentral', version: '1.0.0' },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return rpcResult(message.id, {});
    case 'tools/list':
      return rpcResult(message.id, { tools: token.write ? [READ_TOOL, WRITE_TOOL] : [READ_TOOL] });
    case 'resources/list':
      return rpcResult(message.id, { resources: [] });
    case 'resources/templates/list':
      return rpcResult(message.id, { resourceTemplates: [] });
    case 'prompts/list':
      return rpcResult(message.id, { prompts: [] });
    case 'tools/call': {
      const args = params.arguments || {};
      let tool, input;
      if (params.name == 'read') [tool, input] = ['read', args.command];
      else if (params.name == 'write' && token.write) [tool, input] = ['write', args.commands];
      else return rpcError(message.id, -32602, `Unknown tool: ${params.name}`);
      if (typeof input != 'string') return rpcError(message.id, -32602, `${params.name} takes a string argument.`);

      const reply = await call(tool, input);
      return rpcResult(message.id, { content: [{ type: 'text', text: reply.text }], isError: !reply.ok });
    }
    default:
      return rpcError(message.id, -32601, `Method not found: ${message.method}`);
  }
}

module.exports = { handle, rpcError, READ_TOOL, WRITE_TOOL };
