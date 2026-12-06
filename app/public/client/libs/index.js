const RELEASE_DATE = '20261206R4';
// dev and prod are served side by side, so they track releases separately
const RELEASE_KEY = location.pathname.startsWith('/client-dev') ? 'last_release_dev' : 'last_release';

const RELEASE_NOTES = `
- Choose Classic or Workspace on first use, or switch in Settings. The choice follows your account.
- Workspace includes a project sidebar, phone navigation, a daily session editor and a weekly project treemap.
- The running timer opens full screen. Minimize it to see the clock beside the task and in the status bar.
- Home remembers the planning period. Home and Plan show how recorded time is split between areas.
- Priority and weight share a slider with numeric entry. Future time is shaded in the Log calendar.
`;

if (localStorage[RELEASE_KEY] && localStorage[RELEASE_KEY] != RELEASE_DATE.toString()) {
  // setTimeout(() => {
  //   if (back.data?.comp?.lastUpdated < 1694556340495) {
  //     back.data.comp.lastUpdated = undefined;
  //     back.data.comp.rank = undefined;
  //     back.set_dirty();
  //   }
  // }, 1000);
  ui_alert(`TaskCentral update detected: ${localStorage[RELEASE_KEY]} -> ${RELEASE_DATE}. \n ${RELEASE_NOTES}`);
}

localStorage[RELEASE_KEY] = RELEASE_DATE;
