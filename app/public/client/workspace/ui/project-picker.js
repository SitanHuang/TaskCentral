function ui_project_picker_sync(trigger) {
  const name = document.getElementById(trigger.dataset.projectPicker).value;
  const project = back.data.projects[name];
  const label = name ? name + (!project ? ' (new)' : '') : 'No project';
  trigger.setAttribute('aria-label', 'Task project, ' + label);
  trigger.title = label;
  const color = name ? project_display_color(name) : 'transparent';
  if (trigger.dataset.label == label && trigger.dataset.color == color) return;
  trigger.dataset.label = label;
  trigger.dataset.color = color;
  const chevron = document.createElement('i');
  chevron.className = 'codicon codicon-chevron-down';
  chevron.setAttribute('aria-hidden', 'true');
  trigger.replaceChildren(ui_suggest_swatch(color), ui_suggest_label(label, ''), chevron);
}

function ui_project_picker_attach(trigger) {
  const field = document.getElementById(trigger.dataset.projectPicker);
  const popup = document.createElement('div');
  popup.id = trigger.id + '-popup';
  popup.className = 'project-picker-popup suggest-list';
  popup.popover = 'auto';
  popup.setAttribute('role', 'dialog');
  popup.setAttribute('aria-label', 'Choose a project');
  popup.innerHTML = `
    <div class="project-picker-tools">
      <input type="search" role="combobox" aria-label="Find project" placeholder="Find project…" aria-autocomplete="list" aria-expanded="true" autocomplete="off">
      <label hidden><input type="checkbox"> Show hidden projects</label>
    </div>
    <div role="listbox" aria-label="Projects"></div>
    <div class="suggest-empty" role="status" hidden>No projects found</div>`;
  // Keep the popup inside its form or task inspector when it enters the top layer.
  field.after(popup);
  const search = popup.querySelector('[role=combobox]');
  const list = popup.querySelector('[role=listbox]');
  const empty = popup.querySelector('[role=status]');
  const hidden = popup.querySelector('[type=checkbox]');
  const filterHidden = trigger.hasAttribute('data-filter-hidden');
  list.id = trigger.id + '-choices';
  search.setAttribute('aria-controls', list.id);
  trigger.setAttribute('aria-controls', popup.id);
  let names = [], active = -1;

  function select(index, scroll = true) {
    list.children[active]?.setAttribute('aria-selected', 'false');
    active = index;
    const row = list.children[index];
    if (!row) {
      search.removeAttribute('aria-activedescendant');
      return;
    }
    row.setAttribute('aria-selected', 'true');
    search.setAttribute('aria-activedescendant', row.id);
    if (scroll) row.scrollIntoView({ block: 'nearest' });
  }

  function render() {
    const query = search.value.trim();
    names = _quickadd_project_matches(query, Infinity)
      .filter(item => !item.isNew && (!filterHidden || hidden.checked || !back.data.projects[item.name].hidden || item.name == field.value))
      .map(item => item.name);
    if (!query || 'no project'.includes(query.toLowerCase())) names.unshift('');
    const rows = names.map((name, index) => {
      const row = document.createElement('div');
      row.className = 'suggest-row';
      row.id = list.id + '-' + index;
      row.dataset.index = index;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'false');
      row.append(ui_suggest_swatch(back.data.projects[name]?.color), ui_suggest_label(name || 'No project', query));
      return row;
    });
    list.replaceChildren(...rows);
    empty.hidden = !!names.length;
    select(query ? 0 : Math.max(0, names.indexOf(field.value)));
  }

  const position = () => ui_suggest_position(trigger, popup, 310);

  function close() {
    popup.hidePopover();
    trigger.focus({ preventScroll: true });
  }

  function accept(index) {
    const name = names[index];
    if (name === undefined) return;
    field.value = name;
    field.dispatchEvent(new Event('change', { bubbles: true }));
    close();
  }

  function open() {
    if (popup.matches(':popover-open')) { close(); return; }
    search.value = '';
    hidden.checked = false;
    hidden.parentElement.hidden = !filterHidden || !Object.values(back.data.projects).some(project => project.hidden);
    popup.showPopover();
    position();
    render();
    position();
    search.focus({ preventScroll: true });
    trigger.setAttribute('aria-expanded', 'true');
  }

  trigger.onclick = open;
  trigger.onkeydown = e => {
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      open();
    }
  };
  popup.addEventListener('toggle', e => {
    const opened = e.newState == 'open';
    trigger.setAttribute('aria-expanded', opened);
    for (const target of [window, window.visualViewport].filter(Boolean))
      target[opened ? 'addEventListener' : 'removeEventListener']('resize', position);
  });
  search.oninput = () => { render(); position(); };
  hidden.onchange = () => {
    if (popup.matches(':popover-open')) { render(); position(); }
  };
  popup.onkeydown = e => {
    if (e.isComposing) return;
    if (e.target == search && e.key == 'Tab' && !e.shiftKey && !hidden.parentElement.hidden) return;
    if (e.key == 'Escape' || e.target == search) {
      if (ui_suggest_key(e, { length: names.length, active, select, accept, close })) return;
      if (e.key == 'Enter') e.preventDefault();
    }
  };
  popup.onfocusout = e => {
    if (e.relatedTarget && !popup.contains(e.relatedTarget) && popup.matches(':popover-open')) popup.hidePopover();
  };
  list.onpointermove = e => {
    const row = e.target.closest('[role=option]');
    if (e.pointerType == 'mouse' && row) select(Number(row.dataset.index), false);
  };
  list.onmousedown = e => e.preventDefault();
  list.onclick = e => {
    const row = e.target.closest('[role=option]');
    if (row) accept(Number(row.dataset.index));
  };
}

document.querySelectorAll('[data-project-picker]').forEach(ui_project_picker_attach);
