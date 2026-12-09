/*
 * Per-user AI settings in app/res/ai/<username>.json, kept apart from the
 * user's data so that agents' reads never change the data file:
 *
 *   { tz, tokens: [{ id, name, hash, created, lastUsed, write, root }],
 *     calls: [{ time, token, tool, input, ms, ok, changed, reply }],
 *     undo: [{ time, token, summary, record }] }
 *
 * Only a token's SHA-256 is stored, and the token itself is shown once. Calls
 * are rotated to the last CALLS_MAX and undo records to the last UNDO_MAX.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const CALLS_MAX = 50;
const UNDO_MAX = 10;
const UNDO_CHARS_MAX = 4 * 1024 * 1024;

const DIR = path.join(path.resolve(process.env.TC_APP_DIR || 'app'), 'res/ai');
fs.mkdirSync(DIR, { recursive: true });

const users = new Map(); // username -> state
const byHash = new Map(); // token hash -> { user, token }

function hash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function file(user) {
  return path.join(DIR, encodeURIComponent(user) + '.json');
}

function get(user) {
  if (!users.has(user)) {
    let state = { tokens: [], calls: [], undo: [] };
    try {
      state = Object.assign(state, JSON.parse(fs.readFileSync(file(user), 'utf8')));
    } catch (e) {
      if (e.code != 'ENOENT') throw e;
    }
    users.set(user, state);
  }
  return users.get(user);
}

function write(user) {
  const tmp = file(user) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(get(user)));
  fs.renameSync(tmp, file(user));
}

// tokens are looked up by hash, and so every user's file is read once at start
for (const name of fs.readdirSync(DIR)) {
  if (!name.endsWith('.json')) continue;
  const user = decodeURIComponent(name.slice(0, -5));
  for (const token of get(user).tokens) byHash.set(token.hash, { user, token });
}

function createToken(user, { name, write: canWrite, root }) {
  const secret = 'tc_' + crypto.randomBytes(24).toString('base64url');
  const token = {
    id: crypto.randomBytes(4).toString('hex'),
    name: String(name || 'Agent').slice(0, 60),
    hash: hash(secret),
    created: Date.now(),
    lastUsed: null,
    write: canWrite !== false,
    root: !!root,
  };
  get(user).tokens.push(token);
  byHash.set(token.hash, { user, token });
  write(user);
  return { secret, token };
}

function revokeToken(user, id) {
  const state = get(user);
  const token = state.tokens.find(t => t.id == id);
  if (!token) return false;
  state.tokens = state.tokens.filter(t => t != token);
  byHash.delete(token.hash);
  write(user);
  return true;
}

function updateToken(user, id, fields) {
  const token = get(user).tokens.find(t => t.id == id);
  if (!token) return false;
  if ('write' in fields) token.write = !!fields.write;
  if ('name' in fields) token.name = String(fields.name).slice(0, 60);
  write(user);
  return true;
}

/** { user, token } for a secret, or null */
function authenticate(secret) {
  if (!secret || !secret.startsWith('tc_')) return null;
  return byHash.get(hash(secret)) || null;
}

function setTimezone(user, tz) {
  const state = get(user);
  if (state.tz == tz) return;
  state.tz = tz;
  write(user);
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
    // large undo records go first, since they are the least likely to apply
    while (state.undo.length > 1 && JSON.stringify(state.undo).length > UNDO_CHARS_MAX) state.undo.shift();
  }
  write(user);
}

function lastUndo(user) {
  const undo = get(user).undo;
  return undo[undo.length - 1] || null;
}

function popUndo(user) {
  get(user).undo.pop();
  write(user);
}

function clearCalls(user) {
  get(user).calls = [];
  write(user);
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
