let _log_con;
let _log_daily_stamp;
let _log_css_inserted;

function ui_menu_select_log() {
  _log_con = $('.content-container > div.log');
  ui_log_init_color_mode();

  let target_provider = () => LOG_QUERY;
  let callback_provider = () => ui_log_render;

  if (_log_daily_stamp != null) _ui_log_rerender();
  else ui_log_render();

  if (!_log_css_inserted) {
    _log_css_inserted = true;
    document.head.insertAdjacentHTML(
      "beforeend",
      `<style>
      .content-container > div.log {
        --log-cal-height: ${LOG_CAL_HEIGHT}px;
      }
      </style>`
    );
  }

  ui_filter_update_holders(target_provider, callback_provider);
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

  // The query ends at midnight on the following Monday.
  now.setDate(now.getDate() + 7);
  query.queries[0].to = now.getTime();

  return query;
})();

LOG_QUERY = JSON.parse(JSON.stringify(LOG_DEFAULT_QUERY));

// should only be executed on initial load/query change
// date is reset after each render
// user interaction for each panel
// shouldn't trigger re-render of the entirety
async function ui_log_render() {
  console.time('Re-render log');

  await _ui_log_render_calendar();
  _ui_log_render_daily_render();

  console.timeEnd('Re-render log');
}

LOG_CAL_HEIGHT = 50 * 24; // log/zoom.js changes this with the zoom level
async function _ui_log_render_calendar(stamp, chevron) {
  const range = LOG_QUERY.queries[0];
  const start = range.from || (range.to && _ui_log_shift_day(range.to, -7)) || LOG_DEFAULT_QUERY.queries[0].from;
  const end = range.to || _ui_log_shift_day(start, 7);
  stamp = stamp ?? start;
  let diff = end - start;

  let startDate = new Date(stamp);
  let days = Math.max(1, Math.round(diff / 8.64e+7));
  let endDate = new Date(_ui_log_shift_day(stamp, days - 1));

  let container = _log_con.find('cal');
  _ui_log_editor_prepare(container, stamp);
  let daysHeader = container.find('.days-header').html('');
  let content = container.find('.content.backdrop-container').html('');

  container
    .find('.title')
    .text(startDate.toLocaleDateString() + ' - ' + endDate.toLocaleDateString());

  // if more than 6 month
  if ((diff) / 2.592e+9 > 6 && ! chevron) {
    if (!(await ui_confirm(`Calendar panel: Query range is too big (${timeIntervalStringShort(diff, 0, Infinity)}). App might freeze. Continue?`)))
      return false;
  }

  function shiftPeriod(direction) {
    _ui_log_render_calendar(_ui_log_shift_day(stamp, direction * days), true);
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

    $(`
    <day>
      <date>
        <dow>${day.toLocaleDateString(navigator.language, { weekday: 'short' })}</dow>
        ${day.getDate()}
      </date>
    </day>
   `).css('width', _width + '%').appendTo(daysHeader);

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

      $p.css('top', LOG_CAL_HEIGHT * percOfDay)
        .css('height', height)
        .attr(
          'title',
          `>>> ${period.task.name}\n` +
          `from ${new Date(period.from).toLocaleString()} ` +
          `to ${new Date(period.to).toLocaleTimeString()}.\n` +
          `Duration: ${timeIntervalString(duration)} (${timeIntervalStringShort(duration, 0, 1)})\n` +
          [`Project: ${period.task.project || 'none'}`, ...ui_log_category_labels(period.task)].join('\n')
        )
        .text(period.task.name.trim())
        .click(() => {
          ui_menu_select('home');
          ui_detail_select_task(period.task);
        })
        .appendTo(backdrop);
      _ui_log_editor_period($p, period);
    }

    $day.appendTo(content);
  }

  ui_log_color_panel(container);
  _ui_log_mark_future();

  // make gridlines
  for (let i = 0;i < 23;i++) {
    let hr = $(document.createElement('hour'))
      .css('bottom', LOG_CAL_HEIGHT - ((i + 1) * LOG_CAL_HEIGHT / 24))
      .text((i % 12 + 1) + (i > 10 ? 'pm' : 'am'))
      .appendTo(content);
  }

  if (!chevron)
    container.find('backdrop period:last-child').each(function () {
      if (isFirefox())
        this.scrollIntoView();
      else
        this.scrollIntoViewIfNeeded();
    });

  container.find('.stats num[name=num]')
    .text(sessions.size);
  container.find('.stats num[name=avg]')
    .text(timeIntervalStringShort((totalTime / sessions.size) || 0));
  container.find('.stats num[name=sum]')
    .text(timeIntervalStringShort(totalTime));
}

function _ui_log_render_daily_render() {
  let now = midnight();
  const todayVisible = _log_con.find('cal day[data-from="' + now + '"]').length;
  let daily = todayVisible ? now : _log_cal_stamp;
  _ui_log_render_daily_change(daily);
}


function _ui_log_render_daily_change(stamp) {
  _log_daily_stamp = stamp;
  const future = stamp > midnight();
  _log_con.find('.log-add-time').prop('disabled', future);
  _log_con.find('.log-save-feedback').text(future ? 'Choose today or an earlier day to add time.' : '');
  let date = new Date(stamp);

  let periods = _ui_log_gen_daily_periods(
    query_generate_log_daily_tasks(LOG_QUERY, date),
    date
  ).sort((a, b) => b.from - a.from);

  let container = _log_con.find('daily');

  container.find('.title').text(
      date.toLocaleDateString(navigator.language, { weekday: 'long' }) +
      ' ' + date.toLocaleDateString()
  );

  function stepDay(direction) {
    const next = _ui_log_shift_day(stamp, direction);
    const days = _log_con.find('cal .backdrop-container day');
    if (!days.filter('[data-from="' + next + '"]').length)
      _ui_log_render_calendar(_ui_log_shift_day(_log_cal_stamp, direction * days.length), true);
    _ui_log_render_daily_change(next);
  }
  container.find('.log-prev')[0].onclick = () => stepDay(-1);
  container.find('.log-next')[0].onclick = () => stepDay(1);

  let content = container.find('.content').html('');
  if (!periods.length && stamp > timestamp())
    $('<p></p>').text(LOG_FUTURE_MESSAGE).appendTo(content);

  let total = 0;

  for (let period of periods) {
    total += period.to - period.from;

    let $p = $(document.createElement('period')).data('log', period);
    $p.html(
      `
      <name></name>
      <div class="project"></div>
      <div class="log-session-line"></div>
      `
    );
    $p.find('name').text(period.task.name);

    let proj = period.task.project;
    if (proj && proj != 'default') {
      project_create_chip(proj)
        .click(e => {
          e.stopPropagation();
          LOG_QUERY = JSON.parse(JSON.stringify(LOG_QUERY));
          LOG_QUERY.queries[0].projects.push(proj);
          _ui_log_rerender();
        })
        .appendTo($p.find('.project'));
    }

    $p.find('.log-session-line').append(ui_log_session_actions(period),
      $('<span class="log-duration"></span>').text(timeIntervalStringShort(period.to - period.from)));

    $p.click(() => {
        ui_menu_select('home');
        ui_detail_select_task(period.task);
      })
      .appendTo(content);
  }

  ui_log_color_panel(container);
  container.find('.stats num[name=num]')
    .text(periods.length);
  container.find('.stats num[name=avg]')
    .text(timeIntervalStringShort((total / periods.length) || 0));
  container.find('.stats num[name=sum]')
    .text(timeIntervalStringShort(total));
}
