/*
 * Stand-ins for the browser globals that the libraries in app/public/client/libs
 * use. Loaded into each session's context before them.
 */

var window = globalThis;
var navigator = { language: 'en-US', userAgent: 'TaskCentral AI service' };
var _selected_task = null;

var back = {
  data: null,
  dirty: false,
  set_dirty() { this.dirty = true; },
};

function alert(message) {
  throw new Error(String(message));
}

// uuidv4() only needs random bytes, not secure ones
var crypto = {
  getRandomValues(array) {
    for (let i = 0; i < array.length; i++) array[i] = Math.floor(Math.random() * 256);
    return array;
  },
};

// project colors are hex, and so only hex is parsed
var d3 = (() => {
  function parse(color) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color || '').trim());
    if (!m) return null;
    let hex = m[1];
    if (hex.length == 3) hex = hex.split('').map(c => c + c).join('');
    const n = parseInt(hex, 16);
    const rgb = { r: n >> 16 & 255, g: n >> 8 & 255, b: n & 255, opacity: 1 };
    rgb.rgb = () => rgb;
    return rgb;
  }
  return { color: parse, rgb: c => parse(c) || { r: 0, g: 0, b: 0, opacity: 1 } };
})();
