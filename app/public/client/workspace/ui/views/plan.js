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
  return ms > 0 ? timeIntervalStringShort(ms) : '0h';
}

function _ui_plan_relative_name(period) {
  if (period.scope == 'custom') return plan_period_label(period);

  const current = plan_period(period.scope, timestamp());
  for (let i = -1; i <= 1; i++)
    if (plan_shift(current, i).key == period.key)
      return PLAN_RELATIVE_NAMES[period.scope][i + 1];

  return plan_period_label(period);
}

function _ui_plan_target_name(period) {
  const name = _ui_plan_relative_name(period);
  return PLAN_RELATIVE_NAMES[period.scope]?.includes(name) ? name.toLowerCase() : name;
}

function _ui_plan_is_current(period) {
  return period.scope != 'custom' && period.key == plan_period(period.scope, timestamp()).key;
}

/** starts a drag from any list; `from` is the column index of a board, if any */
function ui_plan_drag_start(e, id, from = null) {
  _plan_drag = { id, from };
  e.originalEvent.dataTransfer.setData('text/plain', id);
  e.originalEvent.dataTransfer.effectAllowed = 'copyMove';
  e.currentTarget.classList.add('board-dragging');
  $('.board').addClass('board-is-dragging');
}

function _ui_plan_clear_drop() {
  document.getElementById('plan-drop-label')?.remove();
  $('.board-drag-over').removeClass('board-drag-over');
}

function _ui_plan_drag_end() {
  _ui_plan_clear_drop();
  _plan_drag = null;
  $('.board-is-dragging').removeClass('board-is-dragging');
  $('.board-dragging').removeClass('board-dragging');
}
$(document).on('dragend', _ui_plan_drag_end).on('dragover', e => {
  if (_plan_drag && !e.target.closest('[data-box], #home-list')) _ui_plan_clear_drop();
});

// =========================================
//              Shared board
// =========================================

class PlanBoard extends View {
  constructor(root, state = {}) {
    super(root, Object.assign({
      worked: localStorage.plan_show_worked == '1', // show unplanned work in boxes
      adding: null,       // "column:area" of the box with an open add input
    }, state));

    this.bindDrag();
  }

