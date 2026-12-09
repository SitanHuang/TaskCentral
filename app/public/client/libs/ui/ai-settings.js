/*
 * Settings, AI integration. Tokens, recent calls and undo are kept by the AI
 * service under /client/ai/, apart from the user's data. Used by both
 * interfaces, each of which provides a #ai-settings container.
 */

let _ai_settings_created = null; // { secret, name } of the token created last, shown once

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

/** a download row, for the skill file */
function _ai_download_row(label, button, onclick, hint) {
  const row = $(`<div class="ai-copy-row">
      <div class="ai-copy-label"></div>
      <div class="ai-copy-value"><button type="button" class="pure-button"></button></div>
      <div class="ai-hint"></div>
    </div>`);
  row.find('.ai-copy-label').text(label);
  row.find('button').text(button).on('click', onclick);
  row.find('.ai-hint').text(hint);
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
    <p class="ai-intro">Assistants such as Claude, ChatGPT, Claude Code and Codex can read and change your tasks, plans and recorded time with a token from this page. Their changes are checked and saved like your own, and the latest ones can be undone below.</p>
    <h3>New token</h3>
    <form class="pure-form ai-create">
      <input type="text" name="name" maxlength="60" placeholder="Name, such as Claude" aria-label="Token name">
      <label><input type="checkbox" name="write" checked> Allow changes</label>
      <button type="submit" class="pure-button pure-button-primary">Create token</button>
    </form>
    <div class="ai-created" hidden></div>
    <h3>Tokens</h3>
    <div class="ai-tokens"></div>
    <h3>Recent calls</h3>
    <div class="ai-undo"></div>
    <ol class="ai-calls"></ol>
  `);

  if (_ai_settings_created) {
    const { secret, name } = _ai_settings_created;
    const created = root.find('.ai-created').prop('hidden', false);
    created.append($('<p>').text(`Copy what you need for ${name} now, since the token is shown only once.`));
    created.append(_ai_copy_row('Claude or ChatGPT', `${state.publicUrl}/mcp/${secret}`,
      'In Claude, add a custom connector under Settings, Connectors, with this URL. In ChatGPT, turn on developer mode in the connector settings and create a connector with this URL and no authentication.'));
    created.append(_ai_copy_row('Command-line agents', _ai_agent_prompt(secret, state.publicUrl),
      'Paste this into Claude Code, Codex or another agent with shell access, which then installs the taskcentral command and the skill, and adds the MCP server if it uses one.', true));
    created.append(_ai_copy_row('Terminal', `curl -fsSL ${state.publicUrl}/api/skill/install.sh | TC_TOKEN=${secret} sh`,
      'Or run this yourself to install the skill for Claude Code and Codex, along with the taskcentral command.'));
    created.append(_ai_download_row('Skill file', 'Download skill',
      () => _ai_skill_zip(secret, state.publicUrl).catch(error => ui_alert(error.message)),
      `Where a connector can't be added, upload this file as a skill in the Claude app's capabilities settings, and allow code to reach ${new URL(state.publicUrl).host}. It can also be unzipped into ~/.claude/skills or ~/.codex/skills. The file includes the token, and so keep it private.`));
    created.append(_ai_copy_row('Token', secret,
      `Other clients send it in an Authorization: Bearer header to ${state.publicUrl}/mcp, or to /api/read and /api/write with commands as the request body.`));
  }

  root.find('.ai-create').on('submit', async e => {
    e.preventDefault();
    const form = e.currentTarget;
    const name = form.elements.name.value.trim() || 'Agent';
    const reply = await _ai_fetch('tokens', 'POST', { name, write: form.elements.write.checked });
    _ai_settings_created = { secret: reply.secret, name };
    ui_ai_settings_render();
  });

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
  for (const call of state.calls) {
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
    root.append($('<button type="button" class="pure-button ai-clear">Clear recent calls</button>').on('click', async () => {
      await _ai_fetch('calls', 'DELETE');
      ui_ai_settings_render();
    }));
  }
}
