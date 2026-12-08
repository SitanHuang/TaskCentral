const _task_log_event_names = {
  '+requires': 'Now requires', '-requires': 'No longer requires',
  '+blocks': 'Now blocks', '-blocks': 'No longer blocks',
  start: 'Started', default: 'Stopped',
};

function ui_task_history_render(task, form) {
  const section = form.querySelector('.task-history');
  const list = section.querySelector('ol');
  const raw = section.querySelector('details');
  const text = raw.querySelector('textarea');
  const error = raw.querySelector('.edit-log-errors');
  if (section.dataset.task != task.id) {
    section.dataset.task = task.id;
    raw.open = false;
    text.value = text.defaultValue = '';
    error.textContent = '';
  }
  section.querySelector('.task-add-time').onclick = () => ui_log_add_time(task);

  const periods = _ui_log_gen_periods([task], -Infinity, Infinity);
  const starts = new Set(periods.map(period => period.si));
  const ends = new Map(periods.map(period => [period.ei < 0 ? period.si : period.ei, period]));
  const rows = [];
  for (let i = task.log.length - 1; i >= 0; i--) {
    const entry = task.log[i];
    const period = ends.get(i);
    if (entry.note || entry.uuid || entry.progress != null || (!period && !starts.has(i))) {
      let label = entry.note || (i == 0 && entry.type == 'default' ? 'Created' : _task_log_event_names[entry.type] || entry.type);
      if (entry.type == 'progress') label = entry.progress + '% complete' + (entry.note ? ' · ' + entry.note : '');
      if (entry.uuid) label += ' · ' + (back.data.tasks[entry.uuid]?.name || 'Deleted task');
      rows.push({ time: entry.time, label });
    }
    if (period) rows.push({ time: period.start, period });
  }
  list.replaceChildren();
  let shown = 0;
  function showMore() {
    const next = rows.slice(shown, shown + 20);
    for (const { time, label, period } of next) {
      const row = $('<li>').appendTo(list);
      if (period) {
        $('<span class="task-history-date">').text(new Date(time).toLocaleDateString()).appendTo(row);
        row.append(ui_log_session_actions(period));
        $('<span class="task-history-duration">').text(period.ei < 0 ? 'Running' :
          timeIntervalStringShort(period.end - period.start)).appendTo(row);
      } else {
        $('<time>').text(new Date(time).toLocaleString()).appendTo(row);
        $('<span>').text(label).appendTo(row);
      }
    }
    shown += next.length;
    more.hidden = shown == rows.length;
  }
  const more = section.querySelector('.task-history-more');
  more.onclick = showMore;
  showMore();

  function loadRaw() {
    text.value = text.defaultValue = JSON.stringify(task.log, null, 2);
    error.textContent = '';
  }
  if (raw.open && text.value == text.defaultValue) loadRaw();
  raw.ontoggle = () => {
    if (raw.open && text.value == text.defaultValue) loadRaw();
  };
  raw.querySelector('[name=edit-log-cancel]').onclick = () => {
    loadRaw();
    raw.open = false;
  };
  raw.querySelector('[name=edit-log]').onclick = async () => {
    if (text.defaultValue != JSON.stringify(task.log, null, 2)) {
      error.textContent = 'The log changed. Cancel to load the latest entries.';
      return;
    }
    let entries;
    try {
      entries = JSON.parse(text.value);
    } catch (e) {
      error.textContent = e.message;
      return;
    }
    if (JSON.stringify(entries) == JSON.stringify(task.log)) {
      raw.open = false;
      return;
    }
    const problem = task_validate_log(entries);
    if (problem) {
      error.textContent = problem;
      return;
    }
    // Progress updates can move an older event past its neighbour in existing logs.
    const inversions = log => log.flatMap((entry, i) => i && entry.time < log[i - 1].time ?
      [log[i - 1].time + '/' + entry.time] : []);
    const existing = new Set(inversions(task.log));
    if (inversions(entries).some(pair => !existing.has(pair))) {
      error.textContent = 'Use millisecond timestamps in chronological order.';
      return;
    }
    const lastBoundary = log => log.findLast(entry => entry.type == 'start' || entry.type == 'default');
    if ((lastBoundary(entries)?.type == 'start') != (lastBoundary(task.log)?.type == 'start')) {
      error.textContent = 'Use the timer to start or stop a running session.';
      return;
    }
    raw.open = false;
    task.log = entries;
    const earliest = entries.reduce((time, entry) => Math.min(time, entry.time), task.created);
    if (earliest < task.created) _ui_log_entries_created(task, earliest);
    loadRaw();
    await ui_log_session_refresh(task, true);
  };
}
