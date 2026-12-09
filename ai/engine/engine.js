/*
 * Commands for agents. Loaded into a session's context after the browser's
 * libraries, and so every command goes through the same functions as the app.
 * The service calls __tc_run() with a JSON request and receives a JSON reply,
 * and only strings cross between the service and the context.
 *
 * Writes are checked before they are saved. The changed tasks are validated
 * and their totals recalculated, missing projects are created, and the state
 * before the change is returned so that it can be undone.
 */

const TC_LIMIT = 25;
const TC_OUTPUT_MAX = 40000;
const TC_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// JSON of each task and top-level key as last loaded or saved, built on the
// first write after a load
let _tc_snap = null;
// state of the current request
let _tc = null;

class TcError extends Error {}

function tc_fail(message) {
  throw new TcError(message);
}

function __tc_loaded() {
  _tc_snap = null;
}

function __tc_run(json) {
  const req = JSON.parse(json);
  _tc = { added: [], sids: tc_build_sids(), root: !!req.root, undo: req.undo || null, undone: false };
  const reply = { ok: true, text: '', changed: false };

  try {
    if (req.mode == 'write') {
      tc_snapshot();
      plan_carry_forward();
      reply.text = tc_write(req.input);

      let diff = tc_diff();
      if (tc_diff_size(diff)) {
        try {
          tc_normalize(diff);
        } catch (e) {
          if (e instanceof TcError) e.message += '\nNothing was saved.';
          throw e;
        }
        diff = tc_diff();
        reply.changed = true;
        reply.summary = tc_summary(diff);
        reply.undone = _tc.undone;
        if (!_tc.undone) reply.undo = tc_undo_record(diff);
        reply.text += (reply.text ? '\n' : '') + reply.summary;
      } else {
        reply.text += (reply.text ? '\n' : '') + 'Nothing changed.';
      }
    } else {
      plan_carry_forward();
      reply.text = tc_read(req.input);
    }
  } catch (e) {
    reply.ok = false;
    reply.text = e instanceof TcError ? e.message : 'Error: ' + (e && e.stack || e);
  }

  if (reply.text.length > TC_OUTPUT_MAX)
    reply.text = reply.text.slice(0, TC_OUTPUT_MAX) +
      '\n[Output was cut at 40,000 characters. Narrow the request.]';
  return JSON.stringify(reply);
}

// =========================================
//                 Parsing
// =========================================

/** words separated by spaces, where "..." groups words and uses JSON escapes */
function tc_tokens(line) {
  const out = [];
  let cur = null;
  for (let i = 0; i < line.length;) {
    const c = line[i];
    if (c == ' ' || c == '\t') {
      if (cur !== null) out.push(cur);
      cur = null;
      i++;
    } else if (c == '"') {
      let j = i + 1;
      while (j < line.length && line[j] != '"') j += line[j] == '\\' ? 2 : 1;
      if (j >= line.length) tc_fail('Close the quote in: ' + line);
      cur = (cur || '') + JSON.parse(line.slice(i, j + 1));
      i = j + 1;
    } else {
      cur = (cur || '') + c;
      i++;
    }
  }
  if (cur !== null) out.push(cur);
  return out;
}

/** the text after the first n words of a line */
function tc_rest(line, n) {
  const re = /^\s*\S+/;
  for (let i = 0; i < n; i++) line = line.replace(re, '');
  return line.trim();
}

function tc_bool(value) {
  if (/^(true|yes|on|1)$/i.test(value)) return true;
  if (/^(false|no|off|0|none)$/i.test(value)) return false;
  tc_fail('Use true or false rather than ' + value + '.');
}

function tc_duration(text) {
  const m = /^(?:(\d+(?:\.\d+)?)h)?(?:(\d+)m)?$/i.exec(String(text).trim());
  if (!m || !(m[1] || m[2])) return null;
  return ((+m[1] || 0) * 60 + (+m[2] || 0)) * 60000;
}

/** a date for due, earliest and until, or null for none */
function tc_when(text) {
  text = String(text ?? '').trim();
  if (!text || /^(none|null|-)$/i.test(text)) return null;
  if (/^\d{11,}$/.test(text)) return +text;
  const quick = quickadd_parse_when(text);
  if (quick != null) return quick;
  const date = Sugar.Date.create(text.replace(/_/g, ' '));
  if (isNaN(date)) tc_fail('Unknown date: ' + text);
  return date.getTime();
}

/** a moment, as in "now", "9:30", "yesterday 14:00" or "Dec 7 2pm" */
function tc_time(text) {
  text = String(text).trim();
  if (/^now$/i.test(text)) return timestamp();
  if (/^\d{11,}$/.test(text)) return +text;
  const date = Sugar.Date.create(text.replace(/_/g, ' '));
  if (isNaN(date)) tc_fail('Unknown time: ' + text);
  return date.getTime();
}

const TC_CLOCK = /^\d{1,2}(?::\d{2})?\s*(?:am|pm)?$/i;

/** a session's [from, to], from a duration ending now or a range of times */
function tc_session_range(text) {
  const duration = tc_duration(text);
  if (duration) return [timestamp() - duration, timestamp()];

  let m = /^(.*?)\s*(?:\.\.|\s+to\s+|\s+-\s+|–)\s*(.*)$/i.exec(text);
  let a, b;
  if (m) [a, b] = [m[1], m[2]];
  else if ((m = /^(.*?)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*-\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)$/i.exec(text)))
    [a, b] = [(m[1] + ' ' + m[2]).trim(), m[3]];
  else
    tc_fail('Give a duration such as 1h30m, or a range such as "yesterday 9:00 to 10:30".');

  const from = tc_time(a);
  let to;
  const length = tc_duration(b);
  if (length) {
    to = from + length;
  } else if (TC_CLOCK.test(b.trim())) {
    // a bare time is on the start's day
    const clock = new Date(Sugar.Date.create(b));
    const end = new Date(from);
    end.setHours(clock.getHours(), clock.getMinutes(), 0, 0);
    to = end.getTime();
  } else {
    to = tc_time(b);
  }
  return [from, to];
}

/** [from, to) for today, week, last-week, month, 7d, all, a date, or a..b */
function tc_range(text) {
  const now = timestamp();
  const t = String(text || 'week').toLowerCase();
  let m;

  const named = {
    today: () => plan_period('day', now),
    yesterday: () => plan_shift(plan_period('day', now), -1),
    tomorrow: () => plan_shift(plan_period('day', now), 1),
    week: () => plan_period('week', now),
    'this-week': () => plan_period('week', now),
    'last-week': () => plan_shift(plan_period('week', now), -1),
    'next-week': () => plan_shift(plan_period('week', now), 1),
    month: () => plan_period('month', now),
    'this-month': () => plan_period('month', now),
    'last-month': () => plan_shift(plan_period('month', now), -1),
    'next-month': () => plan_shift(plan_period('month', now), 1),
  };
  if (named[t]) {
    const p = named[t]();
    return [p.from, p.to];
  }
  if (t == 'all') return [0, now + 1];
  if (t == 'year') {
    const from = new Date(midnight(now));
    from.setMonth(0, 1);
    return [from.getTime(), now + 1];
  }
  if ((m = /^(\d+)([dwm])$/.exec(t))) {
    const from = new Date(midnight(now));
    if (m[2] == 'm') from.setMonth(from.getMonth() - m[1] + 1);
    else from.setDate(from.getDate() - (m[2] == 'w' ? 7 * m[1] : m[1]) + 1);
    return [from.getTime(), tomorrow(midnight(now))];
  }
  if ((m = /^(.+?)\.\.(.+)$/.exec(text))) {
    const from = midnight(tc_time(m[1]));
    return [from, tomorrow(midnight(tc_time(m[2])))];
  }
  const day = midnight(tc_time(text));
  return [day, tomorrow(day)];
}

