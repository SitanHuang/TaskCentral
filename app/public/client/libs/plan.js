/*
 * Plans, areas & kinds.
 *
 * Everything here is optional and lives in its own top-level keys, so older
 * clients load, edit and save the data without noticing it:
 *
 * back.data.kinds = [{ id, name, color }]  // user-defined, e.g. deep/overhead/life
 * back.data.areas = [{ id, name, patterns, filter?, kind, color }]  // first match wins
 * back.data.plans = {
 *   'week:2026-11-30': { tasks: [taskId], carried?: [taskId], seen? },
 *   'custom:<id>': { name, from, to, tasks },
 * }
 *
 * A plan lists the tasks meant for its period, in board order. Optional per
 * task: task.area / task.kind (overrides), task.stream (an ongoing task used
 * for tracking time, such as lectures or chores).
 */

const PLAN_SCOPES = ['day', 'week', 'month'];

const KIND_DEFAULTS = [
  { id: 'deep', name: 'Deep', color: '#7F77DD' },
  { id: 'overhead', name: 'Overhead', color: '#B4B2A9' },
  { id: 'life', name: 'Life', color: '#5DCAA5' },
];

// days without activity before an undated task counts as gone quiet
const PLAN_QUIET_DAYS = 28;

// =========================================
//                 Kinds
// =========================================

/** defaults are only written once the user edits kinds */
function kind_list() {
  return back.data.kinds || KIND_DEFAULTS;
}

function kind_get(id) {
  return kind_list().find(x => x.id == id) || null;
}

/** task override first, then the task's area */
function kind_of(task) {
  return kind_get(task.kind) || kind_get(area_of(task)?.kind);
}

// =========================================
//                 Areas
// =========================================

/** short ids keep the synced JSON small */
function plan_short_id() {
  return Math.random().toString(36).slice(2, 10);
}

function area_new(obj) {
  return Object.assign({
    id: plan_short_id(),
    name: '',
    patterns: '', // comma separated project globs, or one \v regex
    // filter: a query (as in back.data.filters, without dates) used instead
    // of patterns when set
    kind: null,
    color: randomColor({ luminosity: 'dark' }),
  }, obj);
}

function area_list() {
  return back.data.areas || [];
}

function area_get(id) {
  return area_list().find(x => x.id == id) || null;
}

const _area_regex_cache = new Map();
// prepared queries by filter object; filters are replaced, never edited in place
const _area_filter_cache = new WeakMap();

/** call after areas change */
function area_touch() {
  back.set_dirty();
}

function area_compile_patterns(patterns) {
  patterns = (patterns || '').trim();

  if (!_area_regex_cache.has(patterns)) {
    // a \v regex may contain commas, so it is never split
    const globs = patterns.startsWith('\\v') ?
      [patterns] :
      patterns.split(',').map(x => x.trim()).filter(x => x);

    const regexes = [];
    for (const glob of globs) {
      try {
        regexes.push(fzy_compile(glob));
      } catch (e) {
        // invalid patterns match nothing; the areas editor flags them
      }
    }

    _area_regex_cache.set(patterns, regexes);
  }

  return _area_regex_cache.get(patterns);
}

/** the query fields worth storing on an area: no dates, no defaults */
function area_filter_clean(q) {
  const f = {};

  if (q.projectRegex) f.projectRegex = q.projectRegex;
  if (q.projects?.length) f.projects = q.projects;
  if (q.name) f.name = q.name;
  if (q.status?.length) f.status = q.status;
  if (typeof q.hidden == 'boolean') f.hidden = q.hidden;
  if (typeof q.due == 'boolean') f.due = q.due;
  if (typeof q.stream == 'boolean') f.stream = q.stream;

  return f;
}

function area_filter_summary(f) {
  return [
    f.projectRegex && `project ${f.projectRegex}`,
    f.projects?.length && f.projects.join(', '),
    f.name && `name ${f.name}`,
    f.status?.length && f.status.join(', '),
    f.hidden === true && 'hidden',
    f.hidden === false && 'visible',
    f.due === true && 'with a due date',
    f.due === false && 'without a due date',
    f.stream === true && 'streams',
    f.stream === false && 'not streams',
  ].filter(x => x).join('; ') || 'all tasks';
}

/** a filter area applies its filter without dates; others match projects */
function area_matches(area, task) {
  if (area.filter) {
    if (!_area_filter_cache.has(area.filter))
      _area_filter_cache.set(area.filter, query_prepare(JSON.parse(JSON.stringify(area.filter))));

    return query_match_task(_area_filter_cache.get(area.filter), task, timestamp());
  }

  return !!task.project &&
    area_compile_patterns(area.patterns).some(r => r.test(task.project));
}

/** the area a task gets without an override */
function area_of_auto(task, areas = area_list()) {
  return areas.find(a => area_matches(a, task)) || null;
}

/** task override first, then the first matching area */
function area_of(task) {
  return area_get(task.area) || area_of_auto(task);
}

/**
 * Proposes one area per second-level project prefix that got a meaningful
 * share of the tracked time in the last 26 weeks.
 */
