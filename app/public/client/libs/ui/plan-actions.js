// Back closes a planning dialog on its originating view. Forward resolves
// its button again since the board can be redrawn while the dialog is closed.
let _plan_dialog_return;
window.addEventListener('popstate', event => {
  if (_plan_dialog_return) {
    _plan_dialog_return(event);
    return;
  }
  const saved = event.state?.planControl;
  if (!saved) return;
  if (_ui_menu_current_menu == (saved.home ? 'home' : 'plan')) event.stopImmediatePropagation();
  requestAnimationFrame(() => {
    const board = saved.home ? _home_plan : _plan_view;
    const button = document.querySelector(saved.selector);
    if (board && button?.getClientRects().length)
      board[saved.action](saved.arg, button);
    else history.replaceState(saved.origin, '');
  });
}, true);

function _ui_plan_target_name(period) {
  const name = _ui_plan_relative_name(period);
  return PLAN_RELATIVE_NAMES[period.scope]?.includes(name) ? name.toLowerCase() : name;
}

// Shared planning controls for the period boards and Home's task list.
class PlanBoardControls extends View {
  refreshBoard() {
    const panes = '.board-panel-body, .home-plan-periods';
    const offsets = this.$root.find(panes).toArray().map(p => p.scrollTop);
    this.render();
    this.$root.find(panes).each((i, p) => { p.scrollTop = offsets[i] || 0; });
  }

  showPlanDialog(dialog, trigger, action, arg, onClose) {
    const home = this == _home_plan;
    const cell = trigger.closest('[data-box]')?.dataset.box;
    const selector = (home ? '.content-container > .home ' : '.content-container > .plan ') +
      (cell ? '[data-box="' + CSS.escape(cell) + '"] ' : '') +
      (action == 'startAdd' ? '[data-action=startAdd][data-arg="' + arg + '"]' :
        'task[data-uuid="' + CSS.escape(arg) + '"] ' + (trigger.matches('.home-drag') ? '.home-drag' : '.board-move'));
    const origin = history.state?.planControl ? history.state.planControl.origin : history.state;
    if (!history.state?.planControl)
      history.pushState({ ...(typeof origin == 'object' ? origin : {}), planControl: { home, selector, action, arg, origin } }, '');
    document.body.append(dialog);
    const finish = event => {
      _plan_dialog_return = null;
      if (JSON.stringify(event.state) == JSON.stringify(origin)) event.stopImmediatePropagation();
      if (dialog.open) dialog.close();
      dialog.remove();
      onClose();
    };
    _plan_dialog_return = finish;
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.addEventListener('close', () => {
      if (_plan_dialog_return == finish) history.back();
    }, { once: true });
    dialog.addEventListener('keydown', event => {
      if (event.key == 'Escape') event.stopPropagation();
    });
    dialog.addEventListener('click', event => {
      if (event.target != dialog) return;
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
        dialog.close();
    });
    dialog.showModal();
    if (innerWidth >= 600) {
      const r = trigger.getBoundingClientRect();
      dialog.style.left = Math.max(8, Math.min(r.left, innerWidth - dialog.offsetWidth - 8)) + 'px';
      dialog.style.top = Math.max(8, Math.min(r.bottom + 3, innerHeight - dialog.offsetHeight - 8)) + 'px';
    }
  }

