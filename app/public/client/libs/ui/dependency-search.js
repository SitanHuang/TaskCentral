function ui_detail_dependency_search() {
  const input = document.getElementById('dependsOnAutoComplete');
  const list = document.getElementById('dependency-results');
  let matches = [];
  let active = 0;

  function close() {
    if (list.matches(':popover-open')) list.hidePopover();
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function select(index) {
    list.children[active]?.setAttribute('aria-selected', 'false');
    active = index;
    const row = list.children[index];
    row.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', row.id);
    row.scrollIntoView({ block: 'nearest' });
  }

  function accept(index) {
    task_set_dependency(_selected_task, matches[index]);
    input.value = '';
    close();
    _ui_home_details_signal_changed();
  }

  function search() {
    const query = input.value.trim();
    if (!query || !_selected_task) return close();
    const match = task_search_matcher(query);
    matches = Object.values(back.data.tasks).filter(task => match(task) &&
      task.id != _selected_task.id && !_selected_task.dependsOn?.[task.id] && !_selected_task.dependedBy?.[task.id]);
    const rank = task => Number(task.status != 'completed') + diceCoefficient(query.toLowerCase(), task.name.toLowerCase());
    matches = matches.map(task => ({ task, score: rank(task) })).sort((a, b) =>
      b.score - a.score || a.task.name.localeCompare(b.task.name)).slice(0, 50).map(entry => entry.task);

    list.replaceChildren();
    active = 0;
    if (!list.matches(':popover-open')) list.showPopover();
    input.setAttribute('aria-expanded', 'true');
    input.removeAttribute('aria-activedescendant');
    for (const [i, task] of matches.entries()) {
      const row = document.createElement('div');
      row.className = 'suggest-row';
      row.role = 'option';
      row.id = 'dependency-result-' + i;
      row.dataset.index = i;
      row.setAttribute('aria-selected', String(i == 0));
      const meta = ui_suggest_label([task.project, task.status == 'completed' && 'Completed'].filter(Boolean).join(' · '), query);
      meta.classList.add('suggest-detail');
      row.append(ui_suggest_swatch(back.data.projects[task.project]?.color), ui_suggest_label(task.name, query), meta);
      list.append(row);
    }
    if (matches.length) input.setAttribute('aria-activedescendant', list.firstChild.id);
    else {
      const empty = document.createElement('div');
      empty.className = 'suggest-empty';
      empty.textContent = 'No matching tasks';
      list.append(empty);
    }
    position();
  }

  function position() {
    if (!list.matches(':popover-open')) return;
    ui_suggest_position(input, list, input.getBoundingClientRect().width);
  }

  document.addEventListener('scroll', position, true);
  window.visualViewport?.addEventListener('resize', position);
  input.oninput = search;
  input.onfocus = search;
  input.onblur = close;
  input.onkeydown = e => {
    if (list.matches(':popover-open')) ui_suggest_key(e, { length: matches.length, active, select, accept, close });
  };
  list.onmousedown = e => e.preventDefault();
  list.onclick = e => {
    const row = e.target.closest('[role=option]');
    if (row) accept(Number(row.dataset.index));
  };
}
ui_detail_dependency_search();
