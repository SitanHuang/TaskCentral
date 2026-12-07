// View changes use browser history. Filters and the selected Log day belong
// to the current entry, so changing them does not add another Back step.
function ui_navigation_record(view, task = null, replace = false) {
  if (_ui_menu_current_menu == 'log') ui_log_remember();
  const previous = history.state;
  const fromPicker = previous?.native == 'view-picker';
  if (fromPicker) replace = false;
  const position = replace ? previous?.position || 0 : (previous?.position ?? -1) + 1;
  const state = { view, task, position };
  if (task && (replace ? previous?.fromHomeList : previous?.view == 'home' && !previous.task))
    state.fromHomeList = true;
  const url = new URL(location.href);
  url.hash = view == 'home' ? '' : view;
  if (fromPicker || replace) history.replaceState(state, '', url);
  else {
    history.pushState(state, '', url);
  }
}

function ui_navigation_view() {
  if (ui_cookbook_fragment()) return 'cookbook';
  return workspaceViews.find(button => button.dataset.menu == location.hash.slice(1))?.dataset.menu || 'home';
}

function ui_navigation_start() {
  const view = ui_navigation_view();
  // Firefox may reload a fragment URL without its history state.
  if (!history.state && (location.hash || performance.getEntriesByType('navigation')[0]?.type == 'reload')) {
    const saved = JSON.parse(sessionStorage.tc_resume_view || 'null');
    if (saved?.view == view) history.replaceState(saved, '');
  }
  const transient = history.state?.modal || history.state?.native;
  if (transient) {
    const { modal, native, ...viewState } = history.state;
    // A restored work timer can reuse the old dialog's history entry.
    if (back.data.started) viewState.native = 'timer-container';
    history.replaceState(viewState, '');
  }
  if (history.state?.view != view) {
    if (ui_cookbook_fragment()) history.replaceState({ view, position: 0 }, '');
    else ui_navigation_record(view, null, true);
  }
  window.addEventListener('popstate', ui_navigation_restore);
  window.addEventListener('pagehide', () => {
    ui_log_remember();
    sessionStorage.tc_resume_view = JSON.stringify(history.state);
  });
  for (const dialog of document.querySelectorAll('#view-picker, #log-time-editor, #timer-container')) {
    dialog.addEventListener('close', () => {
      if (!dialog.open && history.state?.native == dialog.id) history.back();
    });
  }
  ui_navigation_restore();
  if (transient && !back.data.started) history.back();
}

function ui_navigation_restore() {
  const state = history.state;
  document.querySelector('#more-menu:popover-open, .project-picker-popup:popover-open')?.hidePopover();
  if (document.querySelector('.workspace-frame.options-open')) ui_workspace_sidebar(false);
  const native = document.querySelector('dialog[open]');
  if (native && native.id != state?.native) {
    if (native.id == 'timer-container') timer_hide();
    else native.close();
  }
  const modal = document.querySelector('.modal.is-open');
  if (modal && modal.id != state?.modal) MicroModal.close(modal.id);
  if (state?.modal && !document.getElementById(state.modal)?.classList.contains('is-open'))
    ui_navigation_modal(state.modal);
  const destination = state?.view || ui_navigation_view();
  const previousView = _ui_menu_current_menu;
  const wasTask = _selected_task;
  const task = state?.task && back.data.tasks[state.task];
  if (destination != previousView || wasTask?.id != task?.id) {
    document.activeElement.blur();
    if (wasTask && wasTask != task) ui_detail_close(false);
    _selected_task = task;
    ui_menu_select(destination, true);
    if (task) document.querySelector('.close-detail').focus({ preventScroll: true });
    else if (wasTask) requestAnimationFrame(() => ui_detail_return_focus(wasTask));
    else if (previousView && !state?.modal && !state?.native) ui_workspace_focus();
  }
  if (destination == 'cookbook' && ui_cookbook_fragment() && !state?.modal && !state?.native)
    document.getElementById(ui_cookbook_fragment())?.scrollIntoView();
  if (!state?.modal && destination == 'log') ui_log_remember();
  if (state?.native == 'timer-container' && !_timer_task) {
    // Startup restores a running session after the underlying view is ready.
    if (!back.data.started) {
      const { native, ...viewState } = state;
      history.replaceState(viewState, '');
    }
  } else if (state?.native && !document.getElementById(state.native).open) {
    document.getElementById(state.native).showModal();
  }
}

function ui_navigation_native(dialog) {
  history.pushState({ ...history.state, native: dialog.id }, '');
  dialog.showModal();
}

// These editors already use Back to dismiss a modal. Closing one by button
// also returns to its originating history entry.
function ui_navigation_modal(id) {
  if (history.state?.modal != id)
    history.pushState({ ...history.state, modal: id }, '');
  MicroModal.show(id, { onClose: () => {
    if (history.state?.modal == id) history.back();
  } });
}
