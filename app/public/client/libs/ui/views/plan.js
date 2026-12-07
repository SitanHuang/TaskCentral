/*
 * Planning boards. PlanBoard draws a box per area for each period, with the
 * tasks planned in it, and handles dragging tasks between boxes. Two views
 * build on it:
 *
 * - PlanView, the Plan tab: the backlog (Home's list) and gone quiet on the
 *   left, and the selected period and the next one on the right.
 * - HomePlanPane, Home's right pane when no task is open, with periods stacked
 *   above one another and Home's list as the backlog.
 *
 * Dragging a task into a box plans it for that period and moves it to that
 * area; dragging it back to a list unplans it. On touch screens the move icon
 * opens a menu instead. Also the notice on Home when a plan carried over.
 */

const PLAN_SCOPE_NAMES = { day: 'Day', week: 'Week', month: 'Month', custom: 'Custom' };
const PLAN_RELATIVE_NAMES = {
  day: ['Yesterday', 'Today', 'Tomorrow'],
  week: ['Last week', 'This week', 'Next week'],
  month: ['Last month', 'This month', 'Next month'],
};

let _plan_view;

/** the task being dragged, shared by the boards and Home's list: { id, from, ghost } */
let _plan_drag = null;

function ui_menu_select_plan() {
  _plan_view = _plan_view || new PlanView($('.content-container > div.plan'));

  plan_carry_forward();
  _plan_view.showStoredPeriod();
}

/** opens the Plan tab on a period (default: the current one) of a scope */
function ui_plan_open(scope, anchor = timestamp(), customKey = null) {
  ui_menu_select('plan');
  _plan_view.set({ scope, anchor, customKey, pane: null });
}

function _ui_plan_hours(ms) {
  return ms >= 60000 ? timeIntervalStringShort(ms) : '0h';
}

function _ui_plan_relative_name(period) {
  if (period.scope == 'custom') return plan_period_label(period);

  const current = plan_period(period.scope, timestamp());
  for (let i = -1; i <= 1; i++)
    if (plan_shift(current, i).key == period.key)
      return PLAN_RELATIVE_NAMES[period.scope][i + 1];

  return plan_period_label(period);
}

function _ui_plan_is_current(period) {
  return period.scope != 'custom' && period.key == plan_period(period.scope, timestamp()).key;
}

/** starts a drag from any list; `from` is the column index of a board, if any */
function ui_plan_drag_start(e, id, from = null, ghost = false) {
  _plan_drag = { id, from, ghost };
  e.originalEvent.dataTransfer.setData('text/plain', id);
  e.originalEvent.dataTransfer.effectAllowed = 'move';
  e.currentTarget.classList.add('board-dragging');
  $('.board').addClass('board-is-dragging');
}

$(document).on('dragend', () => {
  _plan_drag = null;
  $('.board-is-dragging').removeClass('board-is-dragging');
  $('.board-drag-over').removeClass('board-drag-over');
  $('.board-dragging').removeClass('board-dragging');
});

// =========================================
//              Shared board
// =========================================

class PlanBoard extends View {
  constructor(root, state = {}) {
    super(root, Object.assign({
      worked: localStorage.plan_show_worked == '1', // show unplanned work in boxes
      adding: null,       // "column:area" of the box with an open add input
      moving: null,       // { id, from, top, left } while the move menu is open
    }, state));

    this.bindDrag();
  }

  showStoredPeriod() {
    const scope = localStorage.plan_scope || 'week';
    const customKey = localStorage.plan_custom_key || null;
    if (scope != this.state.scope || customKey != this.state.customKey)
      Object.assign(this.state, { scope, customKey, anchor: null, pane: null, adding: null, moving: null });
    this.render();
  }

  columns() {
    const { scope, anchor, customKey } = this.state;

    if (scope == 'custom') {
      const key = plan_get(customKey) ? customKey : plan_custom_list()[0]?.key;
      return key ? [plan_custom_period(key)] : [];
    }

    const first = plan_period(scope, anchor ?? timestamp());
    return [first, plan_shift(first, 1)];
  }

