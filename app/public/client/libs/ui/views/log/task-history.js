const _task_log_event_names = {
  '+requires': 'Now requires', '-requires': 'No longer requires',
  '+blocks': 'Now blocks', '-blocks': 'No longer blocks',
  start: 'Started', default: 'Stopped',
};

const _task_history_clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

const _task_log_reader = new URL('raw-reader.html', document.currentScript.src);
_task_log_reader.search = new URL(document.currentScript.src).search;

function ui_raw_log_source(entries, dates) {
  // Distinct instants can share a local label, including when clocks turn back.
  for (const { time } of entries) {
    const label = new Date(time).toLocaleString();
    if (!dates.has(label)) dates.set(label, time);
    else if (dates.get(label) !== time) dates.set(label, null);
  }
  return entries.map(entry => JSON.stringify(entry, null, 2)
    .replace(/^  "time": (-?\d+)(?=,?$)/m, (field, number) => {
      const label = new Date(Number(number)).toLocaleString();
      const arg = dates.get(label) == null ? number : "'" + label.replaceAll("'", "\\'") + "'";
      return '  "time": date(' + arg + ')';
    })
    // A computed key keeps "__proto__" an ordinary property in an object literal.
    .replace(/^(\s*)"__proto__":/gm, '$1["__proto__"]:')).join(',\n');
}

function ui_read_raw_log(source, dates) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.sandbox = 'allow-scripts';
    frame.referrerPolicy = 'no-referrer';
    const { port1, port2 } = new MessageChannel();
    const timeout = setTimeout(() => {
      dispose();
      reject(new Error('The log expression took too long to finish.'));
    }, 5000);
    function dispose() {
      clearTimeout(timeout);
      port1.close();
      frame.remove();
    }
    port1.onmessage = ({ data }) => {
      dispose();
      try {
        if (data.error) throw new Error(data.error);
        resolve(JSON.parse(data.json));
      } catch (error) {
        reject(error);
      }
    };
    frame.onload = () => frame.contentWindow.postMessage({ source, dates }, '*', [port2]);
    frame.src = _task_log_reader;
    document.body.append(frame);
  });
}

function ui_task_history_render(task, form) {
  const section = form.querySelector('.task-history');
  const list = section.querySelector('.task-history-entries');
  const sameTask = section.dataset.task == task.id;
  const previousCount = sameTask ? list.querySelectorAll('li').length : 0;
  const previousScroll = sameTask ? list.scrollTop : 0;
  const raw = section.querySelector('details');
  const text = raw.querySelector('textarea');
  const error = raw.querySelector('.edit-log-errors');
  if (!sameTask) {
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
      if (entry.uuid) label += ' ' + (back.data.tasks[entry.uuid]?.name || '(deleted task)');
      rows.push({ time: entry.time, label });
    }
    if (period) rows.push({ time: period.start, period });
  }
  rows.sort((a, b) => b.time - a.time);
  list.replaceChildren();
  let shown = 0;
  let day;
  let group;
  function appendRows(count) {
    const next = rows.slice(shown, shown + count);
    for (const { time, label, period } of next) {
      const startDay = midnight(time);
      if (startDay != day) {
        day = startDay;
        const dateLabel = _log_day_format.format(time);
        $('<h4>').text(dateLabel).appendTo(list);
        group = $('<ol>').attr('aria-label', dateLabel).appendTo(list);
      }
      const row = $('<li>').appendTo(group);
      const stamp = new Date(time);
      $('<time class="task-history-clock">').attr({
        datetime: stamp.toISOString(), title: stamp.toLocaleString(),
      }).text(_task_history_clock.format(time)).appendTo(row);
      if (period) {
        const info = $('<span class="task-history-session">').appendTo(row);
        if (period.ei < 0) {
          info.text('Running');
        } else {
          $('<span>').text(ui_log_duration(period.end - period.start)).appendTo(info);
          const end = $('<small>').appendTo(info);
          if (midnight(period.end) == day) end.text('until ');
          else end.text('until ' + _log_date_format.format(period.end) + ', ');
          $('<time>').text(_task_history_clock.format(period.end)).appendTo(end);
        }
        row.append(ui_log_session_actions(period, false));
      } else {
        $('<span>').text(label).appendTo(row);
      }
    }
    shown += next.length;
  }
  appendRows(Math.max(previousCount, 20));
  list.scrollTop = previousScroll;
  list.onscroll = () => {
    if (shown < rows.length && list.scrollHeight - list.scrollTop - list.clientHeight < 80)
      appendRows(20);
  };

  function loadRaw() {
    raw.dateLabels = new Map();
    raw.savedLog = JSON.stringify(task.log);
    const source = ui_raw_log_source(task.log, raw.dateLabels);
    if (text.value != source) text.value = source;
    if (text.defaultValue != source) text.defaultValue = source;
    error.textContent = '';
  }
  if (raw.open && text.value == text.defaultValue) loadRaw();
  raw.ontoggle = () => {
    if (raw.open) {
      if (text.value == text.defaultValue) {
        loadRaw();
        text.setSelectionRange(text.value.length, text.value.length);
      }
      requestAnimationFrame(() => {
        if (raw.open && section.dataset.task == task.id) text.scrollTo({ top: text.scrollHeight, behavior: 'instant' });
      });
    }
  };
  raw.querySelector('[name=edit-log-cancel]').onclick = () => {
    loadRaw();
    raw.open = false;
  };
  const apply = raw.querySelector('[name=edit-log]');
  apply.onclick = async () => {
    const draft = text.value;
    const baseline = text.defaultValue;
    if (raw.savedLog != JSON.stringify(task.log)) {
      error.textContent = 'The log changed. Cancel to load the latest entries.';
      return;
    }
    if (draft == baseline) {
      raw.open = false;
      return;
    }
    let entries;
    apply.disabled = true;
    try {
      entries = await ui_read_raw_log(draft, raw.dateLabels);
    } catch (e) {
      if (raw.open && section.dataset.task == task.id && text.value == draft)
        error.textContent = e.message;
      return;
    } finally {
      apply.disabled = false;
    }
    if (!raw.open || section.dataset.task != task.id || text.value != draft) return;
    if (back.data.tasks[task.id] != task || raw.savedLog != JSON.stringify(task.log)) {
      error.textContent = 'The log changed. Cancel to load the latest entries.';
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
      error.textContent = 'Keep log entries in chronological order.';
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