function area_suggest() {
  const to = timestamp();
  const from = to - 26 * 6.048e+8;

  const hours = new Map();
  let total = 0;

  for (const p of plan_working_periods(from, to)) {
    const prefix = (p.task.project || '').split('.').slice(0, 2).join('.');
    if (!prefix) continue;

    hours.set(prefix, (hours.get(prefix) || 0) + p.to - p.from);
    total += p.to - p.from;
  }

  return [...hours.entries()]
    .filter(([_, ms]) => ms >= total * 0.02)
    .sort((a, b) => b[1] - a[1])
    .map(([prefix]) => {
      const area = area_new({ name: prefix, patterns: prefix + '*' });
      if (back.data.projects[prefix])
        area.color = back.data.projects[prefix].color;
      return area;
    });
}

// =========================================
//                Periods
// =========================================

function plan_date_key(stamp) {
  const d = new Date(stamp);
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

function plan_period(scope, stamp) {
  const from = new Date(midnight(stamp));

  if (scope == 'week')
    from.setTime(closestPreviousMonday(from));
  else if (scope == 'month')
    from.setDate(1);

  const to = new Date(from);

  if (scope == 'day')
    to.setDate(to.getDate() + 1);
  else if (scope == 'week')
    to.setDate(to.getDate() + 7);
  else
    to.setMonth(to.getMonth() + 1);

  return {
    scope,
    from: from.getTime(),
    to: to.getTime(),
    key: scope + ':' + plan_date_key(from),
  };
}

function plan_custom_period(key) {
  const plan = plan_get(key);
  if (!plan) return null;

  return { scope: 'custom', from: plan.from, to: plan.to, key };
}

/** the neighbouring period; custom periods don't have neighbours */
function plan_shift(period, n) {
  if (period.scope == 'custom') return period;

  let p = period;
  for (let i = 0; i < Math.abs(n); i++)
    p = plan_period(p.scope, n > 0 ? p.to : p.from - 1);

  return p;
}

function plan_period_label(period) {
  const from = new Date(period.from);
  const last = new Date(period.to - 1);
  const short = { month: 'short', day: 'numeric' };

  switch (period.scope) {
    case 'day':
      return from.toLocaleDateString(navigator.language,
        { weekday: 'short', month: 'short', day: 'numeric' });
    case 'month':
      return from.toLocaleDateString(navigator.language,
        { month: 'long', year: 'numeric' });
    case 'custom':
      return plan_get(period.key)?.name || 'Untitled';
    default:
      return from.toLocaleDateString(navigator.language, short) + ' – ' +
        last.toLocaleDateString(navigator.language, short);
  }
}

// =========================================
//                 Plans
// =========================================

function plan_get(key) {
  return back.data.plans?.[key] || null;
}

/** creates the plan on first edit; reading never writes */
function plan_ensure(period) {
  back.data.plans = back.data.plans || {};

  if (!back.data.plans[period.key]) {
    back.data.plans[period.key] = { tasks: [] };
    back.set_dirty();
  }

  return back.data.plans[period.key];
}

/** plans written before the board have no task list */
function plan_tasks(plan) {
  return plan?.tasks || [];
}

function plan_is_empty(plan) {
  return !plan_tasks(plan).length;
}

/** ids carried over from the period before (older plans stored a flag) */
function plan_carried(plan) {
  return Array.isArray(plan?.carried) ? plan.carried : [];
}

function plan_custom_new(name, from, to) {
  const key = 'custom:' + plan_short_id();

  back.data.plans = back.data.plans || {};
  back.data.plans[key] = { name, from, to, tasks: [] };
  back.set_dirty();

  return key;
}

function plan_custom_list() {
  return Object.entries(back.data.plans || {})
    .filter(([key]) => key.startsWith('custom:'))
    .map(([key, plan]) => Object.assign({ key }, plan))
    .sort((a, b) => b.from - a.from);
}

function plan_delete(key) {
  if (!back.data.plans?.[key]) return;

  delete back.data.plans[key];
  back.set_dirty();
}

/**
 * Moves a task between plans, placing it before `beforeId` when given.
 * Either period can be null, which stands for the backlog.
 */
function plan_move_task(taskId, fromPeriod, toPeriod, beforeId) {
  const from = fromPeriod && plan_get(fromPeriod.key);
  if (from) {
    from.tasks = plan_tasks(from).filter(x => x != taskId);
    _plan_drop_carried(from, taskId);
  }

  if (toPeriod) {
    const to = plan_ensure(toPeriod);
    // fields left over from plans made before the board
    delete to.areas;
    delete to.starred;
    if (!Array.isArray(to.carried)) delete to.carried;

    to.tasks = plan_tasks(to).filter(x => x != taskId);
    const i = beforeId ? to.tasks.indexOf(beforeId) : -1;
    to.tasks.splice(i < 0 ? to.tasks.length : i, 0, taskId);
  }

  back.set_dirty();
}

function _plan_drop_carried(plan, taskId) {
  plan.carried = plan_carried(plan).filter(x => x != taskId);
  if (!plan.carried.length)
    delete plan.carried;
}

/**
 * When a day, week or month begins, the open tasks of the latest earlier
 * plan of that length move into a plan for the new period, marked as carried.
 */
function plan_carry_forward(now = timestamp()) {
  for (const scope of PLAN_SCOPES) {
    const current = plan_period(scope, now);
    if (plan_get(current.key)) continue;

    let prev = current;
    for (let i = 0; i < 8; i++) {
      prev = plan_shift(prev, -1);
      const plan = plan_get(prev.key);
      if (plan_is_empty(plan)) continue;

      const open = plan.tasks.filter(id => plan_is_open(back.data.tasks[id]));
      if (open.length)
        Object.assign(plan_ensure(current), { tasks: open, carried: open.slice() });
      break;
    }
  }
}

// =========================================
//                Queries
// =========================================

function plan_is_open(task) {
  return !!task && (task.status == 'default' || task.status == 'start');
}

function plan_last_activity(task) {
  let last = task.created;
  for (const log of task.log)
    if (log.time > last) last = log.time;
  return last;
}

function plan_working_periods(from, to) {
  const tasks = query_exec({
    queries: [{ from, to, status: [], collect: ['tasks'] }]
  })[0].tasks;

  return query_generate_log_periods(tasks, from, Math.min(to, timestamp()));
}

/**
 * Time in a period by task, by area and by kind, and how much of it went to
 * the tasks planned for the period.
 */
function plan_review(period) {
  const planned = new Set(plan_tasks(plan_get(period.key)));

  const byTask = new Map();
  const byArea = new Map();
  const byKind = new Map();
  let total = 0;
  let plannedMs = 0;

  for (const p of plan_working_periods(period.from, period.to)) {
    byTask.set(p.task, (byTask.get(p.task) || 0) + p.to - p.from);
    total += p.to - p.from;
  }

  for (const [task, ms] of byTask) {
    const area = area_of(task)?.id || null;
    const kind = kind_of(task)?.id || null;

    byArea.set(area, (byArea.get(area) || 0) + ms);
    byKind.set(kind, (byKind.get(kind) || 0) + ms);

    if (planned.has(task.id))
      plannedMs += ms;
  }

  const kinds = kind_list()
    .map(kind => ({ kind, ms: byKind.get(kind.id) || 0 }))
    .concat([{ kind: null, ms: byKind.get(null) || 0 }])
    .filter(x => x.ms > 0);

  return { total, planned: plannedMs, kinds, byTask, byArea };
}

/** `count` periods of a scope, the last one being `last` */
function plan_period_list(last, count) {
  const periods = [last];
  while (periods.length < count)
    periods.unshift(plan_shift(periods[0], -1));
  return periods;
}

/** the days of a period, for charting custom plans */
function plan_period_days(period) {
  const days = [];
  for (let d = plan_period('day', period.from); d.from < period.to; d = plan_shift(d, 1))
    days.push(d);
  return days;
}

/**
 * Time per kind in each of the given periods, as
 * [{ kind (null for unlabeled), values: [ms per period] }] in kind order.
 */
function plan_kind_series(periods) {
  const byKind = new Map();
  const kindOfTask = new Map();

  for (const p of plan_working_periods(periods[0].from, periods[periods.length - 1].to)) {
    if (!kindOfTask.has(p.task))
      kindOfTask.set(p.task, kind_of(p.task)?.id || null);

    const kind = kindOfTask.get(p.task);
    if (!byKind.has(kind))
      byKind.set(kind, periods.map(() => 0));

    // a session crossing a period boundary is split between the two
    periods.forEach((period, i) => {
      const ms = Math.min(p.to, period.to) - Math.max(p.from, period.from);
      if (ms > 0)
        byKind.get(kind)[i] += ms;
    });
  }

  return kind_list().map(k => k.id).concat([null])
    .filter(id => byKind.has(id))
    .map(id => ({ kind: kind_get(id), values: byKind.get(id) }));
}

/**
 * Undated open tasks nobody touched for PLAN_QUIET_DAYS, except streams, pins
 * and snoozed tasks, which come back here once their snooze ends.
 */
function plan_quiet_tasks(now = timestamp()) {
  const cutoff = now - PLAN_QUIET_DAYS * 8.64e+7;

  return Object.values(back.data.tasks)
    .filter(t => t.status == 'default' && !t.hidden && !t.stream && !t.pinned &&
      !t.due && !t.until && !(t.snoozed > now))
    .map(t => ({ task: t, last: plan_last_activity(t) }))
    .filter(x => x.last < cutoff)
    .sort((a, b) => a.last - b.last);
}

function plan_set_stream(task, stream) {
  if (stream)
    task.stream = true;
  else
    delete task.stream;

  back.set_dirty();
}

function plan_quiet_snooze(task, until) {
  task_snooze(task, until);
}

function plan_quiet_drop(task) {
  task_complete(task);
  // keep "completed" in the note so completion stamps still work
  task.log[task.log.length - 1].note = 'Completed (dropped).';
  back.set_dirty();
}

/** project for tasks added to an area: its most recently used one */
function plan_area_default_project(areaId) {
  return Object.keys(back.data.projects)
    .sort(_project_user_sort_func())
    .find(project => area_of_auto({ project })?.id == areaId) || null;
}
