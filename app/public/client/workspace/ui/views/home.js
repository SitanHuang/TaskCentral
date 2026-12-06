let _home_addForm;
let _home_con;
let _home_init;
let _home_proj_form;
let _home_project_search_input;
let _home_capture_manual;
let _home_capture_scope;
let _home_capture_stream_filter;

function ui_menu_select_home(_resetForm) {
  _home_con = $('.content-container > div.home');
  _home_addForm = $('#add-form');
  ui_home_update_mode_btn();

  _home_project_search_input = _home_addForm.find('.projects .project-search-form input')[0];

  if (_resetForm) {
    _home_capture_manual = undefined;
    _home_capture_stream_filter = undefined;
    _home_addForm[0].reset();
    _home_addForm.find('input:not([name=project])').val('').change().blur(); // to trigger all listeners
    // ^ sliders should automatically go to center
    _home_addForm.find('.recur-intervals input[type="number"]').val("0");
    _home_addForm.find('#add-form-recur-limit').val("3");
    $('#add-form-recurrence')[0].checked = false;
    $('#add-form-stream')[0].checked = false;
  }

  // this binds the datepicker click listener
  ui_home_add_date_changed();

  if (_selected_task)
    ui_detail_select_task(_selected_task);
  else if (_home_detail)
    ui_detail_close();

  ui_home_update_list();

  let target_provider = () => HOME_QUERY;
  let callback_provider = () => ui_home_filter_callback;

  ui_filter_update_holders(target_provider, callback_provider);

  ui_quickadd_attach(_home_addForm.find('input[name=name]')[0], { onParse: _ui_home_capture_preview });
  _home_addForm.off('.capture')
    .on('focusin.capture click.capture', 'input[name=name]', ui_home_add_input_focus)
    .on('input.capture', 'input[name=name]', function () {
      if (document.activeElement == this && this.value) ui_home_add_input_focus();
    })
    .on('keydown.capture', e => {
      if (e.key != 'Escape' || !_home_addForm.hasClass('focus-within')) return;
      ui_home_focus_input();
      _home_addForm.removeClass('focus-within');
      e.preventDefault();
      e.stopPropagation();
    })
    .on('focusout.capture', e => {
      if (e.relatedTarget && !_home_addForm[0].contains(e.relatedTarget) && !document.querySelector('.modal.is-open'))
        _home_addForm.removeClass('focus-within');
    });
  document.getElementById('capture-selected-project').onclick = () => _ui_home_choose_project('');
  document.getElementById('add-form-stream').onchange = _ui_home_capture_stream_hint;

  _home_project_search_input.oninput = () => _home_project_search_input.onchange();
  _home_project_search_input.onchange = () => {
    try {
      const matches = project_choice_matcher(_home_project_search_input.value);

      if (back.data._tele && _home_project_search_input.value.length) {
        back.data._tele._home_glob = new Date().getTime();
        back.data._tele._home_glob_s = _home_project_search_input.value;
        back.set_dirty();
      }

      _home_addForm.find('.capture-project-choices project[data-project]').each(function () {
        this.hidden = !!this.dataset.project && !matches(this.dataset.project);
      });

      _home_project_search_input.setCustomValidity("");
    } catch (e) {
      _home_project_search_input.setCustomValidity("Invalid pattern.");
    }
  };

  if (_resetForm) _home_addForm.removeClass('focus-within');


}

// =========================================
//                Add task
// =========================================

function ui_home_focus_input() {
  _home_addForm.find('input[name=name]').focus();
}

function ui_home_add_input_focus() {
  if (_home_addForm.hasClass('focus-within')) return;
  _home_addForm.addClass('focus-within');
  _ui_home_add_update_actions();
}

function _ui_home_choose_project(name) {
  _home_addForm.find('input[name=project]').val(name).change();
  ui_home_focus_input();
}

function _ui_home_add_update_actions() {
  const choices = _home_addForm.find('.capture-project-choices').empty();
  const selected = _home_addForm[0].elements.project.value;
  _home_addForm.find('.detail-row').removeClass('edit');
  $('#edit-capture-projects').attr('aria-pressed', 'false');
  const projects = back.data.projects;
  const hidden = document.getElementById('capture-hidden-projects');
  hidden.hidden = !Object.values(projects).some(project => project.hidden);
  hidden.onclick = () => {
    const show = hidden.getAttribute('aria-pressed') != 'true';
    hidden.setAttribute('aria-pressed', show);
    hidden.textContent = show ? 'Hide hidden' : 'Show hidden';
    choices.parent().toggleClass('show-hidden', show);
  };

  for (const name of ['', ...Object.keys(projects).sort(_project_user_sort_func())]) {
    const project = projects[name];
    const chip = $('<project>').attr('data-project', name)
      .toggleClass('hidden-project', !!project?.hidden)
      .css({ '--project-color': project?.color, '--project-text': project?.fontColor })
      .appendTo(choices);
    $('<button type="button" class="project-choice">')
      .text(name || 'No project').attr('aria-pressed', selected == name)
      .click(() => _ui_home_choose_project(name)).appendTo(chip);
    if (!name || name == 'default') continue;
    $('<button type="button" class="project-edit"><i class="codicon codicon-edit"></i></button>')
      .attr('aria-label', 'Edit ' + name).click(() =>
        _ui_home_project_raise_modal('ui_home_update_project_callback(_home_proj_form);', name)).appendTo(chip);
    $('<button type="button" class="project-edit"><i class="codicon codicon-trash"></i></button>')
      .attr('aria-label', 'Delete ' + name).click(() => ui_home_update_project_callback({
        oldname: name, name: '', color: project.color
      })).appendTo(chip);
  }
  _home_project_search_input.onchange();
}

