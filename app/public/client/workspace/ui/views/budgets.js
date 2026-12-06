let _trackers_con;
let _trackers_list;
let _trackers_mtime;
let _trackers_queried_tasks;

let _trackers_table_stats;

function ui_menu_select_trackers() {
  if (back.data._tele)
    back.data._tele.trackers = new Date().getTime();

  _trackers_con = $('.content-container > div.trackers');
  _trackers_list = $('.content-container > div.trackers .trackers-list');

  if (_trackers_mtime != back.mtime)
    _ui_trackers_rerender();

  _ui_trackers_update_graphs(); // task list haven't changed but duration may change
  _ui_trackers_summary_table();
}

function _ui_trackers_update_graphs() {
  const trackers = back.data?.trackers || [];

  for (let i = 0; i < trackers.length; i++) {
    _ui_trackers_gen_graphs(trackers[i], i);
  }
}

function _ui_trackers_rerender() {
  _ui_trackers_data_fetch();

  _trackers_table_stats = new Map();

  const trackers = back.data?.trackers || [];

  // set as tainted for removal
  _trackers_list.children('tracker').addClass('tainted');

  for (let i = 0;i < trackers.length;i++) {
    const tracker = trackers[i];

    // reuse existing element
    let ele = _trackers_list.children(`tracker[data-index="${i}"]`)
      .first().removeClass('tainted');

    // or create new
    if (!ele.length) {
      ele = _trackers_con.find('tracker.template').clone().appendTo(_trackers_list);

      _ui_trackers_add_tooltips(ele);
    }

    ele.attr('data-index', i.toString()).removeClass('template');

    ele.find('.fa-chevron-up')[0].onclick = () => {
      tracker_reorder(i, _ui_keydown_shift ? -1 : i - 1);
      _trackers_mtime = null;
      ui_menu_select_trackers();
    };
    ele.find('.fa-chevron-down')[0].onclick = () => {
      tracker_reorder(i, _ui_keydown_shift ? back.data.trackers.length : i + 1);
      _trackers_mtime = null;
      ui_menu_select_trackers();
    };
    ele.find('.fa-trash')[0].onclick = () => {
      tracker_delete(i);
      _trackers_mtime = null;
      ui_menu_select_trackers();
    };

    function __gen_onchange(ele, validate, callback) {
      ele[0].onkeyup = () => {
        try {
          if (validate(ele[0].value || '')) {
            ele[0].setCustomValidity("");
            return true;
          }
        } catch (_) { }

        ele[0].setCustomValidity("Invalid pattern.");
        return false;
      };

      ele[0].onchange = () => {
        if (!ele[0].onkeyup()) return false;

        callback(ele[0].value || '');

        _ui_trackers_signal_changed(tracker, i);
      };
    }

    const nameInput = ele.find('input[name="name"]');
    nameInput.val(tracker.name);
    const projectInput = ele.find('input[name="project"]');
    projectInput.val(tracker.projectRegex);
    const startInput = ele.find('input[name="from"]');
    startInput.val(tracker.start);
    const endInput = ele.find('input[name="to"]');
    endInput.val(tracker.end);
    const durInput = ele.find('input[name="duration"]');
    durInput.val(tracker.duration);
    const typeSelect = ele.find('select[name="type"]');
    typeSelect.val(tracker.type);

    __gen_onchange(
      nameInput,
      () => true,
      (val) => {
        tracker.name = val;
      }
    );
    __gen_onchange(
      projectInput,
      (val) => fzy_compile(val),
      (val) => {
        tracker.projectRegex = val;
      }
    );
    __gen_onchange(
      startInput,
      (val) => tracker_parse_smart_date(val) > 0,
      (val) => {
        tracker.start = val;
      }
    );
    __gen_onchange(
      endInput,
      (val) => tracker_parse_smart_date(val) > 0,
      (val) => {
        tracker.end = val;
      }
    );
    __gen_onchange(
      durInput,
      (val) => parse_smart_duration(val) > 0,
      (val) => {
        tracker.duration = val;
      }
    );
    __gen_onchange(
      typeSelect,
      () => true,
      (val) => {
        tracker.type = val;
      }
    );
  }

  // remove unused elements
  _trackers_list.children('tracker.tainted').remove();
}