  scope() {
    return this.state.scope == 'custom' ? 'week' : this.state.scope;
  }

  scopeTemplate() {
    return html`
      <div class="plan-seg">
        ${Object.entries(PLAN_SCOPE_NAMES).map(([scope, name]) => html`
          <button class="pure-button ${scope == this.state.scope ? 'active' : ''}"
            data-action="setScope" aria-pressed="${String(scope == this.state.scope)}" data-arg="${scope}">${name}</button>`)}
      </div>`;
  }

  customNavTemplate(period) {
    const list = plan_custom_list();
    return html`
      <div class="plan-nav pure-form">
        ${list.length ? html`
          <select data-change="pickCustom" aria-label="Custom plan">
            ${list.map(p => html`<option value="${p.key}" ${p.key == period?.key ? raw('selected') : ''}>${p.name}</option>`)}
          </select>` : ''}
        <button type="button" class="pure-button" data-action="newCustom"
            title="New custom plan" aria-label="New custom plan"><i class="fa fa-plus" aria-hidden="true"></i></button>
        ${period ? html`
          <button type="button" class="pure-button" data-action="editCustom"
            title="Rename or change dates" aria-label="Rename or change dates"><i class="fa fa-pen" aria-hidden="true"></i></button>
          <button type="button" class="pure-button" data-action="deleteCustom"
            title="Delete this plan" aria-label="Delete this plan"><i class="fa fa-trash" aria-hidden="true"></i></button>` : ''}
      </div>`;
  }

  setScope(scope) {
    localStorage.plan_scope = scope;
    this.set({ scope, anchor: null, pane: null, adding: null, moving: null });
  }

  selectCustom(customKey) {
    if (customKey)
      localStorage.plan_custom_key = customKey;
    else
      localStorage.removeItem('plan_custom_key');
    this.set({ customKey, pane: null, moving: null, adding: null });
  }

  pickCustom(_, select) {
    this.selectCustom(select.value);
  }

  async newCustom() {
    const name = await ui_prompt('Plan name (e.g., China trip):');
    if (!name?.trim()) return;

    const range = await _ui_plan_prompt_range();
    if (!range) return;

    this.selectCustom(plan_custom_new(name.trim(), ...range));
  }

  async editCustom() {
    const plan = plan_get(this.columns()[0].key);

    const name = await ui_prompt('Plan name:', plan.name);
    if (name === null) return;
    if (name.trim()) plan.name = name.trim();

    const range = await _ui_plan_prompt_range(plan);
    if (range) [plan.from, plan.to] = range;

    back.set_dirty();
    this.render();
  }

  async deleteCustom() {
    const key = this.columns()[0].key;

    if (!await ui_confirm(`Delete the plan "${plan_get(key).name}"? Tasks stay as they are.`))
      return;

    plan_delete(key);
    this.selectCustom(plan_custom_list()[0]?.key);
  }

  /** the column (index) whose plan holds a task, if any */
  columnOf(taskId, columns = this.columns()) {
    const i = columns.findIndex(p => plan_tasks(plan_get(p.key)).includes(taskId));
    return i < 0 ? null : i;
  }

  openTask(task) {
    ui_menu_select('home');
    ui_detail_select_task(task);
  }

  // ------------------------- templates -------------------------

