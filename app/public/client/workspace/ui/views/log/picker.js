/*
 * Task picker for a period drawn on the Log calendar. Open tasks worked on in
 * the last 14 days are listed first, and typing searches all open tasks by
 * name and project. On narrow screens the picker is a bottom sheet.
 */
class LogTaskPicker extends View {
  constructor() {
    super('<div class="log-picker suggest-list"></div>');
    this.$root.on('keydown', 'input', e => this.move(e));
  }

  open(anchor, { head, touch, onPick, onCancel }) {
    Object.assign(this, { touch, onPick, onCancel });
    this.state = { head, q: '', sel: 0, tasks: _ui_log_picker_tasks('') };

    this.$root.appendTo(_log_con);
    this.render();
    this.place(anchor);
    this.focus();
  }

  close() {
    this.$root.detach();
  }

  setHead(head) {
    this.set({ head });
    this.focus();
  }

  // the on-screen keyboard would cover most of the calendar
  focus() {
    if (!this.touch)
      this.$root.find('input').focus();
  }

  place(r) {
    const area = _log_con[0].getBoundingClientRect();
    const sheet = area.width < 600;
    this.$root.css({left: '', top: ''});
    this.$root.toggleClass('log-picker-sheet', sheet);
    if (sheet)
      return;

    const w = this.$root.outerWidth();
    const h = this.$root.outerHeight();
    let left = r.right - area.left + 8;
    if (left + w > area.width - 8)
      left = r.left - area.left - w - 8;
    this.$root.css({
      left: Math.max(8, left),
      top: Math.max(8, Math.min(r.top - area.top, area.height - h - 8)),
    });
  }

  template() {
    return html`
      <div class="log-picker-head">
        <span>${this.state.head}</span>
        <button type="button" class="chrome-button" aria-label="Cancel" data-action="cancel"><i class="codicon codicon-close" aria-hidden="true"></i></button>
      </div>
      <input type="text" placeholder="Search open tasks" role="combobox" aria-label="Search open tasks" aria-controls="log-task-results" aria-expanded="true" aria-autocomplete="list" autocomplete="off" spellcheck="false"
        value="${this.state.q}" data-key="q" data-input="search" aria-activedescendant="${this.state.tasks.length ? 'log-option-0' : ''}">
      <ul role="listbox" id="log-task-results">${this.items()}</ul>
    `;
  }

  items() {
    const { q, sel, tasks } = this.state;
    if (!tasks.length)
      return html`<li class="log-picker-empty">${q ? 'No open task matches this search.' : 'Type to search all open tasks.'}</li>`;

    return tasks.map((task, i) => html`
      <li class="suggest-row" id="log-option-${i}" role="option" aria-selected="${String(i == sel)}" data-action="pick" data-arg="${task.id}">
        <i class="suggest-swatch" style="--suggest-color: ${project_display_color(task.project)}"></i>
        <span>${task.name}</span>
        <small class="suggest-detail">${task.project || ''}</small>
      </li>`);
  }

  // only the list is replaced, since re-rendering the input while typing
  // would disturb it
  search(arg, input) {
    this.state.q = input.value;
    this.state.tasks = _ui_log_picker_tasks(input.value.trim());
    this.state.sel = 0;
    this.$root.find('ul').html(String(this.items()));
    input.setAttribute('aria-activedescendant', this.state.tasks.length ? 'log-option-0' : '');
  }

  move(e) {
    ui_suggest_key(e, {
      length: this.state.tasks.length, active: this.state.sel,
      select: index => {
        this.state.sel = index;
        const row = this.$root.find('[role=option]').attr('aria-selected', 'false').eq(index).attr('aria-selected', 'true')[0];
        this.$root.find('input').attr('aria-activedescendant', row.id);
        row.scrollIntoView({ block: 'nearest' });
      },
      accept: () => this.pick(),
      close: () => this.cancel(),
    });
  }

  pick(id) {
    const task = id ? back.data.tasks[id] : this.state.tasks[this.state.sel];
    if (task)
      this.onPick(task);
  }

  cancel() {
    this.onCancel();
  }
}

function _ui_log_picker_tasks(q) {
  const re = q.startsWith('\\v') && fzy_compile_name(q);
  const matches = re ? task => re.test(task.name) : task_search_matcher(q);
  const cutoff = timestamp() - 14 * 8.64e+7;
  const recent = [];
  const rest = [];

  for (const id in back.data.tasks) {
    const task = back.data.tasks[id];
    if (task.status == 'completed' || task.status == 'recur' || (q && !matches(task)))
      continue;
    const last = task_get_latest_start_stamp(task) || 0;
    (last >= cutoff ? recent : rest).push([last, task]);
  }

  const order = (a, b) => b[0] - a[0];
  return recent.sort(order)
    .concat(q ? rest.sort(order) : [])
    .slice(0, 50)
    .map(x => x[1]);
}
