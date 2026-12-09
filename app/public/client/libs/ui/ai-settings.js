/*
 * Settings, AI integration. Tokens, recent calls and undo are kept by the AI
 * service under /client/ai/, apart from the user's data. Used by both
 * interfaces, each of which provides a #ai-settings container.
 */

// the token created last, shown once in the row of its setup route
let _ai_settings_created = null; // { route, secret, name, copied }
let _ai_settings_all_calls = false;

const AI_CALLS_SHOWN = 10;

function _ai_url(route) {
  return 'ai/' + route + (back.su ? '?su=' + back.su : '');
}

async function _ai_fetch(route, method = 'GET', body) {
  const response = await fetch(_ai_url(route), {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok && response.status != 409) throw new Error(text || response.statusText);
  return text ? JSON.parse(text) : {};
}

function _ai_time(stamp, never = 'never') {
  return stamp ? new Date(stamp).toLocaleString(undefined,
    { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : never;
}

function _ai_copy_row(label, value, hint, multiline = false) {
  const row = $(`<div class="ai-copy-row">
      <div class="ai-copy-label"></div>
      <div class="ai-copy-value"><code></code><button type="button" class="pure-button">Copy</button></div>
      <div class="ai-hint"></div>
    </div>`);
  row.find('.ai-copy-label').text(label);
  row.find('code').text(value).toggleClass('ai-multiline', multiline);
  row.find('.ai-hint').text(hint);
  row.find('button').on('click', async e => {
    await navigator.clipboard.writeText(value);
    e.currentTarget.textContent = 'Copied';
    setTimeout(() => { e.currentTarget.textContent = 'Copy'; }, 1500);
  });
  return row;
}

/**
 * The skill as taskcentral-skill.zip, with the token and server address in
 * files beside the script, for apps where no connector can be added.
 */
async function _ai_skill_zip(secret, publicUrl) {
  const [skill, script] = await Promise.all(['SKILL.md', 'taskcentral'].map(async name => {
    const response = await fetch('/api/skill/' + name);
    if (!response.ok) throw new Error(`Could not download ${name} (${response.status}).`);
    return fflate.strToU8(await response.text());
  }));
  const zip = fflate.zipSync({
    taskcentral: {
      'SKILL.md': skill,
      taskcentral: [script, { os: 3, attrs: 0o755 << 16 }],
      token: fflate.strToU8(secret + '\n'),
      url: fflate.strToU8(publicUrl + '\n'),
    },
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
  link.download = 'taskcentral-skill.zip';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

/** setup instructions for an agent with shell access, such as Claude Code or Codex */
function _ai_agent_prompt(secret, publicUrl) {
  return `Set up TaskCentral, my task list and time tracker at ${publicUrl}, on this computer. My token is ${secret}.

1. Install the taskcentral command and the TaskCentral skill by running
   curl -fsSL ${publicUrl}/api/skill/install.sh | TC_TOKEN=${secret} sh
   The script saves the token in ~/.config/taskcentral/token, installs the skill for Claude Code and Codex where they are present, and links ~/.local/bin/taskcentral.
2. If you use MCP servers, also add a streamable HTTP server named taskcentral with the URL ${publicUrl}/mcp/${secret}, as with claude mcp add --transport http taskcentral <url> in Claude Code or codex mcp add taskcentral --url <url> in Codex.
3. Run taskcentral now and show me its output.

Don't install anything else, and keep the token out of files other than those above.`;
}

/**
 * Ways to connect an assistant. Each creates a token named after the route,
 * unless a name is given, and then copies or downloads what the route needs.
 */
function _ai_routes(publicUrl) {
  const host = new URL(publicUrl).host;
  return [
    {
      id: 'agent', label: 'Command-line agents', name: 'Command-line agent', button: 'Copy setup prompt', multiline: true,
      hint: 'Paste the prompt into Claude Code, Codex or another agent with shell access. The agent installs the taskcentral command and the skill, and adds the MCP server if it uses one.',
      value: secret => _ai_agent_prompt(secret, publicUrl),
    },
    {
      id: 'connector', label: 'Claude and ChatGPT apps', name: 'Claude or ChatGPT', button: 'Copy connector URL',
      hint: 'In Claude, add a custom connector under Settings, Connectors, with the URL. In ChatGPT, turn on developer mode in the connector settings and create a connector with the URL and no authentication.',
      value: secret => `${publicUrl}/mcp/${secret}`,
    },
    {
      id: 'skill', label: 'Apps without connectors', name: 'Skill file', button: 'Download skill',
      hint: `Upload the file as a skill in the Claude app's capabilities settings, and allow code to reach ${host}. It can also be unzipped into ~/.claude/skills or ~/.codex/skills. The file includes the token, and so keep it private.`,
      download: true,
    },
    {
      id: 'terminal', label: 'Terminal', name: 'Terminal', button: 'Copy install command',
      hint: 'Run the command yourself to install the skill for Claude Code and Codex, along with the taskcentral command.',
      value: secret => `curl -fsSL ${publicUrl}/api/skill/install.sh | TC_TOKEN=${secret} sh`,
    },
    {
      id: 'token', label: 'Other clients', name: 'Agent', button: 'Copy token',
      hint: `Send the token in an Authorization: Bearer header to ${publicUrl}/mcp, or to /api/read and /api/write with commands as the request body.`,
      value: secret => secret,
    },
  ];
}

async function _ai_setup(route, publicUrl, form) {
  const name = form.elements.name.value.trim() || route.name;
  const reply = await _ai_fetch('tokens', 'POST', { name, write: form.elements.write.checked });
  const created = { route: route.id, secret: reply.secret, name, copied: false };
  try {
    if (route.download) await _ai_skill_zip(reply.secret, publicUrl);
    else await navigator.clipboard.writeText(route.value(reply.secret));
    created.copied = true;
  } catch (error) {
    // the value is still shown in the row for copying by hand
    console.warn('Could not copy or download', error);
  }
  _ai_settings_created = created;
  form.elements.name.value = '';
  await ui_ai_settings_render();
  document.getElementById('ai-route-' + route.id)?.scrollIntoView({ block: 'nearest' });
}

async function ui_ai_settings_render() {
  const root = $('#ai-settings');
  if (!root.length) return;

  let state;
  try {
    state = await _ai_fetch('state');
  } catch (error) {
    root.empty().append($('<p class="ai-hint">').text('The AI service could not be reached. ' + error.message));
    return;
  }

  // dates in commands follow the browser's time zone
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (tz && tz != state.tz) _ai_fetch('tz', 'POST', { tz }).catch(() => {});

  const names = Object.fromEntries(state.tokens.map(t => [t.id, t.name]));
  names.browser = 'Settings';

  root.empty().append(`
    <p class="ai-intro">Assistants such as Claude, ChatGPT, Claude Code and Codex can read and change your tasks, plans and recorded time with a token from this page. Their changes are checked and saved like your own, and the latest ones can be undone below. To connect one, choose a way under Setup.</p>
    <h3>Tokens</h3>
    <div class="ai-tokens"></div>
    <h3>Recent calls</h3>
    <div class="ai-undo"></div>
    <ol class="ai-calls"></ol>
    <h3>Setup</h3>
    <p class="ai-hint">Each button creates a token for that use, which then appears under Tokens, where it can be limited to reading or revoked.</p>
    <form class="pure-form ai-create">
      <input type="text" name="name" maxlength="60" placeholder="Token name (optional)" aria-label="Token name">
      <label><input type="checkbox" name="write" checked> Allow changes</label>
    </form>
    <div class="ai-routes"></div>
  `);
  const form = root.find('.ai-create')[0];
  form.onsubmit = e => e.preventDefault();

  const tokens = root.find('.ai-tokens');
  if (!state.tokens.length) tokens.append('<p class="ai-hint">No tokens yet.</p>');
  for (const token of state.tokens) {
    const row = $(`<div class="ai-token">
        <span class="ai-token-name"></span>
        <select aria-label="Access"><option value="read">Read only</option><option value="write">Read and change</option></select>
        <span class="ai-hint"></span>
        <button type="button" class="pure-button">Revoke</button>
      </div>`);
    row.find('.ai-token-name').text(token.name);
    row.find('select').val(token.write ? 'write' : 'read')
      .on('change', e => _ai_fetch('tokens/' + token.id, 'PATCH', { write: e.target.value == 'write' }));
    row.find('.ai-hint').text('Created ' + _ai_time(token.created) + ', last used ' + _ai_time(token.lastUsed));
    row.find('button').on('click', async () => {
      if (!await ui_confirm(`Revoke ${token.name}? Assistants using it lose access.`)) return;
      await _ai_fetch('tokens/' + token.id, 'DELETE');
      if (_ai_settings_created?.name == token.name) _ai_settings_created = null;
      ui_ai_settings_render();
    });
    tokens.append(row);
  }

  const undo = state.undo[0];
  if (undo) {
    const box = root.find('.ai-undo');
    const summary = undo.summary.replace(/^Saved: /, '');
    box.append($('<span>').text(`${summary[0].toUpperCase() + summary.slice(1)} Made with ${names[undo.token] || 'a removed token'} on ${_ai_time(undo.time)}.`));
    box.append($('<button type="button" class="pure-button">Undo</button>').on('click', async () => {
      const reply = await _ai_fetch('undo', 'POST');
      if (!reply.ok) ui_alert(reply.text);
      back.check_remote?.();
      ui_ai_settings_render();
    }));
  }

  const calls = root.find('.ai-calls');
  if (!state.calls.length) calls.replaceWith('<p class="ai-hint">No calls yet.</p>');
  const shown = _ai_settings_all_calls ? state.calls : state.calls.slice(0, AI_CALLS_SHOWN);
  for (const call of shown) {
    const item = $(`<li>
        <div class="ai-call-head"><time></time><span class="ai-call-token"></span><span class="ai-call-tool"></span><span class="ai-call-result"></span></div>
        <code></code>
        <div class="ai-call-reply"></div>
      </li>`);
    item.toggleClass('failed', !call.ok);
    item.find('time').text(_ai_time(call.time));
    item.find('.ai-call-token').text(names[call.token] || 'Removed token');
    item.find('.ai-call-tool').text(call.tool);
    item.find('.ai-call-result').text(call.ok ? (call.changed ? 'Saved' : 'Read') : 'Failed').attr('title', call.reply);
    item.find('code').text(call.input).attr('title', call.reply);
    if (!call.ok) item.find('.ai-call-reply').text(call.reply);
    calls.append(item);
  }
  if (state.calls.length) {
    const actions = $('<div class="ai-call-actions"></div>').insertAfter(calls);
    if (state.calls.length > shown.length)
      actions.append($(`<button type="button" class="pure-button">Show all ${state.calls.length}</button>`).on('click', () => {
        _ai_settings_all_calls = true;
        ui_ai_settings_render();
      }));
    actions.append($('<button type="button" class="pure-button">Clear recent calls</button>').on('click', async () => {
      await _ai_fetch('calls', 'DELETE');
      ui_ai_settings_render();
    }));
  }

  const routes = root.find('.ai-routes');
  for (const route of _ai_routes(state.publicUrl)) {
    const row = $(`<div class="ai-route">
        <div class="ai-route-head"><span class="ai-copy-label"></span><button type="button" class="pure-button"></button></div>
        <div class="ai-hint"></div>
        <div class="ai-route-result"></div>
      </div>`).attr('id', 'ai-route-' + route.id);
    row.find('.ai-copy-label').text(route.label);
    row.find('.ai-hint').text(route.hint);
    row.find('button').text(route.button).on('click', () =>
      _ai_setup(route, state.publicUrl, form).catch(error => ui_alert(error.message)));

    const created = _ai_settings_created;
    if (created?.route == route.id) {
      const result = row.find('.ai-route-result');
      const done = route.download ? 'Downloaded' : 'Copied';
      result.append($('<p>').text(created.copied ?
        `${done} with the new token ${created.name}, which is shown only once.` :
        `The token ${created.name} was created, and it is shown only once.`));
      if (route.download)
        result.append($('<button type="button" class="pure-button">Download again</button>').on('click', () =>
          _ai_skill_zip(created.secret, state.publicUrl).catch(error => ui_alert(error.message))));
      else
        result.append(_ai_copy_row('', route.value(created.secret), '', route.multiline));
    }
    routes.append(row);
  }
}