  /** column heads and boxes for the `shown` column indices, laid out on a grid */
  gridTemplate(columns, shown = columns.map((_, i) => i)) {
    const plans = columns.map(p => plan_tasks(plan_get(p.key))
      .map(id => back.data.tasks[id]).filter(t => t));
    const reviews = columns.map((p, i) => shown.includes(i) && p.from <= timestamp() ? plan_review(p) : null);

    // the hint about dragging goes on the first column without a plan
    this.hintCol = columns.findIndex(p => plan_is_empty(plan_get(p.key)));

    // one row per area, and one for planned tasks without an area
    const rows = area_list().map(a => a.id);
    if (shown.some(i => plans[i].some(t => !area_of(t))))
      rows.push(null);

    return html`
      <div class="board-grid" style="--board-cols: ${shown.length}">
        ${shown.map(i => this.columnHeadTemplate(columns[i], i, reviews[i]))}
        ${rows.map(areaId => shown.map(i => this.boxTemplate(i, area_get(areaId),
          plans[i].filter(t => (area_of(t)?.id || null) == areaId), reviews[i],
          this.state.worked ? this.unplannedWork(reviews[i], plans[i], areaId) : [])))}
      </div>`;
  }

  /** tasks that got time in a period's area without being planned, most first */
  unplannedWork(review, planned, areaId) {
    if (!review) return [];

    // streams are kept off the board
    const ids = new Set(planned.map(t => t.id));
    return [...review.byTask.entries()]
      .filter(([t]) => !t.stream && !ids.has(t.id) && (area_of(t)?.id || null) == areaId)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([t]) => t);
  }

  hintText() {
    return 'Drag tasks from the backlog into an area to plan them.';
  }

  columnHeadTemplate(period, i, review) {
    const carried = plan_carried(plan_get(period.key)).length;

    return html`
      <div class="board-col-head" data-col="${i}">
        <div>
          <b>${period.scope == 'custom' ? plan_period_label(period) : _ui_plan_relative_name(period)}</b>
          <small>${period.scope == 'custom' ?
            `${new Date(period.from).toLocaleDateString()} – ${new Date(period.to - 1).toLocaleDateString()}` :
            plan_period_label(period)}</small>
          ${review ? html`<span class="board-total"
            title="${_ui_plan_hours(review.planned)} of it on planned tasks">${_ui_plan_hours(review.total)}${_ui_plan_is_current(period) ? ' so far' : ''}</span>` : ''}
        </div>
        ${review?.total ? html`
          <div class="board-kinds">
            ${review.kinds.map(({ kind, ms }) => html`
              <span style="flex: ${ms}; background: ${kind?.color || 'var(--hairline)'}"
                title="${kind?.name || 'Unlabeled'}: ${_ui_plan_hours(ms)}"></span>`)}
          </div>
          <div class="board-kind-names">
            ${review.kinds.map(({ kind, ms }) => html`<span>${kind?.name || 'Unlabeled'} ${_ui_plan_hours(ms)}</span>`)}
          </div>` : ''}
        ${carried ? html`<div class="plan-hint">${carried} carried over from the ${period.scope} before.</div>` :
          i === this.hintCol ? html`<div class="plan-hint proMode-hide">${this.hintText()}</div>` : ''}
      </div>`;
  }

  boxTemplate(i, area, tasks, review, unplanned = []) {
    const cell = `${i}:${area?.id || ''}`;
    const hours = review?.byArea.get(area?.id || null) || 0;
    const share = review?.total ? 100 * hours / review.total : 0;
    const percent = Math.round(share * 10) / 10;
    const allocation = review?.total ? `${percent}% of tracked time in this period` : 'No time tracked in this period';

    return html`
      <div class="plan-card board-box" data-col="${i}" data-box="${cell}">
        <div class="board-box-head" title="${allocation}">
          <span class="dot" style="background: ${area?.color || 'transparent'}"></span>
          <span class="name">${area?.name || 'No area'}</span>
          ${hours ? html`<span class="hours">${_ui_plan_hours(hours)}</span>` : ''}
          ${area ? html`<i class="fa fa-plus" data-action="startAdd" data-arg="${cell}" title="Add a task here"></i>` : ''}
          <span class="board-area-share" role="meter" aria-label="${area?.name || 'No area'} share of tracked time"
            aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" aria-valuetext="${allocation}">
            <span style="width: ${share}%; background: ${area?.color || 'var(--text-sec-color)'}"></span>
          </span>
        </div>
        ${tasks.map(t => html`<div class="plan-task" data-task="${t.id}" data-play="1" data-move="1"
          data-hours="${review ? review.byTask.get(t) || 0 : ''}"></div>`)}
        ${unplanned.length ? html`<div class="board-also">Also worked on</div>` : ''}
        ${unplanned.map(t => html`<div class="plan-task" data-task="${t.id}" data-play="1" data-ghost="1"
          data-hours="${review.byTask.get(t)}"></div>`)}
        ${this.state.adding == cell ? html`
          <div class="plan-add">
            <i class="fa fa-plus"></i>
            <input type="text" data-enter="addTask" data-arg="${cell}" data-key="add-${cell}"
              placeholder="Add to ${area.name}…" autocomplete="off">
          </div>` : ''}
      </div>`;
  }

  workedToggleTemplate() {
    return html`
      <button class="pure-button ${this.state.worked ? 'active' : ''}" data-action="toggleWorked"
        aria-pressed="${String(this.state.worked)}" title="Show tasks worked on without being planned">
        <i class="fa fa-clock-rotate-left"></i></button>`;
  }

  /** plans a task for the periods it isn't in yet, or removes it from the box it's in */
  menuTemplate(columns) {
    const m = this.state.moving;
    if (!m) return '';

    const name = p => p.scope == 'custom' ? plan_period_label(p) : _ui_plan_relative_name(p).toLowerCase();
    const others = columns.map((p, i) => i)
      .filter(i => !plan_tasks(plan_get(columns[i].key)).includes(m.id));

    return html`
      <div class="board-menu-backdrop" data-action="closeMenu"></div>
      <div class="board-menu" style="top: ${m.top}px; left: ${m.left}px">
        ${others.map(i => html`
          <button data-action="planFor" data-arg="${i}">Plan for ${name(columns[i])}</button>`)}
        ${m.from !== null ? html`
          <button data-action="unplanFrom">Remove from ${name(columns[m.from])}</button>` : ''}
        ${!others.length && m.from === null ? html`<p class="plan-empty">Planned in every period shown.</p>` : ''}
      </div>`;
  }

  /** placeholders become the shared task row, plus board-specific bits */
  mountRows(columns) {
    this.$root.find('.plan-task').each((_, el) => {
      const task = back.data.tasks[el.dataset.task];
      if (!task) return $(el).remove();

      // same order as Home: play first
      const icons = [];
      if (el.dataset.play && plan_is_open(task))
        icons.push(`<i class="fa ${back.data.started == task.id ? 'fa-stop' : 'fa-play'}"
          title="Start or stop" data-action="play" data-arg="${task.id}"></i>`);

      const $row = ui_task_row(task, icons.join(''));
      const $primary = $row.find('primary');

      if (el.dataset.hours)
        $primary.append(`<div class="plan-hours">${_ui_plan_hours(+el.dataset.hours)}</div>`);

      if (el.dataset.quiet)
        $primary.append(String(html`
          <div class="plan-quiet">
            <span>${el.dataset.quiet}d</span>
            <i class="fa fa-infinity" data-action="quietStream" data-arg="${task.id}"
              title="Mark as a stream, an ongoing task for tracking time"></i>
            <i class="fa fa-clock" data-action="quietSnooze" data-arg="${task.id}"
              title="Snooze until ${new Date(this.snoozeUntil()).toLocaleDateString()}"></i>
            <i class="fa fa-check" data-action="quietDone" data-arg="${task.id}"
              title="Mark complete"></i>
          </div>`));

      if (el.dataset.move)
        $primary.append(`<i class="fa fa-up-down-left-right board-move" title="Plan for…"
          data-action="openMenu" data-arg="${task.id}"></i>`);

      $row.find('name').attr('title', task.name);
      if (el.dataset.ghost)
        $row.attr('title', 'Not planned, but worked on in this period. Drag it into a box to plan it.');

      const col = $(el).closest('[data-col]').data('col');
      $row.attr('draggable', 'true')
        .toggleClass('board-ghost', !!el.dataset.ghost)
        .toggleClass('board-carried', plan_carried(plan_get(columns[col]?.key)).includes(task.id));

      this.bindActions($row);
      $row.click(() => this.openTask(task));

      $(el).replaceWith($row);
    });
  }

  // ------------------------ drag and drop ------------------------

  /** HTML5 drag and drop, delegated once on the root */
  bindDrag() {
    const box = e => $(e.target).closest('[data-box]');

    this.$root
      .on('dragstart', 'task[draggable]', e => {
        const col = $(e.currentTarget).closest('[data-col]').data('col');
        // rows of unplanned work aren't in a plan yet
        const ghost = e.currentTarget.classList.contains('board-ghost');
        ui_plan_drag_start(e, e.currentTarget.dataset.uuid,
          ghost || col === 'backlog' || col === undefined ? null : +col, ghost);
      })
      .on('dragover', '[data-box]', e => {
        // only a row from a box has a plan to be removed from
        if (!_plan_drag || (_plan_drag.from === null && box(e)[0].dataset.box == 'backlog')) return;
        e.preventDefault();
        $('.board-drag-over').removeClass('board-drag-over');
        box(e).addClass('board-drag-over');
      })
      .on('drop', '[data-box]', e => {
        if (!_plan_drag) return;
        e.preventDefault();

        const target = box(e)[0].dataset.box;
        const before = $(e.target).closest('task')[0]?.dataset.uuid;
        this.drop(_plan_drag, target, before != _plan_drag.id ? before : null);
      });
  }

  /**
   * target is "backlog" or "column:areaId". Within a period a task moves;
   * into another period it's copied, and a list removes it from its box.
   */
  drop({ id, from }, target, beforeId) {
    const columns = this.columns();
    const task = back.data.tasks[id];

    if (target == 'backlog') {
      if (from !== null)
        plan_move_task(id, columns[from], null);
    } else {
      const [col, areaId] = target.split(':');
      plan_move_task(id, from === +col ? columns[+col] : null, columns[+col], beforeId);

      // a box of another area moves the task there
      if (areaId && area_of(task)?.id != areaId) {
        if (area_of_auto(task)?.id == areaId)
          delete task.area;
        else
          task.area = areaId;
      }
    }

    _plan_drag = null;
    this.render();
  }

  // -------------------------- actions --------------------------

  play(id) {
    ui_task_toggle_timer(back.data.tasks[id]);
    this.render();
  }

  toggleWorked() {
    localStorage.plan_show_worked = this.state.worked ? '0' : '1';
    this.set({ worked: !this.state.worked });
  }

  openMenu(id, el) {
    const root = this.$root[0].getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const col = $(el).closest('[data-col]').data('col');

    this.set({ moving: {
      id,
      from: col === 'backlog' ? null : +col,
      top: rect.bottom - root.top + this.$root[0].scrollTop,
      left: Math.max(4, Math.min(rect.right - root.left - 160, root.width - 164)),
    } });
  }

  closeMenu() {
    this.set({ moving: null });
  }

  planFor(i) {
    const { id } = this.state.moving;
    this.state.moving = null;

    plan_move_task(id, null, this.columns()[+i]);
    this.render();
  }

  unplanFrom() {
    const { id, from } = this.state.moving;
    this.state.moving = null;

    plan_move_task(id, this.columns()[from], null);
    this.render();
  }

  startAdd(cell) {
    this.set({ adding: this.state.adding == cell ? null : cell });
    this.$root.find(`[data-key="add-${cell}"]`).focus();
  }

  addTask(cell, input) {
    const [col, areaId] = cell.split(':');
    const task = ui_quickadd_create_task(input.value, {
      project: plan_area_default_project(areaId),
    });
    if (!task) return;

    if (area_of(task)?.id != areaId)
      task.area = areaId;

    plan_move_task(task.id, null, this.columns()[+col]);
    input.value = '';
    this.render();
  }

  /** snoozed tasks come back when the next day, week or month starts */
  snoozeUntil() {
    return plan_shift(plan_period(this.scope(), timestamp()), 1).from;
  }

  quietStream(id) {
    plan_set_stream(back.data.tasks[id], true);
    this.render();
  }

  quietSnooze(id) {
    plan_quiet_snooze(back.data.tasks[id], this.snoozeUntil());
    this.render();
  }

  quietDone(id) {
    plan_quiet_drop(back.data.tasks[id]);
    this.render();
  }
}