function ui_home_toggle_project_edit(button) {
  const editing = button.getAttribute('aria-pressed') != 'true';
  button.setAttribute('aria-pressed', editing);
  _home_addForm.find('.detail-row').toggleClass('edit', editing);
}

function _ui_home_project_raise_modal(onsubmit, oldname, suggestedName) {
  let $modal = $('#modal-home-new-proj');
  $modal.removeClass(oldname ? 'new-proj' : 'update-proj');
  $modal.addClass(oldname ? 'update-proj' : 'new-proj');
  _home_proj_form = $modal.find('form')[0];
  $modal.find('form button[type=submit]').attr('onclick', onsubmit + ';return false');
  $modal.find('input').val('');
  const project = back.data.projects[oldname];
  const color = suggestedName ? project_display_color(suggestedName) : project?.color || randomColor();
  $modal.find('input[name=color]').val(color);

  $modal.find('input[name="hidden"]')[0].checked = !!project?.hidden;

  $modal.find('input[name="old-name"]').val(oldname || '');
  const nameInput = _home_proj_form.elements.name;
  nameInput.value = oldname || suggestedName || '';
  nameInput.setCustomValidity('');
  nameInput.oninput = () => nameInput.setCustomValidity('');

  let $colors = $modal.find('.pure-g.colors-container');
  $colors.html('');

  for (let i = 0; i < 3 * 5; i++) {
    let c = randomColor();
    let div = $(`
        <div class="pure-u-1-5">
          <color style="background-color: ${c}"></color>
        </div>
        `)
    div.click(() => {
      $modal.find('input[name=color]').val(c);
    }).appendTo($colors);
  }

  ui_navigation_modal('modal-home-new-proj');
}

async function ui_home_update_project_callback(form, fromTree = false) {
  let oldname, name, color, hidden;

  if (form instanceof HTMLElement || form instanceof jQuery) {
    form = $(form);
    oldname = form.find('input[name="old-name"]').val().trim();
    name = form.find('input[name=name]').val().trim();
    color = form.find('input[name=color]').val();
    hidden = form.find('input[name=hidden]')[0].checked;
  } else {
    oldname = form.oldname;
    name = form.name;
    color = form.color;
    hidden = form.hidden;
  }

  if (!name) name = null; // new name can be null
  if (!oldname?.length) return;

  if (oldname == 'default') {
    ui_alert("Can't modify project `default`.");
    return;
  }

  let tasks;
  if (oldname != name) {
    tasks = query_exec({
      queries: [{ projects: [oldname], collect: ['tasks'], from: -Infinity, to: Infinity }]
    })[0].tasks;

    if (!await ui_confirm(`Batch modify ${tasks.length} tasks with ${oldname}?`))
      return;

  }

  // if we're not deleting projects:
  if (name != null) {
    back.data.projects[name] = project_new({
      color: color,
      fontColor: fontColorFromHex(color),
      hidden: !!hidden,
      number: oldname != name ?
        0 : // if name change, task_set auto increments
        (back.data.projects[oldname]?.number || 0), // copy number over
    });
  }

  if (oldname != name) {
    for (let task of tasks) {
      task.project = name;
      task_set(task);
    }

    delete back.data.projects[oldname];
  }

  if (fromTree && HOME_QUERY.__project?.path == oldname && (name != oldname || hidden)) {
    if (name && !hidden) HOME_QUERY.__project.path = name;
    else delete HOME_QUERY.__project;
    localStorage.home_query = JSON.stringify(HOME_QUERY);
  }
  back.set_dirty();

  if ($('#modal-home-new-proj').hasClass('is-open')) {
    MicroModal.close('modal-home-new-proj');
  }
  if (_home_addForm.hasClass('focus-within')) _ui_home_add_update_actions();

  if (_home_addForm.find('input[name=project]').val() == oldname) {
    _ui_home_capture_defaults();
    _home_addForm.find('input[name=project]').val(name).change();
  }
  ui_home_update_list();

  ui_explorer_projects();
  ui_home_update_mode_btn();
  if (fromTree) {
    const tree = document.getElementById('project-tree');
    const row = tree.querySelector('[data-project-path="' + CSS.escape(name || '') + '"]');
    (row || tree.querySelector('.project-root')).focus({ preventScroll: true });
  } else ui_home_focus_input();
}

