let _log_con;
let _log_mtime;
let _log_daily_stamp;
let _log_range;

const _log_date_format = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const _log_day_format = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const _log_time_format = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

function _ui_log_show_pane(pane) {
  _log_con.attr('data-pane', pane);
  _log_con.find('.log-pane-switch button').each(function () {
    const active = this.getAttribute('aria-controls') == 'log-' + pane;
    $(this).toggleClass('active', active).attr('aria-pressed', String(active));
  });
  ui_log_remember();
}

function ui_menu_select_log() {
  _log_con = $('.content-container > div.log');

  let target_provider = () => LOG_QUERY;
  let callback_provider = () => ui_log_render;

  const saved = history.state?.log;
  if (saved) {
    LOG_QUERY = saved.query;
    _log_mtime = back.mtime;
    _log_range = { from: LOG_QUERY.queries[0].from, to: LOG_QUERY.queries[0].to };
    _ui_log_render_calendar(saved.calendar, true);
    _ui_log_render_daily_change(saved.day);
    _ui_log_show_pane(saved.pane);
    _log_scroller.scrollTop = saved.top;
    ui_log_remember();
  } else if (_log_mtime != (_log_mtime = back.mtime))
    ui_log_render();
  else ui_log_remember();

  ui_filter_update_holders(target_provider, callback_provider);
}

function ui_log_remember() {
  if (history.state?.view != 'log' || !_log_daily_stamp) return;
  const log = { query: LOG_QUERY, calendar: _log_cal_stamp, day: _log_daily_stamp,
    pane: _log_con.attr('data-pane'), top: _log_scroller.scrollTop };
  history.replaceState({ ...history.state, log }, '');
}

const LOG_DEFAULT_QUERY = (() => {
  let query = {
    queries: [{
      status: [],
      hidden: null,
      due: null,
      projects: [],
      collect: ['tasks'],
    }]
  };
  let now = new Date();
  now.setHours(0, 0, 0, 0);

  let day = now.getDay();

  // get monday (assume monday is first day of week)
  now.setDate(now.getDate() - day + (day == 0 ? -6 : 1)); // adjust when day is sunday
  query.queries[0].from = now.getTime();

  // The upper bound is the following Monday at midnight.
  now.setDate(now.getDate() + 7);
  query.queries[0].to = now.getTime();

  return query;
})();

LOG_QUERY = JSON.parse(JSON.stringify(LOG_DEFAULT_QUERY));

async function ui_log_render() {
  const { from, to } = LOG_QUERY.queries[0];
  if (_log_range?.from == from && _log_range?.to == to && _log_daily_stamp)
    return _ui_log_rerender();
  if (await _ui_log_render_calendar()) {
    _log_range = { from, to };
    const dates = _log_con.find('.log-day-button');
    let day = _log_daily_stamp || midnight();
    if (!dates.filter(`[data-day="${day}"]`).length)
      day = _log_cal_stamp;
    _ui_log_render_daily_change(day);
  }
}

function ui_log_scope_project(path, includeChildren = false) {
  LOG_QUERY.__project = path;
  LOG_QUERY.__projectChildren = includeChildren;
  return _ui_log_rerender();
}

LOG_CAL_HEIGHT = 50 * 24; // log/zoom.js changes this with the zoom level
function _ui_log_shift_day(stamp, days) {
  const d = new Date(stamp);
  return d.setDate(d.getDate() + days);
}