// =========================================
//               Plan tab
// =========================================

class PlanView extends PlanBoard {
  constructor(root) {
    super(root, {
      pane: null,         // narrow screens show 'backlog' or a column index
      search: '',
      chart: false,
    });
  }

  template() {
    const columns = this.columns();
    const pane = this.state.pane ?? (columns.length ? '0' : 'backlog');

    return html`
      <div class="plan-view" data-pane="${pane}">
        <header class="plan-head">
          ${this.scopeTemplate()}
          ${this.navTemplate(columns[0])}
          <span class="plan-head-tools">
            ${columns.length ? html`
              <button class="pure-button ${this.state.chart ? 'active' : ''}" data-action="toggleChart"
                aria-pressed="${String(this.state.chart)}" title="Time by kind over recent periods">
                <i class="fa fa-chart-column"></i></button>
              ${this.workedToggleTemplate()}` : ''}
            <button class="pure-button" data-action="editAreas" title="Edit areas and kinds">
              <i class="fa fa-layer-group"></i><span class="board-label"> Areas</span></button>
          </span>
        </header>
        ${this.state.chart && columns.length ? this.chartTemplate(columns[0]) : ''}
        <div class="plan-seg plan-pane-toggle">
          <button class="pure-button ${pane == 'backlog' ? 'active' : ''}" data-action="setPane" data-arg="backlog">Backlog</button>
          ${columns.map((p, i) => html`
            <button class="pure-button ${pane == String(i) ? 'active' : ''}" data-action="setPane" data-arg="${i}">
              ${_ui_plan_relative_name(p)}</button>`)}
        </div>
        ${columns.length ? html`
          <div class="board">
            ${this.backlogTemplate(columns)}
            ${this.gridTemplate(columns)}
          </div>` : html`
          <p class="plan-empty pad">
            Custom plans cover a date range of your choosing, such as a trip.
            <button type="button" class="text-action" data-action="newCustom">Create one</button>
          </p>`}
        ${this.menuTemplate(columns)}
      </div>
    `;
  }

