const _log_date_format = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const _log_day_format = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

const _log_time_format = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric', minute: '2-digit',
  second: document.body.dataset.interface == 'classic' ? '2-digit' : undefined,
});

function ui_log_duration(ms) {
  if (back.data.settings.usePomoticks) return timeIntervalStringShort(ms);
  if (ms < 60000) return Math.round(ms / 1000) + ' s';
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return minutes + ' min';
  return Math.floor(minutes / 60) + ' h' + (minutes % 60 ? ' ' + minutes % 60 + ' min' : '');
}

function ui_log_session_actions(period, showRange = true) {
  const classic = document.body.dataset.interface == 'classic';
  const actions = $('<div class="log-session-actions"></div>');
  const edit = $('<button type="button" class="log-entry-time"></button>')
    .attr({ title: 'Edit session time', 'data-task': period.task.id, 'data-start-index': period.si })
    .appendTo(actions);
  const label = period.task.name + ', ' + _ui_log_fmt_range(period.from, period.to);
  edit.attr('aria-label', 'Edit time for ' + label);
  if (showRange) $('<time>').text(_log_time_format.formatRange(period.from, period.to)).appendTo(edit);
  $('<i aria-hidden="true"></i>').addClass(classic ? 'fa fa-pen' : 'codicon codicon-edit').appendTo(edit);
  edit.click(() => ui_log_edit_time(period));
  if (period.canDel) {
    const remove = $('<button type="button" class="log-entry-delete" title="Delete session"></button>')
      .attr('aria-label', 'Delete session for ' + label)
      .appendTo(actions);
    $('<i aria-hidden="true"></i>').addClass(classic ? 'fa fa-trash' : 'codicon codicon-trash').appendTo(remove);
    remove.click(() => ui_log_edit_time(period, true));
  }
  actions.on('click', e => e.stopPropagation());
  return actions;
}

function _ui_log_picker_tasks(query) {
  const pattern = query.startsWith('\\v') && fzy_compile_name(query);
  const matches = pattern ? task => pattern.test(task.name) : task_search_matcher(query);
  const cutoff = timestamp() - 14 * 86400000;
  return Object.values(back.data.tasks)
    .filter(task => task.status != 'recur' && (query ? matches(task) : task.status != 'completed'))
    .map(task => ({ task, last: task_get_latest_start_stamp(task) || 0 }))
    .filter(item => query || item.last >= cutoff)
    .sort((a, b) => Number(a.task.status == 'completed') - Number(b.task.status == 'completed') ||
      b.last - a.last || a.task.name.localeCompare(b.task.name))
    .slice(0, 50).map(item => item.task);
}

function ui_log_show_time_dialog(dialog) {
  if (dialog.open) return;
  if (document.body.dataset.interface == 'workspace') ui_navigation_native(dialog);
  else dialog.showModal();
}

function ui_log_choose_time_task() {
  const dialog = document.getElementById('log-time-editor');
  const picker = new LogTaskPicker();
  const host = dialog.querySelector('.log-add-picker');
  host.replaceChildren();
  dialog.querySelector('h2').textContent = 'Add time';
  dialog.querySelector('#log-time-task').textContent = '';
  dialog.querySelector('.log-time-fields').hidden = true;
  dialog.querySelector('.log-time-delete').hidden = true;
  dialog.querySelector('.log-time-categories').hidden = true;
  dialog.querySelector('.log-time-error').textContent = '';
  dialog.oncancel = null;
  dialog.querySelector('form').onsubmit = e => e.preventDefault();
  ui_log_show_time_dialog(dialog);
  picker.open(null, {
    host, head: 'Choose a task', touch: false,
    onCancel: () => dialog.close(),
    onPick: task => ui_log_add_time(task, _log_daily_stamp),
  });
}

function ui_log_add_time(task, day = midnight()) {
  const startOfDay = midnight(day);
  const now = timestamp();
  const end = startOfDay == midnight(now) ? now : new Date(startOfDay).setHours(9, 30);
  ui_log_edit_time({ task, start: Math.max(startOfDay, end - 30 * 60000), end }, false, true);
}

