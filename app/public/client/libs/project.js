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

function project_rgb_bytes(color) {
  const rgb = d3.color(color)?.rgb();
  if (rgb && Number.isFinite(rgb.r))
    return [rgb.r, rgb.g, rgb.b].map(n => Math.round(Math.min(255, Math.max(0, n))));
}

function project_hex(bytes) {
  return '#' + bytes.map(n => n.toString(16).padStart(2, '0')).join('');
}

/** Build once per project tree or chart so every node uses the same account colors. */
function project_display_palette(fallback = back.data.projects.default?.color) {
  const projects = back.data.projects;
  const colors = new Map();
  const descendants = new Map();

  for (const [name, project] of Object.entries(projects)) {
    colors.set(name, project.color);
    const bytes = project_rgb_bytes(project.color);
    if (!bytes) continue;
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
      return Math.round(sum / children.size);
    });
    colors.set(parent, project_hex(channels));
  }
  return path => colors.get(path) || fallback;
}

function project_creation_color(name, colors = project_display_palette(null)) {
  const parts = name.split('.');
  while (parts.length) {
    const bytes = project_rgb_bytes(colors(parts.join('.')));
    if (bytes) return project_hex(bytes);
    parts.pop();
  }
}

function project_new_at(name) {
  const color = project_creation_color(name);
  return project_new(color ? { color, fontColor: fontColorFromHex(color) } : {});
}

function project_init_color_picker(form, oldName) {
  const nameInput = form.elements.name;
  const colorInput = form.elements.color;
  const colors = project_display_palette(null);
  const initial = (oldName && project_creation_color(oldName, colors)) || randomColor();
  let automatic = !oldName;
  colorInput.value = initial;
  colorInput.oninput = () => { automatic = false; };
  nameInput.oninput = () => {
    nameInput.setCustomValidity('');
    if (automatic) colorInput.value = project_creation_color(nameInput.value.trim(), colors) || initial;
  };
  nameInput.oninput();

  const swatches = form.querySelector('.colors-container');
  swatches.replaceChildren();
  for (let i = 0; i < 15; i++) {
    const color = randomColor();
    const swatch = $('<div class="pure-u-1-5"><color></color></div>').appendTo(swatches);
    swatch.find('color').css('background-color', color);
    swatch.click(() => {
      colorInput.value = color;
      automatic = false;
    });
  }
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