  navTemplate(period) {
    if (this.state.scope != 'custom') {
      return html`
        <div class="plan-nav">
          <i class="fa fa-chevron-left" data-action="shift" data-arg="-1"></i>
          <span class="title">${plan_period_label(period)}</span>
          <i class="fa fa-chevron-right" data-action="shift" data-arg="1"></i>
          ${_ui_plan_is_current(period) ? '' : html`<button type="button" class="text-action" data-action="today">Now</button>`}
        </div>`;
    }

    return this.customNavTemplate(period);
  }

  chartTemplate(period) {
    return html`
      <div class="plan-card board-chart">
        <div class="board-box-head">
          <span class="name">Time by kind</span>
          ${period.scope == 'custom' ? '' : html`
            <select data-change="setChartCount" title="Periods in the chart">
              ${PLAN_CHART_COUNTS[period.scope].map(n => html`
                <option value="${n}" ${n == plan_chart_count(period.scope) ? raw('selected') : ''}>${n} ${period.scope}s</option>`)}
            </select>`}
        </div>
        <div class="plan-chart"></div>
      </div>`;
  }

  /** two panels that scroll on their own: the backlog (with streams) and gone quiet */
  backlogTemplate(columns) {
    const search = this.state.search.trim();
    const match = search ? fzy_compile_name(search) : null;
    const keep = t => !match || t.name.match(match);

    // Home's list, with its filter, without closed tasks and streams; planned
    // tasks have moved into a column, as on a kanban board
    const free = t => this.columnOf(t.id, columns) === null;
    const tasks = query_exec(HOME_QUERY)[0].tasks
      .filter(t => plan_is_open(t) && !t.stream && keep(t) && free(t))
      .sort((a, b) => (task_calc_importance(b) - task_calc_importance(a)) || (b.created - a.created));
    const quiet = plan_quiet_tasks().filter(x => keep(x.task) && free(x.task));

    const row = t => html`<div class="plan-task" data-task="${t.id}" data-play="1" data-move="1"></div>`;
    const now = timestamp();

    return html`
      <section class="board-backlog" data-col="backlog" data-box="backlog">
        <div class="plan-card board-panel">
          <div class="board-box-head">
            <span class="name">Backlog</span>
            <input type="search" class="board-search" placeholder="Search" value="${this.state.search}"
              data-input="setSearch" data-key="search" autocomplete="off">
          </div>
          <div class="board-panel-body">
            ${tasks.length ? tasks.map(row) : html`<p class="plan-empty">No open tasks match.</p>`}
          </div>
        </div>
        <div class="plan-card board-panel board-quiet ${quiet.length ? '' : 'board-quiet-empty'}">
          <div class="board-box-head">
            <span class="name" data-tooltip="Open tasks without dates that haven't been touched in ${PLAN_QUIET_DAYS} days. A task marked as a stream is kept out of this list for good, and a snoozed one comes back when the next ${this.scope()} starts.">Gone quiet</span>
            ${quiet.length ? html`<span class="hours">${quiet.length}</span>` : ''}
          </div>
          <div class="board-panel-body">
            ${quiet.length ? quiet.map(x => html`<div class="plan-task" data-task="${x.task.id}" data-move="1"
              data-quiet="${Math.floor((now - x.last) / 8.64e+7)}"></div>`) : html`
              <p class="plan-empty">Open tasks without dates show up here after ${PLAN_QUIET_DAYS} days without any activity.</p>`}
          </div>
        </div>
      </section>`;
  }

