const _log_time_format = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric', minute: '2-digit',
  second: document.body.dataset.interface == 'classic' ? '2-digit' : undefined,
});

function ui_log_session_actions(period) {
  const classic = document.body.dataset.interface == 'classic';
  const actions = $('<div class="log-session-actions"></div>');
  const edit = $('<button type="button" class="log-entry-time"><time></time></button>')
    .attr({ title: 'Edit session time', 'data-task': period.task.id, 'data-start-index': period.si })
    .appendTo(actions);
  const label = period.task.name + ', ' + _ui_log_fmt_range(period.from, period.to);
  edit.attr('aria-label', 'Edit time for ' + label);
  edit.find('time').text(_log_time_format.formatRange(period.from, period.to));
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

function ui_log_edit_time(period, deleting = false) {
  const dialog = document.getElementById('log-time-editor');
  const form = dialog.querySelector('form');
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
  title.textContent = 'Edit session time';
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
    const rowIndex = [...document.querySelectorAll('.log-entry-time')].findIndex(el =>
      el.dataset.task == period.task.id && +el.dataset.startIndex == period.si);
    _ui_log_entries_remove(current);
    dialog.close();
    await _ui_log_commit(current.task);
    const rows = document.querySelectorAll('.log-entry-time');
    (rows[rowIndex] || rows[rows.length - 1] || document.querySelector('daily .title')).focus({ preventScroll: true });
  };
  form.onsubmit = async e => {
    e.preventDefault();
    if (fields.hidden) return;
    const current = currentPeriod();
    if (!current) return;
    // Keep the stored seconds when only the other end was changed.
    const from = nowValues.start ?? (start.value == originalStart ? current.start : new Date(start.value).getTime());
    const to = nowValues.end ?? (running || end.value == originalEnd ? current.end : new Date(end.value).getTime());
    const bounds = _ui_log_bounds(current);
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
    if (from < bounds.prev || from > bounds.first || to < bounds.last || to > bounds.next) {
      error.textContent = 'These times would cross another entry in the task log.';
      return;
    }
    const changed = Object.keys(overrides).filter(name => overrides[name] != originalOverrides[name]);
    if (changed.some(name => (current.task[name] || '') != originalOverrides[name])) {
      error.textContent = 'The task classification changed. Reopen the session to edit it.';
      return;
    }
    dialog.close();
    const timeChanged = from != current.start || to != current.end;
    if (!changed.length && !timeChanged) return;
    for (const name of changed) {
      if (overrides[name]) current.task[name] = overrides[name];
      else delete current.task[name];
    }
    if (from != current.start) _ui_log_entries_apply(current, 's', from, to);
    if (!running && to != current.end) _ui_log_entries_apply(current, 'e', from, to);
    if (timeChanged) await _ui_log_commit(current.task);
    else {
      back.set_dirty();
      await _ui_log_rerender();
    }
    const button = [...document.querySelectorAll('.log-entry-time')].find(el =>
      el.dataset.task == current.task.id && +el.dataset.startIndex == current.si);
    (button || document.querySelector('daily .title')).focus({ preventScroll: true });
  };
  if (document.body.dataset.interface == 'workspace') ui_navigation_native(dialog);
  else dialog.showModal();
  if (deleting) controls.remove.click();
}
