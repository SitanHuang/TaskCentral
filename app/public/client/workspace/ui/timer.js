const _timer_audiocontext = new (window.AudioContext || window.webkitAudioContext)();

const _timer_dialog = document.getElementById('timer-container');
const _timer_status = document.getElementById('status-timer');
const _timer_open = _timer_status.querySelector('.timer-open');
const _timer_elapsed = _timer_status.querySelector('.timer-elapsed');
const _timer_name = _timer_status.querySelector('.timer-label');
const _timer_face = _timer_dialog.querySelector('.focus-elapsed');
const _timer_countdown = _timer_dialog.querySelector('.pomodoro-clock');
const _timer_progress = _timer_dialog.querySelector('.pomodoro-progress');

let _timer_task;
let _timer_break = false;
let _timer_interval_id;
let _timer_stamp;
let _timer_pomodoro_start;
let _timer_blink_cancel_callback = () => {};

_timer_dialog.addEventListener('keydown', e => {
  if (e.key == 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    timer_hide();
  }
});
_timer_dialog.addEventListener('cancel', e => {
  e.preventDefault();
  timer_hide();
});

function timer_get_user_pomotick() {
  return back.data.settings.pomodoro || 25;
}
function timer_get_user_breaktime() {
  return back.data.settings.pomodoroBreakTime || 5;
}

// Work is stored in the task log. The countdown and break belong to this tab.
function _timer_session_key() {
  return 'tc_timer:' + back.user.name;
}

function _timer_save_phase() {
  sessionStorage.setItem(_timer_session_key(), JSON.stringify({
    task: _timer_task.id, start: _timer_stamp, pomodoro: _timer_pomodoro_start,
    isBreak: _timer_break
  }));
}

function timer_sync_logged_start(task) {
  if (back.data.started != task.id || _timer_task?.id != task.id) return;
  _timer_stamp = task_get_latest_start_stamp(task);
  _timer_save_phase();
}

function timer_restore() {
  const phase = JSON.parse(sessionStorage.getItem(_timer_session_key()));
  const task = back.data.tasks[back.data.started];
  if (task) {
    const start = task_get_latest_start_stamp(task);
    const sameSession = phase?.task == task.id && !phase.isBreak && phase.start == start;
    const pomodoro = sameSession ? phase.pomodoro : (back.data.settings.autostartPomo ? start : null);
    _timer_show_session(task, false, start, pomodoro);
    timer_unhide();
  } else if (phase?.isBreak) {
    const previous = back.data.tasks[phase.task];
    if (previous?.status == 'default' && previous.log.at(-1)?.time == phase.start) {
      _timer_show_session(previous, true, phase.start, phase.pomodoro);
    }
  }
}

function timer_start_task(task) {
  const start = task_get_latest_start_stamp(task);
  _timer_show_session(task, false, start, back.data.settings.autostartPomo ? start : null);
  _timer_refresh_view(task);
  timer_unhide();
}

function _timer_show_session(task, isBreak, start, pomodoro) {
  _timer_task = task;
  _timer_break = isBreak;
  _timer_stamp = start;
  _timer_pomodoro_start = pomodoro;
  _timer_status.hidden = false;
  _timer_dialog.querySelector('.timer-next').hidden = !isBreak;
  _timer_dialog.querySelector('.pomodoro-btn').hidden = isBreak;
  _timer_dialog.querySelector('.pomodoro-break-btn').hidden = !isBreak;
  _timer_status.querySelector('.codicon').className = 'codicon ' + (isBreak ? 'codicon-coffee' : 'codicon-watch');
  _timer_update_name();
  _timer_pomodoro_controls();
  _timer_save_phase();
  clearInterval(_timer_interval_id);
  _timer_interval_id = setInterval(_timer_tick, 100);
  _timer_tick();
}

function _timer_update_name() {
  const name = _timer_task.name;
  const label = _timer_break ? 'Break · ' + name : name;
  _timer_name.textContent = label;
  _timer_open.title = 'Open focus timer · ' + label;
  _timer_dialog.querySelector('h2').textContent = _timer_break ? 'Break' : name;
  _timer_dialog.querySelector('.timer-next').textContent = _timer_break ? 'Next · ' + name : '';
  const stop = _timer_status.querySelector('.timer-stop');
  stop.title = _timer_break ? 'End break' : 'Stop tracking ' + name;
  stop.setAttribute('aria-label', stop.title);
}

