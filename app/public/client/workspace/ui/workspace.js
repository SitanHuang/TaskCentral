const workspaceViews = [...document.querySelectorAll('.app-nav [data-menu], #more-menu [data-menu]')];
const workspaceNarrow = matchMedia('(max-width: 760px)');

function ui_workspace_sidebar(open) {
  const frame = document.querySelector('.workspace-frame');
  const toggle = document.getElementById('sidebar-toggle');
  const drawer = document.getElementById('primary-sidebar');
  const wasInside = drawer.contains(document.activeElement);
  frame.classList.toggle('options-open', workspaceNarrow.matches && open);
  frame.querySelector('.editor-group').inert = workspaceNarrow.matches && open;
  toggle.setAttribute('aria-expanded', String(workspaceNarrow.matches && open));
  if (workspaceNarrow.matches && open) document.getElementById('close-options').focus();
  else if (wasInside && workspaceNarrow.matches) toggle.focus();
}

function ui_workspace_focus() {
  const current = document.querySelector(workspaceNarrow.matches ? '.app-nav [aria-current=page]' : 'nav [aria-current=page]');
  (current || document.getElementById('more-views')).focus({ preventScroll: true });
}

function ui_workspace_fold(folded) {
  const frame = document.querySelector('.workspace-frame');
  if (frame.classList.contains('sidebar-folded') == folded) return;
  frame.classList.toggle('sidebar-folded', folded);
  // Metrics sizes its graph to the editor when the view is drawn.
  _metrics_mtime = undefined;
  if (_ui_menu_current_menu == 'metrics') ui_menu_select_metrics();
  const button = document.getElementById('sidebar-fold');
  const label = folded ? 'Expand sidebar' : 'Collapse sidebar';
  button.setAttribute('aria-expanded', String(!folded));
  button.setAttribute('aria-label', label);
  button.title = label;
  button.firstElementChild.className = 'codicon codicon-layout-sidebar-left' + (folded ? '-off' : '');
}

function ui_workspace_init() {
  for (const item of [...workspaceViews, document.querySelector('#more-menu [data-find-task]')])
    item.title = item.textContent.trim();
  const fold = document.getElementById('sidebar-fold');
  fold.onclick = () => {
    const folded = fold.getAttribute('aria-expanded') == 'true';
    localStorage.tc_sidebar_folded = folded ? '1' : '0';
    ui_workspace_fold(folded);
  };
  const more = document.getElementById('more-menu');
  const moreButton = document.getElementById('more-views');
  function layout() {
    ui_workspace_fold(!workspaceNarrow.matches && localStorage.tc_sidebar_folded == '1');
    if (workspaceNarrow.matches) more.setAttribute('popover', 'auto');
    else more.removeAttribute('popover');
    ui_workspace_sidebar(false);
  }
  layout();
  more.addEventListener('beforetoggle', e => {
    const open = e.newState == 'open';
    moreButton.setAttribute('aria-expanded', String(open));
    if (open) ui_workspace_sidebar(false);
  });
  const navigate = e => {
    const link = e.target.closest('a[data-menu]');
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (more.matches(':popover-open')) more.hidePopover();
    ui_workspace_sidebar(false);
    const id = link.dataset.menu;
    if (id == 'home' && _selected_task) {
      ui_detail_close(false);
      if (history.state?.task) ui_navigation_record('home', null, true);
    }
    ui_menu_select(id);
    ui_workspace_focus();
  };
  document.querySelector('.app-nav').addEventListener('click', navigate);
  more.addEventListener('click', navigate);
  workspaceNarrow.addEventListener('change', layout);
  document.getElementById('sidebar-toggle').onclick = () => ui_workspace_sidebar(true);
  document.getElementById('close-options').onclick = () => ui_workspace_sidebar(false);
  document.querySelector('.drawer-backdrop').onclick = () => ui_workspace_sidebar(false);
  const projectSection = document.getElementById('project-tree').closest('details');
  const key = 'tc_project_tree:' + back.user.name;
  const saved = JSON.parse(localStorage.getItem(key) || '{}');
  _explorerExpanded = new Set(saved.expanded);
  projectSection.open = !saved.closed;
  projectSection.addEventListener('toggle', ui_explorer_save_folds);
  ui_home_init_view_select();
  document.querySelector('#editor-project button').onclick = async () => {
    if (_ui_menu_current_menu == 'home') {
      ui_home_scope_project(null);
      document.getElementById('home-mode-button').focus();
    } else {
      await ui_log_scope_project(null);
      ui_workspace_focus();
    }
  };
  document.querySelector('.explorer').addEventListener('click', e => {
    if (workspaceNarrow.matches && e.target.closest('.tree-row, .settings-nav button, .filter-preset'))
      ui_workspace_sidebar(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key == 'Escape' && document.querySelector('.workspace-frame.options-open') &&
        !document.querySelector('dialog[open], .modal.is-open')) ui_workspace_sidebar(false);
  });
}

