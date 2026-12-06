let _tracker_treemap;

function ui_menu_select_treemap() {
  _tracker_treemap ||= new TrackerTreemap(document.querySelector('.content-container > .treemap'));
  _tracker_treemap.refresh();
  ui_filter_update_holders(() => _tracker_treemap.query, () => () => _tracker_treemap.applyFilter(true));
}

// Project paths and task ids occupy separate namespaces. Two tasks can share
// a name, and a task can have the same name as one of its project's children.
function treemap_nodes(tasks, period) {
  const projectColor = project_display_palette();
  const root = { id: 'root', name: 'All projects', total: 0, children: [], color: projectColor(null) };
  const nodes = new Map([[root.id, root]]);
  for (const task of tasks) {
    const time = task_gen_working_periods(task, [period.from, period.to])
      .reduce((sum, p) => sum + p.to - p.from, 0);
    if (!time) continue;

    let parent = root;
    let path = '';
    for (const part of (task.project || '').split('.')) {
      path = path ? path + '.' + part : part;
      const id = 'project:' + path;
      if (!nodes.has(id)) {
        const node = {
          id, parent: parent.id, path, name: part || 'No project',
          color: projectColor(path), total: 0, children: []
        };
        nodes.set(id, node);
        parent.children.push(node);
      }
      parent = nodes.get(id);
      parent.total += time;
    }
    const leaf = { id: 'task:' + task.id, task, parent: parent.id, color: parent.color, name: task.name, total: time };
    nodes.set(leaf.id, leaf);
    parent.children.push(leaf);
    root.total += time;
  }
  return nodes;
}

const treemap_hours = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const treemap_share = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });

function treemap_duration(ms) {
  if (!ms || ms >= 3600000) return treemap_hours.format(ms / 3600000) + ' h';
  if (ms >= 60000) return treemap_hours.format(ms / 60000) + ' min';
  if (ms >= 1000) return treemap_hours.format(ms / 1000) + ' s';
  return ms + ' ms';
}

class TrackerTreemap {
  constructor(root) {
    this.root = root;
    this.chart = root.querySelector('.treemap-chart');
    this.form = root.querySelector('#treemap-dates');
    this.key = 'tc_treemap:' + back.user.name;
    this.state = { scope: 'week', anchor: null, path: null, filter: {}, ...JSON.parse(localStorage.getItem(this.key)) };

    root.querySelector('.treemap-scopes').onclick = e => {
      const scope = e.target.closest('button')?.dataset.scope;
      if (scope == 'custom') this.toggleDates(this.form.hidden);
      else if (scope) this.setScope(scope);
    };
    root.querySelector('.treemap-steps').onclick = e => {
      const button = e.target.closest('button');
      if (button) this.setScope(this.state.scope, +button.dataset.step ? plan_shift(this.period, +button.dataset.step).from : null);
    };
    this.form.onsubmit = e => {
      e.preventDefault();
      const from = task_parse_date_input(this.form.elements.from.value).getTime();
      const to = task_parse_date_input(this.form.elements.through.value);
      this.state.dates = { from, to: to.setDate(to.getDate() + 1) };
      this.setScope('custom');
    };
    this.form.elements.from.oninput = () => this.form.elements.through.min = this.form.elements.from.value;
    root.querySelector('.treemap-filter').onclick = () => ui_filter_open(this.query, () => this.applyFilter(), false);
    root.querySelector('.treemap-clear').onclick = () => {
      this.state.filter = {};
      this.refresh();
    };
    root.querySelector('.treemap-breakdown').onclick = e => {
      const row = e.target.closest('button');
      if (!row) return;
      const node = this.nodes.get(row.dataset.id);
      this.select(node);
      if (node.path) ui_explorer_reveal(node.path);
    };
    new ResizeObserver(() => {
      if (this.chart.clientWidth && this.chart.data) Plotly.Plots.resize(this.chart);
    }).observe(this.chart);
  }

  setScope(scope, anchor = null) {
    this.state.scope = scope;
    this.state.anchor = anchor;
    this.toggleDates(false);
    this.refresh();
  }

  toggleDates(open) {
    this.form.hidden = !open;
    this.root.querySelector('[data-scope=custom]').setAttribute('aria-expanded', String(open));
    if (!open) return;
    const dates = this.state.scope == 'all' ? (this.state.dates || plan_period('week', timestamp())) : this.period;
    this.form.elements.from.value = plan_date_key(dates.from);
    this.form.elements.through.value = plan_date_key(dates.to - 1);
    this.form.elements.through.min = this.form.elements.from.value;
    this.form.elements.from.focus();
  }

  applyFilter(useSavedDates = false) {
    const q = this.query.queries[0];
    this.state.filter = Object.fromEntries(['name', 'status', 'stream', 'hidden', 'due', 'projectRegex', 'projects']
      .filter(key => Array.isArray(q[key]) ? q[key].length : q[key] != null && q[key] !== '')
      .map(key => [key, q[key]]));
    if (useSavedDates && q.from != null && q.to > q.from && (q.from != this.period.from || q.to != this.period.to)) {
      this.state.dates = { from: q.from, to: q.to };
      this.state.scope = 'custom';
      this.state.anchor = null;
    }
    this.refresh();
  }

  filterLabel() {
    const f = this.state.filter;
    const parts = [];
    if (f.projectRegex) parts.push('Project · ' + f.projectRegex);
    if (f.projects?.length) parts.push('Projects · ' + f.projects.map(p => p || 'No project').join(', '));
    if (f.name) parts.push('Name · ' + f.name);
    if (f.status?.length) parts.push('Status · ' + f.status.join(', '));
    if (f.hidden != null) parts.push(f.hidden ? 'Hidden tasks' : 'Visible tasks');
    if (f.due != null) parts.push(f.due ? 'With a due date' : 'Without a due date');
    if (f.stream != null) parts.push(f.stream ? 'Streams' : 'Non-stream tasks');
    return parts;
  }

