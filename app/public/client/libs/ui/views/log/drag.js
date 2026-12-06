/*
 * Pointer gestures on the Log calendar. With a mouse, the edges of a block
 * resize it, the rest of the block moves it, and dragging over empty space
 * draws a new period. A touch has to stay free to scroll the calendar, and so
 * editing starts with a long-press instead (see editor.js for the edit mode).
 *
 * Modes: 's' start edge, 'e' end edge, 'move', 'create'.
 */

let _log_drag = null;
let _log_label;
// set when the last gesture was not a plain tap, so that log.js does not
// open the task of the block under it
let _log_click_block = false;

const LOG_FUTURE_MESSAGE = 'Future time can’t be logged.';
let _log_future_tick;
let _log_future_notice;

function _ui_log_mark_future() {
  clearTimeout(_log_future_tick);
  const now = timestamp();
  let hasFuture = false;
  for (const col of _log_content.querySelectorAll('day')) {
    const day = +col.dataset.from;
    const backdrop = col.firstElementChild;
    let zone = backdrop.querySelector('.log-future-zone');
    if (_ui_log_next_day(day) <= now) {
      zone?.remove();
      continue;
    }
    hasFuture = true;
    if (!zone) {
      zone = document.createElement('span');
      zone.className = 'log-future-zone';
      zone.title = LOG_FUTURE_MESSAGE;
      backdrop.prepend(zone);
    }
    zone.style.top = (day > now ? 0 : _ui_log_mins(now) / 1440 * 100) + '%';
  }
  const hint = _log_content.closest('cal').querySelector('.log-hint');
  let key = hint.querySelector('.log-future-key');
  if (hasFuture) {
    if (!key) {
      key = document.createElement('span');
      key.className = 'log-future-key';
      key.textContent = 'Shaded future time can’t be logged.';
      hint.append(key);
    }
    _log_future_tick = setTimeout(_ui_log_mark_future, 60000 - now % 60000);
  } else {
    key?.remove();
  }
}

function _ui_log_future_at(col, y, now = timestamp()) {
  return _ui_log_time(+col.dataset.from, _ui_log_mins_at(col, y)) >= now;
}

function _ui_log_explain_future(x, y) {
  _log_future_notice?.remove();
  const notice = document.createElement('span');
  notice.className = 'log-label log-future-notice';
  notice.setAttribute('role', 'status');
  _log_content.append(notice);
  notice.textContent = LOG_FUTURE_MESSAGE;

  const grid = _log_content.getBoundingClientRect();
  const viewport = _log_scroller.getBoundingClientRect();
  const top = y - notice.offsetHeight - 8;
  notice.style.top = (top >= viewport.top ? top : y + 8) - grid.top + 'px';
  notice.style.left = Math.max(0, Math.min(x - grid.left - notice.offsetWidth / 2,
    grid.width - notice.offsetWidth)) + 'px';
  _log_future_notice = notice;
  setTimeout(() => notice.remove(), 2500);
}

function _ui_log_pointerdown(e) {
  _log_click_block = false;
  if (_log_drag || !e.isPrimary || e.button > 0 || e.target.closest('.log-del'))
    return;

  const touch = e.pointerType == 'touch';
  const knob = e.target.closest('.log-knob');
  const el = knob ? _log_edit.el : e.target.closest('period');
  const col = (el || e.target).closest('day');
  if (!col)
    return;

  const busy = !!(_log_edit || _log_draft);
  const active = !!el && (el == _log_edit?.el || (!touch && el == _log_draft?.el));

  if (!touch && !active) {
    _ui_log_draft_cancel();
    _ui_log_edit_exit();
  }

  const edge = knob || (!touch && e.target.closest('.log-edge'));
  const d = _log_drag = {
    id: e.pointerId, touch, busy, col, el,
    info: el && $(el).data('log'),
    mode: edge ? edge.dataset.edge : el ? 'move' : 'create',
    x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY,
    alt: e.altKey,
  };

  if (touch && !knob && !active)
    d.timer = setTimeout(_ui_log_longpress, 450);
  else
    d.active = true;
}

function _ui_log_longpress() {
  const d = _log_drag;
  d.timer = null;

  if (d.el) {
    _ui_log_edit_enter(d.el);
  } else {
    if (_ui_log_future_at(d.col, d.y0)) {
      _ui_log_explain_future(d.x0, d.y0);
      _ui_log_drag_end(false);
      return;
    }
    // a 30-minute period at the finger, which the same touch can then stretch
    const day0 = +d.col.dataset.from;
    const end = Math.min(timestamp(), _ui_log_next_day(day0));
    const step = _ui_log_step();
    let f = _ui_log_time(day0, _ui_log_snap(_ui_log_mins_at(d.col, d.y), step));
    const t = Math.min(f + 30 * 60000, end);
    f = Math.max(day0, Math.min(f, t - 30 * 60000));
    if (t - f < step * 60000) {
      _log_drag = null;
      return;
    }

    _ui_log_draft_new(d.col, f, t, true);
    _ui_log_edit_enter(_log_draft.el);
    Object.assign(d, { el: _log_draft.el, info: _log_draft.info, anchor: f });
  }

  d.active = true;
  d.x0 = d.x;
  d.y0 = d.y;
}