function tc_is_range(text) {
  try {
    tc_range(text);
    return true;
  } catch (e) {
    return false;
  }
}

/** a plan period for today, tomorrow, week, next-week, month, a date or a custom plan */
function tc_period(text) {
  const now = timestamp();
  const t = String(text || 'week').toLowerCase();
  const scoped = {
    today: ['day', 0], tomorrow: ['day', 1], day: ['day', 0],
    week: ['week', 0], 'this-week': ['week', 0], 'next-week': ['week', 1], 'last-week': ['week', -1],
    month: ['month', 0], 'this-month': ['month', 0], 'next-month': ['month', 1],
  };
  if (scoped[t]) return plan_shift(plan_period(scoped[t][0], now), scoped[t][1]);

  if (back.data.plans?.[text]) {
    if (text.startsWith('custom:')) return plan_custom_period(text);
    const [scope, date] = text.split(':');
    return plan_period(scope, tc_time(date));
  }
  const custom = plan_custom_list().find(x => (x.name || '').toLowerCase() == t);
  if (custom) return plan_custom_period(custom.key);

  return plan_period('day', tc_time(text));
}

function tc_is_period(text) {
  try {
    tc_period(text);
    return true;
  } catch (e) {
    return false;
  }
}

// =========================================
//                 Output
// =========================================

function tc_date(ms) {
  const d = new Date(ms);
  const md = TC_MONTHS[d.getMonth()] + ' ' + d.getDate();
  return d.getFullYear() == new Date().getFullYear() ? md : md + ' ' + d.getFullYear();
}

function tc_clock(ms) {
  const d = new Date(ms);
  const h = d.getHours();
  return (h % 12 || 12) + ':' + String(d.getMinutes()).padStart(2, '0') + (h < 12 ? 'am' : 'pm');
}

function tc_dur(ms) {
  const min = Math.round(ms / 60000);
  if (min < 60) return min + 'm';
  const m = min % 60;
  return Math.floor(min / 60) + 'h' + (m ? String(m).padStart(2, '0') + 'm' : '');
}

function tc_hours(ms) {
  return (ms / 3.6e6).toFixed(1) + 'h';
}

function tc_build_sids() {
  const hex = Object.keys(back.data.tasks).map(id => [id.replace(/-/g, ''), id]).sort();
  const sids = new Map();
  for (let i = 0; i < hex.length; i++) {
    let n = 6;
    for (const j of [i - 1, i + 1]) {
      if (j < 0 || j >= hex.length) continue;
      let k = 0;
      while (k < hex[i][0].length && hex[i][0][k] == hex[j][0][k]) k++;
      n = Math.max(n, k + 1);
    }
    sids.set(hex[i][1], hex[i][0].slice(0, n));
  }
  return sids;
}

function tc_sid(task) {
  if (!_tc.sids.has(task.id)) _tc.sids = tc_build_sids();
  return _tc.sids.get(task.id) || task.id;
}

function tc_project_label(name) {
  return '#' + (/\s/.test(name) ? JSON.stringify(name) : name);
}

function tc_is_running(task) {
  return task.status == 'start';
}

/** one task as a line: id, status, name, #project, !due, ^start, time and flags */
function tc_line(task) {
  const mark = tc_is_running(task) ? '>' : task.status == 'completed' ? 'x' :
    task.status == 'recur' ? '@' : '-';
  const parts = [tc_sid(task), mark, task.name];
  if (task.project) parts.push(tc_project_label(task.project));
  if (task.due) parts.push('!' + tc_date(task.due));
  if (task.earliest && task.earliest > timestamp()) parts.push('^' + tc_date(task.earliest));
  if (task.total) parts.push(tc_dur(task.total));
  if (task.stream) parts.push('stream');
  if (task.pinned) parts.push('pinned');
  if (task.hidden) parts.push('hidden');
  if (task.status == 'completed') parts.push('done ' + tc_date(task_completed_stamp(task)));
  return parts.join(' ');
}

function tc_json(value) {
  return JSON.stringify(value);
}

// =========================================
//                Lookups
// =========================================

/**
 * A task from a short or full id, $ or $n for tasks added earlier in the
 * request, "running", or its name.
 */
function tc_task(ref) {
  ref = String(ref ?? '').trim();
  if (!ref) tc_fail('Name a task by its id.');
  const tasks = back.data.tasks;

  if (ref == '$' || /^\$\d+$/.test(ref)) {
    const task = ref == '$' ? _tc.added[_tc.added.length - 1] : _tc.added[+ref.slice(1) - 1];
    if (!task) tc_fail(ref + ' refers to a task added on an earlier line of the same request.');
    return task;
  }
  if (ref == 'running') {
    const task = tasks[back.data.started];
    if (!task) tc_fail('No timer is running.');
    return task;
  }
  if (tasks[ref]) return tasks[ref];

  if (/^[0-9a-f-]{4,36}$/i.test(ref)) {
    const hex = ref.replace(/-/g, '').toLowerCase();
    const hits = Object.values(tasks).filter(t => t.id.replace(/-/g, '').startsWith(hex));
    if (hits.length == 1) return hits[0];
    if (hits.length > 1) tc_fail(`${ref} matches ${hits.length} tasks, and so more characters are needed.`);
  }

  const lower = ref.toLowerCase();
  const all = Object.values(tasks);
  let hits = all.filter(t => t.name.toLowerCase() == lower);
  if (hits.length > 1) hits = hits.filter(plan_is_open);
  if (!hits.length) hits = all.filter(t => plan_is_open(t) && !t.hidden && t.name.toLowerCase().includes(lower));
  if (hits.length == 1) return hits[0];
  if (!hits.length) tc_fail(`No task matches "${ref}". Use find to look up its id.`);
  tc_fail(`"${ref}" matches ${hits.length} tasks:\n` + hits.slice(0, 8).map(tc_line).join('\n'));
}

function tc_area(ref) {
  const lower = String(ref).toLowerCase();
  const area = area_list().find(a => a.id == ref || a.name.toLowerCase() == lower);
  if (!area) tc_fail(`No area is named ${ref}. Areas: ${area_list().map(a => a.name).join(', ') || 'none'}.`);
  return area;
}

function tc_kind(ref) {
  const lower = String(ref).toLowerCase();
  const kind = kind_list().find(k => k.id == ref || k.name.toLowerCase() == lower);
  if (!kind) tc_fail(`No kind is named ${ref}. Kinds: ${kind_list().map(k => k.name).join(', ')}.`);
  return kind;
}

/** matches a project and its subprojects, or a glob with * */
function tc_project_matcher(pattern) {
  if (/[*\\]/.test(pattern)) {
    const re = fzy_compile(pattern);
    return task => re.test(task.project || 'default');
  }
  const lower = pattern.toLowerCase();
  return task => {
    const p = (task.project || 'default').toLowerCase();
    return p == lower || p.startsWith(lower + '.');
  };
}

function tc_sessions(task) {
  const sessions = [];
  let start = null;
  task.log.forEach((entry, i) => {
    if (entry.type == 'start') start = i;
    else if (entry.type == 'default' && start != null) {
      sessions.push({ from: task.log[start].time, to: entry.time, si: start, ei: i });
      start = null;
    }
  });
  if (start != null) sessions.push({ from: task.log[start].time, to: timestamp(), si: start, ei: -1 });
  return sessions;
}

