function ui_task_finder_init() {
  const dialog = document.getElementById('view-picker');
  const search = dialog.querySelector('input');
  const results = dialog.querySelector('.picker-results');
  const lastActivity = new Map();
  const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  let items = [];
  const commands = new Map();
  let selected;
  let limit;

  function highlight(index) {
    if (selected) selected.removeAttribute('aria-selected');
    selected = items[index];
    if (selected) {
      selected.setAttribute('aria-selected', 'true');
      search.setAttribute('aria-activedescendant', selected.id);
      selected.scrollIntoView({ block: 'nearest' });
    } else {
      search.removeAttribute('aria-activedescendant');
    }
  }

  function heading(label) {
    const title = document.createElement('h3');
    title.textContent = label;
    results.append(title);
  }

  function option(item, id) {
    item.className = 'picker-item';
    item.id = id;
    item.tabIndex = -1;
    item.setAttribute('role', 'option');
    results.append(item);
  }

  function listCommands(query) {
    commands.clear();
    const home = workspaceViews.find(link => link.dataset.menu == 'home');
    const context = document.querySelectorAll('.explorer-section[data-context~="' + _ui_menu_current_menu + '"] > button.tree-row');
    const actions = [...context].filter(button => button.style.display != 'none');
    const entries = actions.map(button => [button.textContent.trim().replace('Edit filter…', 'Edit filters'), button, () => button.click()]);
    if (_ui_menu_current_menu == 'treemap') {
      const button = document.querySelector('.treemap-filter');
      entries.push(['Edit filters', button, () => button.click()]);
    }
    entries.push(['Add task', home, () => { home.click(); ui_home_focus_input(); }, 'add']);
    if (_ui_menu_current_menu == 'plan') {
      for (const button of document.querySelectorAll('.plan [data-action="editAreas"], .plan [aria-label="Unplanned work"]'))
        entries.push([button.getAttribute('aria-label'), button, () => button.click()]);
    }
    if (!entries.some(([label]) => label == 'Edit filters')) {
      const button = document.querySelector('[data-context="home"] .codicon-filter').parentElement;
      entries.push(['Edit Home filters', button, () => { home.click(); button.click(); }]);
    }
    const projectButton = document.getElementById('capture-new-project');
    entries.push(['New project', projectButton, () => { home.click(); projectButton.click(); }, 'new-folder']);
    const views = workspaceViews.map(link => [link.textContent.trim(), link, () => link.click()]);
    function group(label, rows) {
      const matches = rows.filter(([name]) => query.split(/\s+/).every(word => name.toLowerCase().includes(word)));
      if (!matches.length) return;
      heading(label);
      for (const [name, source, run, glyph] of matches) {
        const item = document.createElement('button');
        item.type = 'button';
        const icon = document.createElement('i');
        icon.className = glyph ? 'codicon codicon-' + glyph : source.querySelector('i').className;
        icon.setAttribute('aria-hidden', 'true');
        item.append(icon, ui_suggest_label(name, query));
        option(item, 'pick-command-' + commands.size);
        commands.set(item.id, run);
      }
    }
    if (views.some(([label]) => label.toLowerCase() == query)) {
      group('Views', views);
      group('Actions', entries);
    } else {
      group('Actions', entries);
      group('Views', views);
    }
  }

  function filter(selectedIndex = 0) {
    const query = search.value.trim().toLowerCase();
    results.replaceChildren();
    if (query) listCommands(query);
    const matches = (query ? Object.values(back.data.tasks).filter(task_search_matcher(query)) :
      _ui_log_picker_tasks('').filter(task => !task.hidden).slice(0, 6)).map(task => {
      if (!lastActivity.has(task.id)) lastActivity.set(task.id, plan_last_activity(task));
      return {
        task, name: task.name.toLowerCase(), archived: Number(task.hidden || task.status == 'completed'),
        lastActive: lastActivity.get(task.id),
      };
    });
    matches.sort((a, b) => a.archived - b.archived ||
      Number(b.name.startsWith(query)) - Number(a.name.startsWith(query)) ||
      b.lastActive - a.lastActive || a.name.localeCompare(b.name));
    if (matches.length) heading(query ? 'Tasks' : 'Recently worked on');
    const counts = new Map();
    for (const { task } of matches) {
      const key = JSON.stringify([task.name, task.project]);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    for (const { task, lastActive } of matches.slice(0, limit)) {
      const item = document.createElement('button');
      item.type = 'button';
      item.dataset.task = task.id;
      const icon = document.createElement('i');
      const glyph = task.status == 'completed' ? 'pass' : task.stream ? 'sync' : 'tasklist';
      icon.className = 'codicon codicon-' + glyph;
      icon.setAttribute('aria-hidden', 'true');
      const label = ui_suggest_label(task.name, query);
      label.classList.add('pick-name');
      const meta = document.createElement('span');
      meta.className = 'pick-meta';
      const repeated = counts.get(JSON.stringify([task.name, task.project])) > 1;
      meta.textContent = [task.project, task.status == 'completed' ? 'Completed' : '', task.hidden ? 'Hidden' : '',
        repeated && lastActive ? date.format(lastActive) : ''].filter(Boolean).join(' · ');
      item.title = [task.name, meta.textContent].filter(Boolean).join(' · ');
      item.append(icon, label, meta);
      option(item, 'pick-task-' + task.id);
    }
    if (matches.length > limit) {
      const more = document.createElement('button');
      more.type = 'button';
      more.textContent = 'Show more tasks (' + limit + ' of ' + matches.length + ')';
      option(more, 'pick-more');
    }
    if (!query) listCommands(query);
    items = [...results.querySelectorAll('.picker-item')];
    highlight(selectedIndex);
    if (!items.length) {
      const empty = document.createElement('p');
      empty.textContent = 'No matching tasks, views or actions.';
      results.append(empty);
    }
  }

  function open() {
    lastActivity.clear();
    limit = 30;
    search.value = '';
    ui_navigation_native(dialog);
    search.focus();
    filter();
  }

  for (const button of document.querySelectorAll('[data-find-task]')) button.onclick = () => {
    document.querySelector('#more-menu:popover-open')?.hidePopover();
    open();
  };
  dialog.querySelector('.icon-button').onclick = () => dialog.close();
  dialog.addEventListener('click', e => {
    if (e.target == dialog) {
      const rect = dialog.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)
        dialog.close();
    }
    const item = e.target.closest('.picker-item');
    if (item) {
      if (item.id == 'pick-more') {
        limit += 30;
        filter(items.indexOf(item));
        search.focus();
        return;
      }
      const run = commands.get(item.id);
      if (run) {
        // Finish the picker's Back step before opening another view or editor.
        window.addEventListener('popstate', run, { once: true });
        dialog.close();
        return;
      }
      dialog.close();
      if (workspaceNarrow.matches) ui_workspace_sidebar(false);
      ui_detail_open_task(back.data.tasks[item.dataset.task]);
    }
  });
  search.oninput = () => {
    limit = 30;
    filter();
  };
  dialog.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key == 'Escape') {
      e.stopPropagation();
      return;
    }
    if (e.target != search || !items.length) return;
    if (e.key == 'Enter') {
      e.preventDefault();
      selected.click();
    } else if (e.key == 'ArrowDown' || e.key == 'ArrowUp') {
      e.preventDefault();
      const step = e.key == 'ArrowDown' ? 1 : -1;
      highlight((items.indexOf(selected) + step + items.length) % items.length);
    }
  });
  document.addEventListener('keydown', e => {
    const shortcut = (e.altKey && e.code == 'KeyK') || ((e.ctrlKey || e.metaKey) && e.code == 'KeyP');
    if (shortcut && !e.shiftKey &&
        !document.querySelector('.modal.is-open, dialog[open]')) {
      e.preventDefault();
      open();
    }
  });
}
