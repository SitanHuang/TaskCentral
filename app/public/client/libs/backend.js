function Backend() {
  const that = this;

  let switchUser = new URL(location.href).searchParams.get("su");
  this.su = switchUser = switchUser ? encodeURIComponent(switchUser) : undefined;
  // prevent root from accidentally changing other ppl's data
  this.allowWriteOnSu = false;

  const accountQuery = switchUser ? `?su=${switchUser}` : '';
  const datedQuery = () => '?y=' + Date.now() + (switchUser ? `&su=${switchUser}` : '');
  const changed = new Error('The account changed elsewhere. Reload this page before saving.');
  const readOnly = () => that.su && !that.allowWriteOnSu;
  let ready, upload, interfaceSave;

  function syncFailed(error) {
    if (error == changed) {
      alert("Remote file changed since last sync! Reloading page for ya...");
      window.onbeforeunload = null;
      location.reload();
    } else {
      alert('Sync failed - ' + (error.statusText || error.message || error));
      window.location.href = 'about:blank';
    }
  }

  this.data = null;
  this.dirty = false;
  this.uploading = false;
  this.user = null;
  this.mtime = null;
  // the data as last loaded or saved, for merging when another writer, such
  // as an AI agent, saves in the meantime
  let synced = null;
  let viewStale = false;
  let reloadPending = false;

  this.update_mtime = () => $.post('mtime' + datedQuery());

  async function load() {
    that.user = JSON.parse(await $.post('user/info' + accountQuery));
    const url = 'storage/data' + datedQuery();
    const bytes = await $.get(url);
    try {
      that.data = JSON.parse(bytes);
      synced = bytes;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      synced = await $.get(url + '&dat_recov=true');
      that.data = JSON.parse(synced);
    }
    that.mtime = await that.update_mtime();
    data_init_default();

    // Changes saved elsewhere are loaded when the page is focused and every
    // 20 seconds while it is visible. A failed check is left to the next one,
    // and a save reports its own errors.
    const check = throttle(() => checkRemote().catch(error => console.warn('Sync check failed', error)), 1000);
    window.onfocus = check;
    that.check_remote = check;
    setInterval(() => { if (document.visibilityState == 'visible') check(); }, 20000);
  }

  function editing() {
    const el = document.activeElement;
    return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  }

  async function checkRemote() {
    if (that.uploading || that.dirty) return;
    const local = that.mtime;
    const remote = await that.update_mtime();
    if (remote != local && !that.uploading && !that.dirty && that.mtime == local && !editing()) {
      const previous = runningState();
      await adopt(await $.get('storage/data' + datedQuery()), remote);
      rerender(previous);
    } else if (viewStale && !editing()) {
      rerender(runningState());
    }
  }

  function runningState() {
    const task = that.data.tasks[that.data.started];
    return that.data.started + ':' + task?.log[task.log.length - 1]?.time;
  }

  /**
   * Takes remote data, keeping each task and top-level value that changed
   * here since the last sync. A task changed in both places keeps the edit
   * made here.
   */
  async function adopt(bytes, mtime) {
    const remote = JSON.parse(bytes);
    if (that.dirty) {
      const base = JSON.parse(synced);
      const local = that.data;
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      for (const id of new Set([...Object.keys(base.tasks || {}), ...Object.keys(local.tasks)])) {
        if (same(base.tasks?.[id], local.tasks[id])) continue;
        if (local.tasks[id]) remote.tasks[id] = local.tasks[id];
        else delete remote.tasks[id];
      }
      for (const key of new Set([...Object.keys(base), ...Object.keys(local)])) {
        if (key == 'tasks' || same(base[key], local[key])) continue;
        if (key in local) remote[key] = local[key];
        else delete remote[key];
      }
    }
    that.data = remote;
    synced = bytes;
    that.mtime = mtime;
    data_init_default();
  }

  /**
   * Shows adopted data. A timer started or stopped elsewhere reloads the page
   * to restore it, after the edits here are saved.
   */
  function rerender(previousRunning) {
    if (runningState() != previousRunning) reloadPending = true;
    if (reloadPending && !that.dirty) {
      window.onbeforeunload = null;
      location.reload();
      return;
    }
    if (editing()) {
      viewStale = true;
      return;
    }
    viewStale = false;
    if (_ui_menu_current_menu) ui_menu_select(_ui_menu_current_menu, true);
    if (_selected_task) {
      const task = that.data.tasks[_selected_task.id];
      if (task) ui_detail_select_task(task);
      else ui_detail_close();
    }
  }

  this.init = function () {
    if (!ready) ready = load().catch(error => { syncFailed(error); throw error; });
    return ready;
  };

  /** merges a save made elsewhere into the edits here, which are then saved */
  async function mergeRemote() {
    const previous = runningState();
    const remote = await that.update_mtime();
    await adopt(await $.get('storage/data' + datedQuery()), remote);
    rerender(previous);
  }

  async function write(workspace, attempt = 0) {
    if (that.mtime != await that.update_mtime()) {
      if (!that.dirty || attempt > 2) throw changed;
      await mergeRemote();
      return write(workspace, attempt + 1);
    }
    if (readOnly()) throw new Error('This account is read-only.');

    // Stage an interface choice in the upload until the server confirms it.
    const data = workspace === undefined ? that.data : {
      ...that.data, settings: { ...that.data.settings, workspace },
    };
    const text = JSON.stringify(data);
    const file = new Blob([text], { type: 'application/json' });
    const form = new FormData();
    form.append('file', file, 'data.json');
    if (switchUser) form.append('su', switchUser);

    // Edits made after this snapshot will be sent in the following upload.
    const hadEdits = that.dirty;
    that.dirty = false;
    let response;
    try {
      // the server refuses the upload when the data changed since `base`
      const url = 'overwrite' + (accountQuery ? accountQuery + '&' : '?') + 'base=' + that.mtime;
      response = JSON.parse(await $.ajax({
        type: 'POST', url, data: form, processData: false, contentType: false,
      }));
      if (response.status == 'ok') {
        that.user.quota = response.quota ?? that.user.quota;
        that.user.size = response.size ?? that.user.size;
        that.mtime = await that.update_mtime();
        synced = text;
        if (workspace !== undefined) that.data.settings.workspace = workspace;
        if (reloadPending && !that.dirty) {
          window.onbeforeunload = null;
          location.reload();
        }
      } else if (response.status != 'changed') {
        throw new Error(response.msg);
      }
    } catch (error) {
      if (hadEdits) that.dirty = true;
      throw error;
    }

    if (response.status == 'changed') {
      if (hadEdits) that.dirty = true;
      if (!that.dirty || attempt > 2) throw changed;
      await mergeRemote();
      return write(workspace, attempt + 1);
    }
  }

  function startUpload(workspace) {
    that.uploading = true;
    upload = write(workspace).finally(() => {
      that.uploading = false;
      upload = null;
    });
    return upload;
  }

  this.update = function () {
    if (readOnly()) return;
    return interfaceSave || upload || startUpload();
  };

  this.save_interface = function (workspace) {
    if (readOnly()) return Promise.reject(new Error('This account is read-only.'));
    if (interfaceSave) return interfaceSave.then(() => that.save_interface(workspace));
    interfaceSave = (async () => {
      await that.init();
      if (upload) await upload;
      await startUpload(workspace);
      while (that.dirty) await startUpload();
    })().finally(() => { interfaceSave = null; });
    return interfaceSave;
  };

  this.monitorID = -1;
  this.start_monitor = function() {
    that.monitorID = setInterval(function() {
      ui_update_sync_status();

      if (that.dirty && !upload && !interfaceSave && !readOnly())
        that.update().catch(error => { if (!interfaceSave) syncFailed(error); });
    }, 200); // check for sync every interval
    console.log('Started monitoring service.');
  };

  this.set_dirty = function() {
    that.dirty = true;
    ui_update_sync_status();
  }
}

let back = new Backend();

// alert if window is closing while uploading
window.onbeforeunload = function (e) {
  if (back?.dirty || back?.uploading)
    return false;
};