  mounted() {
    const columns = this.columns();
    this.mountRows(columns);

    const chart = this.$root.find('.plan-chart')[0];
    if (chart)
      ui_plan_chart_render(chart, columns[0], p =>
        this.set(p.scope == 'day' && this.state.scope == 'custom' ?
          { scope: 'day', anchor: p.from, pane: null } : { anchor: p.from }));

    ui_tooltips_init(this.$root);
  }

  setPane(pane) {
    this.set({ pane });
  }

  setSearch(_, input) {
    this.state.search = input.value;
    clearTimeout(this._searchTimer);
    this._searchTimer = setTimeout(() => this.render(), 150);
  }

  shift(n) {
    this.set({ anchor: plan_shift(this.columns()[0], +n).from, adding: null });
  }

  today() {
    this.set({ anchor: timestamp(), adding: null });
  }

  toggleChart() {
    this.set({ chart: !this.state.chart });
  }

  setChartCount(_, select) {
    localStorage['plan_chart_' + this.state.scope] = select.value;
    this.render();
  }

  editAreas() {
    ui_areas_open(() => this.render());
  }
}

/** asks for "12/20 - 1/5" style ranges; returns [from, to) or null */
async function _ui_plan_prompt_range(plan) {
  const fmt = x => new Date(x).toLocaleDateString(navigator.language, { month: 'numeric', day: 'numeric' });
  const def = plan ? `${fmt(plan.from)} - ${fmt(plan.to - 1)}` : '';

  while (true) {
    const val = await ui_prompt('Date range (e.g., 12/20 - 1/5):', def);
    if (val === null) return null;

    const parts = val.split(/\s+(?:-|–|to)\s+/);
    const from = parts[0] && quickadd_parse_when(parts[0].trim());
    const last = parts[1] && quickadd_parse_when(parts[1].trim());

    if (from && last && last >= from)
      return [from, tomorrow(last)];

    await ui_alert(`Couldn't read "${val}" as a date range.`);
  }
}