function timer_update_home_clock(time, now = timestamp()) {
  if (!_timer_task || _timer_break) return;
  const countdown = _timer_pomodoro_start != null;
  const label = countdown ? 'Pomodoro time remaining' : 'Elapsed time in this session';
  if (time.title != label) {
    time.title = label;
    time.setAttribute('aria-label', label);
  }
  const seconds = countdown
    ? Math.ceil((_timer_pomodoro_start + 60000 * timer_get_user_pomotick() - now) / 1000)
    : Math.floor((now - _timer_stamp) / 1000);
  const text = timeIntervalString(Math.max(0, seconds) * 1000).split('.')[0];
  if (time.textContent != text) time.textContent = text;
}

function _timer_tick() {
  const now = timestamp();
  const elapsed = Math.max(0, now - _timer_stamp);
  const whole = timeIntervalString(Math.floor(elapsed / 1000) * 1000).split('.')[0];
  if (_timer_elapsed.textContent != whole) _timer_elapsed.textContent = whole;
  const rowTime = document.getElementById('home-session-time');
  if (rowTime) timer_update_home_clock(rowTime, now);
  if (_timer_name.textContent != (_timer_break ? 'Break · ' : '') + _timer_task.name)
    _timer_update_name();

  if (_timer_dialog.open)
    _timer_face.textContent = timeIntervalString(elapsed);
  if (!_timer_pomodoro_start) return;

  const duration = 60000 * (_timer_break ? timer_get_user_breaktime() : timer_get_user_pomotick());
  const remaining = _timer_pomodoro_start + duration - now;
  if (remaining > 0) {
    if (_timer_dialog.open) {
      _timer_countdown.textContent = timeIntervalString(remaining);
      _timer_progress.firstElementChild.style.width = (100 - remaining / duration * 100) + '%';
    }
    return;
  }

  _timer_blink_cancel_callback();
  _timer_blink_cancel_callback = _timer_blink_title();
  _timer_pomodoro_beep_bursts();
  if (!_timer_break && back.data.settings.autostartPomobreak && !_timer_task.noPomoBreak) {
    const task = _timer_task;
    task_pause(task);
    const start = task.log.at(-1).time;
    _timer_show_session(task, true, start, start);
    _timer_refresh_view(task);
  } else {
    _timer_pomodoro_start = null;
    _timer_pomodoro_controls();
    _timer_save_phase();
  }
}

function timer_pomodoro_restart_from_break() {
  const task = back.data.tasks[_timer_task.id];
  if (!back.data.started && task?.status == 'default') {
    _timer_blink_cancel_callback();
    task_start(task);
    timer_start_task(task);
  } else {
    timer_stop_task();
  }
}

function _timer_pomodoro_controls() {
  _timer_dialog.querySelector('.pomodoro-btn').setAttribute('aria-pressed', String(!!_timer_pomodoro_start));
  _timer_progress.hidden = !_timer_pomodoro_start;
  _timer_countdown.textContent = '';
}

function timer_pomodoro() {
  _timer_pomodoro_start = _timer_pomodoro_start ? null : timestamp();
  _timer_pomodoro_controls();
  _timer_save_phase();
  _timer_tick();
}

function _timer_refresh_view(task) {
  // Keep Home's rows and scroll position while updating the changed task.
  if (_ui_menu_current_menu == 'home') {
    const tasks = _ui_query_filter();
    const row = _ui_home_capture_row(task.id);
    if (!!row != tasks.some(t => t.id == task.id)) {
      ui_home_update_list();
    } else {
      if (row) ui_home_timer_controls(row, task);
      _ui_home_normal_status(tasks);
      if (!_home_plan?.state.adding) ui_home_plan_render();
    }
  } else if (_ui_menu_current_menu == 'plan') {
    if (!_plan_view.state.adding)
      _plan_view.render();
  } else if (_ui_menu_current_menu == 'log' && _log_scroller) {
    if (!_log_draft && !_log_drag && !_log_edit)
      _ui_log_rerender();
  }
}

