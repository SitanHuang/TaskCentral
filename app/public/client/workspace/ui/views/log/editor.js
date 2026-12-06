/*
 * Direct editing of time on the Log calendar. log.js calls the two hooks
 * below while it renders, and this file wires up the controls, the touch
 * edit mode and the life cycle of a newly drawn period.
 */

let _log_content;
let _log_scroller;
let _log_cal_stamp;
let _log_edit = null;  // touch edit mode of one block: { el, $o }
let _log_draft = null; // new period waiting for its task: { el, info, touch, asked }
let _log_tap = null;
let _log_picker;

// called before the calendar is rebuilt
function _ui_log_editor_prepare(container, stamp) {
  _ui_log_editor_init(container);

  // edit mode, drafts and drags all point at elements that are about to go
  _ui_log_drag_end(false);
  _ui_log_draft_cancel();
  _ui_log_edit_exit();

  _log_cal_stamp = stamp;
  _log_con[0].style.setProperty('--log-cal-height', LOG_CAL_HEIGHT + 'px');
  container.find('.log-zoom-out').prop('disabled', _log_zoom == LOG_ZOOM_LEVELS[0]);
  container.find('.log-zoom-in').prop('disabled', _log_zoom == LOG_ZOOM_LEVELS.at(-1));
}

// called for each rendered block
function _ui_log_editor_period($p, info) {
  $p.data('log', info);
  _ui_log_add_handles($p, info);
}

function _ui_log_add_handles($p, info) {
  if (info.canS)
    $p.append('<i class="log-edge" data-edge="s"></i>');
  if (info.canE)
    $p.append('<i class="log-edge" data-edge="e"></i>');
  if (info.canDel)
    $p.append('<b class="log-del" title="Delete">×</b>');
}

function _ui_log_editor_init(container) {
  if (_log_content)
    return;

  _log_content = container.find('.backdrop-container')[0];
  _log_scroller = container.find('.backdrop-scroll')[0];

  $('<button type="button" class="log-icon log-zoom log-zoom-out" title="Zoom out" aria-label="Zoom out"><i class="fa fa-search-minus" aria-hidden="true"></i></button>' +
    '<button type="button" class="log-icon log-zoom log-zoom-in" title="Zoom in" aria-label="Zoom in"><i class="fa fa-search-plus" aria-hidden="true"></i></button>')
    .appendTo(container.find('.log-panel-head'))
    .click(function () {
      _ui_log_zoom($(this).hasClass('log-zoom-in') ? 1 : -1);
    });

  const hint = $(`
    <div class="log-hint proMode-hide">
      <span class="log-hint-mouse" data-tooltip="Drag across empty space to log a new period, and then pick its task. Drag the top or bottom edge of a block to change its start or end time, or drag the middle to move the whole period. Times snap to 15 minutes, or to finer steps when zoomed in, unless Alt is held. Hover over a block to delete it, and hold Ctrl while scrolling to zoom.">Drag on the calendar to log or adjust time.</span>
      <span class="log-hint-touch" data-tooltip="Long-press empty space to log a new 30-minute period, which can be adjusted before its task is picked. Long-press a block to edit it, and then drag its handles to change the start or end time, or drag the block itself to move it. Tap elsewhere to finish editing.">Long-press the calendar to log or adjust time.</span>
    </div>
  `).insertAfter(_log_scroller);
  ui_tooltips_init(hint);

  _log_content.addEventListener('pointerdown', _ui_log_pointerdown);
  _log_content.addEventListener('pointermove', _ui_log_pointermove);
  _log_content.addEventListener('pointerup', _ui_log_pointerup);
  _log_content.addEventListener('pointercancel', (e) => {
    if (e.pointerId == _log_drag?.id)
      _ui_log_drag_end(true);
  });
  // a touch that turned into an edit by long-press must not also scroll
  _log_content.addEventListener('touchmove', (e) => {
    if (_log_drag?.active)
      e.preventDefault();
  }, { passive: false });
  // capture phase, so that this runs before the click handler of a block
  _log_content.addEventListener('click', (e) => {
    const del = e.target.closest('.log-del');
    if (del || _log_click_block)
      e.stopPropagation();
    if (del)
      _ui_log_delete($(del.closest('period') || _log_edit.el).data('log'));
  }, true);
  _log_scroller.addEventListener('wheel', _ui_log_wheel, { passive: false });
  _log_scroller.addEventListener('scrollend', ui_log_remember);

  document.addEventListener('pointerdown', _ui_log_outside_down, true);
  document.addEventListener('pointerup', _ui_log_outside_up, true);
  document.addEventListener('keydown', _ui_log_key);
  document.addEventListener('keyup', _ui_log_key);
}

