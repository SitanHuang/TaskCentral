/*
 * Stacked bars of time per kind over recent periods, drawn with Plotly (which
 * the app already loads for the treemap). Clicking a bar picks its period.
 */

// choices for how many periods the chart shows, per scope
const PLAN_CHART_COUNTS = { day: [7, 14, 30], week: [8, 12, 26], month: [6, 12, 24] };

function plan_chart_count(scope) {
  const saved = +localStorage['plan_chart_' + scope];
  return PLAN_CHART_COUNTS[scope].includes(saved) ? saved : PLAN_CHART_COUNTS[scope][0];
}

function _ui_plan_chart_label(period) {
  const d = new Date(period.from);

  if (period.scope == 'month')
    return d.toLocaleDateString(navigator.language, { month: 'short' });
  if (period.scope == 'day')
    return d.toLocaleDateString(navigator.language, { weekday: 'narrow', day: 'numeric' });
  return (d.getMonth() + 1) + '/' + d.getDate();
}

/**
 * Draws into `el` the periods ending at the later of the current period and
 * `selected`, or the days of a custom period. `onPick(period)` gets clicks.
 */
function ui_plan_chart_render(el, selected, onPick) {
  let periods;

  if (selected.scope == 'custom') {
    periods = plan_period_days(selected);
  } else {
    const current = plan_period(selected.scope, timestamp());
    const last = selected.from > current.from ? selected : current;
    periods = plan_period_list(last, plan_chart_count(selected.scope));
  }

  const series = plan_kind_series(periods);
  const labels = periods.map(_ui_plan_chart_label);
  const style = getComputedStyle(document.body);
  const text = style.getPropertyValue('--text-sec-color').trim() || '#666';

  const traces = series.map(({ kind, values }) => ({
    type: 'bar',
    name: kind?.name || 'Unlabeled',
    x: labels,
    y: values.map(ms => ms / 3.6e6),
    marker: {
      color: kind?.color || style.getPropertyValue('--panel-sec-bg').trim() || '#ddd',
      // the selected period stands out against the others
      opacity: periods.map(p => (selected.scope == 'custom' || p.key == selected.key) ? 1 : 0.45),
    },
    hovertemplate: '%{fullData.name}: %{y:.1f}h<extra></extra>',
  }));

  Plotly.newPlot(el, traces, {
    barmode: 'stack',
    height: 140,
    margin: { l: 32, r: 4, t: 6, b: 22 },
    paper_bgcolor: 'transparent',
    plot_bgcolor: 'transparent',
    font: { family: 'Roboto, sans-serif', size: 11, color: text },
    showlegend: false,
    bargap: 0.25,
    xaxis: { fixedrange: true, type: 'category' },
    yaxis: { fixedrange: true, ticksuffix: 'h', gridcolor: 'rgba(128, 128, 128, 0.2)', nticks: 4 },
  }, { displayModeBar: false, responsive: true });

  el.on('plotly_click', data => onPick(periods[data.points[0].pointIndex]));
}