  startAdd(index, trigger) {
    const period = this.columns()[+index];
    const name = _ui_plan_relative_name(period);
    const dialog = $(String(html`
      <dialog class="board-task-dialog plan-task-picker" aria-labelledby="plan-picker-title">
        <header><strong id="plan-picker-title">Add task · ${name}</strong>
          <button type="button" data-close aria-label="Close task picker">×</button></header>
        <input type="search" role="combobox" aria-label="Search tasks by name or project" autocomplete="off"
          placeholder="Search tasks by name or project…" aria-controls="plan-picker-results" aria-expanded="true" autofocus>
        <div id="plan-picker-results" class="suggest-list" role="listbox" aria-label="Matching tasks"></div>
        <button type="button" class="plan-create-task" hidden></button>
      </dialog>`))[0];
    const input = dialog.querySelector('input');
    const list = dialog.querySelector('[role=listbox]');
    const create = dialog.querySelector('.plan-create-task');
    const planned = new Set(plan_tasks(plan_get(period.key)));
    const tasks = Object.values(back.data.tasks).filter(t => plan_is_open(t) && !t.stream && !t.hidden);
    const importance = new Map(tasks.map(t => [t.id, task_calc_importance(t)]));
    tasks.sort((a, b) => importance.get(b.id) - importance.get(a.id) || b.created - a.created);
    let choices, active, added, createText;
    const select = index => {
      choices[active]?.setAttribute('aria-selected', 'false');
      active = index;
      const row = choices[index];
      row.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', row.id);
      row.scrollIntoView({ block: 'nearest' });
    };
    const add = task => {
      if (!task || plan_tasks(plan_get(period.key)).includes(task.id)) return;
      plan_move_task(task.id, null, period);
      added = task;
      dialog.close();
    };
    const search = () => {
      const text = input.value.trim();
      const match = task_search_matcher(text);
      const query = text.toLowerCase();
      const prefix = t => query && t.name.toLowerCase().startsWith(query);
      const matches = tasks.filter(match).sort((a, b) => Number(planned.has(a.id)) - Number(planned.has(b.id)) ||
        Number(prefix(b)) - Number(prefix(a))).slice(0, 50);
      list.replaceChildren();
      input.removeAttribute('aria-activedescendant');
      choices = [];
      active = -1;
      for (const task of matches) {
        const option = document.createElement('button');
        option.type = 'button';
        option.className = 'suggest-row';
        option.setAttribute('role', 'option');
        option.tabIndex = -1;
        option.id = 'plan-option-' + list.childElementCount;
        option.setAttribute('aria-selected', 'false');
        option.disabled = planned.has(task.id);
        const meta = ui_suggest_label([task.project, option.disabled && 'Already planned'].filter(Boolean).join(' · '), text);
        meta.classList.add('suggest-detail');
        option.append(ui_suggest_swatch(project_display_color(task.project)), ui_suggest_label(task.name, text), meta);
        option.onclick = () => add(task);
        list.append(option);
        if (!option.disabled) choices.push(option);
      }
      if (choices.length) {
        active = 0;
        choices[0].setAttribute('aria-selected', 'true');
        input.setAttribute('aria-activedescendant', choices[0].id);
      }
      if (!matches.length) {
        const empty = document.createElement('div');
        empty.className = 'suggest-empty';
        empty.textContent = text ? 'No matching tasks' : 'Type a name to create a task.';
        list.append(empty);
      }
      list.scrollTop = 0;
      const parsed = quickadd_parse(text);
      create.hidden = !parsed.name || parsed.stream;
      create.textContent = 'Create and plan “' + text + '”';
    };
    input.oninput = search;
    input.onkeydown = event => {
      if (event.key != 'Tab') ui_suggest_key(event, {
        length: choices.length, active, select, accept: i => choices[i].click(), close: () => dialog.close(),
      });
    };
    create.onclick = () => { createText = input.value; dialog.close(); };
    search();
    this.showPlanDialog(dialog, trigger, 'startAdd', index, () => {
      if (createText) {
        added = ui_quickadd_create_task(createText);
        plan_move_task(added.id, null, period);
      }
      if (createText && this == _home_plan) ui_home_update_list();
      else if (added) this.refreshBoard();
      (this.$root.find('[data-action=startAdd][data-arg="' + index + '"]:visible')[0] || trigger).focus({ preventScroll: true });
    });
  }

