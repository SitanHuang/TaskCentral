/*
 * Checks the commands against the current libraries, so that a change in
 * app/public/client/libs that breaks the AI service shows up here first:
 *
 *   node ai/test.js
 *
 * A throwaway account in a temporary folder is used, with a stand-in for the
 * Rust server's save endpoint.
 */

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-ai-test-'));
const app = path.join(tmp, 'app');
const file = path.join(app, 'res/storage/t/e/s/tester');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.mkdirSync(path.join(app, 'public'), { recursive: true });
fs.symlinkSync(path.resolve(__dirname, '../app/public/client'), path.join(app, 'public/client'));
fs.writeFileSync(file, JSON.stringify({
  tasks: {}, projects: { default: { color: '#5e5e5e', fontColor: 'white', number: 0 } }, tags: {}, filters: {},
}));

const mtime = () => (fs.statSync(file, { bigint: true }).mtimeNs / 1000000n).toString();
const saver = http.createServer((req, res) => {
  let body = '';
  req.on('data', chunk => body += chunk);
  req.on('end', () => {
    if (req.headers['x-tc-base'] != mtime()) {
      res.writeHead(409);
      return res.end(mtime());
    }
    fs.writeFileSync(file, body);
    res.end(mtime());
  });
});

saver.listen(0, '127.0.0.1', async () => {
  process.env.TC_APP_DIR = app;
  process.env.TC_SECRET = 'test';
  process.env.TC_SAVE_URL = `http://127.0.0.1:${saver.address().port}/`;
  process.env.TC_RUN_TIMEOUT_MS = '500';
  const sessions = require('./sessions');
  const run = async (mode, input, expect) => {
    const reply = await sessions.execute('tester', 'America/Los_Angeles', { mode, input });
    for (const text of [].concat(expect)) {
      const ok = text instanceof RegExp ? text.test(reply.text) : reply.text.includes(text);
      assert(ok, `${mode} ${JSON.stringify(input)}\nexpected ${text}\ngot ${reply.text}`);
    }
    return reply;
  };

  try {
    await run('read', 'now', ['No timer is running.', 'Today: 0m recorded']);
    const added = await run('write', 'add Read draft #atlas.notes !tmr\nset $ priority=7 notes="a\\nb"\nlog $ yesterday 9:00 to 10:30\nplan $ today',
      ['Added', 'Recorded 1h30m', 'Planned Read draft', 'Saved: 1 task added, 1 project added, plans changed.']);
    assert(added.undo, 'a write returns an undo record');

    const line = (await run('read', 'find read draft', /^[0-9a-f]{6} - Read draft #atlas.notes !\w+ \d+ 1h30m$/)).text;
    const id = line.split(' ')[0];
    await run('read', `get ${id}`, ['"priority":7', '"notes":"a\\nb"', '1 sessions']);
    await run('read', `get ${id} sessions`, '1. ');
    await run('read', 'find #atlas', 'Read draft');
    await run('read', 'find plan:today', 'Read draft');
    await run('read', 'report week by:project', 'atlas.notes');
    await run('read', 'get projects/atlas.notes', '"color"');

    await run('write', `start ${id}`, 'Started');
    await run('read', 'now', 'Running: ');
    await run('write', 'stop', 'Stopped Read draft');
    await run('write', `done ${id}`, 'Done: ');
    await run('read', 'find read draft', 'No tasks match.');
    await run('read', 'find read draft is:done', 'Read draft');

    await run('write', 'patch settings/pomodoro 30', 'Set settings/pomodoro');
    await run('read', 'get settings/pomodoro', '30');
    await run('write', `set ${id} due=someday-never`, ['Unknown date', 'Nothing was saved.']);
    await run('write', `patch tasks/${id}/status "bogus"`, ['status bogus', 'Nothing was saved.']);
    await run('read', `get tasks/${id}/status`, '"completed"');

    await run('write', 'area Writing patterns=atlas* kind=deep', 'Created area Writing');
    await run('read', 'report week by:area', 'Writing');
    await run('read', 'js return 1', 'Scripts are turned off.');
    await run('write', 'add Probe\njs return 1', ['Scripts are turned off.', 'Nothing was saved.']);
    await run('write', 'patch __proto__/polluted true', ['cannot be used in a path', 'Nothing was saved.']);
    await run('write', `patch tasks/${id}/constructor/prototype/x 1`, 'cannot be used in a path');
    await run('write', 'merge settings {"__proto__":{"polluted":true}}', 'cannot be merged');
    await run('write', `set ${id} __proto__=1`, 'cannot be set');
    await run('read', 'find probe is:all', 'No tasks match.');
    await run('read', 'help write', 'Quick-add syntax');

    // an unreadable data file fails the request only
    const good = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, '{"tasks":');
    await assert.rejects(sessions.execute('tester', null, { mode: 'read', input: 'now' }), /could not be read/);
    fs.writeFileSync(file, good);
    await run('read', 'find is:all', 'Read draft');

    // tokens name their user, whose .ai file sits beside the data file
    const store = require('./store');
    const { secret, token } = store.createToken('tester', { name: 'Test', write: false });
    assert(fs.existsSync(file + '.ai'), 'the AI file is beside the data file');
    assert.equal(fs.statSync(file + '.ai').mode & 0o777, 0o600);
    assert.equal(store.authenticate(secret)?.token.id, token.id);
    assert.equal(store.authenticate(secret.slice(0, -2) + 'xx'), null);
    assert.equal(store.authenticate('tc_' + Buffer.from('../../x').toString('base64url') + '.' + 'a'.repeat(32)), null);
    assert.equal(store.authenticate('tc_' + Buffer.from('nobody123').toString('base64url') + '.' + 'a'.repeat(32)), null);

    // a change on disk is read again, and an unreadable file is moved aside
    const state = JSON.parse(fs.readFileSync(file + '.ai', 'utf8'));
    state.tokens = [];
    fs.writeFileSync(file + '.ai', JSON.stringify(state));
    fs.utimesSync(file + '.ai', new Date(), new Date(Date.now() + 5000));
    assert.equal(store.authenticate(secret), null, 'a token removed on disk stops working');
    fs.writeFileSync(file + '.ai', '{broken');
    fs.utimesSync(file + '.ai', new Date(), new Date(Date.now() + 10000));
    assert.deepEqual(store.summary('tester').tokens, []);
    assert(fs.readdirSync(path.dirname(file)).some(name => name.startsWith('tester.ai.corrupt.')));

    console.log('All AI service checks passed.');
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exit();
  }
});
