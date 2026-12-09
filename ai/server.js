/*
 * TaskCentral's AI service. The Rust server starts it on the first request
 * to /api/, /mcp or /client/ai/ and forwards those requests here with a
 * shared secret. It exits after SERVICE_IDLE_MS without requests, or when
 * the Rust server goes away, and it is started again on the next request.
 *
 *   /mcp, /mcp/<token>       MCP for Claude, ChatGPT and other clients
 *   /api/read, /api/write    The same commands over plain HTTP, for the skill
 *   /api/run                 Either, chosen by the first command
 *   /api/skill/<file>        The skill's files and its install script
 *   /manage/...              Tokens and recent calls for the settings page
 */

const fs = require('fs');
const http = require('http');
const path = require('path');

const sessions = require('./sessions');
const store = require('./store');
const mcp = require('./mcp');

const PORT = +process.env.TC_PORT || 3124;
const SECRET = process.env.TC_SECRET;
const PUBLIC_URL = process.env.TC_PUBLIC_URL || 'https://taskcentral.bruceac.com';
const SERVICE_IDLE_MS = 30 * 60 * 1000;
const INPUT_MAX = 100 * 1024;
const SKILL_DIR = path.join(__dirname, 'skill');

if (!SECRET) {
  console.error('TC_SECRET is not set. The Rust server starts this service with it.');
  process.exit(1);
}

let lastRequest = Date.now();
const startedAt = Date.now();

const READ_VERBS = new Set(['now', 'find', 'get', 'report', 'projects', 'help']);

// ---------- helpers ----------

function send(res, status, body, type = 'text/plain; charset=utf-8', headers = {}) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...headers });
  res.end(body);
}

function sendJson(res, status, value) {
  send(res, status, JSON.stringify(value), 'application/json');
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > INPUT_MAX) {
        reject(Object.assign(new Error('The request is larger than 100 KB.'), { status: 413 }));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function bearer(req) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
  return m ? m[1] : null;
}

function clip(text, n) {
  text = String(text || '');
  return text.length > n ? text.slice(0, n) + '…' : text;
}

// ---------- running commands ----------

/**
 * Runs read or write input for a token's user, records the call, and keeps
 * an undo record for changes. Resolves to the engine's { ok, text }.
 */
async function call({ user, token }, tool, input, client) {
  const started = Date.now();
  const state = store.get(user);
  let reply;

  if (tool == 'write' && !token.write) {
    reply = { ok: false, text: 'This token can only read. Allow changes for it in Settings, AI integration.' };
  } else {
    const request = { mode: tool, input, root: token.root };
    if (tool == 'write' && /^\s*undo\b/im.test(input)) request.undo = store.lastUndo(user)?.record || null;
    try {
      reply = await sessions.execute(user, state.tz, request);
    } catch (e) {
      console.error(new Date().toISOString(), `AI service: ${user}:`, e.stack || e);
      reply = { ok: false, text: String(e.message || e) };
    }
  }

  if (reply.undone) store.popUndo(user);
  const undo = reply.changed && reply.undo ?
    { time: started, token: token.id, input: clip(input, 300), summary: reply.summary, record: reply.undo } : null;
  store.logCall(user, {
    time: started,
    token: token.id,
    client,
    tool,
    input: clip(input, 500),
    ms: Date.now() - started,
    ok: reply.ok,
    changed: !!reply.changed,
    reply: clip(reply.text, 300),
  }, undo);
  return reply;
}

// ---------- routes ----------

async function handleMcp(req, res, pathToken) {
  const auth = store.authenticate(pathToken || bearer(req));
  if (!auth)
    return sendJson(res, 401, mcp.rpcError(null, -32001,
      'This needs a TaskCentral token. Use the connector URL from Settings, AI integration.'));
  if (req.method == 'GET' || req.method == 'DELETE')
    return send(res, 405, 'This server replies to POST requests only.', undefined, { allow: 'POST' });
  if (req.method != 'POST') return send(res, 405, 'Method not allowed', undefined, { allow: 'POST' });

  let message;
  try {
    message = JSON.parse(await readBody(req));
  } catch (e) {
    return sendJson(res, e.status || 400, mcp.rpcError(null, -32700, e.message));
  }

  const client = req.headers['user-agent'] ? clip(req.headers['user-agent'], 60) : 'MCP';
  const run = (tool, input) => call(auth, tool, input, 'MCP: ' + client);
  const messages = Array.isArray(message) ? message : [message];
  const replies = [];
  for (const m of messages) {
    const reply = await mcp.handle(m, auth.token, run);
    if (reply) replies.push(reply);
  }
  if (!replies.length) {
    res.writeHead(202);
    return res.end();
  }
  sendJson(res, 200, Array.isArray(message) ? replies : replies[0]);
}

function skillFile(name) {
  const files = { 'SKILL.md': 'text/markdown; charset=utf-8', taskcentral: 'text/plain; charset=utf-8', 'install.sh': 'text/plain; charset=utf-8' };
  if (!files[name]) return null;
  const text = fs.readFileSync(path.join(SKILL_DIR, name), 'utf8').replaceAll('{{PUBLIC_URL}}', PUBLIC_URL);
  return { text, type: files[name] };
}

