let _forecast_con;
let _forecast_mtime;
let _forecast_resize;

function ui_menu_select_forecast() {
  _forecast_con = $('.content-container > div.forecast');

  let target_provider = () => FORECAST_QUERY;
  let callback_provider = () => ui_forecast_render;

  if (_forecast_mtime != (_forecast_mtime = back.mtime))
    ui_forecast_render();

  ui_filter_update_holders(target_provider, callback_provider);
}

const FORECAST_DEFAULT_QUERY = (() => {
  let query = {
    queries: [{
      status: ["default", "start", "completed", "snoozed"], // excluding recur
      collect: ['tasks'],
    }]
  };
  // default 2 days ago to 1 month later

  let now = new Date();

  now.setHours(0, 0, 0, 0); // set to midnight

  now.setDate(now.getDate() - 2);
  query.queries[0].from = now.getTime();

  now.setDate(now.getDate() + 2);
  now.setMonth(now.getMonth() + 1);
  query.queries[0].to = now.getTime();

  return query;
})();

FORECAST_QUERY = JSON.parse(JSON.stringify(FORECAST_DEFAULT_QUERY));


// should only be executed on initial load/query change
async function ui_forecast_render() {
  console.time('Re-render forecast');

  const diff = FORECAST_QUERY.queries[0].to - FORECAST_QUERY.queries[0].from;

  // if more than 2 year
  if (2 < diff / 3.154e+10) {
    if (!(await ui_confirm(`Query range is too big ${timeIntervalStringShort(diff, 0, Infinity)}. App might freeze. Continue?`)))
      return false;
  }

  let range = [FORECAST_QUERY.queries[0].from, FORECAST_QUERY.queries[0].to];
  let [from, to] = range;

  let tasks = query_exec(FORECAST_QUERY)[0].tasks;
  let periods = _query_generate_gantt_periods(tasks, range);

  let days = Math.ceil((to - from) / 8.64e+7) + 2;
  let stress = Array(days).fill(0).map(() => []);

  for (let period of periods) {
    let task = period.task;
    let actualFrom = roundDateToNearestDay(period.actualFrom);
    let actualTo = roundDateToNearestDay(period.to);
    let cappedDays = Math.floor((period.from - actualFrom) / 8.64e+7);
    let days = Math.floor((actualTo - actualFrom) / 8.64e+7) + 1;
    let stressPerDay = ((task.weight) * (task_calc_proj_aware_priority(task))) / days / 5 / 5;

    let startIndex = Math.floor((period.from - from) / 8.64e+7);

    stress[startIndex].push(cappedDays * stressPerDay);
    for (let index = cappedDays; index < days && index + startIndex - cappedDays < stress.length; index++) {
      stress[index + startIndex - cappedDays].push(stressPerDay);
    }

    let prev = 0;
    for (let log of task.log) {
      if (log.type == 'progress' && log.progress) {
        let time = roundDateToNearestDay(log.time).getTime();
        if (time < period.from) {
          stress[startIndex].push(stressPerDay * days * (prev - log.progress) / 100);
          prev = log.progress;
        } else if (time < period.to && time > period.from) {
          let index = Math.floor((time - from) / 8.64e+7);
          stress[index].push(0.2 * stressPerDay * days * (prev - log.progress) / 100);
          stress[index + 1].push(0.8 * stressPerDay * days * (prev - log.progress) / 100);
          prev = log.progress;
        }
      }
    }

    if (period.to < to) {
      let endIndex = Math.floor((period.to - from) / 8.64e+7);
      stress[endIndex].push(0.2 * stressPerDay * days * (prev - 100) / 100);
      stress[endIndex + 1].push(0.8 * stressPerDay * days * (prev - 100) / 100);
    }
  }

  let data = [];
  let j = 0;
  let sum = 0;
  let now = midnight();

  for (let i = new Date(from);j < stress.length;i.setDate(i.getDate() + 1) && j++) {
    sum += stress[j].reduce((a, b) => a + b, 0);

    let total = NaN;

    if (i < now + 8.64e+7) {
      let periods = query_generate_log_daily_periods(tasks, i);
      total = 0;
      for (let period of periods) {
        total += (period.to - period.from) / 3.6e+6; // hours
      }
    }

    data.push({ date: new Date(i), 'stress level': sum, 'hours spent': total });
  }

  let chart = d3_timeseries()
            .addSerie(
              data,
              { x:'date', y: 'hours spent' },
              { interpolate: 'monotone', color: '#d5d5d5' }
            )
            .addSerie(
              null,
              { x:'date', y: 'stress level' },
              { interpolate: 'monotone', color: '#db4437' }
            );

  _forecast_resize?.disconnect();
  _forecast_con.find('.forecast-container').html(`
    <b>Relative stress (red) and hours tracked (grey)</b>
    <div id="forecastGraph"></div>
  `);
  const graph = document.getElementById('forecastGraph');
  _forecast_resize = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (width > 0 && height > 0) {
      graph.replaceChildren();
      chart.width(width).height(height)('#forecastGraph');
    }
  });
  _forecast_resize.observe(graph);
  console.timeEnd('Re-render forecast');
}
