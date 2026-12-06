function project_new(obj) {
  obj = Object.assign({
    color: randomColor({luminosity: 'dark'}),
    fontColor: 'white',
    lastUsed: new Date().getTime(), // creation date
    number: 0 // accurate number of current tasks
  }, obj);

  if (!obj.hidden)
    delete obj.hidden;

  return obj;
}

/** Build once per project tree or chart so every node uses the same account colors. */
function project_display_palette() {
  const projects = back.data.projects;
  const colors = new Map();
  const descendants = new Map();

  for (const [name, project] of Object.entries(projects)) {
    colors.set(name, project.color);
    const rgb = d3.color(project.color)?.rgb();
    if (!rgb || !Number.isFinite(rgb.r)) continue;
    const bytes = [rgb.r, rgb.g, rgb.b].map(n => Math.round(Math.min(255, Math.max(0, n))));
    const key = bytes.join(',');

    for (let dot = name.lastIndexOf('.'); dot > 0; dot = name.lastIndexOf('.', dot - 1)) {
      const parent = name.slice(0, dot);
      if (projects[parent]?.color) continue;
      if (!descendants.has(parent)) descendants.set(parent, new Map());
      descendants.get(parent).set(key, bytes);
    }
  }

  for (const [parent, children] of descendants) {
    const channels = [0, 1, 2].map(channel => {
      let sum = 0;
      for (const bytes of children.values()) sum += bytes[channel];
      return Math.round(sum / children.size).toString(16).padStart(2, '0');
    });
    colors.set(parent, '#' + channels.join(''));
  }
  return path => colors.get(path) || colors.get('default');
}

function project_display_color(path) {
  const projects = back.data.projects;
  if (!path) return projects.default.color;
  return projects[path]?.color || project_display_palette()(path);
}

function project_display_style(name) {
  const projects = back.data.projects;
  if (projects[name]?.color) return projects[name];
  const color = project_display_color(name);
  return color == projects.default.color ? projects.default : { color, fontColor: fontColorFromHex(color) };
}

function project_create_chip(name) {
  const proj = project_display_style(name);
  const $p = $(document.createElement('project'));
  if (proj.hidden)
    $p.addClass('hidden-project');
  return $p.css('--project-color', proj.color)
           .css('--project-text', proj.fontColor)
           .text(name);
}

function project_color_element(ele, name) {
  const proj = project_display_style(name);
  return ele.css('background-color', proj.color)
    .css('color', proj.fontColor);
}

function project_get_user_sorting() {
  return back.data.settings.projectSort || "time";
}

function _project_user_sort_func() {
  if (project_get_user_sorting() == "alpha") {
    return (a, b) =>
      (!!back.data.projects[a].hidden - !!back.data.projects[b].hidden) || // hidden projects go last
      a.localeCompare(b); // alphabetical sort of project names
  }

  return (a, b) =>
    (!!back.data.projects[a].hidden - !!back.data.projects[b].hidden) || // hidden projects go last
    (back.data.projects[b].lastUsed - back.data.projects[a].lastUsed); // last used project goes first
}