  refresh() {
    const { scope, anchor, filter } = this.state;
    this.period = scope == 'all' ? { from: 0, to: new Date(2100, 1, 1).getTime() } :
      scope == 'custom' ? this.state.dates : plan_period(scope, anchor ?? timestamp());
    this.query = { queries: [{ ...filter, from: this.period.from, to: this.period.to, collect: ['tasks'] }] };
    this.nodes = treemap_nodes(query_exec(this.query)[0].tasks, this.period);

    for (const button of this.root.querySelectorAll('[data-scope]'))
      button.setAttribute('aria-pressed', String(button.dataset.scope == scope));
    const range = this.root.querySelector('.treemap-range');
    if (scope == 'all') range.textContent = 'All time';
    else {
      const dates = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      range.textContent = dates.formatRange(new Date(this.period.from), new Date(this.period.to - 1));
    }
    this.root.querySelector('.treemap-steps').hidden = scope == 'custom' || scope == 'all';
    this.root.querySelector('[data-step="0"]').disabled = !anchor || plan_period(scope, timestamp()).from == this.period.from;
    const labels = this.filterLabel();
    const button = this.root.querySelector('.treemap-filter');
    button.querySelector('span').textContent = labels.length ? labels[0] + (labels.length > 1 ? ' +' + (labels.length - 1) : '') : 'Filter…';
    button.title = ['Edit filter', ...labels].join(' · ');
    button.setAttribute('aria-label', button.title);
    this.root.querySelector('.treemap-clear').hidden = !labels.length;
    this.render();
  }

  openPath(path, focus = true) {
    this.state.path = path;
    this.render();
    ui_explorer_projects();
    if (focus) this.root.querySelector('.treemap-summary h2').focus();
  }

  select(node) {
    if (!node) return;
    if (node.task) {
      ui_detail_open_task(node.task);
    } else this.openPath(node.path ?? null);
  }

  render() {
    localStorage.setItem(this.key, JSON.stringify(this.state));
    const path = this.state.path;
    const root = this.nodes.get('root');
    const node = path == null ? root : this.nodes.get('project:' + path);
    const trail = this.root.querySelector('.treemap-path');
    trail.replaceChildren();
    trail.hidden = path == null;
    const crumb = (label, target) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.onclick = () => this.openPath(target);
      if (target === path) button.setAttribute('aria-current', 'location');
      trail.append(button);
    };
    crumb('All projects', null);
    const parts = path == null ? [] : path.split('.');
    parts.forEach((part, i) => crumb(part || 'No project', parts.slice(0, i + 1).join('.')));
    this.root.querySelector('.treemap-summary h2').textContent = parts.at(-1) ?? root.name;
    if (path === '') this.root.querySelector('.treemap-summary h2').textContent = 'No project';
    const total = node?.total || 0;
    this.root.querySelector('.treemap-summary span').textContent = treemap_duration(total) + ' tracked' +
      (path != null && root.total ? ' · ' + treemap_share.format(total / root.total) + ' of all projects' : '');

    const list = this.root.querySelector('.treemap-breakdown');
    list.replaceChildren();
    this.root.querySelector('.treemap-content').hidden = !total;
    this.root.querySelector('.treemap-empty').hidden = !!total;
    if (!total) return;
    const children = [...node.children].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
    for (const child of children) {
      const row = document.createElement('button');
      row.type = 'button';
      row.dataset.id = child.id;
      row.innerHTML = String(html`<i aria-hidden="true" class="codicon ${child.task ? 'codicon-tasklist' : 'codicon-folder'}"></i>
        <span class="treemap-name">${child.name}</span><span>${treemap_duration(child.total)}</span><span>${treemap_share.format(child.total / total)}</span>`);
      row.title = child.task ? 'Open task · ' + child.name : 'Open project · ' + child.name;
      row.style.setProperty('--project-color', child.color);
      list.append(row);
    }
    this.plot(node, children);
  }

  plot(node, children) {
    // Two levels keep the distribution visible when most projects share a prefix.
    const rows = [node, ...children, ...children.flatMap(n => n.children || [])];
    const trace = {
      type: 'treemap', branchvalues: 'total', maxdepth: 3,
      ids: rows.map(n => n.id), parents: rows.map(n => n == node ? '' : n.parent),
      labels: rows.map(n => n == node ? '' : String(html`${n.name}`)), values: rows.map(n => n.total),
      customdata: rows.map(n => treemap_duration(n.total)),
      marker: { colors: rows.map(n => n == node ? 'transparent' : n.color), line: { width: 1 } },
      texttemplate: rows.map(n => n == node ? '' : '%{label}<br>%{customdata}'),
      hovertemplate: '%{label}<br>%{customdata} · %{percentParent:.1%}<extra></extra>',
      pathbar: { visible: false }
    };
    Plotly.react(this.chart, [trace], {
      margin: { l: 0, r: 0, t: 0, b: 0 }, paper_bgcolor: 'transparent',
      uniformtext: { minsize: 11, mode: 'hide' }
    }, { displayModeBar: false, responsive: true });
    if (!this.chartClick) {
      this.chartClick = e => {
        const item = this.nodes.get(e.points[0].id);
        if (item?.id == (this.state.path == null ? 'root' : 'project:' + this.state.path)) {
          if (item.parent) this.select(this.nodes.get(item.parent));
        } else this.select(item);
        return false;
      };
      this.chart.on('plotly_treemapclick', this.chartClick);
    }
  }
}
