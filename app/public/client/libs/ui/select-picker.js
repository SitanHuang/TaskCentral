// The select retains its form value, label and listeners while its menu is open.
(() => {
  const popup = document.createElement('div');
  popup.id = 'select-choices';
  popup.className = 'select-picker suggest-list';
  popup.popover = 'manual';
  popup.tabIndex = -1;
  popup.setAttribute('role', 'listbox');
  let select, rows, active, preferredWidth, search = '', typedAt = 0;

  const isPicker = el => el instanceof HTMLSelectElement && !el.multiple && el.size <= 1 && !el.matches(':disabled');
  const enabled = i => rows.has(i) && !select.options[i].matches(':disabled');

  function position() {
    if (!select) return;
    if (!select.getClientRects().length) return close(false);
    ui_suggest_position(select, popup, Math.max(select.offsetWidth, preferredWidth));
  }

  function highlight(index) {
    if (!rows.has(index)) return;
    rows.get(active)?.setAttribute('aria-selected', 'false');
    active = index;
    const row = rows.get(index);
    row.setAttribute('aria-selected', 'true');
    popup.setAttribute('aria-activedescendant', row.id);
    row.scrollIntoView({ block: 'nearest' });
  }

  function render() {
    rows = new Map();
    const fragment = document.createDocumentFragment();
    let group;
    for (const opt of select.options) {
      if (opt.hidden || opt.closest('optgroup[hidden]')) continue;
      const parent = opt.closest('optgroup');
      if (parent && parent != group) {
        const heading = document.createElement('div');
        heading.className = 'select-group';
        heading.textContent = parent.label;
        fragment.append(heading);
      }
      group = parent;
      const row = document.createElement('div');
      row.className = 'suggest-row';
      row.id = popup.id + '-' + opt.index;
      row.dataset.index = opt.index;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'false');
      if (opt.matches(':disabled')) row.setAttribute('aria-disabled', 'true');
      row.textContent = opt.label;
      rows.set(opt.index, row);
      fragment.append(row);
    }
    popup.replaceChildren(fragment);
    popup.removeAttribute('aria-activedescendant');
    active = -1;
    highlight(select.selectedIndex);
  }

  const changes = new MutationObserver(() => { render(); position(); });
  const size = new ResizeObserver(position);

  function open(field) {
    if (select) close(false);
    select = field;
    const host = field.closest('dialog, [role="dialog"], .modal.is-open') || document.fullscreenElement || document.body;
    host.append(popup);
    const name = field.getAttribute('aria-label') || field.labels?.[0]?.innerText.split('\n')[0] || field.title || 'Options';
    popup.setAttribute('aria-label', name);
    field.setAttribute('aria-expanded', 'true');
    field.setAttribute('aria-controls', popup.id);
    popup.style.width = 'max-content';
    search = '';
    render();
    popup.showPopover();
    preferredWidth = Math.max(160, Math.min(360, popup.scrollWidth + 12));
    position();
    popup.focus({ preventScroll: true });
    highlight(active);
    changes.observe(field, { childList: true, subtree: true, attributes: true, characterData: true });
    size.observe(field);
  }

  function close(restore) {
    if (!select) return;
    const field = select;
    select = null;
    changes.disconnect();
    size.disconnect();
    popup.hidePopover();
    popup.remove();
    field.removeAttribute('aria-controls');
    field.setAttribute('aria-expanded', 'false');
    if (restore && field.isConnected) field.focus({ preventScroll: true });
  }

  function accept(index) {
    if (!enabled(index)) return;
    const field = select;
    close(true);
    if (field.selectedIndex == index) return;
    field.selectedIndex = index;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function move(step) {
    const choices = [...rows.keys()].filter(enabled);
    if (!choices.length) return;
    const current = choices.indexOf(active);
    const next = current < 0 ? (step > 0 ? 0 : choices.length - 1) : Math.max(0, Math.min(choices.length - 1, current + step));
    highlight(choices[next]);
  }

  function type(key) {
    const now = performance.now();
    search = (now - typedAt < 750 ? search : '') + key.toLocaleLowerCase();
    typedAt = now;
    const prefix = [...search].every(c => c == search[0]) ? search[0] : search;
    const choices = [...rows.keys()].filter(enabled);
    const start = Math.max(0, choices.indexOf(active) + (prefix.length == 1 ? 1 : 0));
    const match = [...choices.slice(start), ...choices.slice(0, start)]
      .find(i => select.options[i].label.trimStart().toLocaleLowerCase().startsWith(prefix));
    if (match !== undefined) highlight(match);
  }

  document.addEventListener('pointerdown', e => {
    if (e.button != 0) return;
    if (select && e.target != select && !popup.contains(e.target)) close(false);
    if (isPicker(e.target)) e.preventDefault();
  }, true);
  document.addEventListener('mousedown', e => {
    if (isPicker(e.target) && e.button == 0) e.preventDefault();
  }, true);
  document.addEventListener('click', e => {
    const field = e.target;
    if (!isPicker(field)) return;
    e.preventDefault();
    if (field == select) close(true);
    else open(field);
  }, true);
  popup.onmousedown = e => e.preventDefault();
  popup.onclick = e => {
    const row = e.target.closest('[role=option]');
    if (row) accept(+row.dataset.index);
  };
  document.addEventListener('keydown', e => {
    const field = e.target;
    const key = e.key;
    if (isPicker(field) && (['Enter', ' ', 'F4', 'ArrowDown', 'ArrowUp'].includes(key))) {
      e.preventDefault();
      e.stopImmediatePropagation();
      open(field);
      if (!e.altKey && (key == 'ArrowDown' || key == 'ArrowUp')) move(key == 'ArrowDown' ? 1 : -1);
      return;
    }
    if (field != popup || !select) return;
    if (key == 'Tab') {
      if (enabled(active)) accept(active);
      else close(true);
      return;
    }
    if (key == 'Escape' || key == 'F4' || (e.altKey && key == 'ArrowUp')) close(true);
    else if (key == 'Enter' || key == ' ') {
      if (enabled(active)) accept(active);
      else close(true);
    } else if (key == 'ArrowDown' || key == 'ArrowUp') move(key == 'ArrowDown' ? 1 : -1);
    else if (key == 'Home' || key == 'End') {
      const choices = [...rows.keys()].filter(enabled);
      highlight(key == 'Home' ? choices[0] : choices.at(-1));
    }
    else if (key.length == 1 && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing) type(key);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  document.addEventListener('focusin', e => {
    if (select && e.target != select && !popup.contains(e.target)) close(false);
  }, true);
  document.addEventListener('scroll', e => {
    if (select && e.target != popup && !popup.contains(e.target)) position();
  }, true);
  window.addEventListener('resize', position);
  window.visualViewport?.addEventListener('resize', position);
})();
