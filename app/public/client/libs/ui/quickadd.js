// Quick-add syntax for task inputs, with "#project", "!due" and "^earliest"
// tokens and a leading ">" that starts the timer. quickadd_parse() has no side
// effects, and ui_quickadd_attach() adds highlighting, #project autocomplete,
// per-token date labels and a syntax cheat sheet to an input.

const QUICKADD_SIGILS = { '#': 'project', '!': 'due', '^': 'earliest' };
const QUICKADD_MENU_MAX = 8;
const _QUICKADD_WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const _QUICKADD_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july',
  'august', 'september', 'october', 'november', 'december'];

// =========================================
//                Parsing
// =========================================

function _quickadd_find_project(name) {
  const projects = back.data.projects;
  if (Object.hasOwn(projects, name)) return name;
  const lower = name.toLowerCase();
  return Object.keys(projects).find(x => x.toLowerCase() == lower) || null;
}

// Quoted project names can contain spaces. An unfinished quote stays one token
// so autocomplete can still offer matching projects while the user types.
function _quickadd_words(text) {
  const words = /^>|#"(?:\\.|[^"\\])*(?:"|$)|#'(?:\\.|[^'\\])*(?:'|$)|\S+/g;
  return Array.from(text.matchAll(words), m => ({ start: m.index, end: m.index + m[0].length }));
}

