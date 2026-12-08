/*
 * Zoom levels of the Log calendar, the snapping step of each level, and the
 * conversion between times and pixel offsets inside a day column.
 */

const LOG_ZOOM_LEVELS = [25, 50, 100, 200]; // px per hour
let _log_zoom = 50;
let _log_wheel = { acc: 0, t: 0 };

try {
  if (LOG_ZOOM_LEVELS.includes(+localStorage.log_zoom))
    _log_zoom = +localStorage.log_zoom;
} catch (e) {}

LOG_CAL_HEIGHT = _log_zoom * 24;

// snapping step in minutes
function _ui_log_step() {
  return _log_zoom >= 200 ? 1 : _log_zoom >= 100 ? 5 : 15;
}

function _ui_log_snap(mins, step) {
  return step ? Math.round(mins / step) * step : mins;
}

function _ui_log_zoom(dir, anchor) {
  const z = LOG_ZOOM_LEVELS[LOG_ZOOM_LEVELS.indexOf(_log_zoom) + dir];
  if (!z || _log_drag)
    return;

  // keep the time at the anchor (cursor or middle of the view) in place
  anchor = anchor ?? _log_scroller.clientHeight / 2;
  const top = (_log_scroller.scrollTop + anchor) / LOG_CAL_HEIGHT * z * 24 - anchor;

  _log_zoom = z;
  LOG_CAL_HEIGHT = z * 24;
  try {
    localStorage.log_zoom = z;
  } catch (e) {}

  _ui_log_rerender({ top, edit: _ui_log_edit_key() });
}

function _ui_log_wheel(e) {
  if (!e.ctrlKey && !e.metaKey)
    return;
  e.preventDefault();

  // trackpad pinches send many small deltas, and so they are summed up until
  // they are worth one zoom step
  const w = _log_wheel;
  if (e.timeStamp - w.t > 300)
    w.acc = 0;
  w.t = e.timeStamp;
  w.acc += e.deltaY * (e.deltaMode ? 40 : 1);
  if (Math.abs(w.acc) < 50)
    return;

  _ui_log_zoom(w.acc < 0 ? 1 : -1, e.clientY - _log_scroller.getBoundingClientRect().top);
  w.acc = 0;
}

function _ui_log_shift_day(stamp, days) {
  const d = new Date(stamp);
  return d.setDate(d.getDate() + days);
}

function _ui_log_next_day(t) {
  return _ui_log_shift_day(t, 1);
}

// matches the top offset that log.js gives each block
function _ui_log_y(t) {
  const d = new Date(t);
  return (d.getHours() / 24 + d.getMinutes() / 24 / 60) * LOG_CAL_HEIGHT;
}

function _ui_log_mins(t) {
  const d = new Date(t);
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
}

// minutes after midnight at the viewport position y in a day column
function _ui_log_mins_at(col, y) {
  return (y - col.firstElementChild.getBoundingClientRect().top) / LOG_CAL_HEIGHT * 1440;
}

// local time, and so days with a DST change still line up with the grid
function _ui_log_time(day0, mins) {
  const d = new Date(day0);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, Math.round(mins * 60)).getTime();
}