async function _ui_log_rerender({ top, edit } = {}) {
  top = top ?? _log_scroller.scrollTop;
  await _ui_log_render_calendar(_log_cal_stamp, true);
  _log_scroller.scrollTop = top;

  if (edit) {
    const el = $(_log_content).find('period').filter((i, x) => {
      const p = $(x).data('log');
      return p.task == edit.task && p.si == edit.si;
    })[0];
    if (el)
      _ui_log_edit_enter(el);
  }

  _ui_log_render_daily_change(_log_daily_stamp);
}

function _ui_log_commit(task, edit) {
  _ui_log_entries_save(task);
  return _ui_log_rerender({ edit });
}

function ui_log_edit_time(period) {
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

  dialog.querySelector('#log-time-task').textContent = period.task.name;
  start.value = originalStart;
  end.value = originalEnd;
  end.disabled = running;
  end.parentElement.hidden = running;
  dialog.querySelector('.log-time-running').hidden = !running;
  error.textContent = '';
  form.querySelector('button[type=button]').onclick = () => dialog.close();
  form.oninput = () => { error.textContent = ''; };
  form.onsubmit = async e => {
    e.preventDefault();
    const task = back.data.tasks[period.task.id];
    const current = task && _ui_log_gen_periods([task], -Infinity, Infinity).find(p =>
      p.start == period.start && (running ? p.ei < 0 : p.end == period.end));
    if (!current) {
      error.textContent = 'This session changed. Reopen its time to edit it.';
      return;
    }
    // Keep the stored seconds when only the other end was changed.
    const from = start.value == originalStart ? current.start : new Date(start.value).getTime();
    const to = running || end.value == originalEnd ? current.end : new Date(end.value).getTime();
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
    dialog.close();
    if (from == current.start && to == current.end) return;
    if (from != current.start) _ui_log_entries_apply(current, 's', from, to);
    if (!running && to != current.end) _ui_log_entries_apply(current, 'e', from, to);
    await _ui_log_commit(task);
    const button = [...document.querySelectorAll('.log-entry-time')].find(el =>
      el.dataset.task == task.id && +el.dataset.startIndex == current.si);
    (button || document.querySelector('daily .log-prev')).focus({ preventScroll: true });
  };
  ui_navigation_native(dialog);
}

async function _ui_log_delete(info) {
  const { task, si, ei } = info;
  const [start, end] = [task.log[si].time, task.log[ei].time];

  if (!await ui_confirm(
    `Delete the time logged on "${task.name}" from ${_ui_log_fmt(start)} ` +
    `to ${_ui_log_fmt(end)} on ${new Date(start).toLocaleDateString()}?`
  ))
    return;

  _ui_log_entries_remove(info);
  _ui_log_commit(task);
}

// --------------------------- touch edit mode ---------------------------

function _ui_log_edit_enter(el) {
  _ui_log_edit_exit();

  const info = $(el).data('log');
  let $o = $();
  if (info.canS)
    $o = $o.add('<i class="log-knob" data-edge="s"></i>');
  if (info.canE)
    $o = $o.add('<i class="log-knob" data-edge="e"></i>');
  if (info.canDel)
    $o = $o.add('<b class="log-del log-del-o" title="Delete">×</b>');

  $(el).addClass('log-editing');
  _log_edit = { el, $o };
  _ui_log_edit_place();
}

