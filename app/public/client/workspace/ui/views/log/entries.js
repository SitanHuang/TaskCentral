/*
 * Mapping between blocks on the Log calendar and the task log entries behind
 * them, and the edits made to those entries. Only plain { type, time } start
 * and default entries are written, since older clients read the same data.
 */

function _ui_log_gen_daily_periods(tasks, date) {
  if (LOG_QUERY.__project)
    tasks = tasks.filter(task => task.project == LOG_QUERY.__project ||
      (LOG_QUERY.__projectChildren && task.project?.startsWith(LOG_QUERY.__project + '.')));
  const from = new Date(date).getTime();
  return _ui_log_gen_periods(tasks, from, _ui_log_next_day(from));
}

// Same periods as task_gen_working_periods, but each one remembers the
// indices of the start (si) and default (ei) entries that bound it, with
// ei = -1 for a running period.
function _ui_log_gen_periods(tasks, from, to) {
  const now = timestamp();
  const periods = [];

  for (const task of tasks) {
    const log = task.log;
    let si = -1;

    const push = (ei) => {
      const start = log[si].time;
      const end = ei < 0 ? now : log[ei].time;
      const f = Math.max(from, start);
      const t = Math.min(to, end);
      if (t <= f)
        return;

      // an edge cut off at midnight belongs to another day and stays fixed
      const p = { task, si, ei, start, end, from: f, to: t };
      p.canS = start >= from;
      p.canE = end <= to && ei >= 0;
      p.canMove = p.canS && p.canE;
      p.canDel = ei >= 0;
      periods.push(p);
    };

    for (let i = 0; i < log.length; i++) {
      if (log[i].type == 'start') {
        si = i;
      } else if (log[i].type == 'default' && si >= 0) {
        push(i);
        si = -1;
      }
    }
    if (si >= 0)
      push(-1);
  }

  return periods;
}

// A task's log opens with an entry for its creation. Time logged before it
// moves that entry (and the creation date) back rather than being blocked.
function _ui_log_is_creation(log, i) {
  return i == 0 && log[0]?.type == 'default' && !log[0].note;
}

// Entries next to and inside a period limit how far its edges can go, since
// the log has to stay in chronological order.
function _ui_log_bounds(info) {
  if (!info?.task)
    return { prev: -Infinity, next: Infinity, first: Infinity, last: -Infinity };

  const log = info.task.log;
  const si = info.si;
  const ei = info.ei < 0 ? log.length : info.ei;
  return {
    prev: si > 0 && !_ui_log_is_creation(log, si - 1) ? log[si - 1].time : -Infinity,
    next: ei + 1 < log.length ? log[ei + 1].time : Infinity,
    first: si + 1 < ei ? log[si + 1].time : Infinity,
    last: ei - 1 > si ? log[ei - 1].time : -Infinity,
  };
}

// mode is 's' (start edge), 'e' (end edge) or 'move', and f/t are the new
// start and end of the period
function _ui_log_entries_apply(info, mode, f, t) {
  const { task, si, ei } = info;
  const log = task.log;

  if (mode == 'move') {
    // entries inside the period, such as progress notes, move along with it
    const delta = f - log[si].time;
    for (let i = si; i <= ei; i++)
      log[i].time += delta;
  } else if (mode == 's') {
    log[si].time = f;
  } else {
    log[ei].time = t;
  }

  _ui_log_entries_created(task, log[si].time);
}

function _ui_log_entries_remove(info) {
  const { task, si, ei } = info;

  // a note such as "Completed." records a status change, and so that entry stays
  if (!task.log[ei].note)
    task.log.splice(ei, 1);
  if (task.log[si].note) task.log[si].type = 'default';
  else task.log.splice(si, 1);
}

// returns an error message, or null once the period is in the log
function _ui_log_entries_insert(task, from, to) {
  if (to > timestamp())
    return LOG_FUTURE_MESSAGE;
  if (from >= to)
    return 'Enter a start before the end.';
  const log = task.log;

  for (const p of _ui_log_gen_periods([task], -Infinity, Infinity)) {
    if (from < p.end && to > p.start)
      return `This period overlaps the time already logged on "${task.name}" from ` +
        `${_ui_log_fmt(p.start)} to ${_ui_log_fmt(p.end)} on ${new Date(p.start).toLocaleDateString()}.`;
  }

  // a lone stop entry, such as "Completed.", would cut the new period short
  const inside = log.find((x, k) => (x.type == 'start' || x.type == 'default') &&
    !_ui_log_is_creation(log, k) && x.time > from && x.time < to);
  if (inside)
    return `The log of "${task.name}" has an entry at ${_ui_log_fmt(inside.time)}` +
      `${inside.note ? ` (${inside.note})` : ''} inside this period.`;

  _ui_log_entries_created(task, from);

  // scanning from the end finds recent positions quickly, and also copes with
  // older parts of a log that are out of order
  let i = log.length;
  while (i > 0 && log[i - 1].time > from)
    i--;
  let j = i;
  while (j < log.length && log[j].time < to)
    j++;
  log.splice(j, 0, { type: 'default', time: to });
  log.splice(i, 0, { type: 'start', time: from });

  return null;
}

// queries skip a task on days before its creation date, and so time logged
// earlier moves that date back, along with the log's creation entry
function _ui_log_entries_created(task, start) {
  if (task.created > start)
    task.created = start;
  if (_ui_log_is_creation(task.log, 0) && task.log[0].time > start)
    task.log[0].time = start;
}

function _ui_log_entries_save(task) {
  task_recalc_total(task);
  timer_sync_logged_start(task);
  back.set_dirty();
}

function _ui_log_fmt(t) {
  return new Date(t).toLocaleTimeString(navigator.language, { hour: 'numeric', minute: '2-digit' });
}

function _ui_log_fmt_range(f, t) {
  const m = Math.round((t - f) / 60000);
  const dur = (m >= 60 ? Math.floor(m / 60) + 'h ' : '') + (m % 60) + 'm';
  return `${_ui_log_fmt(f)} – ${_ui_log_fmt(t)} (${dur})`;
}