// =========================================
//          Home's plan pane
// =========================================

let _home_plan;

/** called by Home on every render; shown on wide screens while no task is open */
function ui_home_plan_render() {
  if (!_home_plan) {
    _home_plan = new HomePlanPane($('.home .task-detail > .home-plan'));
    _home_plan.bindListDrop($('.home .task-container'));
  }

  _home_plan.showStoredPeriod();
}

class HomePlanPane extends PlanBoard {
  hintText() {
    return 'Drag tasks from the list into an area to plan them.';
  }

  openTask(task) {
    ui_detail_select_task(task);
  }

  template() {
    const columns = this.columns();
    const now = timestamp();
    const today = plan_working_periods(midnight(now), now).reduce((s, p) => s + p.to - p.from, 0);

    return html`
      <div class="home-plan-layout">
        <div class="home-plan-head">
          ${this.scopeTemplate()}
          <span class="home-plan-today" title="Tracked today">Today ${_ui_plan_hours(today)}</span>
          <span class="plan-head-tools">
            ${this.workedToggleTemplate()}
            <button type="button" class="text-action" data-action="openBoard">Open board</button>
          </span>
        </div>
        ${this.state.scope == 'custom' ? this.customNavTemplate(columns[0]) : ''}
        <div class="home-plan-periods">
          ${columns.map((_, i) => html`
            <section class="board board-single">
              ${this.gridTemplate(columns, [i])}
            </section>`)}
        </div>
      </div>
      ${this.menuTemplate(columns)}
    `;
  }

