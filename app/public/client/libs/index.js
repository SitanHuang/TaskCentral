const RELEASE_DATE = '20261206R7';
// dev and prod are served side by side, so they track releases separately
const RELEASE_KEY = location.pathname.startsWith('/client-dev') ? 'last_release_dev' : 'last_release';

const RELEASE_NOTES = `
- Streams follow the active Home view’s filters and sort order.
- New projects inherit their parent’s color. Project chip controls are aligned in Firefox.
- In Workspace, Ctrl+P (⌘P on Mac) finds tasks, views and actions. Project labels on task rows and Log entries reveal their place in the tree. Expanded folders are remembered on this device.
`;

function ui_release_notice(show) {
  const previous = localStorage[RELEASE_KEY];
  localStorage[RELEASE_KEY] = RELEASE_DATE;
  if (show && previous && previous != RELEASE_DATE)
    ui_alert(`TaskCentral updated from ${previous} to ${RELEASE_DATE}.
${RELEASE_NOTES}`);
}