  showStoredPeriod() {
    const scope = localStorage.plan_scope || 'week';
    const customKey = localStorage.plan_custom_key || null;
    if (scope != this.state.scope || customKey != this.state.customKey)
      Object.assign(this.state, { scope, customKey, anchor: null, pane: null, adding: null });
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
        <button type="button" class="icon-button" data-action="newCustom"
            title="New custom plan" aria-label="New custom plan"><i class="codicon codicon-add" aria-hidden="true"></i></button>
        ${period ? html`
          <button type="button" class="icon-button" data-action="editCustom"
            title="Rename or change dates" aria-label="Rename or change dates"><i class="codicon codicon-edit" aria-hidden="true"></i></button>
          <button type="button" class="icon-button" data-action="deleteCustom"
            title="Delete this plan" aria-label="Delete this plan"><i class="codicon codicon-trash" aria-hidden="true"></i></button>` : ''}
      </div>`;
  }

  setScope(scope) {
    localStorage.plan_scope = scope;
    this.set({ scope, anchor: null, pane: null, adding: null });
  }

  selectCustom(customKey) {
    if (customKey)
      localStorage.plan_custom_key = customKey;
    else
      localStorage.removeItem('plan_custom_key');
    this.set({ customKey, pane: null, adding: null });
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
    const range = await _ui_plan_prompt_range(plan);
    if (!range) return;
    if (name.trim()) plan.name = name.trim();
    [plan.from, plan.to] = range;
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
    ui_detail_open_task(task);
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
    if (!rows.length || shown.some(i => plans[i].some(t => !area_of(t)) ||
      (this.state.worked && this.unplannedWork(reviews[i], plans[i], null).length)))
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
      .map(([t]) => t);
  }

  hintText() {
    return 'Drag a task here or use its planning menu.';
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
            title="${_ui_plan_hours(review.planned)} of it on planned tasks">${_ui_plan_hours(review.total)} tracked</span>` : ''}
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
          ${area || !area_list().length ? html`<button class="icon-button" data-action="startAdd" data-arg="${cell}" aria-label="Add task to ${area?.name || 'this plan'}" title="Add a task here"><i class="codicon codicon-add"></i></button>` : ''}
          <span class="board-area-share" role="meter" aria-label="${area?.name || 'No area'} share of tracked time"
            aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" aria-valuetext="${allocation}">
            <span style="width: ${share}%; background: ${area?.color || 'var(--text-sec-color)'}"></span>
          </span>
        </div>
        ${tasks.map(t => html`<div class="plan-task" data-task="${t.id}" data-play="1"
          data-hours="${review ? review.byTask.get(t) || 0 : ''}"></div>`)}
        ${unplanned.length ? html`<div class="board-also">Tracked outside this plan${unplanned.length > 3 ? ' · Top 3 of ' + unplanned.length : ''}</div>` : ''}
        ${unplanned.slice(0, 3).map(t => html`<div class="plan-task" data-task="${t.id}" data-play="1" data-ghost="1"
          data-hours="${review.byTask.get(t)}"></div>`)}
        ${this.state.adding == cell ? html`
          <div class="plan-add">
            <i class="fa fa-plus"></i>
            <input type="text" data-enter="addTask" data-arg="${cell}" data-key="add-${cell}"
              placeholder="Add to ${area?.name || 'this plan'}…" autocomplete="off">
          </div>` : ''}
      </div>`;
  }

  workedToggleTemplate() {
    return html`
      <button class="pure-button ${this.state.worked ? 'active' : ''}" data-action="toggleWorked"
        aria-pressed="${String(this.state.worked)}" aria-label="Unplanned work" title="Show tasks worked on without being planned">
        <i class="codicon codicon-history" aria-hidden="true"></i><span class="worked-label"> Unplanned work</span></button>`;
  }

  /** placeholders become the shared task row, plus board-specific bits */
  mountRows(columns) {
    this.$root.find('.plan-task').each((_, el) => {
      const task = back.data.tasks[el.dataset.task];
      if (!task) return $(el).remove();

      // same order as Home: play first
      const icons = [];
      if (el.dataset.play && plan_is_open(task)) {
        const running = back.data.started == task.id;
        icons.push(String(html`<button type="button" class="board-action"
          aria-label="${running ? 'Stop tracking' : 'Start tracking'} ${task.name}" title="${running ? 'Stop tracking' : 'Start tracking'}"
          data-action="play" data-arg="${task.id}"><i class="codicon ${running ? 'codicon-debug-stop' : 'codicon-play'}" aria-hidden="true"></i></button>`));
      }

      const $row = ui_task_row(task, icons.join(''));
      const $primary = $row.find('primary');

      if (+el.dataset.hours > 0)
        $row.find('.task-meta').append(`<div class="plan-hours">${_ui_plan_hours(+el.dataset.hours)}</div>`);

      if (el.dataset.quiet)
        $primary.append(String(html`
          <div class="plan-quiet">
            <span title="Days since last activity">${el.dataset.quiet}d</span>
            ${[['quietStream','sync','Mark as stream'], ['quietSnooze','clock','Snooze until ' + new Date(this.snoozeUntil()).toLocaleDateString()], ['quietDone','check','Mark complete']]
              .map(([action, icon, label]) => html`<button type="button" class="board-action" data-action="${action}" data-arg="${task.id}"
                title="${label}" aria-label="${label} · ${task.name}"><i class="codicon codicon-${icon}" aria-hidden="true"></i></button>`)}
          </div>`));

      $primary.append(String(html`<button type="button" class="board-action board-move" title="Plan task…"
        aria-label="Plan ${task.name}" aria-haspopup="dialog" data-action="openMenu" data-arg="${task.id}">
        <i class="codicon codicon-ellipsis" aria-hidden="true"></i></button>`));

      $row.find('name').attr('title', task.name);
      if (el.dataset.ghost)
        $row.attr('title', 'Not planned, but worked on in this period. Drag it into a box to plan it.');

      const col = $(el).closest('[data-col]').data('col');
      $row.attr('draggable', 'true')
        .toggleClass('board-ghost', !!el.dataset.ghost)
        .toggleClass('board-carried', plan_carried(plan_get(columns[col]?.key)).includes(task.id));

      this.bindActions($row);
      $row.click(() => this.openTask(task));
      $row.on('contextmenu', e => {
        e.preventDefault();
        this.openMenu(task.id, $row.find('.board-move')[0]);
      });
      $row.on('keydown', e => {
        if (e.key != 'ContextMenu' && !(e.shiftKey && e.key == 'F10')) return;
        e.preventDefault();
        this.openMenu(task.id, $row.find('.board-move')[0]);
      });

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
          ghost || col === 'backlog' || col === undefined ? null : +col);
      })
      .on('dragover', '[data-box]', e => {
        if (!_plan_drag) return;
        const dest = this.dropTarget(_plan_drag, box(e)[0].dataset.box);
        if (!dest) return _ui_plan_clear_drop();
        e.preventDefault();
        e.originalEvent.dataTransfer.dropEffect = dest.copy ? 'copy' : 'move';
        const highlight = this.$root.find('[data-box="' + dest.box + '"]')[0] ||
          this.$root.find('.board-col-head[data-col="' + dest.col + '"]')[0];
        this.highlightDrop(highlight, dest.label);
      })
      .on('drop', '[data-box]', e => {
        if (!_plan_drag) return;
        e.preventDefault();
        this.drop(_plan_drag, box(e)[0].dataset.box, $(e.target).closest('task')[0]?.dataset.uuid);
      });
  }

  highlightDrop(el, label) {
    $('.board-drag-over').removeClass('board-drag-over');
    el.classList.add('board-drag-over');
    let hint = document.getElementById('plan-drop-label');
    if (!hint) {
      hint = document.createElement('div');
      hint.id = 'plan-drop-label';
      document.body.append(hint);
    }
    hint.textContent = label;
  }

  dropTarget({ id, from }, target) {
    const columns = this.columns();
    if (target == 'backlog') {
      return from === null ? null : { box: target, label: 'Remove from ' + _ui_plan_target_name(columns[from]) };
    }
    const [index, targetArea] = target.split(':');
    const col = +index;
    const period = columns[col];
    const task = back.data.tasks[id];
    const current = area_of(task);
    const copy = from !== null && from != col;
    // Copying to another period keeps the task's area and its historical totals.
    const area = copy ? (current?.id || '') : targetArea;
    const change = area != (current?.id || '');
    if (change && !area && area_of_auto(task)) return null;
    const name = area_get(area)?.name || 'No area';
    const when = _ui_plan_target_name(period);
    let label = from === null ? 'Plan for ' + when : 'Reorder in ' + name;
    if (copy) label = 'Copy to ' + when + ' · ' + name;
    else if (change) label = (from === null ? 'Plan for ' + when + ' · ' : '') + 'Change area to ' + name + ' across periods';
    return { col, area, change, copy, box: col + ':' + area, label };
  }

  drop(drag, target, beforeId) {
    const dest = this.dropTarget(drag, target);
    _ui_plan_drag_end();
    if (!dest) return;
    const { id, from } = drag;
    const columns = this.columns();
    if (beforeId == id && from === dest.col && !dest.change) return;
    if (target == 'backlog') {
      plan_move_task(id, columns[from], null);
    } else {
      const before = dest.box == target && beforeId != id ? beforeId : null;
      plan_move_task(id, from === dest.col ? columns[dest.col] : null, columns[dest.col], before);
      if (dest.change) {
        const task = back.data.tasks[id];
        if (!dest.area || area_of_auto(task)?.id == dest.area) delete task.area;
        else task.area = dest.area;
      }
    }
    this.refreshBoard();
  }

  // A board action can replace hundreds of rows below the current scroll position.
  refreshBoard() {
    const panes = '.board-panel-body, .home-plan-periods';
    const offsets = this.$root.find(panes).toArray().map(p => p.scrollTop);
    this.render();
    this.$root.find(panes).each((i, p) => p.scrollTop = offsets[i] || 0);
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

  openMenu(id, trigger) {
    const task = back.data.tasks[id];
    const columns = this.columns();
    const row = trigger.closest('task');
    const cell = row.closest('[data-box]')?.dataset.box;
    const col = cell && cell != 'backlog' && !row.classList.contains('board-ghost') ? +cell.split(':')[0] : null;
    const isPlanned = i => plan_tasks(plan_get(columns[i].key)).includes(id);
    const periods = columns.map((p, i) => {
      const name = _ui_plan_target_name(p);
      if (col !== null && i != col && isPlanned(i))
        return html`<span class="board-already"><i class="codicon codicon-check" aria-hidden="true"></i> Already in ${name}</span>`;
      const label = isPlanned(i) ? 'Remove from ' : col === null ? 'Plan for ' : 'Copy to ';
      return html`<button type="button" data-period="${i}">${label}${name}</button>`;
    });
    const auto = area_of_auto(task);
    const areas = area_list();
    const dialog = $(String(html`
      <dialog class="board-task-dialog" aria-label="Plan task">
        <header><strong>${task.name}</strong><button type="button" class="icon-button" aria-label="Close planning menu"
          data-close><i class="codicon codicon-close" aria-hidden="true"></i></button></header>
        <div class="board-dialog-periods">${periods.length ? periods : html`<span>Create a custom plan to add this task.</span>`}</div>
        ${areas.length ? html`<label>Task area<select aria-describedby="board-area-explanation">
          <option value="">Automatic · ${auto?.name || 'No area'}</option>
          ${areas.map(a => html`<option value="${a.id}" ${a.id == task.area ? raw('selected') : ''}>${a.name}</option>`)}
        </select></label><small id="board-area-explanation">Changing area updates this task in every plan and time report.</small>` : ''}
      </dialog>`))[0];
    document.body.append(dialog);
    let changed = false;
    const finish = () => {
      dialog.remove();
      if (changed) this.refreshBoard();
      const rows = this.$root.find('task[data-uuid="' + CSS.escape(id) + '"] .board-move:visible');
      const same = rows.toArray().find(b => b.closest('[data-box]')?.dataset.box == cell);
      const samePeriod = rows.toArray().find(b => col !== null && b.closest('[data-col]')?.dataset.col == col);
      const quiet = row.closest('.board-quiet') && rows.toArray().find(b => b.closest('.board-quiet'));
      const fallback = this.$root.find('.board-search:visible, .plan-head button:visible, .home-plan-head button:visible')[0];
      (trigger.isConnected && trigger.getClientRects().length ? trigger : quiet || same || samePeriod || rows[0] || fallback)?.focus({ preventScroll: true });
    };
    dialog.addEventListener('close', finish, { once: true });
    dialog.addEventListener('keydown', e => { if (e.key == 'Escape') e.stopPropagation(); });
    dialog.onclick = e => {
      const button = e.target.closest('button');
      if (button?.dataset.period !== undefined) {
        const i = +button.dataset.period;
        if (isPlanned(i)) plan_move_task(id, columns[i], null);
        else plan_move_task(id, null, columns[i]);
        changed = true;
        dialog.close();
      } else if (button?.hasAttribute('data-close')) dialog.close();
      else if (e.target == dialog) {
        const r = dialog.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
      }
    };
    dialog.querySelector('select')?.addEventListener('change', e => {
      if (e.target.value) task.area = e.target.value;
      else delete task.area;
      back.set_dirty();
      changed = true;
    });
    dialog.showModal();
    const r = trigger.getBoundingClientRect();
    dialog.style.left = Math.max(8, Math.min(r.right - dialog.offsetWidth, innerWidth - dialog.offsetWidth - 8)) + 'px';
    dialog.style.top = Math.max(8, Math.min(r.bottom + 3, innerHeight - dialog.offsetHeight - 8)) + 'px';
    (dialog.querySelector('[data-period]') || dialog.querySelector('[data-close]')).focus();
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

    if (areaId && area_of(task)?.id != areaId)
      task.area = areaId;

    plan_move_task(task.id, null, this.columns()[+col]);
    input.value = '';
    this.render();
  }

  /** snoozed tasks come back when the next day, week or month starts */
  snoozeUntil() {
    return plan_shift(plan_period(this.scope(), timestamp()), 1).from;
  }

  reviewQuiet(el, update) {
    const index = $(el).closest('task').index();
    update();
    this.refreshBoard();
    const sameAction = this.$root.find('.board-quiet [data-action="' + el.dataset.action + '"]').toArray();
    (sameAction[Math.min(index, sameAction.length - 1)] || this.$root.find('.quiet-toggle')[0]).focus();
  }

  quietStream(id, el) {
    this.reviewQuiet(el, () => plan_set_stream(back.data.tasks[id], true));
  }

  quietSnooze(id, el) {
    this.reviewQuiet(el, () => plan_quiet_snooze(back.data.tasks[id], this.snoozeUntil()));
  }

  quietDone(id, el) {
    this.reviewQuiet(el, () => plan_quiet_drop(back.data.tasks[id]));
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
                aria-pressed="${String(this.state.chart)}" aria-label="Time by kind" title="Time by kind over recent periods">
                <i class="codicon codicon-graph" aria-hidden="true"></i><span class="board-label">Time by kind</span></button>
              ${this.workedToggleTemplate()}` : ''}
            <button class="pure-button" data-action="editAreas" aria-label="Edit areas and kinds" title="Edit areas and kinds">
              <i class="codicon codicon-layers"></i><span class="board-label"> Areas</span></button>
          </span>
        </header>
        ${this.state.chart && columns.length ? this.chartTemplate(columns[0]) : ''}
        <div class="plan-seg plan-pane-toggle">
          <button class="pure-button ${pane == 'backlog' ? 'active' : ''}" data-action="setPane" aria-pressed="${String(pane == 'backlog')}" data-arg="backlog">Backlog</button>
          ${columns.map((p, i) => html`
            <button class="pure-button ${pane == String(i) ? 'active' : ''}" data-action="setPane" aria-pressed="${String(pane == String(i))}" data-arg="${i}">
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
      </div>
    `;
  }

  navTemplate(period) {
    if (this.state.scope != 'custom') {
      return html`
        <div class="plan-nav">
          <button class="icon-button" data-action="shift" data-arg="-1" aria-label="Previous period"><i class="codicon codicon-chevron-left"></i></button>
          <span class="title">${plan_period_label(period)}</span>
          <button class="icon-button" data-action="shift" data-arg="1" aria-label="Next period"><i class="codicon codicon-chevron-right"></i></button>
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
    const scoped = _ui_query_filter();
    const eligible = new Set(scoped.map(t => t.id));
    const tasks = scoped.filter(t => plan_is_open(t) && !t.stream && keep(t) && free(t))
      .sort((a, b) => (task_calc_importance(b) - task_calc_importance(a)) || (b.created - a.created));
    const quiet = plan_quiet_tasks().filter(x => eligible.has(x.task.id) && keep(x.task) && free(x.task));
    const project = HOME_QUERY.__project?.path;
    const filtered = HOME_QUERY.__custom || HOME_MODE != 'ready';
    const homeScope = ui_home_mode_label();
    const quietOpen = this.state.quietOpen ?? (this.$root[0].clientWidth >= 860 || !quiet.length);

    const row = t => html`<div class="plan-task" data-task="${t.id}" data-play="1"></div>`;
    const now = timestamp();

    return html`
      <section class="board-backlog" data-col="backlog" data-box="backlog">
        <div class="plan-card board-panel">
          <div class="board-box-head">
            <span class="name">Backlog</span>
            <input type="search" class="board-search" aria-label="Search backlog" placeholder="Search backlog" value="${this.state.search}"
              data-input="setSearch" data-key="search" autocomplete="off">
          </div>
          ${project || filtered ? html`<div class="board-filter">
            ${filtered ? html`<button type="button" data-action="resetBacklogFilter" title="Reset Home and Backlog to Ready"
              aria-label="Reset Home and Backlog to Ready">Home · ${homeScope} <i class="codicon codicon-close" aria-hidden="true"></i></button>` : ''}
            ${project ? html`<button type="button" data-action="clearProject" title="Clear project filter"
              aria-label="Clear project ${project}">${project} <i class="codicon codicon-close" aria-hidden="true"></i></button>` : ''}
          </div>` : ''}
          <div class="board-panel-body">
            ${tasks.length ? tasks.map(row) : html`<p class="plan-empty">No open tasks match.</p>`}
          </div>
        </div>
        <div class="plan-card board-panel board-quiet ${quiet.length ? '' : 'board-quiet-empty'} ${quietOpen ? '' : 'collapsed'}">
          <button type="button" class="board-box-head quiet-toggle" data-action="toggleQuiet"
            aria-expanded="${String(quietOpen)}" aria-controls="board-quiet-tasks">
            <i class="codicon ${quietOpen ? 'codicon-chevron-down' : 'codicon-chevron-right'}" aria-hidden="true"></i>
            <span class="name">Gone quiet</span><span>${quiet.length}</span>
          </button>
          <div class="board-panel-body" id="board-quiet-tasks" ${quietOpen ? '' : raw('hidden')}>
            ${quiet.length ? quiet.map(x => html`<div class="plan-task" data-task="${x.task.id}"
              data-quiet="${Math.floor((now - x.last) / 8.64e+7)}"></div>`) : html`
              <p class="plan-empty">Undated tasks appear here after ${PLAN_QUIET_DAYS} days without activity.</p>`}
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
    if (_plan_view && _ui_menu_current_menu == 'plan')
      ui_workspace_index('plan');
  }

  setPane(pane) {
    this.set({ pane });
  }

  toggleQuiet(_, button) {
    const open = button.getAttribute('aria-expanded') != 'true';
    this.state.quietOpen = open;
    button.setAttribute('aria-expanded', String(open));
    button.querySelector('i').className = 'codicon codicon-chevron-' + (open ? 'down' : 'right');
    button.parentElement.classList.toggle('collapsed', !open);
    document.getElementById('board-quiet-tasks').hidden = !open;
  }

  clearProject() {
    ui_home_scope_project(null);
    this.refreshBoard();
    this.$root.find('.board-search')[0].focus();
  }

  resetBacklogFilter() {
    const query = { ...HOME_READY_QUERY, __project: HOME_QUERY.__project };
    ui_home_mode_select_trigger('ready', query);
    this.refreshBoard();
    this.$root.find('.board-search')[0].focus();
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
  const fmt = x => new Date(x).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric' });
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
    return 'Drag a task here or use its planning menu.';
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
            <button class="open-board" data-action="openBoard">Open board <i class="codicon codicon-arrow-right" aria-hidden="true"></i></button>
          </span>
        </div>
        ${this.state.scope == 'custom' ? this.customNavTemplate(columns[0]) : ''}
        <div class="home-plan-periods">
          ${!columns.length ? html`<p class="plan-empty">No custom plans. <button type="button" class="open-board" data-action="newCustom">Create custom plan…</button></p>` : ''}
          ${columns.map((_, i) => html`
            <section class="board board-single">
              ${this.gridTemplate(columns, [i])}
            </section>`)}
        </div>
      </div>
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
        e.originalEvent.dataTransfer.dropEffect = 'move';
        this.highlightDrop($list[0], this.dropTarget(_plan_drag, 'backlog').label);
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