async function ui_log_session_refresh(task, timeChanged, day) {
  if (timeChanged) _ui_log_entries_save(task);
  else back.set_dirty();
  if (_ui_menu_current_menu == 'log') {
    if (day != null && day != _log_daily_stamp) {
      const inCalendar = _log_con.find('cal .backdrop-container day[data-from="' + day + '"]').length;
      await _ui_log_render_calendar(inCalendar ? _log_cal_stamp : day, true);
      _ui_log_render_daily_change(day);
    } else await _ui_log_rerender();
  } else {
    _ui_home_detail_update_status_importance(task);
    _ui_detail_render_plan_overrides(task);
    ui_home_update_list();
  }
}

function ui_log_edit_time(period, deleting = false, adding = false) {
  const dialog = document.getElementById('log-time-editor');
  const form = dialog.querySelector('form');
  const origin = document.querySelector(_ui_menu_current_menu == 'log' ? 'daily' : '.task-history');
  const fallback = () => origin.querySelector('.task-add-time, .title');
  dialog.querySelector('.log-add-picker').replaceChildren();
  const start = form.elements.start;
  const end = form.elements.end;
  const running = period.ei < 0;
  const error = dialog.querySelector('.log-time-error');
  const localValue = stamp =>
    new Date(stamp - new Date(stamp).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const originalStart = localValue(period.start);
  const originalEnd = localValue(period.end);
  const originalOverrides = { area: period.task.area || '', kind: period.task.kind || '' };
  const overrides = { ...originalOverrides };
  const categoryFields = form.querySelector('.log-task-categories');
  categoryFields.open = false;
  function renderOverrides() {
    ui_plan_override_fields(categoryFields, { ...period.task, ...overrides }, (name, value) => {
      overrides[name] = value;
      renderOverrides();
    });
  }
  renderOverrides();

  dialog.querySelector('#log-time-task').textContent = period.task.name;
  const categories = dialog.querySelector('.log-time-categories');
  categories.textContent = ui_log_category_labels(period.task).join(' · ');
  categories.hidden = !categories.textContent;
  const title = dialog.querySelector('h2');
  title.textContent = adding ? 'Add time' : 'Edit session time';
  form.querySelector('button[type=submit]').textContent = adding ? 'Add time' : 'Save';
  start.value = originalStart;
  end.value = originalEnd;
  end.disabled = running;
  end.parentElement.hidden = running;
  dialog.querySelector('.log-time-running').hidden = !running;
  error.textContent = '';
  const fields = form.querySelector('.log-time-fields');
  const confirmation = form.querySelector('.log-time-delete');
  const controls = form.elements;
  fields.hidden = false;
  confirmation.hidden = true;
  controls.remove.hidden = !period.canDel;
  controls.cancel.onclick = () => dialog.close();
  const nowValues = {};
  for (const button of form.querySelectorAll('[data-now]')) {
    const name = button.dataset.now;
    button.onclick = () => {
      nowValues[name] = timestamp();
      controls[name].value = localValue(nowValues[name]);
      error.textContent = '';
    };
  }
  form.oninput = e => {
    delete nowValues[e.target.name];
    error.textContent = '';
  };

  function currentPeriod() {
    const task = back.data.tasks[period.task.id];
    const current = task && _ui_log_gen_periods([task], -Infinity, Infinity).find(p =>
      p.start == period.start && (running ? p.ei < 0 : p.end == period.end));
    if (!current) {
      error.textContent = 'This session changed. Reopen its time to edit it.';
    }
    return current;
  }

  controls.remove.onclick = () => {
    if (!currentPeriod()) return;
    title.textContent = 'Delete session';
    fields.hidden = true;
    confirmation.hidden = false;
    error.textContent = '';
    const range = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    confirmation.querySelector('p').textContent = 'Delete the session recorded ' +
      range.formatRange(period.start, period.end) + '?';
    controls.keep.focus();
  };
  controls.keep.onclick = () => {
    if (deleting) return dialog.close();
    title.textContent = 'Edit session time';
    confirmation.hidden = true;
    fields.hidden = false;
    error.textContent = '';
    controls.remove.focus();
  };
  dialog.oncancel = e => {
    if (!confirmation.hidden) {
      e.preventDefault();
      controls.keep.click();
    }
  };
  controls.confirmDelete.onclick = async () => {
    const current = currentPeriod();
    if (!current) return;
    const rowIndex = [...origin.querySelectorAll('.log-entry-time')].findIndex(el =>
      el.dataset.task == period.task.id && +el.dataset.startIndex == period.si);
    _ui_log_entries_remove(current);
    dialog.close();
    await ui_log_session_refresh(current.task, true);
    const rows = origin.querySelectorAll('.log-entry-time');
    (rows[rowIndex] || rows[rows.length - 1] || fallback()).focus({ preventScroll: true });
  };
  form.onsubmit = async e => {
    e.preventDefault();
    if (fields.hidden) return;
    const current = adding ? period : currentPeriod();
    if (!current) return;
    const task = back.data.tasks[current.task.id];
    if (!task) {
      error.textContent = 'This task was deleted.';
      return;
    }
    // Keep the stored seconds when only the other end was changed.
    const from = nowValues.start ?? (start.value == originalStart ? current.start : new Date(start.value).getTime());
    const to = nowValues.end ?? (running || end.value == originalEnd ? current.end : new Date(end.value).getTime());
    const now = timestamp();
    if (from > now || to > now) {
      error.textContent = LOG_FUTURE_MESSAGE;
      (from > now ? start : end).focus();
      return;
    }
    if (from >= to) {
      error.textContent = 'Enter a start before the end.';
      return;
    }
    if (!adding) {
      const bounds = _ui_log_bounds(current);
      if (from < bounds.prev || from > bounds.first || to < bounds.last || to > bounds.next) {
        error.textContent = 'These times would cross another entry in the task log.';
        return;
      }
    }
    const changed = Object.keys(overrides).filter(name => overrides[name] != originalOverrides[name]);
    if (changed.some(name => (current.task[name] || '') != originalOverrides[name])) {
      error.textContent = 'The task classification changed. Reopen the session to edit it.';
      return;
    }
    if (adding) {
      const message = _ui_log_entries_insert(task, from, to);
      if (message) {
        error.textContent = message;
        return;
      }
    }
    dialog.close();
    const timeChanged = adding || from != current.start || to != current.end;
    if (!changed.length && !timeChanged) return;
    for (const name of changed) {
      if (overrides[name]) task[name] = overrides[name];
      else delete task[name];
    }
    if (!adding) {
      if (from != current.start) _ui_log_entries_apply(current, 's', from, to);
      if (!running && to != current.end) _ui_log_entries_apply(current, 'e', from, to);
    }
    const selectedDayOverlaps = origin.matches('daily') &&
      from < _ui_log_next_day(_log_daily_stamp) && to > _log_daily_stamp;
    await ui_log_session_refresh(task, timeChanged, selectedDayOverlaps ? _log_daily_stamp : midnight(from));
    const index = adding ? task.log.findIndex(entry => entry.type == 'start' && entry.time == from) : current.si;
    const button = [...origin.querySelectorAll('.log-entry-time')].find(el =>
      el.dataset.task == task.id && +el.dataset.startIndex == index);
    if (origin.matches('daily')) {
      if (!button) {
        _log_con.find('.log-save-feedback').text('Time saved for ' + task.name + ' on ' +
          new Date(from).toLocaleDateString() + '. The current filter hides this session.');
        _log_con.find('.log-add-time')[0].focus({ preventScroll: true });
        return;
      }
      if (_log_con.find('.log-pane-switch:visible').length) _ui_log_show_pane('daily');
      button.scrollIntoView({ block: 'nearest' });
    }
    (button || fallback()).focus({ preventScroll: true });
  };
  ui_log_show_time_dialog(dialog);
  if (deleting) controls.remove.click();
  else start.focus();
}