function _quickadd_project_name(word, partial = false) {
  const name = word.slice(1);
  if (!/^["']/.test(name)) return name;
  const match = name.match(/^(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)')$/);
  if (!match && !partial) return null;
  return (match ? (match[1] ?? match[2]) : name.slice(1)).replace(/\\(["'\\])/g, '$1');
}

function _quickadd_prefix_index(list, s) {
  return s.length >= 3 ? list.findIndex(x => x.startsWith(s)) : -1;
}

function _quickadd_next_md(month, day, year) {
  if (year != null) {
    year = +year < 100 ? 2000 + +year : +year;
    const d = new Date(year, month, day);
    return d.getMonth() == month ? d.getTime() : null;
  }
  const today = midnight();
  // several years are tried so that feb-29 lands on the next leap year
  for (let y = new Date(today).getFullYear(), i = 0; i < 8; i++, y++) {
    const d = new Date(y, month, day);
    if (d.getMonth() == month && d.getTime() >= today) return d.getTime();
  }
  return null;
}

// clamps to the end of the target month, as in jan 31 + 1m = feb 28
function _quickadd_add_months(date, n) {
  const d = new Date(date.getFullYear(), date.getMonth() + n, 1);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(date.getDate(), last));
  return d.getTime();
}

function quickadd_parse_when(str) {
  const s = (str || '').trim().toLowerCase();
  if (!s) return null;

  const now = new Date(midnight());
  const day = n => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n).getTime();
  let m;

  if (s == 'today' || s == 'tod') return day(0);
  if (['tomorrow', 'tmr', 'tmw', 'tmrw'].includes(s)) return day(1);
  if (s == 'eow') return day((7 - now.getDay()) % 7);
  if (s == 'eom') return new Date(now.getFullYear(), now.getMonth() + 1, 0).getTime();

  if ((m = s.match(/^\+?(\d{1,3})([dwmy])$/))) {
    const n = +m[1];
    if (m[2] == 'd') return day(n);
    if (m[2] == 'w') return day(n * 7);
    return _quickadd_add_months(now, m[2] == 'm' ? n : n * 12);
  }

  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/)))
    return _quickadd_next_md(m[1] - 1, +m[2], m[3]);

  if ((m = s.match(/^([a-z]{3,})-?(\d{1,2})$/))) {
    const month = _quickadd_prefix_index(_QUICKADD_MONTHS, m[1]);
    if (month >= 0) return _quickadd_next_md(month, +m[2]);
  }

  // today's weekday is taken to mean the same day next week
  const wd = _quickadd_prefix_index(_QUICKADD_WEEKDAYS, s);
  if (wd >= 0) return day((wd - now.getDay() + 6) % 7 + 1);

  // Sugar reads a bare number as a month, as in "1" for January 1
  if (/^\d+$/.test(s)) return null;
  for (const phrase of [s.replace(/[-_]+/g, ' '), s]) {
    const d = Sugar.Date.create(phrase, { future: true });
    if (!isNaN(d)) return midnight(d);
  }
  return null;
}

function quickadd_parse(text) {
  text = text || '';
  const res = {
    name: '', project: null, projectIsNew: false,
    due: null, earliest: null, start: false, stream: false, tokens: []
  };

  let name = '', pos = 0;
  for (const w of _quickadd_words(text)) {
    const word = text.slice(w.start, w.end);
    // a lone ~ anywhere marks the task as a stream
    const type = w.start == 0 && word == '>' ? 'start' :
      word == '~' ? 'stream' : word.length > 1 && QUICKADD_SIGILS[word[0]];
    if (!type) continue;

    let value = true;
    if (type == 'project') {
      const project = _quickadd_project_name(word);
      value = project ? _quickadd_find_project(project) || project : null;
    }
    else if (type != 'start' && type != 'stream') value = quickadd_parse_when(word.slice(1));

    const token = { type, start: w.start, end: w.end, valid: value != null, value };
    res.tokens.push(token);
    if (!token.valid) continue;

    // a later token of the same type replaces an earlier one
    res[type] = value;
    name += text.slice(pos, w.start) + ' ';
    pos = w.end;
  }

  res.name = (name + text.slice(pos)).replace(/\s+/g, ' ').trim();
  res.projectIsNew = res.project != null && !Object.hasOwn(back.data.projects, res.project);
  return res;
}

function _quickadd_fmt_date(ms) {
  const d = new Date(ms);
  const days = Math.round((ms - midnight()) / 864e5);
  if (days == 0) return 'today';
  if (days == 1) return 'tomorrow';
  const year = d.getFullYear() != new Date().getFullYear() ? '/' + String(d.getFullYear()).slice(2) : '';
  return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${d.getMonth() + 1}/${d.getDate()}${year}`;
}

function _quickadd_label(token, overridden) {
  if (!token.valid) return token.type == 'project' ? 'enter a quoted project name' : 'unknown date';
  if (overridden) return 'ignored';
  if (token.type == 'project') return Object.hasOwn(back.data.projects, token.value) ? null : 'new project';
  if (token.type == 'start') return 'starts timer';
  if (token.type == 'stream') return 'stream';
  return _quickadd_fmt_date(token.value);
}

// the "#..." word under the caret, including a bare "#"
function _quickadd_project_at(text, caret) {
  const w = _quickadd_words(text).find(w => w.start < caret && caret <= w.end);
  return w && text[w.start] == '#' ? { start: w.start, end: w.end, query: _quickadd_project_name(text.slice(w.start, w.end), true) } : null;
}

function _quickadd_project_matches(query, limit = QUICKADD_MENU_MAX) {
  let names = Object.keys(back.data.projects);
  if (query) {
    // "*" and "." keep their glob meaning, and other regex characters are escaped
    const re = fzy_compile('*' + query.replace(/[+?^${}()|[\]\\]/g, '\\$&') + '*');
    names = names.filter(x => re.test(x));
  }
  const exact = query && _quickadd_find_project(query);
  const prefix = query.toLowerCase();
  const rank = name => {
    if (name == exact) return 0;
    if (name.toLowerCase().startsWith(prefix)) return 1;
    return 2;
  };
  const userSort = _project_user_sort_func();
  names.sort((a, b) => rank(a) - rank(b) || userSort(a, b));

  const items = names.slice(0, limit).map(name => ({ name }));
  if (query && !exact) items.push({ name: query, isNew: true });
  return items;
}

// =========================================
//                   UI
// =========================================

const _UI_QUICKADD_SHEET = `
  <div class="quickadd-sheet proMode-hide" role="note">
    <div>Add <code>#project</code>, <code>!due</code> or <code>^earliest</code> anywhere.</div>
    <div>Begin with <code>&gt;</code> to start the timer, and add <code>~</code> for a stream.</div>
    <div>Try <code>!tmr</code>, <code>!fri</code>, <code>!12/14</code> or <code>!3d</code>.</div>
    <a href="#cookbook-quick-add">Quick Add in the Cookbook</a>
  </div>`;

let _ui_quickadd_ctx2d;
let _ui_quickadd_count = 0;

function ui_quickadd_attach(input, opts = {}) {
  input = $(input)[0];
  if (input._quickadd) {
    Object.assign(input._quickadd.opts, opts);
    return input._quickadd.handle;
  }

  const wrapper = input.parentElement;
  const qa = { input, wrapper, opts, items: [], active: 0, ctx: null, menuKey: null, dismissed: null, labels: [] };
  input._quickadd = qa;
  wrapper.classList.add('quickadd');
  input.classList.add('quickadd-input');

  qa.mirror = $('<div class="quickadd-mirror" aria-hidden="true"><span></span></div>').insertBefore(input)[0];
  qa.text = qa.mirror.firstChild;
  qa.$menu = $('<div class="quickadd-menu suggest-list" role="listbox"></div>').appendTo(wrapper);
  qa.$menu.attr('id', 'quickadd-menu-' + ++_ui_quickadd_count);
  $(input).attr({ role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': qa.$menu[0].id });
  qa.$help = $(`<button type="button" aria-expanded="false" class="quickadd-help-btn proMode-hide"
                  aria-label="Quick-add syntax"><i class="fa-regular fa-circle-question"></i></button>`)
    .appendTo(wrapper);
  qa.$sheet = $(_UI_QUICKADD_SHEET).appendTo(wrapper);
  qa.$sheet.find('a').on('click', e => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    _ui_quickadd_help(qa, false);
    ui_menu_select('cookbook');
    const heading = document.getElementById('cookbook-quick-add');
    heading.tabIndex = -1;
    heading.focus();
  });
  qa.$hint = (opts.$hint ? $(opts.$hint) : $('<div></div>').insertAfter(_ui_quickadd_hint_anchor(wrapper)))
    .addClass('quickadd-hint quickadd-hint-empty');
  qa.$hint[0].id ||= qa.$menu[0].id + '-hint';
  input.setAttribute('aria-describedby', qa.$hint[0].id);

  // focus stays in the input, and so the mobile keyboard stays open, while popups are tapped
  qa.$menu.add(qa.$help).add(qa.$sheet).on('mousedown', e => e.preventDefault());
  qa.$help.on('keydown', e => {
    if (e.key == 'Escape') { _ui_quickadd_help(qa, false); input.focus(); }
  });
  qa.$help.on('click', () => _ui_quickadd_help(qa, !wrapper.classList.contains('quickadd-help-open')));

  const $input = $(input);
  // bound through jQuery so that resets such as .val('').change() also re-render
  $input.on('input.quickadd change.quickadd', () => {
    qa.dismissed = null;
    _ui_quickadd_update(qa);
  });
  $input.on('keyup.quickadd click.quickadd focus.quickadd select.quickadd scroll.quickadd',
    () => _ui_quickadd_caret(qa));
  $input.on('keydown.quickadd', () => requestAnimationFrame(() => _ui_quickadd_scroll(qa)));
  $(wrapper).on('focusout.quickadd', () => setTimeout(() => {
    if (wrapper.contains(document.activeElement)) return;
    _ui_quickadd_menu_close(qa);
    _ui_quickadd_help(qa, false);
  }, 150));
  document.addEventListener('selectionchange', () => {
    if (document.activeElement === input) _ui_quickadd_caret(qa);
  });
  // capture phase, so that this runs before keydown handlers on the input itself
  wrapper.addEventListener('keydown', e => _ui_quickadd_keydown(qa, e), true);

  new ResizeObserver(() => {
    _ui_quickadd_sync_box(qa);
    _ui_quickadd_scroll(qa);
  }).observe(input);

  qa.handle = {
    input,
    refresh() {
      _ui_quickadd_sync_box(qa);
      return _ui_quickadd_update(qa);
    },
  };
  qa.handle.refresh();
  return qa.handle;
}

// in a flex row the hint would sit beside the input, and so a block parent is used
function _ui_quickadd_hint_anchor(el) {
  for (let p = el.parentElement; p && p != document.body; el = p, p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (!cs.display.includes('flex') || !cs.flexDirection.startsWith('row')) break;
  }
  return el;
}

const _UI_QUICKADD_MIRRORED = [
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontVariant',
  'fontKerning', 'fontFeatureSettings', 'letterSpacing', 'wordSpacing', 'textTransform',
  'textIndent', 'lineHeight', 'direction', 'paddingTop', 'paddingRight', 'paddingBottom',
  'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
];

function _ui_quickadd_sync_box(qa) {
  const { input, mirror } = qa, cs = getComputedStyle(input);
  _UI_QUICKADD_MIRRORED.forEach(p => mirror.style[p] = cs[p]);
  Object.assign(mirror.style, {
    left: input.offsetLeft + 'px', top: input.offsetTop + 'px',
    width: input.offsetWidth + 'px', height: input.offsetHeight + 'px',
  });
  qa.$help.css({
    left: input.offsetLeft + input.offsetWidth - qa.$help.outerWidth(),
    top: input.offsetTop, height: input.offsetHeight, lineHeight: input.offsetHeight + 'px',
  });
  _ui_quickadd_check_long(qa);
}

// the help button would cover the end of long text
function _ui_quickadd_check_long(qa) {
  qa.wrapper.classList.toggle('quickadd-long', qa.text.offsetWidth > qa.input.clientWidth - 40);
}

function _ui_quickadd_update(qa) {
  const parsed = quickadd_parse(qa.input.value);
  const incomplete = parsed.tokens.some(t => t.type == 'project' && !t.valid);
  qa.input.setCustomValidity(incomplete ? 'Enter the project name and close the quotation mark.' : '');
  _ui_quickadd_render(qa, parsed);
  _ui_quickadd_caret(qa);
  qa.opts.onParse?.(parsed);
  return parsed;
}

function _ui_quickadd_render(qa, parsed) {
  const text = qa.input.value, projects = back.data.projects;
  const frag = document.createDocumentFragment(), last = {};
  parsed.tokens.forEach((t, i) => t.valid && (last[t.type] = i));

  qa.labels = [];
  let pos = 0;
  parsed.tokens.forEach((t, i) => {
    const overridden = t.valid && last[t.type] != i;
    const span = document.createElement('span');
    span.textContent = text.slice(t.start, t.end);
    span.className = 'quickadd-tok quickadd-tok-' + t.type;
    if (!t.valid) {
      span.classList.add('quickadd-invalid');
    } else if (t.type == 'project' && Object.hasOwn(projects, t.value)) {
      span.classList.add('quickadd-chip');
      span.style.setProperty('--quickadd-chip-bg', projects[t.value].color);
      span.style.color = projects[t.value].fontColor;
    } else if (t.type == 'project') {
      span.classList.add('quickadd-new');
    }
    span.classList.toggle('quickadd-overridden', overridden);
    frag.append(text.slice(pos, t.start), span);
    pos = t.end;

    const label = _quickadd_label(t, overridden);
    if (label) {
      const el = $('<span class="quickadd-label">').text(label).toggleClass('bad', !t.valid)[0];
      if (t.type == 'due' || t.type == 'earliest') el.dataset.date = t.type == 'due' ? 'Due ' : 'Earliest ';
      qa.labels.push({ span, el });
    }
  });
  frag.append(text.slice(pos));
  qa.text.replaceChildren(frag);
  qa.wrapper.classList.toggle('quickadd-active', parsed.tokens.length > 0);
  _ui_quickadd_check_long(qa);

  qa.$hint.empty().append(qa.labels.map(l => l.el)).toggleClass('quickadd-hint-empty', !qa.labels.length);
  _ui_quickadd_place_labels(qa);
}

// each label sits under its token, pushed right where it would overlap the previous one,
// and labels of tokens scrolled out of the input are hidden
function _ui_quickadd_place_labels(qa) {
  if (!qa.labels.length) return;
  const base = qa.$hint[0].getBoundingClientRect().left;
  const ir = qa.input.getBoundingClientRect();
  let min = ir.left - base;
  qa.labels.forEach(({ span, el }) => {
    const r = span.getBoundingClientRect();
    const visible = r.right > ir.left && r.left < ir.right;
    el.style.visibility = visible ? '' : 'hidden';
    if (!visible) return;
    const x = Math.max(min, Math.min(r.left - base, ir.right - base - el.offsetWidth));
    el.style.left = x + 'px';
    min = x + el.offsetWidth + 8;
  });
}

function _ui_quickadd_scroll(qa) {
  qa.text.style.transform = `translateX(${-qa.input.scrollLeft}px)`;
  _ui_quickadd_place_labels(qa);
}

// x offset of a character in the input, in wrapper coordinates
function _ui_quickadd_text_x(qa, offset) {
  const { input } = qa, cs = getComputedStyle(input);
  const ctx = _ui_quickadd_ctx2d ||= document.createElement('canvas').getContext('2d');
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  return input.offsetLeft + input.clientLeft + parseFloat(cs.paddingLeft)
    + ctx.measureText(input.value.slice(0, offset)).width - input.scrollLeft;
}

function _ui_quickadd_place(qa, $el, x) {
  const { input, wrapper } = qa;
  const wr = wrapper.getBoundingClientRect(), vw = document.documentElement.clientWidth;
  const left = Math.max(Math.min(x, vw - 8 - wr.left - $el.outerWidth()), 8 - wr.left);
  const row = wrapper.closest('#add-form .input-row');
  const bottom = (row || input).getBoundingClientRect().bottom;
  $el.css({ left, top: bottom - wr.top + 2 });
}

function _ui_quickadd_caret(qa) {
  _ui_quickadd_scroll(qa);
  const { input } = qa;
  const ctx = document.activeElement === input && input.selectionStart == input.selectionEnd
    && _quickadd_project_at(input.value, input.selectionStart);
  if (!ctx || qa.dismissed === ctx.start) return _ui_quickadd_menu_close(qa);

  const key = ctx.start + ':' + ctx.query;
  if (key != qa.menuKey) {
    qa.items = _quickadd_project_matches(ctx.query);
    qa.active = 0;
    if (!qa.items.length) return _ui_quickadd_menu_close(qa);
    qa.menuKey = key;
    _ui_quickadd_menu_render(qa, ctx.query);
  }
  qa.ctx = ctx;
  _ui_quickadd_place(qa, qa.$menu, _ui_quickadd_text_x(qa, ctx.start));
}

function _ui_quickadd_menu_render(qa, query) {
  _ui_quickadd_help(qa, false);
  qa.$menu.empty().addClass('open');
  qa.items.forEach((item, i) => {
    const $row = $('<div class="quickadd-item suggest-row" role="option"></div>')
      .attr({ id: qa.$menu[0].id + '-' + i, 'aria-selected': String(i == qa.active) })
      .toggleClass('active', i == qa.active)
      .on('click', () => _ui_quickadd_accept(qa, i))
      .appendTo(qa.$menu);
    if (item.isNew)
      $row.addClass('quickadd-item-new')
        .append('<i class="fa-solid fa-plus"></i>', document.createTextNode(' New project '), $('<b>').text(item.name));
    else
      $row.append(ui_suggest_swatch(back.data.projects[item.name].color), ui_suggest_label(item.name, query));
  });
  qa.input.setAttribute('aria-expanded', 'true');
  qa.input.setAttribute('aria-activedescendant', qa.$menu[0].id + '-' + qa.active);
}

function _ui_quickadd_menu_close(qa) {
  qa.input.setAttribute('aria-expanded', 'false');
  qa.input.removeAttribute('aria-activedescendant');
  qa.$menu.removeClass('open');
  qa.menuKey = null;
  qa.ctx = null;
}

function _ui_quickadd_accept(qa, i) {
  const { input, ctx } = qa, item = qa.items[i];
  if (!ctx || !item) return;
  const spaced = /^\s/.test(input.value.slice(ctx.end));
  const name = /[\s"'\\]/.test(item.name) ? '"' + item.name.replace(/["\\]/g, '\\$&') + '"' : item.name;
  input.setRangeText('#' + name + (spaced ? '' : ' '), ctx.start, ctx.end, 'end');
  if (spaced) input.setSelectionRange(input.selectionEnd + 1, input.selectionEnd + 1);
  _ui_quickadd_menu_close(qa);
  input.focus();
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function _ui_quickadd_keydown(qa, e) {
  if (e.target !== qa.input || e.isComposing) return;
  const menuOpen = qa.$menu.hasClass('open');

  if (menuOpen) {
    ui_suggest_key(e, {
      length: qa.items.length, active: qa.active,
      select(index) {
        qa.active = index;
        const row = qa.$menu.children().removeClass('active').attr('aria-selected', 'false').eq(index);
        row.addClass('active').attr('aria-selected', 'true');
        qa.input.setAttribute('aria-activedescendant', row[0].id);
        row[0].scrollIntoView({ block: 'nearest' });
      },
      accept: index => _ui_quickadd_accept(qa, index),
      close() {
        qa.dismissed = qa.ctx.start;
        _ui_quickadd_menu_close(qa);
      },
    });
    return;
  } else if (e.key == 'Escape' && qa.wrapper.classList.contains('quickadd-help-open')) {
    _ui_quickadd_help(qa, false);
  } else {
    return;
  }
  e.preventDefault();
  e.stopPropagation();
}

function _ui_quickadd_help(qa, open) {
  qa.$help.attr('aria-expanded', String(open));
  qa.wrapper.classList.toggle('quickadd-help-open', open);
  if (!open) return;
  _ui_quickadd_menu_close(qa);
  const btn = qa.$help[0];
  _ui_quickadd_place(qa, qa.$sheet, btn.offsetLeft + btn.offsetWidth - qa.$sheet.outerWidth());
}
