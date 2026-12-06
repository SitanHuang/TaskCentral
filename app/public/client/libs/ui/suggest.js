function ui_suggest_swatch(color) {
  const swatch = document.createElement('span');
  swatch.className = 'suggest-swatch';
  swatch.style.setProperty('--suggest-color', color || 'transparent');
  swatch.setAttribute('aria-hidden', 'true');
  return swatch;
}

function ui_suggest_label(text, query) {
  const label = document.createElement('span');
  label.className = 'suggest-label';
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (!words.length) {
    label.textContent = text;
    return label;
  }
  const pattern = words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  let start = 0;
  for (const match of text.matchAll(new RegExp(pattern, 'gi'))) {
    const mark = document.createElement('mark');
    mark.textContent = match[0];
    label.append(text.slice(start, match.index), mark);
    start = match.index + match[0].length;
  }
  label.append(text.slice(start));
  return label;
}

function ui_suggest_key(event, { length, active, select, accept, close }) {
  if (event.isComposing) return false;
  if (event.key == 'Escape') close();
  else if (!length) return false;
  else if (event.key == 'ArrowDown' || event.key == 'ArrowUp') {
    const step = event.key == 'ArrowDown' ? 1 : -1;
    select((active + step + length) % length);
  } else if (event.key == 'Enter' || (event.key == 'Tab' && !event.shiftKey)) accept(active);
  else return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
}

function ui_suggest_position(trigger, popup, preferredWidth) {
  const rect = trigger.getBoundingClientRect();
  const viewport = window.visualViewport;
  const top = viewport?.offsetTop || 0;
  const left = viewport?.offsetLeft || 0;
  let bottom = top + (viewport?.height || innerHeight);
  const dock = document.querySelector('.app-nav, .bottom-bar')?.getBoundingClientRect();
  if (dock && dock.top > top && dock.bottom >= bottom && dock.left < rect.right && dock.right > rect.left)
    bottom = Math.min(bottom, dock.top);
  const right = left + (viewport?.width || innerWidth);
  const above = rect.top - top - 8;
  const below = bottom - rect.bottom - 8;
  const opensAbove = below < 210 && above > below;
  const width = Math.min(preferredWidth, right - left - 16);
  popup.style.width = width + 'px';
  popup.style.maxHeight = Math.max(64, Math.min(360, opensAbove ? above : below)) + 'px';
  popup.style.left = Math.max(left + 8, Math.min(rect.left, right - width - 8)) + 'px';
  popup.style.top = (opensAbove ? rect.top - popup.offsetHeight - 3 : rect.bottom + 3) + 'px';
}