  mounted() {
    this.mountRows(this.columns());
    ui_tooltips_init(this.$root);
  }

  /** Home's list: rows dragged from there plan, and boxes dropped there unplan */
  bindListDrop($list) {
    $list
      .on('dragover', e => {
        if (!_plan_drag || _plan_drag.from === null) return;
        e.preventDefault();
        $list.addClass('board-drag-over');
      })
      .on('dragleave', e => {
        if (!$list[0].contains(e.relatedTarget)) $list.removeClass('board-drag-over');
      })
      .on('drop', e => {
        if (!_plan_drag) return;
        e.preventDefault();
        $list.removeClass('board-drag-over');
        this.drop(_plan_drag, 'backlog', null);
      });
  }

  openBoard() {
    ui_plan_open(this.state.scope, timestamp(), this.state.customKey);
  }
}

// =========================================
//            Notice on Home
// =========================================

let _plan_notice;

/** called by Home on every render */
function ui_plan_notice_render() {
  _plan_notice = _plan_notice || new PlanNotice($('.home .now-bar'));

  plan_carry_forward();
  _plan_notice.render();
}

class PlanNotice extends View {
  /** the newest carried-over plan nobody has looked at yet */
  carried() {
    return PLAN_SCOPES
      .map(scope => plan_period(scope, timestamp()))
      .find(p => plan_carried(plan_get(p.key)).length && !plan_get(p.key).seen);
  }

  template() {
    const p = this.carried();
    if (!p) return '';

    return html`
      <div class="now-banner">
        <span>Open tasks from last ${p.scope}'s plan were carried over.</span>
        <button type="button" class="text-action" data-action="review" data-arg="${p.scope}">Review</button>
        <i class="fa fa-times" data-action="dismiss" data-arg="${p.key}" title="Dismiss"></i>
      </div>`;
  }

  mounted() {
    this.$root.toggle(!!this.$root.children().length);
  }

  /** last period's board next to the carried-over plan */
  review(scope) {
    ui_plan_open(scope, plan_shift(plan_period(scope, timestamp()), -1).from);
  }

  dismiss(key) {
    plan_get(key).seen = true;
    back.set_dirty();
    this.render();
  }
}

// Esc closes a board's move menu
$(document).on('keydown', e => {
  if (e.key != 'Escape') return;

  for (const board of [_plan_view, _home_plan])
    if (board?.state.moving) board.closeMenu();
});
