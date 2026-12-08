function ui_log_category_labels(task) {
  const area = area_of(task);
  const kind = kind_of(task);
  const labels = [];
  if (area) labels.push('Area · ' + area.name);
  if (kind) labels.push('Kind · ' + kind.name);
  return labels;
}

let _log_color_by = localStorage.getItem('tc_log_color_by') || 'project';

function ui_log_init_color_mode() {
  const buttons = $('.log-color-control [data-log-color]');
  function select(mode) {
    _log_color_by = mode;
    _log_con.attr('data-color-by', mode);
    buttons.each(function () {
      const selected = this.dataset.logColor == mode;
      this.classList.toggle('active', selected);
      this.setAttribute('aria-pressed', String(selected));
    });
  }
  select(_log_color_by);
  buttons.each(function () {
    this.onclick = () => {
      select(this.dataset.logColor);
      localStorage.setItem('tc_log_color_by', _log_color_by);
      for (const panel of _log_con.find('cal, daily')) ui_log_color_panel($(panel));
    };
  });
}

function ui_log_color_group(task) {
  if (_log_color_by == 'project') {
    const id = task.project && task.project != 'default' ? task.project : null;
    const { color, fontColor } = project_display_style(id);
    return { id, name: id || 'No project', color, fontColor };
  }
  const category = _log_color_by == 'area' ? area_of(task) : kind_of(task);
  const color = category?.color || '#68717a';
  return { id: category?.id ?? null, name: category?.name || 'No ' + _log_color_by,
    color, fontColor: contrastingTextColor(color) };
}

const _log_session_day = new Intl.DateTimeFormat(undefined, {
  weekday: 'short', month: 'short', day: 'numeric',
});

function ui_log_reveal_entry(period) {
  const day = midnight(period.from);
  if (_log_daily_stamp != day) _ui_log_render_daily_change(day);
  if (_log_con.find('.log-pane-switch:visible').length) _ui_log_show_pane('daily');
  const edit = [...document.querySelectorAll('daily .log-entry-time')].find(button =>
    button.dataset.task == period.task.id && +button.dataset.startIndex == period.si);
  if (edit) {
    edit.focus({ preventScroll: true });
    edit.scrollIntoView({ block: 'nearest' });
  }
}

function ui_log_group_sessions(row, periods, calendar) {
  if (!row.open || row.querySelector('.log-contributions')) return;
  const entries = $('<ul class="log-contributions">').appendTo(row);
  for (const period of periods.sort((a, b) => b.from - a.from)) {
    const item = $('<li>').appendTo(entries);
    const button = $('<button type="button">').appendTo(item);
    $('<span>').text(period.task.name).appendTo(button);
    const time = _log_time_format.formatRange(period.from, period.to);
    $('<small>').text(calendar ? _log_session_day.format(period.from) + ' · ' + time : time).appendTo(button);
    button.on('click', () => ui_log_reveal_entry(period));
  }
}

function ui_log_color_panel(panel) {
  const calendar = panel.is('cal');
  const totals = new Map();
  for (const el of panel.find('period:not(.log-draft)')) {
    const period = $(el).data('log');
    const { task, from, to } = period;
    const group = ui_log_color_group(task);
    if (!totals.has(group.id)) totals.set(group.id, { ...group, ms: 0, periods: [] });
    const total = totals.get(group.id);
    total.ms += to - from;
    total.periods.push(period);
    if (calendar) {
      el.style.backgroundColor = group.color;
      el.style.color = group.fontColor;
    } else {
      const duration = $(el).find('.log-duration');
      duration.find('.log-category').remove();
      if (_log_color_by != 'project' || !group.id) {
        $('<span class="log-category">').text(group.name).attr('title', group.name)
          .css('--category-color', group.color).prependTo(duration);
      }
    }
  }

  const details = panel.find('.log-breakdown');
  details.prop('hidden', !totals.size);
  details.find('.log-breakdown-label').text('Time by ' + _log_color_by);
  const bar = details.find('.log-distribution').empty();
  const list = details.find('.log-groups');
  const expanded = new Set(list.children('details[open]').map((_, el) => el.dataset.groupKey).get());
  list.empty();
  const sorted = [...totals.values()].sort((a, b) =>
    b.ms - a.ms || a.name.localeCompare(b.name));
  for (const { id, name, color, ms, periods } of sorted) {
    const duration = timeIntervalStringShort(ms);
    $('<span>').css({ backgroundColor: color, flexGrow: ms }).attr('title', name + ' · ' + duration).appendTo(bar);
    const key = JSON.stringify([_log_color_by, id]);
    const row = $('<details>').attr('data-group-key', key).appendTo(list);
    const summary = $('<summary>').appendTo(row);
    $('<span class="log-group-name">').text(name).css('--category-color', color).appendTo(summary);
    $('<span class="log-group-time">').text(duration).appendTo(summary);
    row.on('toggle', () => ui_log_group_sessions(row[0], periods, calendar));
    row.prop('open', expanded.has(key));
  }
}