function ui_home_add_project_callback(form, fromTree = false) {
  const input = form.elements.name;
  const name = input.value.trim();
  if (!name || Object.hasOwn(back.data.projects, name)) {
    input.setCustomValidity(name ? 'A project with this name already exists.' : 'Enter a project name.');
    input.reportValidity();
    return;
  }
  form = $(form);

  const color = form.find('input[name=color]').val();

  back.data.projects[name] = project_new({
    color: color,
    fontColor: fontColorFromHex(color)
  });

  back.set_dirty();

  MicroModal.close('modal-home-new-proj');
  if (fromTree) {
    if (_home_addForm.hasClass('focus-within')) _ui_home_add_update_actions();
    ui_explorer_projects(name);
    document.querySelector('#project-tree [data-project-path="' + CSS.escape(name) + '"]')?.focus();
    return;
  }

  _ui_home_capture_defaults();
  if (_home_addForm.hasClass('focus-within')) _ui_home_add_update_actions();
  _home_addForm.find('input[name=project]').val(name).change();
  ui_home_focus_input();
}

function ui_home_add_project_changed(select) {
  _home_capture_manual = select.value;
  // A choice from the selector replaces project tokens in the draft.
  const input = _home_addForm[0].elements.name;
  const tokens = quickadd_parse(input.value).tokens.filter(t => t.type == 'project');
  for (const token of tokens.reverse())
    input.value = input.value.slice(0, token.start) + input.value.slice(token.end);
  if (tokens.length) input.value = input.value.replace(/ {2,}/g, ' ').trimStart();
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function _ui_home_capture_preview(parsed) {
  const project = parsed.project ?? _home_capture_manual ?? _home_capture_scope;
  _home_addForm[0].elements.project.value = project || '';
  const chip = document.getElementById('capture-selected-project');
  const color = project_display_style(project);
  chip.hidden = !project;
  if (project) {
    chip.textContent = project;
    chip.title = 'Clear project ' + project;
    chip.setAttribute('aria-label', chip.title);
    chip.style.setProperty('--project-color', color?.color || 'var(--surface-header)');
    chip.style.setProperty('--project-text', color?.fontColor || 'var(--text-color)');
  }
  for (const button of _home_addForm[0].querySelectorAll('.project-choice[aria-pressed="true"]'))
    if (button.parentElement.dataset.project != (project || '')) button.setAttribute('aria-pressed', 'false');
  const choice = _home_addForm[0].querySelector('project[data-project="' + CSS.escape(project || '') + '"] .project-choice');
  choice?.setAttribute('aria-pressed', 'true');
  if (_home_addForm[0].elements.name.value)
    _home_addForm.find('.capture-result').prop('hidden', true);
}

function _ui_home_capture_stream_hint() {
  const stream = document.getElementById('add-form-stream').checked;
  _home_addForm[0].elements.name.placeholder = stream ? 'Add stream…' : 'Add task…';
}

function _ui_home_capture_row(id) {
  return _home_con[0].querySelector('#home-list task[data-uuid="' + CSS.escape(id) + '"]');
}

function _ui_home_capture_defaults() {
  const form = _home_addForm[0];
  const query = HOME_QUERY.queries[0];
  const path = HOME_QUERY.__project?.path ?? (query.projects?.length == 1 ? query.projects[0] : null);
  const scope = path && Object.hasOwn(back.data.projects, path) ? path : null;
  if (scope != _home_capture_scope && !form.elements.name.value) _home_capture_manual = undefined;
  _home_capture_scope = scope;
  if (_home_capture_stream_filter !== query.stream) {
    document.getElementById('add-form-stream').checked = query.stream === true;
    _home_capture_stream_filter = query.stream;
  }
  _ui_home_capture_stream_hint();

  if (_home_capture_manual && !Object.hasOwn(back.data.projects, _home_capture_manual))
    _home_capture_manual = undefined;
  _ui_home_capture_preview(quickadd_parse(form.elements.name.value));
}

function ui_home_add_date_changed(input) {
  if (!input?.value) {
    _ui_home_add_remove_date();
  } else {
    _ui_home_add_show_date();
  }
}

function _ui_home_add_remove_date() {
  _home_addForm.find('.datepicker').show().unbind('click').bind('click', () => {
    _home_addForm.find('.datepicker > input[type="date"]')[0].showPicker();
  });
  _home_addForm.find('.date-due').hide();
}

function _ui_home_add_show_date() {
  const due = task_parse_date_input(_home_addForm.find('input[name=due]').val());


  _home_addForm.find('.datepicker').hide();
  _home_addForm.find('.date-due')
               .text(task_stringify_due(due))
               .attr('style', task_colorize_due(due))
               .show();
}

function ui_home_remove_due_date() {
  _home_addForm.find('input[name=due]').val('').change();
}

function ui_home_add_trigger() {
  // #project, !due, ^earliest and a leading > in the name win over the form
  const q = quickadd_parse(_home_addForm.find('.input-row input[name=name]').val());
  if (!q.name) { ui_home_focus_input(); return; }

  if (q.project && !back.data.projects[q.project])
    back.data.projects[q.project] = project_new();

  let earliest = document.getElementById('add-form-earliest');
  let until = document.getElementById('add-form-until');

  let task = task_new({
    name: q.name,
    project: q.project || _home_addForm[0].elements.project.value || null,
    due: q.due || task_parse_date_input(_home_addForm.find('.input-row input[name=due]')
           .val()).getTime() || null,
    priority: parseInt(_home_addForm.find('.detail-row input[name=priority]').val()) / 10,
    weight: parseInt(_home_addForm.find('.detail-row input[name=weight]').val()) / 10,
    earliest: q.earliest || (earliest.valueAsNumber ? task_parse_date_input(earliest.value).getTime() : null),
    until: until.valueAsNumber ? task_parse_date_input(until.value).getTime() : null,
  });

  if (q.stream || $('#add-form-stream')[0].checked)
    task.stream = true;

  let recur = $('#add-form-recurrence')[0].checked;

  // handle recurrence
  if (recur) {
    let intervals = [
      "#add-form-recur-months",
      "#add-form-recur-weeks",
      "#add-form-recur-days",
    ].map(x => parseFloat(_home_addForm.find(x).val()));

    // at least one has to be non-zero
    let fail = !(Math.max(...intervals) > 0);
    for (let int of intervals) {
      if (isNaN(int) || !isFinite(int) || int > 1024 || int < 0) {
        fail = true;
        break;
      }
    }

    if (fail) {
      ui_alert(
        "Recurrence months/weeks/days must be between 1024 and 0, " +
        "with at least one non-zero value."
      );
      return;
    }

    let limit = parseFloat(_home_addForm.find('#add-form-recur-limit').val());

    if (!Number.isInteger(limit) || limit > 1024 || limit < 0) {
      ui_alert("Recurrence Limit must be between 1024 and 0.");
      return;
    }

    task.recurInts = {
      month: intervals[0],
      week: intervals[1],
      day: intervals[2],
    };

    task.status = 'recur';

    task.recurLim = limit;
    task.recurIndex = 0;
  }

  task_set(task);

  _home_addForm.find('input').val('').change(); // to trigger all listeners
  _home_addForm.find('.recur-intervals input[type="number"]').val("0");
  _home_addForm.find('#add-form-recur-limit').val("3");
  $('#add-form-recurrence')[0].checked = false;
  $('#add-form-stream')[0].checked = false;

  ui_menu_select_home(true);

  const result = _home_addForm.find('.capture-result');
  const outside = !_ui_home_capture_row(task.id);
  result.prop('hidden', !outside);
  if (outside) {
    result[0].dataset.task = task.id;
    result.find('[role=status]').text('Added “' + task.name + '” outside this view.');
    result.find('button')[0].onclick = () => ui_detail_open_task(back.data.tasks[task.id]);
  }
  if (!recur) {
    ui_home_focus_input();
    _home_addForm.removeClass('focus-within');
  }
  if (recur)
    ui_detail_select_task(task);
  else if (q.start)
    ui_task_toggle_timer(task);
}

/**
 * Creates a task from quick-add text (#project, !due, ^earliest, leading >).
 * New projects named in the text are created. Returns the task or null.
 */
function ui_quickadd_create_task(text, defaults = {}) {
  const q = quickadd_parse(text);
  if (!q.name) return null;

  if (q.project && !back.data.projects[q.project])
    back.data.projects[q.project] = project_new();

  const task = task_new({
    name: q.name,
    project: q.project || defaults.project || null,
    due: q.due || defaults.due || null,
    earliest: q.earliest || defaults.earliest || null,
  });
  if (q.stream)
    task.stream = true;
  task_set(task);

  if (q.start)
    ui_task_toggle_timer(task);

  return task;
}

function ui_home_mode_select_trigger(mode, q) {
  localStorage.home_mode = mode;
  localStorage.home_query = JSON.stringify(q);

  HOME_QUERY = JSON.parse(JSON.stringify(q)); // clone
  HOME_MODE = mode;
  ui_menu_select_home();
}

// =========================================
//                Listing
// =========================================

HOME_MODE = localStorage?.home_mode || 'ready';

const HOME_DEFAULT_QUERY = {
  queries: [{
    status: ['start', 'default'],
    hidden: false,
    collect: ['tasks'],
    from: 0,
    to: new Date(2100, 1, 1).getTime()
  }]
};
const HOME_READY_QUERY = {
  queries: [{
    status: ['ready', 'start', 'default'],
    hidden: false,
    collect: ['tasks'],
    from: 0,
    to: new Date(2100, 1, 1).getTime()
  }]
};
const HOME_ACTIONABLE_QUERY = {
  queries: [{
    status: ['ready', 'start', 'default', 'weight'],
    hidden: false,
    collect: ['tasks'],
    from: 0,
    to: new Date(2100, 1, 1).getTime()
  }]
};
const HOME_SNOOZED_QUERY = {
  queries: [{
    status: ['snoozed'],
    collect: ['tasks'],
    from: 0,
    to: new Date(2100, 1, 1).getTime()
  }]
};
const HOME_RECUR_QUERY = {
  queries: [{
    status: ['recur'],
    collect: ['tasks'],
    from: 0,
    to: new Date(2100, 1, 1).getTime()
  }]
};
const HOME_ALL_QUERY = {
  queries: [{
    status: [],
    collect: ['tasks'],
    from: 0,
    to: new Date(2100, 1, 1).getTime()
  }]
};
const HOME_COMPLETED_QUERY = {
  queries: [{
    status: ['completed'],
    collect: ['tasks'],
    from: 0,
    to: new Date(2100, 1, 1).getTime()
  }]
};
const HOME_HIDDEN_QUERY = {
  queries: [{
    // just like default, hidden hides completed tasks
    status: ['start', 'default'],
    hidden: true,
    collect: ['tasks'],
    from: 0,
    to: new Date(2100, 1, 1).getTime()
  }]
};

HOME_QUERY = JSON.parse(localStorage?.home_query || JSON.stringify(HOME_READY_QUERY));

const HOME_VIEWS = {
  default: ['Default', HOME_DEFAULT_QUERY],
  ready: ['Ready', HOME_READY_QUERY],
  actionable: ['Actionable', HOME_ACTIONABLE_QUERY],
  snoozed: ['Snoozed', HOME_SNOOZED_QUERY],
  recur: ['Recurring templates', HOME_RECUR_QUERY],
  all: ['All tasks', HOME_ALL_QUERY],
  completed: ['Completed', HOME_COMPLETED_QUERY],
  hidden: ['Hidden', HOME_HIDDEN_QUERY],
};

function ui_home_mode_label() {
  const filter = HOME_QUERY.__label || (HOME_QUERY.__custom && 'Filtered');
  const name = HOME_VIEWS[HOME_MODE][0];
  return filter ? name + ' · ' + filter : name;
}

function ui_home_init_view_select() {
  const select = document.getElementById('home-mode-button');
  for (const [mode, [name]] of Object.entries(HOME_VIEWS))
    select.add(new Option(name, mode));
  select.onchange = () => {
    const view = select.value;
    const query = { ...HOME_VIEWS[view][1] };
    if (HOME_QUERY.__project) query.__project = HOME_QUERY.__project;
    ui_home_mode_select_trigger(view, query);
  };
}

let _home_task_list;

function ui_home_filter_callback(label) {
  if (typeof label == 'string') HOME_QUERY.__label = label;
  else delete HOME_QUERY.__label;
  HOME_QUERY.__custom = true;
  ui_home_apply_scope();
}

function ui_home_scope_project(path, includeChildren = false) {
  if (path) HOME_QUERY.__project = { path, includeChildren };
  else delete HOME_QUERY.__project;
  ui_home_apply_scope();
}

function ui_home_apply_scope() {
  localStorage.home_query = JSON.stringify(HOME_QUERY);
  ui_home_update_mode_btn();
  ui_home_update_list();
}

function ui_home_update_mode_btn() {
  const select = document.getElementById('home-mode-button');
  const label = ui_home_mode_label();
  select.querySelector('[value="filtered"]')?.remove();
  if (HOME_QUERY.__label || HOME_QUERY.__custom) {
    const filtered = new Option(label, 'filtered');
    filtered.disabled = true;
    select.prepend(filtered);
    select.value = 'filtered';
  } else select.value = HOME_MODE;
  select.title = label;
  for (const row of document.querySelectorAll('#project-tree [data-project-path]')) {
    if (row.dataset.projectPath == (HOME_QUERY.__project?.path || '')) row.setAttribute('aria-current', 'true');
    else row.removeAttribute('aria-current');
  }
  if (_ui_menu_current_menu == 'home') ui_workspace_project_path(HOME_QUERY.__project?.path);
}

function ui_home_update_list() {
  _ui_home_capture_defaults();
  _home_task_list = _home_con.find('.task-container > .task-list').html('');

  // this is convenient for ex. when user is in a work filter, projects should
  // only show work stuff
  _home_project_search_input.value = HOME_QUERY.queries[0]?.projectRegex || '';
  if (_home_project_search_input.onchange)
    _home_project_search_input.onchange();

  eval('_ui_home_' + HOME_MODE +'_list')();

  const result = _home_addForm[0].querySelector('.capture-result');
  if (!result.hidden) {
    const id = result.dataset.task;
    result.hidden = !back.data.tasks[id] || !!_ui_home_capture_row(id);
  }
  ui_plan_notice_render();
  ui_home_plan_render();
}

function _ui_home_task_row_decorate_class($row, task) {
  if (task.weight >= _ui_settings_get_user_style_threshold("high-weight-thre"))
    $row.addClass("high-weight");
  else if (task.weight <= _ui_settings_get_user_style_threshold("low-weight-thre"))
    $row.addClass("low-weight");

  const priority = task_calc_proj_aware_priority(task);

  if (priority >= _ui_settings_get_user_style_threshold("high-priority-thre"))
    $row.addClass("high-priority");
  else if (priority <= _ui_settings_get_user_style_threshold("low-priority-thre"))
    $row.addClass("low-priority");

  // we're disabling offset so that pinned tasks with low importance previously
  // won't be affected
  const importance = task_calc_importance(task, "disable_offset");

  if (importance >= _ui_settings_get_user_style_threshold("very-high-importance-thre"))
    $row.addClass("very-high-importance");
  else if (importance >= _ui_settings_get_user_style_threshold("high-importance-thre"))
    $row.addClass("high-importance");
  else if (importance <= _ui_settings_get_user_style_threshold("low-importance-thre"))
    $row.addClass("low-importance");

  if (task.pinned)
    $row.addClass("pinned");

  if (!task.hidden)
    $row.find('.fa-eye-slash').remove();
  if (task.status != 'recur')
    $row.find('.fa-redo-alt').remove();
  if (task.stream)
    $row.addClass('stream');

  if (task.earliest && timestamp() < task.earliest) {
    $row.addClass('earliest');

    if (task_dependency_is_blocked(task))
      $row.addClass('blocked')
        .find('.fa-lock')
        .attr('title', `This task is blocked by other tasks.`);
    else
      $row.find('.fa-lock')
        .attr('title', `This task cannot yet be started due to its Earliest attribute.`)
        .removeClass('fa-lock')
        .addClass('fa-calendar-times');
  } else {
    $row.find('.fa-lock').remove();
  }

  if (task.due || task.until) {
    $row.find('.date-due')
      .text(task_stringify_due(task.due || task.until))
      .attr('style', task_colorize_due(task.due || task.until))
      .show();
  }

  if (task.status != 'default')
    $row.find('i.fa-play, i.fa-check').hide();

  if (task.status == 'recur')
    $row.addClass('recur');

  if (task.status == 'completed') {
    $row.addClass('completed');
  } else {
    let progress = task.progress;
    $row.css(
      'background-image',
      progress ?
        `linear-gradient(90deg, var(--task-progress-done-bg) ${progress}%,
                                var(--task-progress-sep-bg) ${progress}%,
                                var(--task-progress-sep-bg) calc(${progress}% + 1px),
                                var(--task-progress-bg) calc(${progress}% + 1px),
                                var(--task-progress-bg) 100%)` :
        'none'
    );
  }
  if (task == _selected_task)
    $row.addClass('activated');
}

/**
 * The one task row used everywhere (Home list, details dependencies, Plan).
 * `icons` is the html of the leading icons; name, project and due date are
 * filled in and the row is decorated with the user's style classes.
 */
function ui_task_row(task, icons = '') {
  let $row = $(document.createElement('task'));
  $row.attr('data-uuid', task.id);
  $row.html(`
    <primary>
      ${icons}
      <div class="task-copy">
        <name></name>
        <div class="task-meta">
          <div class="project"></div>
          <div class="date-due" style="display: none;"></div>
        </div>
      </div>
    </primary>
  `);

  _ui_home_task_row_decorate_class($row, task);

  $row.find('name').text(task.name).attr({ role: 'button', tabindex: 0 })
    .on('keydown', e => {
      if (e.key == 'Enter' || e.key == ' ') {
        e.preventDefault();
        $row.click();
      }
    });

  if (task.project)
    project_create_chip(task.project).attr('title', task.project).appendTo($row.find('.project'));

  // icons and the project chip have their own actions
  $row.find('primary > i, .task-meta > .project').click((e) => {
    e.stopPropagation();
  });

  return $row;
}

/** play/pause that also switches away from a running task */
function ui_task_toggle_timer(task) {
  if (back.data.started == task.id) {
    timer_stop_task(task);
    return;
  }

  if (back.data.started)
    timer_stop_task(back.data.tasks[back.data.started], false);

  task_start(task);
  timer_start_task(task);
}

function ui_home_timer_controls(row, task) {
  const button = row.querySelector('.home-track');
  if (!button) return;
  const running = back.data.started == task.id;
  const label = (running ? 'Stop tracking ' : 'Start tracking ') + task.name;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.firstElementChild.className = 'codicon ' + (running ? 'codicon-debug-stop' : 'codicon-play');
  row.querySelector('i.fa-check').style.display = running ? 'none' : '';
  let time = row.querySelector('.home-session-time');
  if (!running) {
    time?.remove();
  } else {
    if (!time) {
      time = document.createElement('span');
      time.id = 'home-session-time';
      time.className = 'home-session-time';
      time.setAttribute('role', 'timer');
      row.querySelector('.task-copy').before(time);
    }
    timer_update_home_clock(time);
  }
}

function _ui_home_gen_task_row(task) {
  let $row = ui_task_row(task, `
      <i title="Delete task permanently." class="fa fa-trash codicon codicon-trash"></i>
      <i title="Reopen task." class="fa fa-check-square codicon codicon-discard"></i>
      ${task.status == 'default' || task.status == 'start' ? '<button type="button" class="board-action home-track"><i aria-hidden="true"></i></button>' : ''}
      <i title="Mark as complete." class="fa fa-check codicon codicon-check"></i>
      <i title="The task is hidden." class="fa fa-eye-slash" style="opacity: 0.5"></i>
      <i title="The task is a recurring task template." class="fa fa-redo-alt" style="opacity: 0.5"></i>
      <i title="Ongoing task for tracking time." class="fa fa-infinity"></i>
      <i title="The task is blocked." class="fa fa-lock" style="opacity: 0.5"></i>
  `);

  const planButton = $('<button type="button" class="board-action home-drag" aria-haspopup="dialog"><i class="codicon codicon-project" aria-hidden="true"></i></button>')
    .attr({ title: 'Plan task or drag to a period', 'aria-label': 'Plan ' + task.name })
    .appendTo($row.find('primary'))
    .on('mousedown', () => $row.attr('draggable', 'true'))
    .on('click', e => { e.stopPropagation(); _home_plan.openMenu(task.id, e.currentTarget); });
  $row.on('keydown', e => {
    if (e.key != 'ContextMenu' && !(e.shiftKey && e.key == 'F10')) return;
    e.preventDefault();
    _home_plan.openMenu(task.id, planButton[0]);
  });
  $row
    .on('dragstart', e => ui_plan_drag_start(e, task.id))
    .on('dragend mouseup', () => $row.removeAttr('draggable'));

  $row.click(() => {
    _home_con.find('.task-container task.activated').removeClass('activated');
    ui_detail_select_task(task);
    $row.addClass('activated');
  });

  $row.find('i.fa-check-square')
    .click(() => {
      task_reopen(task);
      ui_menu_select_home();
    });
  $row.find('i.fa-trash')
    .click(async () => {
      ui_detail_delete(task);
    });
  // shown on right-click (or for streams) as the way to toggle a stream
  $row.find('i.fa-infinity')
    .click(() => {
      if (!$row.hasClass('context-menu')) return;
      plan_set_stream(task, !task.stream);
      ui_menu_select_home();
    });
  ui_home_timer_controls($row[0], task);
  $row.find('.home-track').click(e => {
    e.stopPropagation();
    ui_task_toggle_timer(task);
  });
  $row.find('i.fa-check')
    .click(() => {
      task_complete(task);
      $row.addClass('completed');
      if (_selected_task)
        ui_detail_select_task(task);

      // if task has dependencies, we don't want user to not immediately see the
      // new task popping up, even if it means user can't immediately click
      // Delete on the old task
      if (task_has_dependedBy(task))
        ui_menu_select_home();
    });

  $row.on('contextmenu', () => {
    $row.toggleClass("context-menu");
    return false;
  });
  $row.find('i')
    .bind('mousedown touchstart click', () => {
      $row.addClass('child-clicked');
    })
    .bind('mouseup mouseleave touchend', () => {
      $row.removeClass('child-clicked');
    });
  $row.bind('blur mouseleave', () => {
    $row.removeClass('context-menu');
  })

  $row.find('.project project').click(() => ui_home_scope_project(task.project));

  return $row;
}

/** Streams are sorted by activity before the current session. */
function _ui_home_stream_list_gen(streams) {
  const $list = _home_con.find('.task-container > .stream-list').html('');
  if (!streams.length) return $list.hide();

  const activity = new Map(streams.map(task => {
    if (task.status != 'start') return [task, plan_last_activity(task)];
    const start = task_get_latest_start_stamp(task);
    const log = task.log.filter(entry => entry.type != 'start' || entry.time != start);
    return [task, plan_last_activity({ ...task, log })];
  }));
  streams.sort((a, b) => activity.get(b) - activity.get(a));

  $list.show().append('<sub-title>Streams</sub-title>');
  streams.forEach(t => _ui_home_gen_task_row(t).appendTo($list));
}

function _ui_home_normal_list_gen(tasks) {
  // pinned streams stay in the task list, where pinning lifts them to the top
  const stream = t => t.stream && !t.pinned;
  const streams = tasks.filter(stream);
  _ui_home_stream_list_gen(streams);
  tasks = tasks.filter(t => !stream(t));

  if (!tasks.length) {
    if (!streams.length)
      _home_task_list.html('<p class="no-tasks">No tasks in this view.</p>');
  } else {
    for (let task of tasks) {
      _ui_home_gen_task_row(task).appendTo(_home_task_list);
    }
  }
}

function _ui_home_normal_status(tasks) {
  let due = tasks.filter(x => x.status != 'completed' && x.due);

  let weight_total = 0;
  let weight_completed = 0;

  let weight_due_eod = 0;

  let total = 0;

  let total_eta = 0;

  let perDayTot = 0;

  let now = timestamp();
  let ready = 0;

  tasks.forEach(x => {
    if (x.status != 'completed' && x.status != 'recur' && x.weight) {
      weight_total += x.weight;
      weight_completed += x.weight * x.progress / 100;

      let daysLeft = Math.max(((x.due || x.until) - midnight()) / 8.64e+7, 1);

      if (x.due || x.until) {
        let weightLeft = x.weight * (100 - x.progress) / 100;

        if (daysLeft > 0)
          weight_due_eod += weightLeft / daysLeft;
        else
          weight_due_eod += weightLeft;
      }

      total += x.total;

      let eta = task_calc_eta(x);
      if (eta > 0) {
        total_eta += eta;

        if (x.due || x.until)
          perDayTot += eta / daysLeft;
      }

      if (!x.earliest || now >= x.earliest)
        ready++;
    }
  });

  const rate = task_calc_wt_rate(tasks);

  // this extrapolates any rate=weight/tracked time information to tasks that
  // haven't been tracked but has weights
  total_eta = [total_eta, task_calc_eta(tasks)].sort((a, b) => a - b);

  // add 15% to upper estimate
  total_eta[1] *= 1.15;

  let prediction;

  // combine two methods to form an estimate (if different by 10min)
  if (Math.abs(total_eta[0] - total_eta[1]) < 600000)
    prediction = timeIntervalStringShort(Math.max(...total_eta));
  else
    prediction = total_eta.map(x => timeIntervalStringShort(x)).join(" to ");

  let perc = weight_completed / weight_total * 100;

  let completed_text = perc ? `, ~${Math.round(perc)}% work done` : '';

  if (perc)
    $('#status-bar').parent().css(
      'background-image',
      `linear-gradient(90deg, rgba(0,0,0,0.1) ${perc}%,
                              rgba(0,0,0,0.1) ${perc}%,
                              rgba(0,0,0,0) ${perc}%,
                              rgba(0,0,0,0) 100%)`
    );

  // let ready = due.filter(x => !x.earliest || now >= x.earliest).length;
  // let total = tasks.reduce((s, x) => ({ total: s.total + x.total }), { total: 0 }).total;

  let time_eod_text = '';
  if (rate > 0 && weight_due_eod) {
    // two ways to do this too
    let timeEod = Math.max(weight_due_eod / rate, perDayTot);
    time_eod_text = `, ${timeIntervalStringShort(timeEod)} required today`;
  }

  let text = (HOME_MODE == 'ready' ?
    `${ready} ready${completed_text} · ${timeIntervalStringShort(total)} recorded, +${prediction} predicted${time_eod_text}` :
    `${tasks.length} tasks · ${due.length} due · ${ready} ready · ${timeIntervalStringShort(total)}`);

  $('#status-bar').text(text);
}

// Tracking changes the control on the row without changing its priority on Home.
function _ui_home_importance(task) {
  return task_calc_importance(task.status == 'start' ? { ...task, status: 'default' } : task);
}

// --------------- default -----------------
function _ui_home_default_list() {
  let tasks = _ui_query_filter();

  // default: sort by importance algorithm
  tasks = tasks.sort((a, b) =>
    (_ui_home_importance(b) - _ui_home_importance(a)) ||
    (b.created - a.created)
  );

  _ui_home_normal_status(tasks);

  _ui_home_normal_list_gen(tasks);
}

// --------------- ready -----------------
function _ui_home_ready_list() {
  let tasks = _ui_query_filter();

  // ready: sort by importance algorithm & filter out tasks not ready
  tasks = tasks.sort((a, b) =>
    (_ui_home_importance(b) - _ui_home_importance(a)) ||
    (b.created - a.created)
  );
  //.filter(x => x.earliest ? now >= x.earliest : true);

  _ui_home_normal_status(tasks);

  _ui_home_normal_list_gen(tasks);
}
// --------------- actionable -----------------
function _ui_home_actionable_list() {
  let tasks = _ui_query_filter();

  // ready: sort by importance algorithm & filter out tasks not actionable
  tasks = tasks.sort((a, b) =>
    (_ui_home_importance(b) - _ui_home_importance(a)) ||
    (b.created - a.created)
  );
  //.filter(x => x.earliest ? now >= x.earliest : true);

  _ui_home_normal_status(tasks);

  _ui_home_normal_list_gen(tasks);
}
// --------------- snoozed -----------------
function _ui_home_snoozed_list() {
  let tasks = _ui_query_filter();

  tasks = tasks.sort((a, b) =>
    (_ui_home_importance(b) - _ui_home_importance(a)) ||
    (b.created - a.created)
  );

  _ui_home_normal_status(tasks);

  _ui_home_normal_list_gen(tasks);
}
// --------------- recur -----------------
function _ui_home_recur_list() {
  let tasks = _ui_query_filter();

  tasks = tasks.sort((a, b) =>
    b.created - a.created
  );

  _ui_home_normal_status(tasks);

  _ui_home_normal_list_gen(tasks);
}
// --------------- all -----------------
function _ui_home_all_list() {
  let tasks = _ui_query_filter();

  // all: sort by creation date
  tasks = tasks.sort((a, b) =>
    b.created - a.created
  );

  _ui_home_normal_status(tasks);

  _ui_home_normal_list_gen(tasks);
}
// --------------- completed -----------------
function _ui_home_completed_list() {
  let tasks = _ui_query_filter();

  // completed: sort by complete date
  tasks = tasks.sort((a, b) =>
    task_completed_stamp(b) - task_completed_stamp(a)
  );

  _ui_home_normal_status(tasks);

  _ui_home_normal_list_gen(tasks);
}
// --------------- hidden -----------------
function _ui_home_hidden_list() {
  let tasks = _ui_query_filter();

  // hidden: sort by importance algorithm
  tasks = tasks.sort((a, b) =>
    _ui_home_importance(b) - _ui_home_importance(a)
  );

  _ui_home_normal_status(tasks);

  _ui_home_normal_list_gen(tasks);
}

function _ui_query_filter() {
  const tasks = query_exec(HOME_QUERY)[0].tasks;
  const project = HOME_QUERY.__project;
  if (!project) return tasks;
  return tasks.filter(task => task.project == project.path ||
    (project.includeChildren && task.project?.startsWith(project.path + '.')));
}


$(window).click(function() {
  if (_home_addForm?.hasClass('focus-within') && !$('#modal-home-new-proj').hasClass('is-open'))
    _home_addForm.removeClass('focus-within');
});

$('#modal-home-new-proj').click(function (event) {
  event.stopPropagation();
});

$('#add-form').click(function(event){
  event.stopPropagation();
});

MicroModal.init();
