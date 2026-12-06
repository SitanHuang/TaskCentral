/*
 * Areas & kinds editor (modal). Edits a draft and writes it back on Save.
 */

let _areas_editor;

function ui_areas_open(onSave) {
  _areas_editor = _areas_editor || new AreasEditor($('#modal-areas form'));
  _areas_editor.open(onSave);
}

class AreasEditor extends View {
  open(onSave) {
    const now = timestamp();
    const msByTask = new Map();

    // last 4 weeks of tracked time, to show what each area catches
    for (const p of plan_working_periods(now - 28 * 8.64e+7, now))
      msByTask.set(p.task, (msByTask.get(p.task) || 0) + p.to - p.from);

    this.onSave = onSave;
    this.state = {
      areas: area_list().map(a => Object.assign({}, a)),
      kinds: kind_list().map(k => Object.assign({}, k)),
      msByTask,
    };

    this.render();

    history.pushState('modal-areas', null, null);
    window.onpopstate = (event) => {
      if (event) this.close();
    };
    MicroModal.show('modal-areas');
  }

  close() {
    MicroModal.close('modal-areas');
    window.onpopstate = null;
  }

  /** hours per draft area, using the same first-match rule as area_of() */
  hours() {
    const byArea = new Map();
    const unmatched = new Map();

    for (const [task, ms] of this.state.msByTask) {
      const area = area_of_auto(task, this.state.areas);
      const project = task.project || 'no project';

      if (area)
        byArea.set(area, (byArea.get(area) || 0) + ms);
      else
        unmatched.set(project, (unmatched.get(project) || 0) + ms);
    }

    return { byArea, unmatched };
  }

  template() {
    const { areas, kinds } = this.state;

    return html`
      <header class="modal__header">
        <h2 class="modal__title">Areas</h2>
        <button type="button" class="modal__close" aria-label="Close" data-action="close"></button>
      </header>
      <main class="modal__content">
        <p class="pure-form-message-inline proMode-hide">
          Each area matches projects by pattern, such as "gs.courses*" or
          "gs.proj.e2e*, gs.writing*", or uses a filter of its own, and a task belongs
          to the first area that matches. The hours next to each area cover the last four weeks.
        </p>
        <div class="areas-list">
          ${areas.map((a, i) => html`
            <div class="area-row">
              <input type="color" value="${a.color}" data-change="setField" data-arg="${i}:color">
              <input type="text" class="area-name" value="${a.name}" placeholder="Name"
                data-input="setField" data-arg="${i}:name">
              <select class="area-match" data-change="setMatch" data-arg="${i}">
                <option value="">Projects</option>
                <option value="filter" ${a.filter ? raw('selected') : ''}>Filter</option>
              </select>
              ${a.filter ? html`
                <button type="button" class="pure-button area-filter" data-action="editFilter" data-arg="${i}">Edit</button>
                <span class="area-filter-summary">${area_filter_summary(a.filter)}</span>` : html`
                <input type="text" class="area-patterns" value="${a.patterns}" placeholder="Projects"
                  data-input="setPatterns" data-arg="${i}">`}
              <select data-change="setField" data-arg="${i}:kind">
                <option value="">No kind</option>
                ${kinds.map(k => html`<option value="${k.id}" ${k.id == a.kind ? raw('selected') : ''}>${k.name}</option>`)}
              </select>
              <span class="area-hours" title="Tracked in the last four weeks"></span>
              <i class="fa fa-arrow-up" data-action="move" data-arg="${i}" title="Move up"></i>
              <i class="fa fa-trash" data-action="remove" data-arg="${i}" title="Remove"></i>
            </div>`)}
        </div>
        <p class="areas-unmatched"></p>
        <button type="button" class="pure-button" data-action="add">Add area</button>
        <button type="button" class="pure-button" data-action="suggest">Suggest from projects</button>

        <h3>Kinds</h3>
        <div class="kinds-list">
          ${kinds.map((k, i) => html`
            <div class="area-row">
              <input type="color" value="${k.color}" data-change="setKind" data-arg="${i}:color">
              <input type="text" class="area-name" value="${k.name}" placeholder="Name"
                data-input="setKind" data-arg="${i}:name">
              <i class="fa fa-trash" data-action="removeKind" data-arg="${i}" title="Remove"></i>
            </div>`)}
        </div>
        <button type="button" class="pure-button" data-action="addKind">Add kind</button>
      </main>
      <footer class="modal__footer" style="text-align: right;">
        <button type="button" class="modal__btn" data-action="close">Cancel</button>
        <button type="button" class="modal__btn modal__btn-primary" data-action="save"><b>Save</b></button>
      </footer>
    `;
  }

