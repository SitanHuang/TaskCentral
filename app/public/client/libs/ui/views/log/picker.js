/*
 * Task picker for a period drawn on the Log calendar. Open tasks worked on in
 * the last 14 days are listed first, and typing searches all open tasks by
 * name. On narrow screens the picker is a bottom sheet.
 */
class LogTaskPicker extends View {
  constructor() {
    super('<div class="log-picker"></div>');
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
    const sheet = innerWidth < 600;
    this.$root.toggleClass('log-picker-sheet', sheet);
    if (sheet)
      return;

    const w = this.$root.outerWidth();
    const h = this.$root.outerHeight();
    let left = r.right + 8;
    if (left + w > innerWidth - 8)
      left = r.left - w - 8;
    this.$root.css({
      left: Math.max(8, left),
      top: Math.max(8, Math.min(r.top, innerHeight - h - 8)),
    });
  }

  template() {
    return html`
      <div class="log-picker-head">
        <span>${this.state.head}</span>
        <i class="fa fa-times" title="Cancel" data-action="cancel"></i>
      </div>
      <input type="text" placeholder="Search open tasks" autocomplete="off" spellcheck="false"
        value="${this.state.q}" data-key="q" data-input="search" data-enter="pick">
      <ul>${this.items()}</ul>
    `;
  }

  items() {
    const { q, sel, tasks } = this.state;
    if (!tasks.length)
      return html`<li class="log-picker-empty">${q ? 'No open task matches this search.' : 'Type to search all open tasks.'}</li>`;

    return tasks.map((task, i) => html`
      <li class="${i == sel ? 'sel' : ''}" data-action="pick" data-arg="${task.id}">
        <i style="background: ${back.data.projects[task.project || 'default']?.color}"></i>
        <span>${task.name}</span>
        <small>${task.project || ''}</small>
      </li>`);
  }

  // only the list is replaced, since re-rendering the input while typing
  // would disturb it
  search(arg, input) {
    this.state.q = input.value;
    this.state.tasks = _ui_log_picker_tasks(input.value.trim());
    this.state.sel = 0;
    this.$root.find('ul').html(String(this.items()));
  }

  move(e) {
    if (e.key != 'ArrowDown' && e.key != 'ArrowUp')
      return;
    e.preventDefault();

    const sel = this.state.sel + (e.key == 'ArrowDown' ? 1 : -1);
    if (sel < 0 || sel >= this.state.tasks.length)
      return;
    this.state.sel = sel;
    this.$root.find('li').removeClass('sel').eq(sel).addClass('sel')[0]
      .scrollIntoView({ block: 'nearest' });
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
  const re = q ? fzy_compile_name(q) : null;
  const cutoff = timestamp() - 14 * 8.64e+7;
  const recent = [];
  const rest = [];

  for (const id in back.data.tasks) {
    const task = back.data.tasks[id];
    if (task.status == 'completed' || task.status == 'recur' || (re && !re.test(task.name)))
      continue;
    const last = task_get_latest_start_stamp(task) || 0;
    (last >= cutoff ? recent : rest).push([last, task]);
  }

  const order = (a, b) => b[0] - a[0];
  return recent.sort(order)
    .concat(re ? rest.sort(order) : [])
    .slice(0, 50)
    .map(x => x[1]);
}
