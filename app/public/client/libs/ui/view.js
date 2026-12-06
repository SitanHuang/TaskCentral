/*
 * A tiny view controller for newer UI pieces.
 *
 *   class Counter extends View {
 *     template() { return html`<button data-action="inc">${this.state.n}</button>`; }
 *     inc() { this.set({ n: this.state.n + 1 }); }
 *   }
 *
 * - render() rebuilds the view's DOM from template(); call set() or render()
 *   after state or data changes instead of patching the DOM by hand.
 * - Events are delegated once on the root. Handlers get (arg, element, event),
 *   where arg is the element's data-arg:
 *     data-action="m"  click
 *     data-change="m"  change of a select/checkbox/input
 *     data-input="m"   every keystroke (don't re-render there, it steals focus)
 *     data-enter="m"   Enter in a text input
 * - An element with data-key keeps focus and caret across re-renders.
 * - mounted() runs after every render, for things templates can't express
 *   (e.g. inserting shared jQuery components like task rows).
 */
class View {
  constructor(root, state = {}) {
    this.$root = $(root);
    this.state = state;

    this.$root
      .on('click', '[data-action]', e => this._dispatch('action', e))
      .on('change', '[data-change]', e => this._dispatch('change', e))
      .on('input', '[data-input]', e => this._dispatch('input', e))
      .on('keydown', '[data-enter]', e => {
        if (e.key == 'Enter' && !e.isComposing) {
          e.preventDefault();
          this._dispatch('enter', e);
        }
      });
  }

  _dispatch(attr, e) {
    const el = e.currentTarget;
    const handler = this[el.dataset[attr]];
    if (!handler) return;

    e.stopPropagation();
    handler.call(this, el.dataset.arg, el, e);
  }

  /**
   * Binds data-action clicks directly, for elements inside shared components
   * that stop click propagation (so delegation never sees them).
   */
  bindActions($el) {
    $el.find('[data-action]').addBack('[data-action]')
      .on('click', e => this._dispatch('action', e));
  }

  set(patch) {
    Object.assign(this.state, patch);
    this.render();
  }

  render() {
    const active = document.activeElement;
    const key = this.$root[0].contains(active) && active.dataset.key;
    const caret = key && [active.selectionStart, active.selectionEnd];

    this.$root.html(String(this.template()));
    this.mounted();

    if (key) {
      const el = this.$root.find(`[data-key="${key}"]`)[0];
      if (el) {
        el.focus();
        if (caret[0] !== null && el.setSelectionRange) el.setSelectionRange(...caret);
      }
    }
  }

  template() {
    return '';
  }

  mounted() {}
}

/*
 * Template tag that escapes interpolated values. Nested html`` results,
 * arrays of them and raw() values are inserted as-is.
 */
class _HtmlSafe {
  constructor(str) { this.str = str; }
  toString() { return this.str; }
}

function raw(str) {
  return new _HtmlSafe(String(str));
}

const _HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function _html_value(v) {
  if (v === null || v === undefined || v === false) return '';
  if (Array.isArray(v)) return v.map(_html_value).join('');
  if (v instanceof _HtmlSafe) return v.str;
  // safe in text and in quoted attributes
  return String(v).replace(/[&<>"']/g, c => _HTML_ESCAPES[c]);
}

function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++)
    out += _html_value(values[i]) + strings[i + 1];
  return new _HtmlSafe(out);
}
