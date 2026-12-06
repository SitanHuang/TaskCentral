const RELEASE_DATE = '20261206R5';
// dev and prod are served side by side, so they track releases separately
const RELEASE_KEY = location.pathname.startsWith('/client-dev') ? 'last_release_dev' : 'last_release';

const RELEASE_NOTES = `
- Choose Classic or Workspace on first use, or switch in Settings. The choice follows your account.
- Workspace includes a project sidebar, phone navigation, a daily session editor and a weekly project treemap.
- The running timer opens full screen. Minimize it to see the clock beside the task and in the status bar.
- Home remembers the planning period. Home and Plan show how recorded time is split between areas.
- Priority and weight share a slider with numeric entry. Future time is shaded in the Log calendar.
`;

function ui_release_notice(show) {
  const previous = localStorage[RELEASE_KEY];
  localStorage[RELEASE_KEY] = RELEASE_DATE;
  if (show && previous && previous != RELEASE_DATE)
    ui_alert(`TaskCentral updated from ${previous} to ${RELEASE_DATE}.
${RELEASE_NOTES}`);
}
