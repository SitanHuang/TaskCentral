/*
 * A session holds one user's data in a vm context, with the browser's
 * libraries and engine/engine.js loaded into it. Sessions are created on a
 * user's first request, reloaded when the data file or a library changes,
 * and unloaded after SESSION_IDLE_MS without requests, or least recently
 * used first when more than SESSION_MAX or SESSION_DATA_MAX are loaded.
 * A session with a request in progress is never unloaded.
 *
 * Requests for one user run one at a time. A write is saved through the Rust
 * server with the mtime the session loaded, and when the browser saved in
 * between, the session is reloaded and the write is run again on the new data.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SESSION_IDLE_MS = 10 * 60 * 1000;
const SESSION_MAX = 6;
// characters of data files kept loaded, which take several times as much memory
const SESSION_DATA_MAX = 48 * 1024 * 1024;
const RUN_TIMEOUT_MS = +process.env.TC_RUN_TIMEOUT_MS || 10000;

const { APP_DIR, dataPath } = require('./paths');
const CLIENT_DIR = path.join(APP_DIR, 'public/client');
const SAVE_URL = process.env.TC_SAVE_URL;
const SECRET = process.env.TC_SECRET;

// in load order, as in app/views/client/index.html
const SCRIPTS = [
  path.join(__dirname, 'engine/shim.js'),
  path.join(CLIENT_DIR, 'libs/external/sugar.js'),
  path.join(CLIENT_DIR, 'libs/external/randomColor.min.js'),
  path.join(CLIENT_DIR, 'libs/commons.js'),
  path.join(CLIENT_DIR, 'libs/data.js'),
  path.join(CLIENT_DIR, 'libs/task.js'),
  path.join(CLIENT_DIR, 'libs/recur.js'),
  path.join(CLIENT_DIR, 'libs/project.js'),
  path.join(CLIENT_DIR, 'libs/budget.js'),
  path.join(CLIENT_DIR, 'libs/plan.js'),
  path.join(CLIENT_DIR, 'libs/fuzzy.js'),
  path.join(CLIENT_DIR, 'libs/query.js'),
  path.join(CLIENT_DIR, 'libs/ui/quickadd.js'),
  path.join(__dirname, 'engine/engine.js'),
];

class Conflict extends Error {}

// ---------- scripts ----------

let compiled = null; // { version, mtimes, scripts, stubs }
let checkedAt = 0;

function scriptMtimes() {
  return SCRIPTS.map(file => fs.statSync(file).mtimeMs).join(',');
}

/** compiles the scripts again when one of them changed, checked every 2s */
function currentScripts() {
  const now = Date.now();
  if (compiled && now - checkedAt < 2000) return compiled;
  checkedAt = now;

  const mtimes = scriptMtimes();
  if (compiled && compiled.mtimes == mtimes) return compiled;

  const sources = SCRIPTS.map(file => fs.readFileSync(file, 'utf8'));
  // UI functions called from the libraries do nothing here
  const stubs = new Set();
  for (const source of sources.slice(1, -1))
    for (const m of source.matchAll(/\b(_?ui_\w+|timer_\w+)\s*\(/g)) stubs.add(m[1]);

  compiled = {
    version: (compiled?.version || 0) + 1,
    mtimes,
    scripts: sources.map((source, i) => new vm.Script(source, { filename: SCRIPTS[i] })),
    stubs: new vm.Script([...stubs].map(name =>
      `if (typeof ${name} == 'undefined') globalThis.${name} = function () {};`).join('\n')),
  };
  if (compiled.version > 1) console.log(new Date().toISOString(), 'AI service: reloaded the libraries');
  return compiled;
}

// ---------- sessions ----------

const sessions = new Map(); // username -> session

function fileMtime(file) {
  return (fs.statSync(file, { bigint: true }).mtimeNs / 1000000n).toString();
}

function withTimezone(tz, fn) {
  process.env.TZ = tz || process.env.TC_DEFAULT_TZ || 'America/Los_Angeles';
  return fn();
}

function load(session) {
  const scripts = currentScripts();
  const mtime = fileMtime(session.file);
  const text = fs.readFileSync(session.file, 'utf8');

  if (!session.context || session.version != scripts.version) {
    const context = vm.createContext({ console });
    withTimezone(session.tz, () => {
      for (const script of scripts.scripts.slice(0, -1)) script.runInContext(context);
      scripts.stubs.runInContext(context);
      scripts.scripts[scripts.scripts.length - 1].runInContext(context);
    });
    session.context = context;
    session.version = scripts.version;
  }

  session.context.__text = text;
  try {
    withTimezone(session.tz, () => vm.runInContext(
      'back.data = JSON.parse(__text); delete globalThis.__text; data_init_default(); back.dirty = false; __tc_loaded();',
      session.context));
  } catch (e) {
    session.context = null;
    throw new Error(`This account's data could not be read (${e.message}). Opening TaskCentral in a browser restores the last good copy.`);
  }
  session.mtime = mtime;
  session.size = text.length;
  session.loadedAt = Date.now();
}

/** the user's session, loaded or refreshed as needed */
function acquire(user, tz) {
  let session = sessions.get(user);
  if (!session) {
    session = { user, file: dataPath(user), queue: Promise.resolve(), context: null, size: 0, pending: 0 };
    sessions.set(user, session);
  }
  session.tz = tz;
  session.lastUsed = Date.now();
  return session;
}

function fresh(session) {
  if (!fs.existsSync(session.file)) throw new Error('This account has no data yet. Open TaskCentral in a browser once.');
  if (!session.context || session.version != currentScripts().version || fileMtime(session.file) != session.mtime)
    load(session);
}

function evict() {
  const now = Date.now();
  const idle = [...sessions.values()].filter(s => !s.pending).sort((a, b) => a.lastUsed - b.lastUsed);
  let size = [...sessions.values()].reduce((sum, s) => sum + s.size, 0);
  for (const s of idle) {
    if (now - s.lastUsed <= SESSION_IDLE_MS && sessions.size <= SESSION_MAX && size <= SESSION_DATA_MAX) break;
    sessions.delete(s.user);
    size -= s.size;
  }
}

setInterval(evict, 60 * 1000).unref();

function engine(session, request) {
  session.context.__req = JSON.stringify(request);
  const reply = withTimezone(session.tz, () => vm.runInContext(
    '(() => { const reply = __tc_run(__req); delete globalThis.__req; return reply; })()',
    session.context, { timeout: RUN_TIMEOUT_MS }));
  return JSON.parse(reply);
}

async function save(session) {
  const text = vm.runInContext('JSON.stringify(back.data)', session.context);
  const response = await fetch(SAVE_URL, {
    method: 'POST',
    headers: { 'x-tc-secret': SECRET, 'x-tc-user': session.user, 'x-tc-base': session.mtime },
    body: text,
  });
  const body = await response.text();
  if (response.status == 409) throw new Conflict(body);
  if (!response.ok) throw new Error(`Saving failed (${response.status}): ${body}`);
  session.mtime = body.trim();
  vm.runInContext('back.dirty = false; __tc_saved();', session.context);
}

/**
 * Runs a request ({ mode, input, root, undo }) for a user and returns the
 * engine's reply. Changes are saved before this returns.
 */
function execute(user, tz, request) {
  const session = acquire(user, tz);
  session.pending++;
  const run = session.queue.then(async () => {
    for (let attempt = 0; ; attempt++) {
      fresh(session);
      let reply;
      try {
        reply = engine(session, request);
      } catch (e) {
        // a timeout or a broken library leaves the data in an unknown state
        session.context = null;
        throw e;
      }

      const scripted = /^\s*js\b/m.test(request.input || '');
      if (request.mode != 'write') {
        // a read-only script may have changed the data, which is then discarded
        if (scripted) session.mtime = null;
        return reply;
      }
      if (!reply.ok || !reply.changed) {
        session.mtime = null; // discard anything a failed write left behind
        return reply;
      }

      try {
        await save(session);
        return reply;
      } catch (e) {
        session.mtime = null;
        if (e instanceof Conflict && attempt == 0) continue;
        if (e instanceof Conflict) throw new Error('The data changed in the browser while saving, and so nothing was saved. Try again.');
        throw e;
      }
    }
  });
  session.queue = run.catch(() => {}).finally(() => {
    session.pending--;
    evict();
  });
  return run;
}

function stats() {
  return [...sessions.values()].map(s => ({ user: s.user, idleSeconds: Math.round((Date.now() - s.lastUsed) / 1000) }));
}

module.exports = { execute, stats, sessionCount: () => sessions.size };