async function _ui_log_render_calendar(stamp, keepScroll) {
  const range = LOG_QUERY.queries[0];
  const start = range.from || (range.to && _ui_log_shift_day(range.to, -7)) || LOG_DEFAULT_QUERY.queries[0].from;
  const end = range.to || _ui_log_shift_day(start, 7);
  const days = Math.max(1, Math.round((end - start) / 86400000));
  stamp = stamp ?? start;
  if (days > 183 && !keepScroll) {
    if (!(await ui_confirm(`Show ${days} days on the calendar? This can take a while.`)))
      return false;
  }

  const container = _log_con.find('cal');
  _ui_log_editor_prepare(container, stamp);
  const daysHeader = container.find('.days-header').empty();
  const content = container.find('.content.backdrop-container').empty();
  container.find('.title').text(_log_date_format.formatRange(stamp, _ui_log_shift_day(stamp, days - 1)));

  function shiftPeriod(direction) {
    const start = _ui_log_shift_day(stamp, direction * days);
    _ui_log_render_calendar(start, true);
    _ui_log_render_daily_change(_ui_log_shift_day(_log_daily_stamp, direction * days));
  }
  container.find('.log-prev')[0].onclick = () => shiftPeriod(-1);
  container.find('.log-next')[0].onclick = () => shiftPeriod(1);

  let query = { queries: [] };

  // make queries
  for (let i = 0;i < days;i++) {
    let _templ = JSON.parse(JSON.stringify(LOG_QUERY.queries[0]));
    _templ.from = _ui_log_shift_day(stamp, i);
    _templ.to = _ui_log_next_day(_templ.from);

    query.queries.push(_templ);
  }

  // query results
  let result = query_exec(query);

  const sessions = new Set();
  let totalTime = 0;

  let _width = 100.0 / days;

  for (let tasks of result) {
    let day = new Date(tasks.from);
    tasks = tasks.tasks;

    let $day = $(document.createElement('day')).html(
      `
      <backdrop>
      </backdrop>
      `
    ).css('width', _width + '%').attr('data-from', day.getTime());

    const button = $('<button type="button" class="log-day-button"><span></span><b></b></button>')
      .css('width', _width + '%')
      .attr('aria-label', 'Entries for ' + _log_day_format.format(day))
      .attr('aria-pressed', String(+day == _log_daily_stamp))
      .attr('data-day', +day)
      .appendTo(daysHeader)
      .click(() => {
        _ui_log_render_daily_change(+day);
        const switcher = _log_con.find('.log-pane-switch:visible');
        if (switcher.length) {
          _ui_log_show_pane('daily');
          switcher.find('[aria-pressed="true"]').trigger('focus');
        }
      });
    button.find('span').text(day.toLocaleDateString(undefined, { weekday: 'short' }));
    button.find('b').text(day.getDate());

    let backdrop = $day.find('backdrop');

    let periods = _ui_log_gen_daily_periods(tasks, day);
    for (let period of periods) {
      sessions.add(period.task.log[period.si]);
      let duration = period.to - period.from;
      totalTime += duration;

      let percOfDay = new Date(period.from);
      percOfDay = percOfDay.getHours() / 24 +
                  percOfDay.getMinutes() / 24 / 60;

      let height = (duration / 8.64e+7) * LOG_CAL_HEIGHT;

      let $p = $(document.createElement('period'));

      let proj = project_display_style(period.task.project);

      $p.css('background', proj.color)
        .css('color', proj.fontColor)
        .css('top', LOG_CAL_HEIGHT * percOfDay)
        .css('height', height)
        .attr(
          'title',
          `>>> ${period.task.name}\n` +
          `from ${new Date(period.from).toLocaleString()} ` +
          `to ${new Date(period.to).toLocaleTimeString()}.\n` +
          `Duration: ${timeIntervalString(duration)} (${timeIntervalStringShort(duration, 0, 1)})\n` +
          `Project: ${period.task.project || 'none'}`
        )
        .text(period.task.name.trim())
        .click(() => ui_detail_open_task(period.task))
        .appendTo(backdrop);
      _ui_log_editor_period($p, period);
    }

    $day.appendTo(content);
  }

  _ui_log_mark_future();

  // make gridlines
  for (let i = 0;i < 23;i++) {
    let hr = $(document.createElement('hour'))
      .css('bottom', LOG_CAL_HEIGHT - ((i + 1) * LOG_CAL_HEIGHT / 24))
      .text((i % 12 + 1) + (i > 10 ? 'pm' : 'am'))
      .appendTo(content);
  }

  if (!keepScroll) {
    const last = content.find('period').last()[0];
    _log_scroller.scrollTop = last ? last.offsetTop - _log_scroller.clientHeight / 2 : LOG_CAL_HEIGHT / 3;
  }
  _ui_log_stats(container, sessions.size, totalTime);
  return true;
}

