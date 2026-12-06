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

  this.update_mtime = () => $.post('mtime' + datedQuery());

  async function load() {
    that.user = JSON.parse(await $.post('user/info' + accountQuery));
    const url = 'storage/data' + datedQuery();
    const bytes = await $.get(url);
    try {
      that.data = JSON.parse(bytes);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      that.data = JSON.parse(await $.get(url + '&dat_recov=true'));
    }
    that.mtime = await that.update_mtime();
    data_init_default();
    window.onfocus = throttle(async () => {
      if (that.uploading) return;
      const local = that.mtime;
      try {
        const remote = await that.update_mtime();
        if (!that.uploading && that.mtime == local && remote != local) syncFailed(changed);
      } catch (error) {
        syncFailed(error);
      }
    }, 1000);
  }

  this.init = function () {
    if (!ready) ready = load().catch(error => { syncFailed(error); throw error; });
    return ready;
  };

  async function write(workspace) {
    if (that.mtime != await that.update_mtime()) throw changed;
    if (readOnly()) throw new Error('This account is read-only.');

    // Stage an interface choice in the upload until the server confirms it.
    const data = workspace === undefined ? that.data : {
      ...that.data, settings: { ...that.data.settings, workspace },
    };
    const file = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const form = new FormData();
    form.append('file', file, 'data.json');
    if (switchUser) form.append('su', switchUser);

    // Edits made after this snapshot will be sent in the following upload.
    const hadEdits = that.dirty;
    that.dirty = false;
    try {
      const response = JSON.parse(await $.ajax({
        type: 'POST', url: 'overwrite' + accountQuery, data: form,
        processData: false, contentType: false,
      }));
      if (response.status != 'ok') throw new Error(response.msg);
      that.user.quota = response.quota ?? that.user.quota;
      that.user.size = response.size ?? that.user.size;
      that.mtime = await that.update_mtime();
      if (workspace !== undefined) that.data.settings.workspace = workspace;
    } catch (error) {
      if (hadEdits) that.dirty = true;
      throw error;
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