  mounted() {
    this.updateHours();
  }

  /** updated in place so typing in a pattern keeps its focus */
  updateHours() {
    const { byArea, unmatched } = this.hours();
    const rows = this.$root.find('.areas-list .area-row');

    this.state.areas.forEach((a, i) => {
      rows.eq(i).find('.area-hours').text(_ui_plan_hours(byArea.get(a) || 0));

      const input = rows.eq(i).find('.area-patterns')[0];
      if (input)
        input.setCustomValidity(_areas_invalid_globs(a.patterns).length ? 'Invalid pattern.' : '');
    });

    const top = [...unmatched.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = top.length ? [...unmatched.values()].reduce((s, x) => s + x) : 0;

    this.$root.find('.areas-unmatched').text(total ?
      `Not in any area in the last 4 weeks: ${_ui_plan_hours(total)}, mostly ` +
      top.map(([p, ms]) => `${p} (${_ui_plan_hours(ms)})`).join(', ') + '.' : '');
  }

  setField(arg, el) {
    const [i, field] = arg.split(':');
    this.state.areas[i][field] = el.value || (field == 'kind' ? null : '');
  }

  setMatch(i, el) {
    const area = this.state.areas[i];

    if (!el.value) {
      delete area.filter;
      this.render();
      return;
    }

    // start from the area's patterns when they fit in one filter
    const patterns = area.patterns.trim();
    area.filter = patterns && !patterns.includes(',') ? { projectRegex: patterns } : {};
    this.render();
    this.editFilter(i);
  }

  /** the app's Filter dialog opens on top; its dates don't apply to areas */
  editFilter(i) {
    const area = this.state.areas[i];
    const target = { queries: [Object.assign({ status: [] }, area.filter)] };

    ui_filter_open(target, (q) => {
      // a new object, so the cached prepared query isn't reused
      area.filter = area_filter_clean(q);
      this.render();
    });
  }

  setPatterns(i, el) {
    this.state.areas[i].patterns = el.value;
    this.updateHours();
  }

  setKind(arg, el) {
    const [i, field] = arg.split(':');
    this.state.kinds[i][field] = el.value;
  }

  add() {
    this.state.areas.push(area_new());
    this.render();
    this.$root.find('.areas-list .area-name').last().focus();
  }

  suggest() {
    const names = new Set(this.state.areas.map(a => a.name));
    this.state.areas.push(...area_suggest().filter(a => !names.has(a.name)));
    this.render();
  }

  move(i) {
    i = +i;
    if (i == 0) return;

    const areas = this.state.areas;
    [areas[i - 1], areas[i]] = [areas[i], areas[i - 1]];
    this.render();
  }

  remove(i) {
    this.state.areas.splice(i, 1);
    this.render();
  }

  addKind() {
    this.state.kinds.push({ id: plan_short_id(), name: '', color: randomColor({ luminosity: 'light' }) });
    this.render();
    this.$root.find('.kinds-list .area-name').last().focus();
  }

  removeKind(i) {
    this.state.kinds.splice(i, 1);
    this.render();
  }

  save() {
    back.data.areas = this.state.areas
      .map(a => Object.assign(a, { name: a.name.trim(), patterns: a.patterns.trim() }))
      .filter(a => a.name || a.patterns);

    const kinds = this.state.kinds
      .map(k => Object.assign(k, { name: k.name.trim() }))
      .filter(k => k.name);

    // untouched defaults stay out of the synced data
    if (back.data.kinds || JSON.stringify(kinds) != JSON.stringify(KIND_DEFAULTS))
      back.data.kinds = kinds;

    area_touch();
    this.close();
    this.onSave?.();
  }
}

function _areas_invalid_globs(patterns) {
  const globs = patterns.trim().startsWith('\\v') ? [patterns.trim()] :
    patterns.split(',').map(x => x.trim()).filter(x => x);

  return globs.filter(glob => {
    try {
      fzy_compile(glob);
      return false;
    } catch (e) {
      return true;
    }
  });
}