function timer_stop_task(task = _timer_task, refresh = true) {
  if (task && back.data.started == task.id)
    task_pause(task);
  _timer_blink_cancel_callback();
  clearInterval(_timer_interval_id);
  _timer_task = null;
  _timer_break = false;
  sessionStorage.removeItem(_timer_session_key());

  const restoreFocus = _timer_dialog.open || _timer_status.contains(document.activeElement);
  _timer_dialog.close();
  _timer_status.hidden = true;
  if (!refresh) {
    const row = document.querySelector('#home-list task[data-uuid="' + CSS.escape(task.id) + '"]');
    if (row) ui_home_timer_controls(row, task);
  } else {
    _timer_refresh_view(task);
    if (restoreFocus) {
      const close = document.querySelector('body.home-detail-modal .close-detail');
      const row = document.querySelector('#home-list task[data-uuid="' + CSS.escape(task.id) + '"] .home-track');
      if (close) close.focus();
      else if (row?.getClientRects().length) row.focus({ preventScroll: true });
      else ui_workspace_focus();
    }
  }
}

function timer_hide() {
  const from = _timer_face.getBoundingClientRect();
  _timer_dialog.close();
  _timer_open.focus({ preventScroll: true });
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const to = _timer_status.getBoundingClientRect();
    const x = from.left + from.width / 2 - to.left - to.width / 2;
    const y = from.top + from.height / 2 - to.top - to.height / 2;
    _timer_status.animate([
      { transform: `translate(${x}px, ${y}px)`, opacity: .65 },
      { transform: 'none', opacity: 1 }
    ], { duration: 240, easing: 'ease-out' });
  }
}

function timer_unhide() {
  if (!_timer_dialog.open) {
    if (history.state?.native == _timer_dialog.id) _timer_dialog.showModal();
    else ui_navigation_native(_timer_dialog);
  }
  _timer_tick();
}

function _timer_pomodoro_beep_bursts() {
  const func = () => {
    const oscillator = _timer_audiocontext.createOscillator();

    oscillator.type = 'sine';

    oscillator.frequency.setValueAtTime(440, _timer_audiocontext.currentTime);

    oscillator.connect(_timer_audiocontext.destination);

    oscillator.start();
    oscillator.stop(_timer_audiocontext.currentTime + 0.2);
  }

  func();
  setTimeout(func, 400 + 200);
  setTimeout(func, (400 + 200) * 2);

  setTimeout(func, (400 + 200) * 5);
  setTimeout(func, (400 + 200) * 6);
  setTimeout(func, (400 + 200) * 7);
}

function _timer_blink_title() {
  const originalTitle = document.title;
  const favicon = document.querySelector("link[rel~='icon']");
  const newFavicon = document.createElement("link");
  const originalImage = favicon.href;
  // 1px red square
  const redSquare = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAA1JREFUGFdj+M/A8B8ABQAB/6Zcm10AAAAASUVORK5CYII=";

  console.debug('blink');

  let blinkSeq = 0;
  let blinking = setInterval(() => {
    switch (blinkSeq++ % 6) {
      case 0:
        favicon.href = redSquare;
        document.title = "Time's up!";
        break;
      case 1:
        favicon.href = originalImage;
        document.title = "Time's up!!";
        break;
      case 2:
        favicon.href = redSquare;
        document.title = "Time's up!!!";
        break;
      case 3:
        favicon.href = originalImage;
        document.title = "Time's up!!!!";
        break;
      case 4:
        favicon.href = redSquare;
        document.title = "Time's up!!!!!";
        break;
      case 5:
        favicon.href = originalImage;
        document.title = "\u200E"; // invisible placeholder
        break;
    }
  }, 400);

  let _isCanceled = false;
  function cancel() {
    if (_isCanceled) return;

    clearInterval(blinking);
    document.title = originalTitle;
    favicon.href = originalImage;

    _isCanceled = true;
  }

  // stop after 10 seconds
  setTimeout(() => {
    cancel();
  }, 10000);

  return cancel;
}