function ui_workspace_open(id) {
  const view = workspaceViews.find(link => link.dataset.menu == id);
  const title = view.textContent.trim();
  for (const link of workspaceViews) {
    if (link == view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.getElementById('view-title').textContent = title;
  document.getElementById('home-mode-button').hidden = id != 'home';
  document.getElementById('log-color-control').hidden = id != 'log';
  document.getElementById('home-find-task').hidden = id != 'home';
  document.getElementById('more-views').classList.toggle('secondary-active', !!view.closest('#more-menu'));
  ui_workspace_project_path(id == 'home' ? HOME_QUERY.__project?.path : id == 'log' ? LOG_QUERY.__project : null);
  document.title = title + ' · TaskCentral';
  for (const section of document.querySelectorAll('.explorer-section')) {
    section.hidden = !section.dataset.context.split(' ').includes(id);
  }
  const labels = { home: 'Filters', log: 'Filters', plan: 'Areas', settings: 'Categories',
    trackers: 'Tracker options', treemap: 'Filters', cookbook: 'Contents',
    metrics: 'Filters', forecast: 'Filters', gantt: 'Timeline' };
  const options = document.getElementById('sidebar-toggle');
  options.hidden = !labels[id];
  options.querySelector('span').textContent = labels[id] || '';
  document.getElementById('explorer-title').textContent = labels[id] || '';
}

function ui_workspace_project_path(path) {
  const scope = document.getElementById('editor-project');
  scope.hidden = !path;
  if (path) {
    scope.querySelector('span').textContent = path;
    scope.querySelector('button').setAttribute('aria-label', 'Clear project ' + path);
  }
}

function ui_explorer_row(label, glyph, callback) {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'tree-row';
  const icon = document.createElement('i');
  icon.className = 'codicon codicon-' + glyph;
  icon.setAttribute('aria-hidden', 'true');
  row.append(icon, document.createTextNode(label));
  row.title = label;
  row.onclick = callback;
  return row;
}

let _explorerProjectsKey;
let _explorerExpanded;

function ui_explorer_save_folds() {
  const section = document.getElementById('project-tree').closest('details');
  localStorage.setItem('tc_project_tree:' + back.user.name,
    JSON.stringify({ expanded: [..._explorerExpanded], closed: !section.open }));
}

function ui_explorer_reveal(path) {
  const tree = document.getElementById('project-tree');
  tree.closest('details').open = true;
  ui_explorer_projects(path);
  if (workspaceNarrow.matches) ui_workspace_sidebar(true);
  else ui_workspace_fold(false);
  const row = tree.querySelector('[data-project-path="' + CSS.escape(path) + '"]');
  row?.focus();
  row?.scrollIntoView({ block: 'nearest' });
}

function ui_explorer_mark_selected(path) {
  const tree = document.getElementById('project-tree');
  tree.querySelector('[aria-current]')?.removeAttribute('aria-current');
  tree.querySelector('[data-project-path="' + CSS.escape(path || '') + '"]')?.setAttribute('aria-current', 'true');
}

function ui_explorer_selected() {
  if (_ui_menu_current_menu == 'log') return LOG_QUERY.__project;
  if (_ui_menu_current_menu == 'treemap') return _tracker_treemap.state.path;
  return HOME_QUERY.__project?.path;
}

function ui_explorer_new_project(path, entry, trigger) {
  const tree = document.getElementById('project-tree');
  tree.querySelector('.project-create')?.remove();
  const form = document.createElement('form');
  form.className = 'project-create';
  const input = document.createElement('input');
  input.required = true;
  input.placeholder = 'Project name';
  input.setAttribute('aria-label', path ? 'New project under ' + path : 'New top-level project');
  const save = document.createElement('button');
  save.type = 'submit';
  save.className = 'chrome-button';
  save.setAttribute('aria-label', 'Create project');
  save.innerHTML = '<i class="codicon codicon-check" aria-hidden="true"></i>';
  form.append(input, save);
  entry.after(form);
  input.focus();
  input.oninput = () => input.setCustomValidity('');
  form.onkeydown = e => {
    if (e.key == 'Escape') {
      e.stopPropagation();
      form.remove();
      trigger.focus();
    }
  };
  form.onsubmit = e => {
    e.preventDefault();
    const name = input.value.trim();
    const full = path ? path + '.' + name : name;
    if (!name || name.split('.').some(part => !part.trim()))
      input.setCustomValidity('Enter a name for each part of the project.');
    else if (Object.hasOwn(back.data.projects, full))
      input.setCustomValidity('A project with this name already exists.');
    if (!input.reportValidity()) return;
    back.data.projects[full] = project_new_at(full);
    back.set_dirty();
    if (_home_addForm.hasClass('focus-within')) _ui_home_add_update_actions();
    ui_explorer_projects(full);
    tree.querySelector('[data-project-path="' + CSS.escape(full) + '"]')?.focus();
  };
}

function ui_explorer_projects(reveal) {
  const projects = back.data.projects;
  const selected = ui_explorer_selected();
  const names = Object.keys(projects).filter(name => name != 'default' && !projects[name].hidden);
  if (reveal && !names.includes(reveal)) names.push(reveal);
  const key = JSON.stringify([_ui_menu_current_menu, names.map(name => [name, projects[name]?.color])]);
  if (key == _explorerProjectsKey && !reveal) {
    ui_explorer_mark_selected(selected);
    return;
  }
  _explorerProjectsKey = key;
  const tree = document.getElementById('project-tree');
  if (reveal) {
    for (let dot = reveal.indexOf('.'); dot >= 0; dot = reveal.indexOf('.', dot + 1))
      _explorerExpanded.add(reveal.slice(0, dot));
    if (names.some(name => name.startsWith(reveal + '.'))) _explorerExpanded.add(reveal);
    ui_explorer_save_folds();
  }
  const colors = project_display_palette();
  const root = new Map();
  for (const path of names) {
    let children = root;
    for (const part of path.split('.')) {
      if (!children.has(part)) children.set(part, new Map());
      children = children.get(part);
    }
  }

  function action(entry, glyph, label, callback) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chrome-button project-action';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.innerHTML = '<i class="codicon codicon-' + glyph + '" aria-hidden="true"></i>';
    button.onclick = () => callback(button);
    entry.append(button);
    return button;
  }

  function makeEntry(path, label, folder) {
    const entry = document.createElement('div');
    entry.className = 'project-entry';
    const row = ui_explorer_row(label, folder ? 'folder' : 'file', () => {
      if (_ui_menu_current_menu == 'log') ui_log_scope_project(path || null, folder && !!path);
      else if (_ui_menu_current_menu == 'treemap') _tracker_treemap.openPath(path || null, false);
      else ui_home_scope_project(path || null, !!path);
    });
    row.dataset.projectPath = path;
    if ((ui_explorer_selected() || '') == path) row.setAttribute('aria-current', 'true');
    if (path) {
      row.title = 'Filter by ' + path;
      row.style.setProperty('--folder-color', colors(path));
    } else row.classList.add('project-root');
    entry.append(row);
    if (_ui_menu_current_menu != 'home') return entry;
    action(entry, 'new-folder', path ? 'New project under ' + path : 'New top-level project',
      button => ui_explorer_new_project(path, entry, button));
    if (path && path != 'default') {
      if (Object.hasOwn(projects, path)) {
        action(entry, 'edit', 'Edit ' + path, () =>
          _ui_home_project_raise_modal('ui_home_update_project_callback(_home_proj_form, true)', path));
      } else {
        const create = action(entry, 'add', 'Create project ' + path, () =>
          _ui_home_project_raise_modal('ui_home_add_project_callback(_home_proj_form, true)', null, path));
        create.title = 'Create ' + path + ' as a project with the color of its subprojects';
      }
    }
    return entry;
  }

  function populate(parent, nodes, prefix) {
    const ordered = [...nodes].sort(([a, aa], [b, bb]) =>
      Number(!!bb.size) - Number(!!aa.size) || a.localeCompare(b));
    for (const [label, children] of ordered) {
      const path = prefix ? prefix + '.' + label : label;
      const entry = makeEntry(path, label, !!children.size);
      parent.append(entry);
      if (!children.size) continue;
      const group = document.createElement('div');
      group.className = 'project-children';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'project-disclosure';
      toggle.innerHTML = '<i class="codicon codicon-chevron-right" aria-hidden="true"></i>';
      function expand(open) {
        group.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-label', (open ? 'Collapse ' : 'Expand ') + path);
        if (open && !group.childElementCount) populate(group, children, path);
      }
      toggle.onclick = () => {
        const open = group.hidden;
        if (open) _explorerExpanded.add(path);
        else _explorerExpanded.delete(path);
        expand(open);
        ui_explorer_save_folds();
      };
      entry.prepend(toggle);
      parent.append(group);
      expand(_explorerExpanded.has(path));
    }
  }
  tree.replaceChildren(makeEntry('', 'All projects', true));
  populate(tree, root, '');
}

function ui_explorer_index(container, entries) {
  const list = document.getElementById(container);
  list.replaceChildren();
  list.parentElement.hidden = !entries.length;
  for (const [label, icon, locate] of entries)
    list.append(ui_explorer_row(label, icon, () => locate()?.scrollIntoView({ block: 'nearest' })));
}

function ui_workspace_index(id) {
  if (['home', 'log', 'treemap'].includes(id)) ui_explorer_projects();
  if (id == 'trackers') ui_explorer_index('explorer-trackers', back.data.trackers.map((tracker, i) =>
    [tracker.name, 'pie-chart', () => document.querySelector('.trackers-list tracker[data-index="' + i + '"]')]));
  if (id == 'cookbook') ui_explorer_index('cookbook-outline', [...document.querySelectorAll('.cookbook h1, .cookbook h2')]
    .map(heading => [heading.textContent, 'symbol-key', () => heading]));
  if (id == 'plan') {
    const areas = _plan_view.columns().length ? area_list() : [];
    document.getElementById('sidebar-toggle').hidden = !areas.length;
    ui_explorer_index('explorer-areas', areas.map(area => [area.name, 'symbol-field', () => {
      let box = () => [...document.querySelectorAll('.plan [data-box]')].find(el =>
        el.dataset.box.endsWith(':' + area.id) && el.getClientRects().length);
      if (!box()) _plan_view.setPane('0');
      return box();
    }]));
  }
}
