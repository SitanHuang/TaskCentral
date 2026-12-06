const $ui_sync_icon = $('i#sync-status');
const $ui_sync_quota = $('#quota-status');

function ui_update_sync_status() {
  const label = back.uploading ? 'Syncing' : back.dirty ? 'Waiting to sync' : 'Synced';
  if ($ui_sync_icon.attr('aria-label') != label) {
    $ui_sync_icon.attr({ title: label, 'aria-label': label })
      .toggleClass('fa-circle-notch fa-spin', back.uploading)
      .toggleClass('fa-cloud-upload-alt', !back.uploading && back.dirty)
      .toggleClass('fa-check-circle', !back.uploading && !back.dirty);
  }

  const quota = humanFileSize(back.user.size) + ' / ' + humanFileSize(back.user.quota);
  if ($ui_sync_quota.text() != quota)
    $ui_sync_quota.text(quota).attr('title', 'Storage used · ' + Math.round(back.user.size / back.user.quota * 100) + '%');
}

const APP_DEFAULT_PRIMARY_COLOR = '#8F7034';

function ui_update_proMode() {
  $(document.body).toggleClass('proMode', back?.data?.settings?.proMode || false)
}

function ui_update_primaryColor() {
  const color = back?.data?.settings?.primaryColor || APP_DEFAULT_PRIMARY_COLOR;
  const root = document.documentElement.style;
  root.setProperty('--app-primary-color', color);
  const { r, g, b } = d3.rgb(color);
  const linear = [r, g, b].map(channel => {
    const value = channel / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  });
  const luminance = .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2];
  root.setProperty('--timer-foreground', luminance > .179 ? 'black' : 'white');
}

let _ui_keydown_shift = false;

/**
 * called after css.js readies backend & all other files
 */
function ui_menu_init() {
  ui_update_primaryColor();
  ui_update_proMode();

  ui_workspace_init();
  ui_task_finder_init();
  ui_home_divider_init();

  const density = document.getElementById('layout-density');
  density.value = localStorage.tc_layout_density || 'compact';
  document.body.dataset.density = density.value;
  density.onchange = () => {
    document.body.dataset.density = localStorage.tc_layout_density = density.value;
  };

  ui_navigation_start();

  $(document).on('keyup keydown', function(e) {
    _ui_keydown_shift = e.shiftKey;
    return true;
  });
}

let _ui_menu_current_menu;

/*
 * some functions may change the style of status bar
 */
function ui_statusbar_reset() {
  $('#status-bar').text('').attr('style', '')
    .parent().attr('style', '');
}

function ui_menu_select(id, fromHistory = false) {
  if (!fromHistory && history.state?.view != id)
    ui_navigation_record(id, id == 'home' ? _selected_task?.id : null);
  _ui_menu_current_menu = id;
  ui_workspace_open(id);
  $('.content-container > div').hide();
  $('.content-container > div.' + id).show();

  ui_statusbar_reset();

  eval('ui_menu_select_' + id + '()');
  ui_workspace_index(id);
  ui_detail_sync_overlay();
}

function ui_home_divider_init() {
  const divider = document.getElementById('home-divider');
  const home = divider.parentElement;

  function resize(percent) {
    const width = Math.max(35, Math.min(65, Math.round(percent)));
    home.style.setProperty('--list-width', width + '%');
    divider.setAttribute('aria-valuenow', width);
  }

  function save() {
    localStorage.tc_home_list_width = divider.getAttribute('aria-valuenow');
  }

  resize(Number(localStorage.tc_home_list_width || 55));
  divider.onpointerdown = e => {
    if (e.button == 0) divider.setPointerCapture(e.pointerId);
  };
  divider.onpointermove = e => {
    if (!divider.hasPointerCapture(e.pointerId)) return;
    const bounds = home.getBoundingClientRect();
    resize((e.clientX - bounds.left) / bounds.width * 100);
  };
  divider.onlostpointercapture = save;
  divider.ondblclick = () => { resize(55); save(); };
  divider.onkeydown = e => {
    const width = Number(divider.getAttribute('aria-valuenow'));
    const next = { ArrowLeft: width - 2, ArrowRight: width + 2, Home: 35, End: 65 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    resize(next);
    save();
  };
}