function _ui_log_pointermove(e) {
  const d = _log_drag;
  if (!d || e.pointerId != d.id)
    return;

  d.x = e.clientX;
  d.y = e.clientY;
  d.alt = e.altKey;
  const dist = Math.hypot(d.x - d.x0, d.y - d.y0);

  if (d.timer) {
    if (dist > 8)
      _ui_log_drag_end(true);
    return;
  }
  if (!d.moved) {
    if (dist < 4 || !d.active)
      return;
    _ui_log_drag_begin(d);
  }
  _ui_log_drag_update();
}

function _ui_log_pointerup(e) {
  const d = _log_drag;
  if (!d || e.pointerId != d.id)
    return;

  const tap = !d.moved && (!d.touch || d.timer);
  _ui_log_drag_end(!!d.futureDrop);
  if (d.futureDrop) {
    _log_click_block = true;
    return;
  }
  _log_click_block = !tap || d.busy;
  if (tap) {
    if (!d.el && _ui_log_future_at(d.col, d.y0))
      _ui_log_explain_future(d.x0, d.y0);
    return;
  }

  if (!d.moved || !d.mode || !d.info) {
    // a long-press on empty space ends here when the finger did not move
    if (d.info?.draft)
      _ui_log_draft_ask();
    return;
  }

  if (d.info.draft) {
    Object.assign(d.info, { start: d.f, end: d.t, from: d.f, to: d.t });
    _ui_log_draft_ask();
  } else if (d.f != d.from0 || d.t != d.to0) {
    _ui_log_entries_apply(d.info, d.mode, d.f, d.t);
    _ui_log_commit(d.info.task, _ui_log_edit_key());
  }
}

function _ui_log_drag_begin(d) {
  d.moved = true;

  const info = d.info;
  if (info?.task && !(d.mode == 's' ? info.canS : d.mode == 'e' ? info.canE : info.canMove))
    d.mode = null;
  if (d.mode == 'create' && !d.anchor) {
    const day0 = +d.col.dataset.from;
    const now = timestamp();
    if (_ui_log_future_at(d.col, d.y0, now)) {
      _ui_log_explain_future(d.x0, d.y0);
      d.mode = null;
      return;
    }
    const mins = _ui_log_mins_at(d.col, d.y0);
    const step = d.alt ? 0 : _ui_log_step();
    d.anchor = _ui_log_time(day0, _ui_log_snap(mins, step));
    // Near now or midnight, rounding up can skip an otherwise valid start.
    if (step && d.anchor >= Math.min(now, _ui_log_next_day(day0)))
      d.anchor = _ui_log_time(day0, Math.floor(mins / step) * step);
  }
  if (!d.mode)
    return;

  if (info) {
    d.from0 = info.start;
    d.to0 = info.ei < 0 ? timestamp() : info.end;
    d.f = d.from0;
    d.t = d.to0;
    $(d.el).addClass('log-drag-el');
  }
  d.tcol = d.col;
  d.bounds = _ui_log_bounds(info);
  if (d.mode == 'move')
    d.grab = _ui_log_mins_at(d.col, d.y0) - _ui_log_mins(info.start);

  _log_content.setPointerCapture(d.id);
  $(_log_content).addClass('log-dragging ' + (d.mode == 'move' ? 'log-drag-move' : 'log-drag-ns'));
  d.raf = requestAnimationFrame(_ui_log_autoscroll);
}

