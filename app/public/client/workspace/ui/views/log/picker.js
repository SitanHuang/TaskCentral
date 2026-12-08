/*
 * Task picker for a period drawn on the Log calendar. Open tasks worked on in
 * the last 14 days are listed first, and typing also searches completed tasks by
 * name and project. On narrow screens the picker is a bottom sheet.
 */
class LogTaskPicker extends View {
  constructor() {
    super('<div class="log-picker suggest-list"></div>');
    this.$root.on('keydown', 'input', e => this.move(e));
  }

  open(anchor, { head, touch, onPick, onCancel, host }) {
    Object.assign(this, { touch, onPick, onCancel });
    this.state = { head, q: '', sel: 0, tasks: _ui_log_picker_tasks('') };

    this.$root.appendTo(host || _log_con);
    this.render();
    if (!host) this.place(anchor);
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
      <input type="text" placeholder="Search tasks" role="combobox" aria-label="Search tasks" aria-controls="log-task-results" aria-expanded="true" aria-autocomplete="list" autocomplete="off" spellcheck="false"
        value="${this.state.q}" data-key="q" data-input="search" aria-activedescendant="${this.state.tasks.length ? 'log-option-0' : ''}">
      <ul role="listbox" id="log-task-results">${this.items()}</ul>
    `;
  }

  items() {
    const { q, sel, tasks } = this.state;
    if (!tasks.length)
      return html`<li class="log-picker-empty">${q ? 'No task matches this search.' : 'Type to search tasks.'}</li>`;

    return tasks.map((task, i) => html`
      <li class="suggest-row" id="log-option-${i}" role="option" aria-selected="${String(i == sel)}" data-action="pick" data-arg="${task.id}">
        <i class="suggest-swatch" style="--suggest-color: ${project_display_color(task.project)}"></i>
        <span>${task.name}</span>
        <small class="suggest-detail">${[task.project, task.status == 'completed' && 'Completed'].filter(Boolean).join(' · ')}</small>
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