function _ui_trackers_summary_table() {
  if (!_trackers_table_stats)
    return;

  const con = _trackers_con.find('.trackers-summary tbody');

  con.html('');

  for (const [index, stat] of _trackers_table_stats) {
    const {
      tracker,
      total, remaining, percThrough,
      rateCurrent, rateRequired, deltaColor,
      workingUnit, periodUnit
    } = stat;

    const actualTotal = remaining + total;

    const percUsed = Math.min(1, Math.max(0, 1 - remaining / actualTotal));

    const tr = $('<tr></tr>');

    function measure(value, unit, unavailable) {
      const cell = $('<td/>');
      if (Number.isFinite(value))
        return cell.append(value.toFixed(1), $('<br>'), ' ' + unit);
      const reason = stat.unavailable || unavailable;
      return cell.text('—').attr({ 'aria-label': reason, title: reason });
    }

    tr.append($('<td/>').text(tracker.name));
    tr.append($('<td/>').text(tracker.type.toUpperCase()));
    const unit = workingUnit?.s;
    const rateUnit = unit + '/' + periodUnit?.s;
    tr.append(measure(total, unit), measure(remaining, unit));
    tr.append(measure(rateCurrent, rateUnit, 'The period has not started.').css('color', deltaColor || 'inherit'));
    tr.append(measure(rateRequired, rateUnit, 'The period has ended.'));

    tr.click(() => {
      const tracker = _trackers_list.children(`tracker[data-index="${index}"]`);
      tracker[0].scrollIntoView(true);
      tracker.addClass('blinked');
      setTimeout(() => {
        tracker.removeClass('blinked');
      }, 200);
    });

    const backgrounds = [];

    if (percUsed > 0 && percUsed <= 1) {
      backgrounds.push(
        `linear-gradient(90deg, var(--task-progress-done-bg) ${percUsed * 100}%,
                                var(--task-progress-sep-bg) ${percUsed * 100}%,
                                var(--task-progress-sep-bg) calc(${percUsed * 100}% + 1px),
                                var(--task-progress-bg) calc(${percUsed * 100}% + 1px),
                                var(--task-progress-bg) 100%)`
      );
    }

    if (percThrough > 0 && percThrough <= 1) {
      const color = tracker.type == 'limit' ?
        'rgba(200, 50, 50, 0.5)' :
        'rgba(50, 200, 50, 0.5)';
      backgrounds.push(
        `linear-gradient(90deg, rgba(0, 0, 0, 0) ${percThrough * 100}%,
                                ${color} ${percThrough * 100}%,
                                ${color} calc(${percThrough * 100}% + 2px),
                                rgba(0, 0, 0, 0) calc(${percThrough * 100}% + 2px),
                                rgba(0, 0, 0, 0) 100%)`
      );
    }

    tr.css('background-image', backgrounds.join(", "));

    con.append(tr);
  }
}

function _ui_trackers_signal_changed(tracker, index) {
  back.set_dirty();

  _trackers_mtime = null;
  _ui_trackers_data_fetch();

  _ui_trackers_gen_graphs(tracker, index);
  _ui_trackers_summary_table();
}

function _ui_trackers_add() {
  tracker_add(tracker_new());
  _trackers_mtime = null;

  _ui_trackers_rerender();
  _ui_trackers_update_graphs();
  _ui_trackers_summary_table();
}