// =========================================
//                Paths
// =========================================

/**
 * Resolves a path such as projects/gs.reading/color, tasks/<id>/log/0 or
 * areas/- into its parent and key. Segments use ~1 for / and ~0 for ~.
 */
function tc_path(path, create) {
  const segments = String(path).replace(/^\//, '').split('/')
    .map(s => s.replace(/~1/g, '/').replace(/~0/g, '~'));
  if (!segments[0]) return { parent: null, key: null, value: back.data };

  if (segments[0] == 'tasks' && segments.length > 1) segments[1] = tc_task(segments[1]).id;

  let parent = back.data;
  for (let i = 0; i < segments.length - 1; i++) {
    const key = segments[i];
    if (parent[key] == null || typeof parent[key] != 'object') {
      if (!create) tc_fail(`${segments.slice(0, i + 1).join('/')} does not exist.`);
      parent[key] = /^\d+$/.test(segments[i + 1]) || segments[i + 1] == '-' ? [] : {};
    }
    parent = parent[key];
  }

  let key = segments[segments.length - 1];
  if (Array.isArray(parent)) {
    if (key == '-') key = parent.length;
    else if (!/^\d+$/.test(key)) tc_fail(`${path} needs a number index or - to append.`);
    else key = +key;
  }
  return { parent, key, value: parent[key] };
}

function tc_value(text) {
  text = String(text).trim();
  if (text === '') tc_fail('Give a JSON value.');
  try {
    return JSON.parse(text);
  } catch (e) {
    // bare words are taken as strings
    if (/^[^\s{}\[\]"]+$/.test(text)) return text;
    tc_fail('Give a JSON value, such as "text", 3, true or {"a":1}: ' + e.message);
  }
}

function tc_is_path(ref) {
  const head = String(ref).replace(/^\//, '').split('/')[0];
  return ref.includes('/') || head === '' || Object.hasOwn(back.data, head) && !back.data.tasks[ref];
}

// =========================================
//                 Read
// =========================================

const TC_READ = {
  now: tc_now,
  find: args => tc_find(tc_tokens(args)).text,
  get: args => tc_get(tc_tokens(args)),
  report: args => tc_report(tc_tokens(args)),
  projects: args => tc_projects(tc_tokens(args)),
  help: args => tc_help(args.trim()),
};

function tc_read(input) {
  const out = [];
  const lines = String(input || 'now').split('\n').filter(x => x.trim());
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const verb = line.split(/\s/)[0].toLowerCase();
    if (verb == 'js') {
      out.push(tc_js([line.slice(2), ...lines.slice(i + 1)].join('\n'), 'read'));
      break;
    }
    const fn = TC_READ[verb];
    if (!fn) tc_fail(`${verb} is not a read command. Run help for the list${TC_WRITE[verb] ? ', and use write for changes' : ''}.`);
    out.push(fn(tc_rest(line, 1)));
  }
  return out.join('\n\n');
}

function tc_now() {
  const now = timestamp();
  const out = [];
  const shown = new Set();

  const running = back.data.tasks[back.data.started];
  if (running) {
    const since = task_get_latest_start_stamp(running);
    out.push(`Running: ${tc_line(running)}, ${tc_dur(now - since)} since ${tc_clock(since)}`);
    shown.add(running.id);
  } else {
    out.push('No timer is running.');
  }

  const day = plan_period('day', now);
  const byProject = new Map();
  let total = 0;
  for (const p of plan_working_periods(day.from, now)) {
    const key = p.task.project || 'default';
    byProject.set(key, (byProject.get(key) || 0) + p.to - p.from);
    total += p.to - p.from;
  }
  const top = [...byProject].sort((a, b) => b[1] - a[1]).slice(0, 4);
  out.push(`Today: ${tc_dur(total)} recorded` +
    (top.length ? ' (' + top.map(([p, ms]) => `${p} ${tc_dur(ms)}`).join(', ') + ')' : ''));

  for (const [scope, label] of [['day', 'today'], ['week', 'this week'], ['month', 'this month']]) {
    const plan = plan_get(plan_period(scope, now).key);
    const tasks = plan_tasks(plan).map(id => back.data.tasks[id]).filter(t => t && plan_is_open(t));
    if (!tasks.length) continue;
    out.push(`Planned ${label}:`);
    for (const t of tasks.slice(0, 12)) {
      out.push('  ' + tc_line(t));
      shown.add(t.id);
    }
    if (tasks.length > 12) out.push(`  and ${tasks.length - 12} more (find plan:${scope == 'day' ? 'today' : scope})`);
  }

  const soon = now + 7 * 8.64e7;
  const due = Object.values(back.data.tasks)
    .filter(t => plan_is_open(t) && !t.hidden && t.due && t.due < soon && !shown.has(t.id))
    .sort((a, b) => a.due - b.due);
  if (due.length) {
    out.push('Due within 7 days:');
    for (const t of due.slice(0, 10)) {
      out.push('  ' + tc_line(t));
      shown.add(t.id);
    }
  }

  const recent = Object.values(back.data.tasks)
    .filter(t => !shown.has(t.id) && t.status != 'recur')
    .map(t => ({ t, last: task_get_latest_start_stamp(t) || 0 }))
    .filter(x => x.last)
    .sort((a, b) => b.last - a.last)
    .slice(0, 6);
  if (recent.length) {
    out.push('Recently worked on:');
    for (const x of recent) out.push('  ' + tc_line(x.t));
  }

  return out.join('\n');
}

const TC_STATUS = {
  open: t => plan_is_open(t),
  done: t => t.status == 'completed',
  all: () => true,
  recur: t => t.status == 'recur',
  running: t => tc_is_running(t),
  hidden: t => t.hidden,
  stream: t => t.stream,
  pinned: t => t.pinned,
  blocked: t => plan_is_open(t) && task_dependency_is_blocked(t),
  snoozed: t => plan_is_open(t) && (t.earliest > timestamp() || t.snoozed > timestamp()),
  quiet: t => !!_tc.quiet?.has(t.id),
  planned: t => !!_tc.planned?.has(t.id),
};

/**
 * Tasks matching words and filters. Returns { tasks, text }, with up to limit
 * tasks in text.
 */
function tc_find(args) {
  const tests = [];
  const words = [];
  const statuses = [];
  let limit = TC_LIMIT;
  let sort = null;
  let m;

  for (const arg of args) {
    if (arg.length > 1 && arg[0] == '#') {
      tests.push(tc_project_matcher(arg.slice(1)));
    } else if ((m = /^is:(\w+)$/i.exec(arg))) {
      const status = m[1].toLowerCase();
      if (!TC_STATUS[status]) tc_fail(`Use is: with ${Object.keys(TC_STATUS).join(', ')}.`);
      if (status == 'quiet') _tc.quiet = new Set(plan_quiet_tasks().map(x => x.task.id));
      if (status == 'planned') {
        _tc.planned = new Set();
        for (const scope of PLAN_SCOPES)
          for (const id of plan_tasks(plan_get(plan_period(scope, timestamp()).key))) _tc.planned.add(id);
      }
      statuses.push(status);
    } else if ((m = /^(\w+):(.*)$/.exec(arg)) && TC_FIND_KEYS[m[1].toLowerCase()]) {
      const key = m[1].toLowerCase();
      if (key == 'limit') limit = m[2] == 'all' ? Infinity : Math.max(1, +m[2] || TC_LIMIT);
      else if (key == 'sort') sort = m[2].toLowerCase();
      else tests.push(TC_FIND_KEYS[key](m[2]));
    } else {
      words.push(arg);
    }
  }

  if (words.length) tests.push(task_search_matcher(words.join(' ')));
  const status = statuses.length ? statuses : ['open'];
  const showHidden = status.includes('hidden') || status.includes('all');

  let tasks = Object.values(back.data.tasks).filter(t =>
    (showHidden || !t.hidden) &&
    // is:stream and the like narrow open tasks unless a status is given
    status.every(s => TC_STATUS[s](t)) &&
    (status.some(s => ['open', 'done', 'all', 'recur', 'running', 'hidden'].includes(s)) || plan_is_open(t)) &&
    tests.every(test => test(t)));

  sort = sort || (status.includes('done') ? 'done' : 'recent');
  const sorts = {
    recent: (a, b) => plan_last_activity(b) - plan_last_activity(a),
    due: (a, b) => (a.due || Infinity) - (b.due || Infinity),
    created: (a, b) => b.created - a.created,
    done: (a, b) => task_completed_stamp(b) - task_completed_stamp(a),
    name: (a, b) => a.name.localeCompare(b.name),
    time: (a, b) => (b.total || 0) - (a.total || 0),
    priority: (a, b) => b.priority - a.priority,
  };
  if (!sorts[sort]) tc_fail(`Use sort: with ${Object.keys(sorts).join(', ')}.`);
  tasks.sort(sorts[sort]);

  const lines = tasks.slice(0, limit).map(tc_line);
  if (!tasks.length) lines.push('No tasks match.');
  else if (tasks.length > limit) lines.push(`Showing ${limit} of ${tasks.length}. Add limit:all or more filters.`);
  return { tasks, text: lines.join('\n') };
}

const TC_FIND_KEYS = {
  limit: true,
  sort: true,
  project: p => tc_project_matcher(p),
  due: value => {
    if (value == 'any') return t => !!t.due;
    if (value == 'none') return t => !t.due;
    if (value == 'overdue') return t => t.due && t.due < midnight();
    const until = tomorrow(midnight(tc_when(value)));
    return t => t.due && t.due < until;
  },
  area: value => {
    if (value == 'none') return t => !area_of(t);
    const area = tc_area(value);
    return t => area_of(t)?.id == area.id;
  },
  kind: value => {
    if (value == 'none') return t => !kind_of(t);
    const kind = tc_kind(value);
    return t => kind_of(t)?.id == kind.id;
  },
  plan: value => {
    const ids = new Set(plan_tasks(plan_get(tc_period(value).key)));
    return t => ids.has(t.id);
  },
  active: value => {
    const [from, to] = tc_range(value);
    return t => task_gen_working_periods(t, [from, to]).length > 0;
  },
  created: value => {
    const [from, to] = tc_range(value);
    return t => t.created >= from && t.created < to;
  },
  completed: value => {
    const [from, to] = tc_range(value);
    return t => t.status == 'completed' && task_completed_stamp(t) >= from && task_completed_stamp(t) < to;
  },
};

function tc_get(args) {
  const ref = args[0];
  if (ref == null || ref == '/') {
    return Object.entries(back.data).map(([key, value]) => {
      const size = JSON.stringify(value)?.length || 0;
      const count = value && typeof value == 'object' ? Object.keys(value).length : null;
      return `${key}: ${count != null ? count + (Array.isArray(value) ? ' items' : ' keys') + ', ' : tc_json(value) + ', '}${size} characters`;
    }).join('\n');
  }

  if (tc_is_path(ref)) {
    const { value } = tc_path(ref);
    if (value === undefined) tc_fail(`${ref} does not exist.`);
    if (ref.replace(/^\//, '') == 'tasks') tc_fail('Use find to list tasks, or get tasks/<id> for one.');
    const text = tc_json(value);
    if (text.length <= TC_OUTPUT_MAX || !value || typeof value != 'object') return text;
    return `${ref} is ${text.length} characters, and so only its keys are listed. Get one of them instead:\n` +
      Object.keys(value).join('\n');
  }

  const task = tc_task(ref);
  const what = (args[1] || '').toLowerCase();
  if (what == 'log') return tc_json(task.log);
  if (what == 'sessions') {
    const sessions = tc_sessions(task);
    const all = args[2] == 'all';
    const shown = all ? sessions : sessions.slice(-30);
    const lines = shown.map(s => {
      const n = sessions.indexOf(s) + 1;
      const end = s.ei < 0 ? 'now (running)' : (midnight(s.to) == midnight(s.from) ? '' : tc_date(s.to) + ' ') + tc_clock(s.to);
      return `${n}. ${tc_date(s.from)} ${tc_clock(s.from)} to ${end}, ${tc_dur(s.to - s.from)}`;
    });
    if (!sessions.length) lines.push('No sessions recorded.');
    else if (!all && sessions.length > shown.length) lines.unshift(`Last ${shown.length} of ${sessions.length} sessions (add all for every one):`);
    return tc_line(task) + '\n' + lines.join('\n');
  }

  const facts = [];
  const area = area_of(task);
  if (area) facts.push('area ' + area.name);
  const kind = kind_of(task);
  if (kind) facts.push('kind ' + kind.name);
  const plans = Object.entries(back.data.plans || {})
    .filter(([, plan]) => plan_tasks(plan).includes(task.id)).map(([key]) => key);
  if (plans.length) facts.push('planned in ' + plans.slice(-3).join(', '));
  if (plan_is_open(task) && task_dependency_is_blocked(task)) facts.push('blocked');
  facts.push(tc_sessions(task).length + ' sessions');

  const shown = Object.assign({}, task, { log: `${task.log.length} entries (get ${tc_sid(task)} log)` });
  return tc_line(task) + '\n' + facts.join(', ') + '\n' + tc_json(shown);
}

function tc_report(args) {
  let range = 'week';
  let by = 'project';
  let depth = Infinity;
  let m;
  const filters = [];
  for (const arg of args) {
    if ((m = /^by:(\w+)$/i.exec(arg))) by = m[1].toLowerCase();
    else if ((m = /^depth:(\d+)$/i.exec(arg))) depth = +m[1];
    else if (arg[0] != '#' && !arg.includes(':') && tc_is_range(arg)) range = arg;
    else filters.push(arg);
  }

  const [from, to] = tc_range(range);
  const tasks = filters.length ?
    tc_find([...filters, 'is:all', 'limit:all']).tasks : Object.values(back.data.tasks);
  const periods = query_generate_log_periods(tasks, from, Math.min(to, timestamp()));

  const keys = {
    project: p => (p.task.project || 'default').split('.').slice(0, depth).join('.'),
    area: p => area_of(p.task)?.name || '(no area)',
    kind: p => kind_of(p.task)?.name || '(no kind)',
    task: p => tc_sid(p.task) + ' ' + p.task.name,
    day: p => plan_date_key(p.from),
    week: p => plan_period('week', p.from).key.slice(5),
    month: p => plan_date_key(p.from).slice(0, 7),
  };
  if (!keys[by]) tc_fail(`Use by: with ${Object.keys(keys).join(', ')}.`);

  const totals = new Map();
  let total = 0;
  for (const p of periods) {
    const key = keys[by](p);
    totals.set(key, (totals.get(key) || 0) + p.to - p.from);
    total += p.to - p.from;
  }

  const rows = [...totals].sort((a, b) => ['day', 'week', 'month'].includes(by) ?
    (a[0] < b[0] ? -1 : 1) : b[1] - a[1]);
  const label = `${tc_date(from)} to ${tc_date(Math.min(to, timestamp() + 1) - 1)}`;
  const lines = [`${label}: ${tc_hours(total)} in ${periods.length} sessions`];
  for (const [key, ms] of rows.slice(0, 40))
    lines.push(`${tc_hours(ms).padStart(7)}  ${key}`);
  if (rows.length > 40) lines.push(`and ${rows.length - 40} more`);
  return lines.join('\n');
}

function tc_projects(args) {
  const pattern = args[0];
  const test = pattern ? tc_project_matcher(pattern) : () => true;
  const counts = new Map();
  for (const t of Object.values(back.data.tasks)) {
    const c = counts.get(t.project || 'default') || { open: 0, all: 0 };
    c.all++;
    if (plan_is_open(t)) c.open++;
    counts.set(t.project || 'default', c);
  }
  const names = Object.keys(back.data.projects).filter(name => test({ project: name }))
    .sort((a, b) => (back.data.projects[b].lastUsed || 0) - (back.data.projects[a].lastUsed || 0));
  const lines = names.slice(0, 60).map(name => {
    const c = counts.get(name) || { open: 0, all: 0 };
    const used = back.data.projects[name].lastUsed;
    return `${name}  ${c.open} open of ${c.all}${used ? ', used ' + tc_date(used) : ''}`;
  });
  if (names.length > 60) lines.push(`Showing 60 of ${names.length}, most recently used first. Add a pattern such as gs or gs.*.`);
  if (!names.length) lines.push('No projects match.');
  return lines.join('\n');
}

// =========================================
//                 Write
// =========================================

const TC_WRITE = {
  add: line => {
    const text = tc_rest(line, 1);
    const q = quickadd_parse(text);
    if (!q.name) tc_fail('Give the task a name.');
    if (q.project && !back.data.projects[q.project])
      back.data.projects[q.project] = project_new_at(q.project);
    const task = task_new({ name: q.name, project: q.project || null, due: q.due || null, earliest: q.earliest || null });
    if (q.stream) task.stream = true;
    task_set(task);
    _tc.added.push(task);
    if (q.start) tc_start(task);
    return 'Added ' + tc_line(task);
  },
  start: (line, args) => tc_start(tc_task(args[0])),
  stop: () => {
    const task = back.data.tasks[back.data.started];
    if (!task) return 'No timer was running.';
    const since = task_get_latest_start_stamp(task);
    task_pause(task);
    return `Stopped ${task.name} after ${tc_dur(timestamp() - since)}`;
  },
  done: (line, args) => tc_each(args, task => {
    if (task.status == 'completed') return 'Already done: ' + tc_line(task);
    if (tc_is_running(task)) task_pause(task);
    task_complete(task);
    return 'Done: ' + tc_line(task);
  }),
  reopen: (line, args) => tc_each(args, task => {
    task_reopen(task);
    return 'Reopened ' + tc_line(task);
  }),
  delete: (line, args) => tc_each(args, task => {
    if (tc_is_running(task)) task_pause(task);
    const text = tc_line(task);
    task_delete(task);
    return 'Deleted ' + text;
  }),
  hide: (line, args) => tc_flag(args, 'hidden', true),
  unhide: (line, args) => tc_flag(args, 'hidden', false),
  pin: (line, args) => tc_flag(args, 'pinned', true),
  unpin: (line, args) => tc_flag(args, 'pinned', false),
  set: (line, args) => {
    const task = tc_task(args[0]);
    if (args.length < 2) tc_fail('Give fields as key=value, such as set abc123 due=fri priority=7.');
    for (const pair of args.slice(1)) {
      const i = pair.indexOf('=');
      if (i < 1) tc_fail(`Write ${pair} as key=value.`);
      tc_set_field(task, pair.slice(0, i), pair.slice(i + 1));
    }
    task_run_ontouch_hook(task);
    back.set_dirty();
    return 'Updated ' + tc_line(task);
  },
  log: (line, args) => {
    const task = tc_task(args[0]);
    const [from, to] = tc_session_range(tc_rest(line, 2));
    tc_add_session(task, from, to);
    return `Recorded ${tc_dur(to - from)} on ${tc_date(from)} ${tc_clock(from)} to ${tc_clock(to)} for ${task.name}`;
  },
  unlog: (line, args) => {
    const task = tc_task(args[0]);
    const sessions = tc_sessions(task);
    const n = args[1] == 'last' ? sessions.length : +args[1];
    const s = sessions[n - 1];
    if (!s) tc_fail(`${task.name} has ${sessions.length} sessions. Number them with get ${tc_sid(task)} sessions.`);
    if (s.ei < 0) tc_fail('Stop the running session rather than deleting it.');
    task.log.splice(s.ei, 1);
    task.log.splice(s.si, 1);
    return `Deleted the ${tc_dur(s.to - s.from)} session on ${tc_date(s.from)} ${tc_clock(s.from)} from ${task.name}`;
  },
  plan: (line, args) => {
    const period = args.length > 1 && tc_is_period(args[args.length - 1]) ? tc_period(args.pop()) : tc_period('week');
    return tc_each(args, task => {
      if (plan_tasks(plan_get(period.key)).includes(task.id)) return 'Already planned: ' + task.name;
      plan_move_task(task.id, null, period);
      return `Planned ${task.name} for ${plan_period_label(period)}`;
    });
  },
  unplan: (line, args) => {
    const period = args.length > 1 && tc_is_period(args[args.length - 1]) ? tc_period(args.pop()) : tc_period('week');
    return tc_each(args, task => {
      if (!plan_tasks(plan_get(period.key)).includes(task.id)) return `${task.name} was not planned for ${plan_period_label(period)}`;
      plan_move_task(task.id, period, null);
      return `Removed ${task.name} from ${plan_period_label(period)}`;
    });
  },
  depend: (line, args) => tc_depend(args, true),
  undepend: (line, args) => tc_depend(args, false),
  project: (line, args) => tc_project(args),
  area: (line, args) => tc_area_edit(args),
  kind: (line, args) => tc_kind_edit(args),
  patch: line => {
    const path = tc_tokens(line)[1];
    const value = tc_value(tc_rest(line, 2));
    const target = tc_path(path, true);
    if (Array.isArray(target.parent) && tc_rest(line, 1).split(/\s/)[0].endsWith('/-'))
      target.parent.push(value);
    else
      target.parent[target.key] = value;
    back.set_dirty();
    return 'Set ' + path;
  },
  merge: line => {
    const path = tc_tokens(line)[1];
    const value = tc_value(tc_rest(line, 2));
    const target = tc_path(path, true);
    if (!value || typeof value != 'object' || Array.isArray(value)) tc_fail('merge takes a JSON object.');
    if (target.value == null) target.parent[target.key] = {};
    else if (typeof target.value != 'object') tc_fail(`${path} is not an object.`);
    Object.assign(target.parent[target.key], value);
    back.set_dirty();
    return 'Merged into ' + path;
  },
  unset: (line, args) => {
    const target = tc_path(args[0]);
    if (target.parent == null) tc_fail('The whole document cannot be removed.');
    if (target.value === undefined) return args[0] + ' was already unset';
    if (Array.isArray(target.parent)) target.parent.splice(target.key, 1);
    else delete target.parent[target.key];
    back.set_dirty();
    return 'Removed ' + args[0];
  },
  undo: (line, args) => tc_undo(_tc.undo, args[0] == 'force'),
};

function tc_write(input) {
  const out = [];
  const lines = String(input || '').split('\n');
  if (!lines.some(x => x.trim())) tc_fail('Give one or more commands, one per line. Run help write for the list.');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const verb = line.split(/\s/)[0].toLowerCase();
    try {
      if (verb == 'js') {
        out.push(tc_js([line.slice(2), ...lines.slice(i + 1)].join('\n'), 'write'));
        break;
      }
      const fn = TC_WRITE[verb];
      if (!fn) tc_fail(`${verb} is not a write command. Run help write for the list${TC_READ[verb] ? ', and use read for ' + verb : ''}.`);
      out.push(fn(line, verb == 'add' || verb == 'patch' || verb == 'merge' ? [] : tc_tokens(line).slice(1)));
    } catch (e) {
      const message = e instanceof TcError ? e.message : String(e && e.stack || e);
      throw new TcError(`Line ${i + 1} (${line.length > 80 ? line.slice(0, 80) + '…' : line}): ${message}\nNothing was saved.`);
    }
  }
  return out.join('\n');
}

function tc_each(refs, fn) {
  if (!refs.length) tc_fail('Name a task by its id.');
  return refs.map(ref => fn(tc_task(ref))).join('\n');
}

function tc_flag(refs, field, value) {
  return tc_each(refs, task => {
    task[field] = value;
    back.set_dirty();
    return (value ? '' : 'Un') + (field == 'hidden' ? (value ? 'Hid ' : 'hid ') : (value ? 'Pinned ' : 'pinned ')) + task.name;
  });
}

function tc_start(task) {
  if (tc_is_running(task)) return 'Already running: ' + tc_line(task);
  if (task.status == 'recur') tc_fail('A recurring template cannot be started. Start one of its tasks instead.');
  const out = [];
  const running = back.data.tasks[back.data.started];
  if (running) {
    task_pause(running);
    out.push('Stopped ' + running.name);
  }
  if (task.status == 'completed') task_reopen(task);
  task_start(task);
  out.push('Started ' + tc_line(task));
  return out.join('\n');
}

function tc_set_field(task, key, value) {
  switch (key) {
    case 'name':
      if (!value.trim()) tc_fail('A name cannot be empty.');
      task.name = value;
      break;
    case 'project':
      if (!value || value == 'none') {
        task.project = null;
        break;
      }
      if (!back.data.projects[value]) back.data.projects[value] = project_new_at(value);
      task.project = value;
      break;
    case 'due':
    case 'earliest':
    case 'until':
    case 'snoozed':
      task[key] = tc_when(value);
      if (task[key] == null && key == 'snoozed') delete task.snoozed;
      break;
    case 'priority':
    case 'weight':
      if (!(+value >= 0 && +value <= 10)) tc_fail(`${key} is a number from 0 to 10.`);
      task[key] = +value;
      break;
    case 'progress':
      if (!(+value >= 0 && +value <= 100)) tc_fail('progress is a number from 0 to 100.');
      task_update_progress(task, +value);
      break;
    case 'area':
      if (/^(none|auto|)$/.test(value)) delete task.area;
      else task.area = tc_area(value).id;
      break;
    case 'kind':
      if (/^(none|auto|)$/.test(value)) delete task.kind;
      else task.kind = tc_kind(value).id;
      break;
    case 'stream':
      plan_set_stream(task, tc_bool(value));
      break;
    case 'hidden':
    case 'pinned':
    case 'noPomoBreak':
      task[key] = tc_bool(value);
      break;
    case 'notes':
      task.notes = value;
      break;
    case 'id':
    case 'log':
    case 'status':
      tc_fail(`Change ${key} with the matching command, or with patch tasks/<id>/${key} when needed.`);
    default:
      task[key] = tc_value(value);
  }
}

function tc_add_session(task, from, to) {
  const now = timestamp();
  if (!(from < to)) tc_fail('The start must be before the end.');
  if (to > now + 60000) tc_fail('Sessions cannot end in the future.');
  for (const s of tc_sessions(task))
    if (from < s.to && s.from < to)
      tc_fail(`This overlaps the session on ${tc_date(s.from)} ${tc_clock(s.from)} to ${tc_clock(s.to)}.`);

  // the first entry marks the creation, and so it moves back with an earlier session
  if (from <= task.log[0].time) {
    task.log[0].time = from - 1000;
    task.created = Math.min(task.created, from - 1000);
  }
  task.log.push({ type: 'start', time: from }, { type: 'default', time: to });
  task.log.sort((a, b) => a.time - b.time);
  back.set_dirty();
}

function tc_depend(args, toggle) {
  const on = args.indexOf('on');
  if (on < 1 || on == args.length - 1) tc_fail(`Write ${toggle ? 'depend' : 'undepend'} <id> on <id>.`);
  const parents = args.slice(on + 1).map(tc_task);
  return args.slice(0, on).map(tc_task).map(child => parents.map(parent => {
    if (child == parent) tc_fail('A task cannot depend on itself.');
    task_set_dependency(child, parent, toggle);
    task_dependency_recalc_earliest(child);
    return `${child.name} ${toggle ? 'now depends on' : 'no longer depends on'} ${parent.name}`;
  }).join('\n')).join('\n');
}

function tc_pairs(args) {
  const pairs = {};
  for (const pair of args) {
    const i = pair.indexOf('=');
    if (i < 1) tc_fail(`Write ${pair} as key=value.`);
    pairs[pair.slice(0, i)] = pair.slice(i + 1);
  }
  return pairs;
}

function tc_project(args) {
  const name = args[0];
  if (!name) tc_fail('Name the project.');
  const pairs = tc_pairs(args.slice(1));
  const out = [];
  if (!back.data.projects[name]) {
    back.data.projects[name] = project_new_at(name);
    out.push('Created project ' + name);
  }
  const project = back.data.projects[name];
  if (pairs.color) {
    if (!/^#[0-9a-f]{6}$/i.test(pairs.color)) tc_fail('Give the color as #rrggbb.');
    project.color = pairs.color;
    project.fontColor = fontColorFromHex(pairs.color);
    out.push(`Set ${name} to ${pairs.color}`);
  }
  if (pairs.rename) {
    const to = pairs.rename;
    let moved = 0;
    for (const key of Object.keys(back.data.projects)) {
      if (key != name && !key.startsWith(name + '.')) continue;
      const renamed = to + key.slice(name.length);
      if (back.data.projects[renamed] && renamed != key) tc_fail(`A project named ${renamed} already exists.`);
      back.data.projects[renamed] = back.data.projects[key];
      delete back.data.projects[key];
    }
    for (const task of Object.values(back.data.tasks)) {
      if (task.project != name && !task.project?.startsWith(name + '.')) continue;
      task.project = to + task.project.slice(name.length);
      moved++;
    }
    out.push(`Renamed ${name} to ${to}, and moved ${moved} tasks. Area patterns are unchanged.`);
  }
  back.set_dirty();
  return out.join('\n') || 'Project ' + name + ' exists';
}

function tc_area_edit(args) {
  const name = args[0];
  if (!name) tc_fail('Name the area.');
  const pairs = tc_pairs(args.slice(1));
  const lower = name.toLowerCase();
  let area = area_list().find(a => a.id == name || a.name.toLowerCase() == lower);
  const created = !area;
  if (!area) {
    area = area_new({ name });
    back.data.areas = back.data.areas || [];
    back.data.areas.push(area);
  }
  for (const [key, value] of Object.entries(pairs)) {
    if (key == 'kind') area.kind = /^(none|)$/.test(value) ? null : tc_kind(value).id;
    else if (key == 'filter') area.filter = /^(none|)$/.test(value) ? undefined : tc_value(value);
    else if (key == 'name' || key == 'patterns' || key == 'color') area[key] = value;
    else tc_fail(`An area has name, patterns, kind, color and filter, and so ${key} cannot be set.`);
  }
  if (area.filter === undefined) delete area.filter;
  area_touch();
  return `${created ? 'Created' : 'Updated'} area ${area.name}: ${tc_json(area)}`;
}

function tc_kind_edit(args) {
  const name = args[0];
  if (!name) tc_fail('Name the kind.');
  const pairs = tc_pairs(args.slice(1));
  // defaults are only stored once the user edits kinds
  back.data.kinds = back.data.kinds || kind_list().map(k => Object.assign({}, k));
  const lower = name.toLowerCase();
  let kind = back.data.kinds.find(k => k.id == name || k.name.toLowerCase() == lower);
  const created = !kind;
  if (!kind) {
    kind = { id: plan_short_id(), name, color: randomColor({ luminosity: 'dark' }) };
    back.data.kinds.push(kind);
  }
  for (const [key, value] of Object.entries(pairs)) {
    if (key == 'name' || key == 'color') kind[key] = value;
    else tc_fail(`A kind has name and color, and so ${key} cannot be set.`);
  }
  back.set_dirty();
  return `${created ? 'Created' : 'Updated'} kind ${kind.name}: ${tc_json(kind)}`;
}

// =========================================
//            Saving and undoing
// =========================================

function tc_snapshot() {
  if (_tc_snap) return;
  _tc_snap = { tasks: new Map(), keys: new Map() };
  for (const [id, task] of Object.entries(back.data.tasks)) _tc_snap.tasks.set(id, JSON.stringify(task));
  for (const key of Object.keys(back.data))
    if (key != 'tasks') _tc_snap.keys.set(key, JSON.stringify(back.data[key]));
}

function __tc_saved() {
  _tc_snap = null;
}

function tc_diff() {
  const diff = { added: [], changed: [], deleted: [], keys: [] };
  const tasks = back.data.tasks;
  for (const [id, task] of Object.entries(tasks)) {
    const before = _tc_snap.tasks.get(id);
    if (before == null) diff.added.push(id);
    else if (before != JSON.stringify(task)) diff.changed.push(id);
  }
  for (const id of _tc_snap.tasks.keys()) if (!tasks[id]) diff.deleted.push(id);

  const keys = new Set([...Object.keys(back.data), ..._tc_snap.keys.keys()]);
  keys.delete('tasks');
  for (const key of keys) {
    const now = Object.hasOwn(back.data, key) ? JSON.stringify(back.data[key]) : undefined;
    if (_tc_snap.keys.get(key) !== now) diff.keys.push(key);
  }
  return diff;
}

function tc_diff_size(diff) {
  return diff.added.length + diff.changed.length + diff.deleted.length + diff.keys.length;
}

function tc_normalize(diff) {
  const tasks = back.data.tasks;
  if (!tasks || typeof tasks != 'object') tc_fail('tasks must stay an object.');

  for (const id of [...diff.added, ...diff.changed]) {
    const task = tasks[id];
    const label = `Task ${id.slice(0, 8)}`;
    if (!task || typeof task != 'object' || Array.isArray(task)) tc_fail(`${label} must be an object.`);
    if (task.id != id) tc_fail(`${label} needs id ${id}.`);
    if (typeof task.name != 'string' || !task.name.trim()) tc_fail(`${label} needs a name.`);
    if (!['default', 'start', 'completed', 'recur'].includes(task.status))
      tc_fail(`${label} has status ${task.status}, and so it should be default, start, completed or recur.`);
    const message = task_validate_log(task.log);
    if (message) tc_fail(`${label} log: ${message.trim()}`);
    if (task.project && !back.data.projects[task.project])
      back.data.projects[task.project] = project_new_at(task.project);
    task_recalc_total(task);
  }

  const running = Object.values(tasks).filter(tc_is_running);
  if (running.length > 1) tc_fail('Only one task can run at a time: ' + running.map(t => t.name).join(', ') + '.');
  if (running.length) back.data.started = running[0].id;
  else delete back.data.started;
}

function tc_summary(diff) {
  const parts = [];
  const n = (count, word) => count + ' ' + word + (count == 1 ? '' : 's');
  if (diff.added.length) parts.push(n(diff.added.length, 'task') + ' added');
  if (diff.changed.length) parts.push(n(diff.changed.length, 'task') + ' changed');
  if (diff.deleted.length) parts.push(n(diff.deleted.length, 'task') + ' deleted');
  // using a project updates its counters, which is left out
  const before = Object.keys(JSON.parse(_tc_snap.keys.get('projects') || '{}'));
  const added = Object.keys(back.data.projects).filter(p => !before.includes(p));
  if (added.length) parts.push(n(added.length, 'project') + ' added');
  const keys = diff.keys.filter(k => k != 'started' && k != 'projects');
  if (keys.length) parts.push(keys.join(', ') + ' changed');
  return 'Saved: ' + (parts.join(', ') || (diff.keys.includes('started') ? 'timer changed' : 'projects changed')) + '.';
}

function tc_hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16) + ':' + text.length;
}

function tc_undo_record(diff) {
  const tasks = back.data.tasks;
  const record = { before: { tasks: {}, keys: {} }, after: { tasks: {}, keys: {} } };
  for (const id of [...diff.added, ...diff.changed, ...diff.deleted]) {
    record.before.tasks[id] = _tc_snap.tasks.get(id) ?? null;
    record.after.tasks[id] = tasks[id] ? tc_hash(JSON.stringify(tasks[id])) : null;
  }
  for (const key of diff.keys) {
    record.before.keys[key] = _tc_snap.keys.get(key) ?? null;
    record.after.keys[key] = Object.hasOwn(back.data, key) ? tc_hash(JSON.stringify(back.data[key])) : null;
  }
  return record;
}

function tc_undo(record, force) {
  if (!record) tc_fail('There is no change from this integration to undo.');
  const tasks = back.data.tasks;
  const conflicts = [];
  for (const [id, hash] of Object.entries(record.after.tasks)) {
    const now = tasks[id] ? tc_hash(JSON.stringify(tasks[id])) : null;
    if (now != hash) conflicts.push(tasks[id]?.name || JSON.parse(record.before.tasks[id] || '{}').name || id);
  }
  for (const [key, hash] of Object.entries(record.after.keys)) {
    const now = Object.hasOwn(back.data, key) ? tc_hash(JSON.stringify(back.data[key])) : null;
    if (now != hash && key != 'started') conflicts.push(key);
  }
  if (conflicts.length && !force)
    tc_fail(`These changed again after the last change: ${conflicts.slice(0, 8).join(', ')}. Run undo force to restore them anyway.`);

  for (const [id, before] of Object.entries(record.before.tasks)) {
    if (before == null) delete tasks[id];
    else tasks[id] = JSON.parse(before);
  }
  for (const [key, before] of Object.entries(record.before.keys)) {
    if (before == null) delete back.data[key];
    else back.data[key] = JSON.parse(before);
  }
  back.set_dirty();
  _tc.undone = true;
  const n = Object.keys(record.before.tasks).length;
  return `Restored ${n} task${n == 1 ? '' : 's'}` +
    (Object.keys(record.before.keys).length ? ' and ' + Object.keys(record.before.keys).join(', ') : '');
}

// =========================================
//                 Scripts
// =========================================

function tc_js(code, mode) {
  if (!_tc.root) tc_fail('Scripts are available to administrators. Use find, get, set and patch instead, which cover the same data.');
  const out = [];
  const api = {
    task: tc_task,
    find: query => tc_find(tc_tokens(query + ' limit:all')).tasks,
    line: tc_line,
    sid: tc_sid,
    when: tc_when,
    print: (...args) => out.push(args.map(x => typeof x == 'string' ? x : JSON.stringify(x)).join(' ')),
    run: line => {
      if (mode != 'write') tc_fail('tc.run() changes data, and so it is only available in write.');
      const verb = line.trim().split(/\s/)[0].toLowerCase();
      if (!TC_WRITE[verb] || verb == 'undo') tc_fail(`tc.run() takes a write command rather than ${verb}.`);
      return TC_WRITE[verb](line.trim(), verb == 'add' || verb == 'patch' || verb == 'merge' ? [] : tc_tokens(line).slice(1));
    },
  };
  const result = new Function('tc', 'data', code)(api, back.data);
  if (result !== undefined) out.push(typeof result == 'string' ? result : JSON.stringify(result));
  return out.join('\n') || 'Script finished.';
}

// =========================================
//                  Help
// =========================================

const TC_HELP = {
  '': `TaskCentral commands. Read with the read tool (taskcentral <command> on the command line) and change data with write, one command per line. Every line of a write is saved together, or none is.

Read
  now                          Running timer, time recorded today, plans, due dates and recent tasks
  find <words> [filters]       Tasks, one per line (help find)
  get <id> [log|sessions]      A task as JSON, its raw log, or its numbered sessions
  get <path>                   Any stored value as JSON, such as projects/gs, areas or settings (help data)
  report [range] [by:<group>]  Recorded time (help report)
  projects [pattern]           Projects, most recently used first
  help [find|write|report|data|js]

Write
  add <text>                   Quick-add text: #project !due ^start, ~ for a stream, a leading > to start
  start <id>, stop             Start a timer (stopping the running one), or stop it
  done, reopen, delete, hide, unhide, pin, unpin <id>...
  set <id> key=value...        name, project, due, earliest, until, priority, weight, progress, notes, area, kind, stream
  log <id> <time>              Record a session, as in 1h30m ending now, or "yesterday 9:00 to 10:30"
  unlog <id> <n|last>          Delete session n, numbered by get <id> sessions
  plan, unplan <id>... [when]  today, tomorrow, week (the default), next-week, month, a date, or a custom plan's name
  depend, undepend <id> on <id>
  project <name> [color=#rrggbb] [rename=<name>]
  area <name> [patterns=<globs>] [kind=<kind>] [color=#rrggbb]   kind <name> [color=#rrggbb]
  patch <path> <json>, merge <path> <json>, unset <path>   Edit any stored value
  undo [force]                 Revert the last change made through this integration

A task line reads: id, status (- open, > running, x done, @ recurring template), name, #project, !due, ^start, recorded time and flags.
A task is named by the id shown, a full id, its name in quotes, $ for the task added on the line before ($1 for the first), or running.`,

  find: `find <words> [filters]

Words match the name and project. Filters:
  #gs                Project gs and its subprojects; * is a wildcard, as in #gs.*.read*
  is:open            The default; also done, all, recur, running, hidden, stream, pinned, blocked, snoozed, quiet (untouched for weeks), planned
  due:fri            Due by a date; also due:any, due:none, due:overdue
  area:<name>        kind:<name>        Use none for tasks without one
  plan:week          Tasks in a plan: today, tomorrow, week, next-week, month, a date, or a custom plan's name
  active:7d          Worked on in a range (help report lists ranges)
  created:<range>    completed:<range>
  sort:recent        The default; also due, created, done, name, time, priority
  limit:25           The default; limit:all shows every match`,

  write: `Write commands, one per line. Every line of a request is saved together, or none is when a line fails.

  add Read draft #atlas !fri          Quick-add syntax. Later lines refer to the new task as $
  set $ priority=7 notes="Line one\\nLine two"
  set abc123 due=none area=Research kind=deep stream=true
  log abc123 45m                      A session ending now
  log abc123 yesterday 9:00 to 10:30
  log abc123 Dec 7 14:00..15:15
  unlog abc123 last
  plan abc123 def456 today
  depend abc123 on def456
  project gs.reading color=#3366cc
  project gs rename=school            Renames subprojects and moves their tasks
  area Research patterns=gs*,thesis kind=deep
  patch settings/pomodoro 25
  patch tasks/abc123/log/3/time 1765200000000
  merge projects/gs {"color":"#3366cc","fontColor":"white"}
  unset filters/Old
  undo

Values in quotes use JSON escapes. Dates take today, tmr, fri, 12/24, dec-24, +3d, eow, eom, or a phrase such as "next tuesday". Changes are validated before saving, and task totals are recalculated from the log.`,

  report: `report [range] [by:<group>] [depth:<n>] [filters]

Ranges: today, yesterday, week (the default), last-week, month, last-month, year, all, 7d, 4w, 3m, a date, or <date>..<date>
Groups: project (the default), area, kind, task, day, week, month. depth:1 rolls subprojects up to their top level.
Filters are those of find, such as #gs or area:Research.`,

  data: `Paths name stored values, as in get projects/gs.reading or patch areas/0/kind "deep". Segments are separated by /, a task is named by any id form, and - appends to a list.

  tasks/<id>          name, project, status (default, start, completed, recur), created, due, earliest, until (ms timestamps or null), priority and weight (0-10), progress (0-100), notes, hidden, pinned, stream, area, kind, snoozed, dependsOn and dependedBy ({id: true}), log, total (derived), recurInts/recurIndex/recurLim
  tasks/<id>/log      Entries {type, time}, oldest first. The first is a default entry at creation. A start entry opens a session and the next default entry closes it. Also progress {progress}, +requires/-requires/+blocks/-blocks {uuid}, and an optional note.
  projects/<name>     {color, fontColor, lastUsed, number}. Subprojects use dots, as in gs.reading.
  areas               [{id, name, patterns, kind, color, filter?}], where the first match wins and patterns are comma-separated project globs
  kinds               [{id, name, color}], with Deep, Overhead and Life until edited
  plans/<key>         {tasks: [id], carried?}. Keys are day:YYYY-MM-DD, week:<Monday>, month:YYYY-MM-01, or custom:<id> with name, from and to.
  filters/<name>      Saved Home filters
  settings            Preferences, such as pomodoro, primaryColor and projectSort
  trackers            Budget trackers
  started             The id of the running task

get with no path lists the top-level keys.`,

  js: `js <code> runs JavaScript with the app's own functions, for administrators. The rest of the request after js is the script, and its return value is printed.

  tc.find(query) returns tasks, tc.task(id) returns one, tc.line(task) formats it, tc.when(text) parses a date, and tc.print(...) adds output. In write, tc.run(line) runs a write command, and changes are validated and saved as for other writes. data is the whole document.

  js return tc.find('#gs is:done completed:month').length
  js for (const t of tc.find('#old is:open')) tc.run('hide ' + t.id)`,
};

function tc_help(topic) {
  const text = TC_HELP[topic.toLowerCase()];
  if (text == null) tc_fail(`Help covers ${Object.keys(TC_HELP).filter(x => x).join(', ')}.`);
  return text;
}
