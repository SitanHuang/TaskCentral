/*
 * Per-user AI settings in <data file>.ai, beside the user's data, so that
 * agents' reads never change the data file:
 *
 *   { tz, tokens: [{ id, name, hash, created, lastUsed, write, root }],
 *     calls: [{ time, token, client, tool, input, ms, ok, changed, reply }],
 *     undo: [{ time, token, input, summary, record }] }
 *
 * A token reads tc_<user in base64url>.<secret>, and so the user's file is
 * found from the token itself. Only a token's SHA-256 is stored, and the
 * token is shown once.
 *
 * Up to STATE_MAX users are kept in memory, and an entry is read again when
 * its file changed on disk. Calls are rotated to the last CALLS_MAX, and undo
 * records to the last UNDO_MAX within UNDO_CHARS_MAX.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { validUser, aiPath } = require('./paths');

const STATE_MAX = 200;
const CALLS_MAX = 50;
const UNDO_MAX = 10;
const UNDO_CHARS_MAX = 2 * 1024 * 1024;

const cache = new Map(); // user -> { state, mtime }, least recently used first

function hash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function fileMtime(file) {
  try {
    return fs.statSync(file).mtimeMs;
  } catch (e) {
    if (e.code == 'ENOENT') return null;
    throw e;
  }
}

function read(user, file) {
  const state = { tokens: [], calls: [], undo: [] };
  try {
    return Object.assign(state, JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (e) {
    if (e.code == 'ENOENT') return state;
    // an unreadable file is kept aside rather than overwritten
    const aside = `${file}.corrupt.${Date.now()}`;
    fs.renameSync(file, aside);
    console.error(new Date().toISOString(), `AI service: moved unreadable ${file} to ${aside}:`, e.message);
    return state;
  }
}

function get(user) {
  const file = aiPath(user);
  const mtime = fileMtime(file);
  let entry = cache.get(user);
  if (!entry || entry.mtime !== mtime) entry = { state: read(user, file), mtime: fileMtime(file) };

  cache.delete(user);
  cache.set(user, entry);
  while (cache.size > STATE_MAX) cache.delete(cache.keys().next().value);
  return entry.state;
}

function write(user, state) {
  const file = aiPath(user);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
  fs.renameSync(tmp, file);
  cache.set(user, { state, mtime: fileMtime(file) });
}

function createToken(user, { name, write: canWrite, root }) {
  const secret = 'tc_' + Buffer.from(user).toString('base64url') + '.' + crypto.randomBytes(24).toString('base64url');
  const token = {
    id: crypto.randomBytes(4).toString('hex'),
    name: String(name || 'Agent').slice(0, 60),
    hash: hash(secret),
    created: Date.now(),
    lastUsed: null,
    write: canWrite !== false,
    root: !!root,
  };
  const state = get(user);
  state.tokens.push(token);
  write(user, state);
  return { secret, token };
}

function revokeToken(user, id) {
  const state = get(user);
  const count = state.tokens.length;
  state.tokens = state.tokens.filter(t => t.id != id);
  if (state.tokens.length == count) return false;
  write(user, state);
  return true;
}

function updateToken(user, id, fields) {
  const state = get(user);
  const token = state.tokens.find(t => t.id == id);
  if (!token) return false;
  if ('write' in fields) token.write = !!fields.write;
  if ('name' in fields) token.name = String(fields.name).slice(0, 60);
  write(user, state);
  return true;
}

/** { user, token } for a secret, or null */
function authenticate(secret) {
  const m = /^tc_([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]{20,}$/.exec(secret || '');
  if (!m) return null;
  const user = Buffer.from(m[1], 'base64url').toString('utf8');
  // unknown names are not cached, and so made-up tokens can't fill the cache
  if (!validUser(user) || !cache.has(user) && fileMtime(aiPath(user)) == null) return null;
  const digest = hash(secret);
  const token = get(user).tokens.find(t => t.hash == digest);
  return token ? { user, token } : null;
}

function setTimezone(user, tz) {
  const state = get(user);
  if (state.tz == tz) return;
  state.tz = tz;
  write(user, state);
}

function logCall(user, call, undo) {
  const state = get(user);
  state.calls.push(call);
  if (state.calls.length > CALLS_MAX) state.calls.splice(0, state.calls.length - CALLS_MAX);

  const token = state.tokens.find(t => t.id == call.token);
  if (token) token.lastUsed = call.time;

  if (undo) {
    state.undo.push(undo);
    if (state.undo.length > UNDO_MAX) state.undo.splice(0, state.undo.length - UNDO_MAX);
    while (state.undo.length && JSON.stringify(state.undo).length > UNDO_CHARS_MAX) state.undo.shift();
  }
  write(user, state);
}

function lastUndo(user) {
  const undo = get(user).undo;
  return undo[undo.length - 1] || null;
}

function popUndo(user) {
  const state = get(user);
  state.undo.pop();
  write(user, state);
}

function clearCalls(user) {
  const state = get(user);
  state.calls = [];
  write(user, state);
}

/** what the settings page shows, without hashes or undo records */
function summary(user) {
  const state = get(user);
  return {
    tz: state.tz || null,
    tokens: state.tokens.map(({ hash, ...token }) => token),
    calls: state.calls.slice().reverse(),
    undo: state.undo.slice().reverse().map(({ record, ...rest }) => rest),
  };
}

module.exports = {
  createToken, revokeToken, updateToken, authenticate, setTimezone,
  logCall, lastUndo, popUndo, clearCalls, summary, get,
};
