const RELEASE_DATE = '20261206';
// dev and prod are served side by side, so they track releases separately
const RELEASE_KEY = location.pathname.startsWith('/client-dev') ? 'last_release_dev' : 'last_release';

const RELEASE_NOTES = `
 Release notes:
- The Plan tab is a board for planning a day, a week, a month or a custom range. Tasks are dragged from the backlog into a box for each area, and Home shows the plan next to its list when no task is open.
- Areas group projects by pattern or by a filter, and kinds label time, such as deep work or overhead. Both are edited with the Areas button in the Plan tab.
- Streams are ongoing tasks used for tracking time, such as lectures or chores, and are listed under the other tasks on Home.
- The Add task input reads #project, !due and ^earliest, a leading > to start the timer, and ~ for a stream.
- Time can be logged and corrected by dragging on the Log calendar, which also zooms and snaps.
- Controls and lists share one compact style, and Esc closes the details panel.
- The Cookbook describes each of these.

If you don't see changes, clear browser cache or force refresh.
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