function _ui_log_stats(panel, count, total) {
  panel.find('[data-stat=num]').text(count);
  panel.find('[data-stat=unit]').text(count == 1 ? 'session' : 'sessions');
  panel.find('[data-stat=avg]').text(count ? timeIntervalStringShort(total / count) : '—');
  panel.find('[data-stat=sum]').text(timeIntervalStringShort(total));
}

function _ui_log_render_daily_change(stamp) {
  _log_daily_stamp = stamp;
  if (_ui_menu_current_menu == 'log') {
    ui_workspace_project_path(LOG_QUERY.__project);
    ui_explorer_projects();
  }
  ui_log_remember();
  let date = new Date(stamp);

  let periods = _ui_log_gen_daily_periods(
    query_generate_log_daily_tasks(LOG_QUERY, date),
    date
  ).sort((a, b) => b.from - a.from);

  let container = _log_con.find('daily');

  container.find('.title').text(_log_day_format.format(date));
  const dates = _log_con.find('.log-day-button');
  dates.filter('[aria-pressed=true]').attr('aria-pressed', 'false');
  dates.filter(`[data-day="${stamp}"]`).attr('aria-pressed', 'true');

  function stepDay(direction) {
    const next = _ui_log_shift_day(stamp, direction);
    if (!dates.filter(`[data-day="${next}"]`).length)
      _ui_log_render_calendar(_ui_log_shift_day(_log_cal_stamp, direction * dates.length), true);
    _ui_log_render_daily_change(next);
  }
  container.find('.log-prev')[0].onclick = () => stepDay(-1);
  container.find('.log-next')[0].onclick = () => stepDay(1);

  let content = container.find('.content').html('');
  content.scrollTop(0);
  if (!periods.length)
    $('<p class="log-empty"></p>').text(stamp > timestamp() ? LOG_FUTURE_MESSAGE : 'No sessions for this day.').appendTo(content);

  let total = 0;

  for (let period of periods) {
    total += period.to - period.from;

    let $p = $(document.createElement('period'));
    $p.html(
      `
      <button type="button" class="log-entry"><name></name></button>
      <button type="button" class="log-entry-time"><time></time> <i class="codicon codicon-edit" aria-hidden="true"></i></button>
      `
    );
    $p.find('name').text(period.task.name);

    let proj = period.task.project;
    if (proj) {
      const filter = $('<button type="button" class="log-project"></button>')
        .attr('aria-label', 'Filter by project ' + proj)
        .append(project_create_chip(proj))
        .appendTo($p);
      filter.click(async () => {
        await ui_log_scope_project(proj);
        ui_explorer_reveal(proj);
      });
    }

    $p.find('time').text(_log_time_format.formatRange(period.from, period.to));
    $p.find('.log-entry-time').attr({
      'aria-label': 'Edit time for ' + period.task.name + ', ' + _ui_log_fmt_range(period.from, period.to),
      title: 'Edit session time',
      'data-task': period.task.id,
      'data-start-index': period.si,
    }).click(() => ui_log_edit_time(period));
    $('<span class="log-duration"></span>').text(timeIntervalStringShort(period.to - period.from)).appendTo($p);

    $p.find('.log-entry').attr({ 'data-task': period.task.id, 'data-start-index': period.si })
      .click(() => ui_detail_open_task(period.task));
    $p.appendTo(content);
  }

  _ui_log_stats(container, periods.length, total);
}