async function handleApi(req, res, route) {
  if (route.startsWith('skill/')) {
    const file = skillFile(route.slice(6));
    return file ? send(res, 200, file.text, file.type) : send(res, 404, 'Not found');
  }
  if (route == '' || route == 'help') {
    return send(res, 200, `TaskCentral API. Send commands as the request body with an Authorization: Bearer <token> header.

  POST ${PUBLIC_URL}/api/read     Read commands, one per line
  POST ${PUBLIC_URL}/api/write    Write commands, saved together
  POST ${PUBLIC_URL}/api/run      Either, chosen by the first command

Create a token in Settings, AI integration. POST help to /api/read for the commands.
`);
  }

  const auth = store.authenticate(bearer(req));
  if (!auth) return send(res, 401, 'This needs a TaskCentral token in an Authorization: Bearer header. Create one in Settings, AI integration.\n');

  let input;
  try {
    input = req.method == 'GET' ? new URL(req.url, 'http://x').searchParams.get('q') || '' : await readBody(req);
  } catch (e) {
    return send(res, e.status || 400, e.message + '\n');
  }

  let tool = route;
  if (route == 'run') {
    const verb = input.trim().split(/\s/)[0].toLowerCase();
    tool = !verb || READ_VERBS.has(verb) ? 'read' : 'write';
  }
  if (tool != 'read' && tool != 'write') return send(res, 404, 'Use /api/read, /api/write or /api/run.\n');

  const client = clip(req.headers['user-agent'] || 'HTTP', 60);
  const reply = await call(auth, tool, input, client);
  send(res, reply.ok ? 200 : 422, reply.text + '\n');
}

async function handleManage(req, res, route) {
  const user = req.headers['x-tc-user'];
  const root = req.headers['x-tc-root'] == 'true';
  if (!user) return send(res, 400, 'Missing user');

  const [, resource, id] = /^([^/]*)\/?(.*)$/.exec(route);
  let body = {};
  if (req.method != 'GET' && req.method != 'DELETE') {
    const text = await readBody(req);
    body = text ? JSON.parse(text) : {};
  }

  if (resource == 'state' && req.method == 'GET')
    return sendJson(res, 200, { ...store.summary(user), publicUrl: PUBLIC_URL, root });

  if (resource == 'tokens' && req.method == 'POST') {
    const { secret, token } = store.createToken(user, { name: body.name, write: body.write, root });
    const { hash, ...shown } = token;
    return sendJson(res, 200, { secret, token: shown });
  }
  if (resource == 'tokens' && req.method == 'PATCH')
    return sendJson(res, store.updateToken(user, id, body) ? 200 : 404, { ok: true });
  if (resource == 'tokens' && req.method == 'DELETE')
    return sendJson(res, store.revokeToken(user, id) ? 200 : 404, { ok: true });

  if (resource == 'tz' && req.method == 'POST') {
    // an invalid zone would throw on the first date
    new Intl.DateTimeFormat('en-US', { timeZone: body.tz });
    store.setTimezone(user, body.tz);
    return sendJson(res, 200, { ok: true });
  }
  if (resource == 'calls' && req.method == 'DELETE') {
    store.clearCalls(user);
    return sendJson(res, 200, { ok: true });
  }
  if (resource == 'undo' && req.method == 'POST') {
    const reply = await call({ user, token: { id: 'browser', write: true, root } }, 'write', 'undo', 'Settings');
    return sendJson(res, reply.ok ? 200 : 409, reply);
  }
  send(res, 404, 'Not found');
}

const server = http.createServer(async (req, res) => {
  lastRequest = Date.now();
  if (req.headers['x-tc-secret'] != SECRET) return send(res, 403, 'Forbidden');

  const url = new URL(req.url, 'http://localhost');
  const route = url.pathname;
  try {
    let m;
    if ((m = /^\/mcp(?:\/([^/]+))?\/?$/.exec(route))) await handleMcp(req, res, m[1]);
    else if ((m = /^\/api\/?(.*)$/.exec(route))) await handleApi(req, res, m[1].replace(/\/$/, ''));
    else if ((m = /^\/manage\/(.*)$/.exec(route))) await handleManage(req, res, m[1]);
    else if (route == '/health')
      sendJson(res, 200, { uptime: Math.round((Date.now() - startedAt) / 1000), sessions: sessions.stats(), memory: process.memoryUsage().rss });
    else send(res, 404, 'Not found');
  } catch (e) {
    console.error(new Date().toISOString(), 'AI service:', e.stack || e);
    if (!res.headersSent) send(res, 500, String(e.message || e));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(new Date().toISOString(), `AI service listening on 127.0.0.1:${PORT}`);
});

// the Rust server holds the other end of stdin, and so this ends with it
process.stdin.on('end', () => process.exit(0));
process.stdin.on('error', () => process.exit(0));
process.stdin.resume();

setInterval(() => {
  if (Date.now() - lastRequest > SERVICE_IDLE_MS) {
    console.log(new Date().toISOString(), 'AI service: exiting after 30 minutes without requests');
    process.exit(0);
  }
}, 60 * 1000).unref();