function _ui_trackers_gen_graphs(tracker, index) {
  const { from, to, tasks } = _trackers_queried_tasks[index];
  let budget = parse_smart_duration(tracker.duration);
  const row = _trackers_list.find(`tracker[data-index="${index}"]`);
  if (!(to > from && from > 0) || !tracker.duration || !Number.isFinite(budget)) {
    const unavailable = 'Set a valid date range and duration to see tracker rates.';
    row.find('.budget-chart, .rate-chart').each((_, chart) => {
      if (chart.data) Plotly.purge(chart);
      chart.textContent = '';
    });
    row.find('.budget-chart').text(unavailable);
    _trackers_table_stats.set(index, { tracker, unavailable });
    return;
  }
  if (!row.find('.budget-chart')[0].data) row.find('.budget-chart').empty();
  const periods = query_generate_log_periods(tasks, from, to);

  const clock = timestamp();
  const todayEnd = midnight(tomorrow()) - 1;
  const useWholeDay = to - from >= 86400000 - 1 && from <= clock && to - todayEnd > 1000;
  const now = Math.max(+from, Math.min(+to, useWholeDay ? todayEnd : clock));

  const isLimit = tracker.type == 'limit';

  let total = 0;

  for (const p of periods) {
    total += p.to - p.from;
  }

  const percThrough = (now - from) / (to - from);

  // ========================== budget chart ==========================

  let workingUnit;

  // select appropriate time unit:
  for (let x of [
    { s: 's', l: 'Seconds', min: 0, val: 1000 },
    { s: 'min', l: 'Minutes', min: 60 * 1000, val: 60 * 1000 },
    { s: 'hr', l: 'Hours', min: 180 * 60 * 1000, val: 60 * 60 * 1000 },
  ]) {
    if (budget >= x.min || x.min == 0) {
      workingUnit = x;
    }
  }

  budget /= workingUnit.val;
  total /= workingUnit.val;
  const remaining = budget - total;

  const shouldBe = percThrough * budget;

  Plotly.react(
    _trackers_list.find(`tracker[data-index="${index}"] .budget-chart`)[0],
    [
      {
        type: "indicator",
        mode: "number+gauge+delta",
        value: total,
        domain: { x: [0, 1], y: [0, 1] },
        delta: {
          reference: shouldBe, position: "top",
          increasing: { color: isLimit ? "red" : "green" },
          decreasing: { color: isLimit ? "green" : "red" },
        },
        title: {
          text:
            `<b>${isLimit ? "Limit" : "Goal"}</b>` +
            `<br><span style='font-size:0.9em'>${workingUnit.l}</span>`,
          font: { size: 18 }
        },
        gauge: {
          shape: "bullet",
          axis: { range: [0, Math.max(budget, total)] },
          threshold: {
            line: {
              color: isLimit ? "red" : "green",
              width: 2,
              gradient: { yanchor: "vertical" }
            },
            thickness: 1.5,
            value: shouldBe
          },
          bgcolor: "rgba(255, 255, 255, 0)",
          steps: [
            { range: [0, budget * 0.45], color: isLimit ? "green" : "red" },
            { range: [budget * 0.45, budget * 0.85], color: "yellow" },
            { range: [budget * 0.85, budget], color: isLimit ? "red" : "green" },
          ],
          bar: { color: "darkblue" }
        }
      }
    ],
    {
      height: Math.ceil(Math.min(240, 0.7 * window.innerWidth)),
      title: `${new Date(from).toLocaleDateString()} to ${new Date(to).toLocaleDateString()}`,
      margin: { t: 100, l: 85, b: 80, r: 0, autoexpand: true }
    },
    { responsive: true }
  );

  // ========================== rate chart ==========================

  /*if (to - now <= 86400000 && now <= to)
    now = new Date();*/

  let periodTotal = to - from;
  let periodPassed = now - from;
  let periodRemaining = to - now;

  let periodUnit;

  for (let x of [
    { s: 'hr', min: 0, val: 3600000 },
    { s: 'd', min: 86400000, val: 86400000 },
    { s: 'wk', min: 86400000 * 7, val: 86400000 * 7 },
    { s: 'mo', min: 86400000 * 30.4375, val: 86400000 * 30.4375 },
  ]) {
    if (Math.min(periodTotal / 6, periodRemaining) >= x.min || x.min == 0) {
      periodUnit = x;
    }
  }

  periodTotal /= periodUnit.val;
  periodPassed /= periodUnit.val;
  periodRemaining /= periodUnit.val;

  const rateExpected = budget / periodTotal;
  const rateCurrent = periodPassed > 0 ? total / periodPassed : null;
  const rateRequired = periodRemaining > 0 ? Math.max(remaining / periodRemaining, 0) : null;
  const eta = rateCurrent > 0 ? Math.max(remaining, 0) / rateCurrent : null;
  const delta = rateCurrent != null && rateRequired != null ? rateCurrent - rateRequired : null;
  const deltaColor = !delta ? 'inherit' : (delta > 0) == isLimit ? 'red' : 'green';
  const gaugeMax = Math.max(rateRequired * 1.1, rateCurrent * 1.25, rateExpected, 1);

  Plotly.react(
    _trackers_list.find(`tracker[data-index="${index}"] .rate-chart`)[0],
    [
      {
        type: "indicator",
        mode: "gauge",
        value: rateCurrent,
        visible: rateCurrent != null,
        domain: { x: [0, 1], y: [0, 1] },
        title: {
          text: `<b>Current Rate</b><br>` +
            (eta != null && rateRequired != null ?
            `<span style='font-size: 0.8em;color: ${eta > periodRemaining ?
              (isLimit ? "green" : "red") : (isLimit ? "red" : "green")
            }'> ETA: ${eta.toFixed(1)} ${periodUnit.s}</span>` : ''),
        },
        gauge: {
          axis: { range: [0, gaugeMax] },
          threshold: {
            line: {
              color: "black",
              width: 2,
              gradient: { yanchor: "vertical" }
            },
            thickness: 1.5,
            value: rateExpected
          },
          bgcolor: "rgba(255, 255, 255, 0)",
          steps: rateRequired == null ? [] : [
            { range: [0, rateRequired * 0.45], color: isLimit ? "green" : "red" },
            { range: [rateRequired * 0.45, rateRequired], color: "yellow" },
            { range: [rateRequired, gaugeMax], color: isLimit ? "red" : "green" },
          ],
          bar: { color: "darkblue" }
        }
      }
    ],
    {
      height: Math.ceil(Math.min(200, 0.7 * window.innerWidth)),
      margin: { l: 20, b: 20, t: 80, r: 20, autoexpand: true },
      title: {
        text:
          `<br><span style="font-size: 1.5em;">` +
          `${rateCurrent == null ? '—' : rateCurrent.toFixed(2)}</span><br>` +
          `<span style="font-size: 0.9em;">` +
          `${rateCurrent == null ? 'Period has not started' : workingUnit.s + '/' + periodUnit.s}</span><br>` +
            `<span style="color: ${deltaColor};font-size: 0.9em;">` +
          (delta ?
            `${delta > 0 ? '▲' : '▼'}${Math.abs(delta).toFixed(2)}` :
            (rateRequired == null ? 'Period ended' : delta === 0 ? 'On pace' : '')) + '</span>',
        font: { size: 18 },
        yanchor: "bottom",
        yref: "paper",
        y: 0.55
      }
    },
    { responsive: true }
  );

  _trackers_list.find(`tracker[data-index="${index}"] svg.main-svg`)
    .addClass('force-transparent-bg');

  _trackers_table_stats.set(index, {
    tracker,
    total, remaining, workingUnit, percThrough,
    periodTotal, periodPassed, periodRemaining, periodUnit,
    rateExpected, rateCurrent, rateRequired, delta, deltaColor,
  });
}