function _ui_log_drag_update() {
  const d = _log_drag;
  if (!d?.moved || !d.mode)
    return;

  const step = d.alt ? 0 : _ui_log_step();
  const minLen = (step || 1) * 60000;
  // only a moved block can change to another day
  const col = d.mode == 'move' ? _ui_log_col_at(d.x) || d.tcol : d.col;
  const day0 = +col.dataset.from;
  const end = Math.min(timestamp(), _ui_log_next_day(day0));
  const mins = _ui_log_mins_at(col, d.y);
  const at = (m) => _ui_log_time(day0, _ui_log_snap(m, step));
  const b = d.bounds;

  let f = d.from0;
  let t = d.to0;
  let lo, hi;

  if (d.mode == 's') {
    [lo, hi] = [Math.max(b.prev, day0), Math.min(b.first, t - minLen)];
    f = Math.min(Math.max(at(mins), lo), hi);
  } else if (d.mode == 'e') {
    [lo, hi] = [Math.max(b.last, f + minLen), Math.min(b.next, end)];
    t = Math.min(Math.max(at(mins), lo), hi);
  } else if (d.mode == 'move') {
    [lo, hi] = [Math.max(b.prev, day0), Math.min(b.next, end) - (t - f)];
    f = Math.min(Math.max(at(mins - d.grab), lo), hi);
    t = f + (d.to0 - d.from0);
  } else {
    const p = Math.min(Math.max(at(mins), day0), end);
    const len = Math.max(Math.abs(p - d.anchor), minLen);
    [lo, hi] = [day0, end - len];
    f = Math.min(Math.max(p < d.anchor ? d.anchor - len : d.anchor, lo), hi);
    t = f + len;
  }
  // nothing fits here, and so the block stays at its last valid position
  if (lo > hi) {
    if (day0 >= end && !d.futureDrop) {
      _ui_log_explain_future(d.x, d.y);
      d.futureDrop = true;
    }
    return;
  }

  d.futureDrop = false;
  d.endsNow = t == end && _ui_log_future_at(col, d.y) && d.mode != 's';
  d.f = f;
  d.t = t;
  d.tcol = col;
  if (!d.el) {
    _ui_log_draft_new(col, f, t, d.touch);
    d.el = _log_draft.el;
    d.info = _log_draft.info;
    $(d.el).addClass('log-drag-el');
  }

  _ui_log_preview(d.el, f, t, col);
  _ui_log_edit_place();
  _ui_log_label_show(d);
}

function _ui_log_drag_end(cancel) {
  const d = _log_drag;
  if (!d)
    return;

  _log_drag = null;
  clearTimeout(d.timer);
  cancelAnimationFrame(d.raf);
  $(_log_content).removeClass('log-dragging log-drag-move log-drag-ns');
  $(d.el).removeClass('log-drag-el');
  _log_label?.detach();

  if (!cancel || !d.moved || !d.mode)
    return;

  if (d.info?.task) {
    _ui_log_rerender({ edit: _ui_log_edit_key() });
  } else if (_log_draft?.asked) {
    _ui_log_preview(d.el, d.info.start, d.info.end, d.col);
    _ui_log_edit_place();
  } else {
    _ui_log_draft_cancel();
  }
}

// scrolls the calendar while a drag holds the pointer near its top or bottom
function _ui_log_autoscroll() {
  const d = _log_drag;
  if (!d)
    return;

  const r = _log_scroller.getBoundingClientRect();
  const edge = 32;
  const v = d.y < r.top + edge ? d.y - r.top - edge :
            d.y > r.bottom - edge ? d.y - r.bottom + edge : 0;
  if (v) {
    const before = _log_scroller.scrollTop;
    _log_scroller.scrollTop += Math.max(-20, Math.min(20, v / 2));
    if (_log_scroller.scrollTop != before)
      _ui_log_drag_update();
  }

  d.raf = requestAnimationFrame(_ui_log_autoscroll);
}

function _ui_log_col_at(x) {
  for (const c of _log_content.children) {
    if (c.tagName != 'DAY')
      continue;
    const r = c.getBoundingClientRect();
    if (x >= r.left && x < r.right)
      return c;
  }
  return null;
}

function _ui_log_preview(el, f, t, col) {
  const day0 = +col.dataset.from;
  const a = Math.max(f, day0);
  const b = Math.min(t, _ui_log_next_day(day0));

  if (el.parentNode != col.firstElementChild)
    col.firstElementChild.appendChild(el);
  el.style.top = _ui_log_y(a) + 'px';
  el.style.height = (b - a) / 8.64e+7 * LOG_CAL_HEIGHT + 'px';
}

function _ui_log_label_show(d) {
  const el = d.el;
  const top = el.offsetTop;
  const bot = top + el.offsetHeight;
  const roomBelow = bot + 22 < LOG_CAL_HEIGHT;
  // the cursor sits on a dragged bottom edge, but a finger would cover a label there
  const below = (d.mode == 'e' && !d.touch && roomBelow) || (top < 20 && roomBelow);
  const col = el.closest('day');
  const right = $(col).index() >= $(_log_content).children('day').length / 2;

  _log_label = _log_label || $('<div class="log-label"></div>');
  _log_label
    .text(_ui_log_fmt_range(d.f, d.t) + (d.endsNow ? ' · Up to now' : ''))
    .css({
      top: below ? bot + 4 : Math.max(0, top - 19),
      left: right ? 'auto' : 0,
      right: right ? 0 : 'auto',
    })
    .appendTo(el.parentNode);
}

function _ui_log_key(e) {
  const d = _log_drag;
  if (e.key == 'Alt' && d?.moved) {
    e.preventDefault();
    d.alt = e.type == 'keydown';
    _ui_log_drag_update();
  } else if (e.key == 'Escape' && e.type == 'keydown' && !document.querySelector('.modal.is-open')) {
    if (d)
      _ui_log_drag_end(true);
    else if (_log_draft)
      _ui_log_draft_cancel();
    else
      _ui_log_edit_exit();
  }
}