// the handles sit outside the block, where they stay large enough for a
// finger even on short blocks
function _ui_log_edit_place() {
  if (!_log_edit)
    return;

  const el = _log_edit.el;
  const top = el.offsetTop;
  const bot = top + el.offsetHeight;
  _log_edit.$o.appendTo(el.parentNode).each(function () {
    const edge = this.dataset.edge;
    this.style.top = (edge == 's' ? top - 14 : edge == 'e' ? bot - 14 :
                      top >= 28 ? top - 26 : bot + 16) + 'px';
  });
}

function _ui_log_edit_exit() {
  if (!_log_edit)
    return;
  $(_log_edit.el).removeClass('log-editing');
  _log_edit.$o.remove();
  _log_edit = null;
}

function _ui_log_edit_key() {
  const info = _log_edit && $(_log_edit.el).data('log');
  return info?.task ? { task: info.task, si: info.si } : null;
}

function _ui_log_inside(target) {
  return !!target.closest?.('.log-picker, .log-knob, .log-del-o, .log-zoom, .modal') ||
    [_log_edit?.el, _log_draft?.el].some(el => el?.contains(target));
}

// a tap outside the edited block or the picker ends editing, while a swipe
// only scrolls
function _ui_log_outside_down(e) {
  _log_tap = (_log_edit || _log_draft) && !_ui_log_inside(e.target) ?
    { id: e.pointerId, x: e.clientX, y: e.clientY, edit: _log_edit, draft: _log_draft } :
    null;
}

function _ui_log_outside_up(e) {
  const t = _log_tap;
  _log_tap = null;
  if (!t || t.id != e.pointerId || Math.hypot(e.clientX - t.x, e.clientY - t.y) > 8)
    return;
  if (_log_edit == t.edit)
    _ui_log_edit_exit();
  if (_log_draft == t.draft)
    _ui_log_draft_cancel();
}

// ----------------------------- new periods -----------------------------

function _ui_log_draft_new(col, f, t, touch) {
  _ui_log_draft_cancel();

  const info = { draft: true, start: f, end: t, from: f, to: t, canS: true, canE: true, canMove: true };
  const $el = $('<period class="log-draft"></period>').data('log', info);
  _ui_log_add_handles($el, info);
  _ui_log_preview($el[0], f, t, col);

  return _log_draft = { el: $el[0], info, touch };
}

function _ui_log_draft_cancel() {
  if (!_log_draft)
    return;
  if (_log_edit?.el == _log_draft.el)
    _ui_log_edit_exit();
  if (_log_draft.asked)
    _log_picker.close();
  $(_log_draft.el).remove();
  _log_draft = null;
}

// shows the task picker, or updates its times after the draft was adjusted
function _ui_log_draft_ask() {
  const dr = _log_draft;
  const day = new Date(dr.info.start).toLocaleDateString(navigator.language, { weekday: 'short' });
  const head = day + ' ' + _ui_log_fmt_range(dr.info.start, dr.info.end);

  _log_picker = _log_picker || new LogTaskPicker();
  if (dr.asked)
    return _log_picker.setHead(head);

  dr.asked = true;
  _log_picker.open(dr.el.getBoundingClientRect(), {
    head,
    touch: dr.touch,
    onPick: _ui_log_draft_pick,
    onCancel: _ui_log_draft_cancel,
  });

  // on phones the picker is a bottom sheet, which must not hide the new block
  if (_log_picker.$root.hasClass('log-picker-sheet')) {
    const over = dr.el.getBoundingClientRect().bottom + 16 - _log_picker.$root[0].getBoundingClientRect().top;
    if (over > 0)
      _log_scroller.scrollTop += over;
  }
}

async function _ui_log_draft_pick(task) {
  const { start, end } = _log_draft.info;
  const err = _ui_log_entries_insert(task, start, end);
  if (err)
    return ui_alert(err);

  _ui_log_draft_cancel();
  await _ui_log_commit(task);

  if (!$(_log_content).find('period').filter((i, x) => $(x).data('log').task == task).length)
    ui_alert(`The time was logged on "${task.name}", but the current filter hides this task.`);
}