function _ui_trackers_data_fetch() {
  if (_trackers_mtime == (_trackers_mtime = back.mtime) && _trackers_queried_tasks?.length)
    return;

  _trackers_queried_tasks = tracker_exec_query();

  // placeholder for invalids, just in case we don't cause nullptr errors
  for (let result of _trackers_queried_tasks) {
    result.tasks = result.tasks || [];
  }
}

function _ui_trackers_add_tooltips(trackerEle) {
  trackerEle.find('label[name="project"]').attr('data-tooltip',
    'This is the same Glob Pattern used in Filters. ' +
    'Pattern matching recognizes the "." character as a delimiter of hierarchy. ' +
    'Use "\\v" prefix for Regex mode. For example:\n\n' +
    `Filtering "school.*" matches:\n` +
    `  a. school.lecture\n` +
    `  b. school.mse1500.hw\n` +
    `  c. school.mse1500.class project.meetings\n` +
    `  d. abc school 123.def\n` +
    `Filtering "school*" matches all of the above plus:\n` +
    `  a. school\n` +
    `  b. school 123\n` +
    `Filtering "..hw*" matches:\n` +
    `  a. school.mse1500.hw\n` +
    `  b. school.cs1100.hw.123\n` +
    `  c. work.hardware.123'`
  );
  trackerEle.find('label[name="from"], label[name="to"]').attr('data-tooltip',
    'Smart dates are dates that are dynamically evaluated relative to the ' +
    'current time. Valid examples include:\n' +
    '  - javascript:/*js code */\n' +
    '  - @iso-week-offset(/*week offset*/)\n' +
    '  - @iso-week-offset(1 /*start of next week*/)\n' +
    '  - @iso-week-offset\n' +
    '  - now\n' +
    '  - today\n' +
    '  - next week\n' +
    '  - last year\n' +
    '  - the 15th\n' +
    '  - next Tuesday\n' +
    '  - 3pm Wednesday\n' +
    '  - in 30 minutes\n' +
    '  - in half a year\n' +
    '  - five years ago\n' +
    '  - yesterday at 4pm\n' +
    '  - half an hour ago\n' +
    '  - an hour from now\n' +
    '  - 6:30pm in three days\n' +
    '  - the 4th of July\n' +
    '  - next week Thursday\n' +
    '  - the end of February\n' +
    '  - two weeks from today\n' +
    '  - the end of next week\n' +
    '  - next Saturday at 10am\n' +
    '  - the first day of 2013\n' +
    '  - four days after Monday\n' +
    '  - March 15th of last year\n' +
    '  - two days after tomorrow\n' +
    '  - the last day of February\n' +
    '  - Sunday, January 15th 2012\n' +
    '  - the beginning of this month\n' +
    '  - the 2nd Tuesday of November\n' +
    '  - 5-2002\n' +
    '  - 8/25/1978\n' +
    '  - 8-25-1978\n' +
    '  - 8.25.1978\n' +
    '  - 2012-12-31\n' +
    '  - 2016-Mar-18\n' +
    '  - 22 August\n' +
    '  - April 2012\n' +
    '  - June 3rd, 2005\n' +
    '  - 1 Dec. 2016\n' +
    '  - 17760523T024508+0830\n' +
    '  - 1997-07-16T19:20:30+01:00\n' +
    '  - 08-25-1978 11:42:32.488am\n' +
    '  - Wed, 03 Jul 2008 08:00:00 EST'
  );
  trackerEle.find('label[name="duration"]').attr('data-tooltip',
    `This function accepts pretty much any input formats that may be interpreted ` +
    `as duration, including ISO Durations (e.g. T10h40m), ISO timestamps ` +
    `(e.g. 2022-10-14 10:40), and both short and long hand representations ` +
    `(e.g.  "2 days 4hr 1m"). When using short or long hand representations, ` +
    `order doesn't matter and duplicate units are summed.`
  );

  ui_tooltips_init(trackerEle);
}
