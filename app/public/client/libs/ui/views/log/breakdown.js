function ui_log_category_labels(task) {
  const area = area_of(task);
  const kind = kind_of(task);
  const labels = [];
  if (area) labels.push('Area · ' + area.name);
  if (kind) labels.push('Kind · ' + kind.name);
  return labels;
}

function ui_log_day_breakdown(panel, periods) {
  const details = panel.find('.log-breakdown');
  const groups = details.find('.log-breakdown-groups').empty();
  for (const [title, classify, unassigned] of [
    ['Area', area_of, 'No area'],
    ['Kind', kind_of, 'No kind'],
  ]) {
    const totals = new Map();
    for (const { task, from, to } of periods) {
      const category = classify(task);
      totals.set(category, (totals.get(category) || 0) + to - from);
    }
    const other = totals.get(null);
    totals.delete(null);
    if (!totals.size) continue;
    const rows = [...totals].sort(([a, aMs], [b, bMs]) => bMs - aMs || a.name.localeCompare(b.name));
    if (other) rows.push([null, other]);

    const section = $('<section>').appendTo(groups);
    $('<h4>').text(title).appendTo(section);
    const list = $('<dl>').appendTo(section);
    for (const [category, ms] of rows) {
      const label = $('<dt>').text(category?.name ?? unassigned).appendTo(list);
      if (category?.color) label[0].style.setProperty('--category-color', category.color);
      $('<dd>').text(timeIntervalStringShort(ms)).appendTo(list);
    }
  }
  details.prop('hidden', !groups.children().length);
}