  openMenu(id, trigger) {
    const task = back.data.tasks[id];
    const columns = this.columns();
    const row = trigger.closest('task');
    const cell = row.closest('[data-box]')?.dataset.box;
    const col = cell && cell != 'backlog' && !row.classList.contains('board-ghost') ? +cell.split(':')[0] : null;
    const period = columns[col];
    const areas = area_list();
    const auto = area_of_auto(task);
    const periods = columns.map((p, i) => {
      const name = _ui_plan_target_name(p);
      if (plan_tasks(plan_get(p.key)).includes(id)) {
        return html`<button type="button" data-remove="${i}">Remove from ${name}</button>`;
      }
      if (!period) return html`<button type="button" data-add="${i}">Plan for ${name}</button>`;
      return html`<button type="button" data-move="${i}">Move to ${name}</button>
        <button type="button" data-add="${i}">Copy to ${name}</button>`;
    });
    const areaId = area_of(task)?.id;
    const groupIds = period ? plan_tasks(plan_get(period.key)).filter(key =>
      back.data.tasks[key] && area_of(back.data.tasks[key])?.id == areaId) : [];
    const position = groupIds.indexOf(id);
    const dialog = $(String(html`
      <dialog class="board-task-dialog" aria-labelledby="plan-task-title">
        <header><strong id="plan-task-title">${task.name}</strong><button type="button" aria-label="Close planning menu" data-close>×</button></header>
        <div class="board-dialog-periods">
          ${periods.length ? periods : html`<button type="button" data-new-plan>Create plan and add task…</button>`}
        </div>
        ${groupIds.length > 1 ? html`<div class="board-dialog-order">
          <button type="button" data-step="-1" ${position == 0 ? raw('disabled') : ''}>Move up</button>
          <button type="button" data-step="1" ${position == groupIds.length - 1 ? raw('disabled') : ''}>Move down</button>
        </div>` : ''}
        ${areas.length ? html`<label>Task area<select aria-describedby="board-area-explanation">
          <option value="">Automatic · ${auto?.name || 'No area'}</option>
          ${areas.map(a => html`<option value="${a.id}" ${a.id == task.area ? raw('selected') : ''}>${a.name}</option>`)}
        </select></label><small id="board-area-explanation">Changing area updates this task in every plan and time report.</small>` : ''}
      </dialog>`))[0];
    let changed = false, createPlan = false;
    dialog.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button || button.hasAttribute('data-close')) return;
      const { add, remove, move, step } = button.dataset;
      if (button.hasAttribute('data-new-plan')) {
        createPlan = true;
        dialog.close();
        return;
      }
      if (step !== undefined) {
        const before = groupIds[position + (+step < 0 ? -1 : 2)];
        plan_move_task(id, null, period, before);
      } else if (remove !== undefined) plan_move_task(id, columns[+remove], null);
      else if (move !== undefined) plan_move_task(id, period, columns[+move]);
      else if (add !== undefined) plan_move_task(id, null, columns[+add]);
      changed = true;
      dialog.close();
    });
    dialog.querySelector('select')?.addEventListener('change', event => {
      if (event.target.value) task.area = event.target.value;
      else delete task.area;
      back.set_dirty();
      changed = true;
      dialog.close();
    });
    this.showPlanDialog(dialog, trigger, 'openMenu', id, () => {
      if (changed) this.refreshBoard();
      const buttons = this.$root.find('task[data-uuid="' + CSS.escape(id) + '"] .board-move:visible').toArray();
      const same = buttons.find(b => b.closest('[data-box]')?.dataset.box == cell);
      const fallback = this.$root.find('[data-action=startAdd][data-arg="' + col + '"]:visible')[0] ||
        this.$root.find('.board-search:visible, [data-action=startAdd]:visible')[0];
      (trigger.isConnected && trigger.getClientRects().length ? trigger : same || buttons[0] || fallback)?.focus({ preventScroll: true });
      if (createPlan) this.newCustom(id);
    });
    dialog.querySelector('.board-dialog-periods button')?.focus({ preventScroll: true });
  }
}
