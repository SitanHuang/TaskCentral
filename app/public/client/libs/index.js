const RELEASE_DATE = '20261208R6';
// dev and prod are served side by side, so they track releases separately
const RELEASE_KEY = location.pathname.startsWith('/client-dev') ? 'last_release_dev' : 'last_release';

// Group user-visible changes by their release day, newest first.
const RELEASE_NOTES = {
  '2026-12-08': [
    'Connect Claude, ChatGPT, Claude Code or Codex under Settings → AI integration, with a connector URL, a setup prompt for command-line agents, or a skill file. Each assistant gets its own token and can read and change your tasks, plans and recorded time, and its latest changes can be undone on the same page.',
    'Changes saved by an assistant or on another device now appear without reloading the page, and edits you make at the same time are kept.',
    'Use Add task in a plan to find an existing task by name or project. On a phone, open a task’s Plan menu to move, copy, reorder, or remove it from a period.',
    'Use Add time in Log or in a task’s history to record a session. You can edit or delete individual sessions in either place. Task history is grouped by day, and earlier entries load as you scroll. Under Edit raw log, you can use date() and JavaScript expressions to adjust entries.',
    'Drag the lower corner of Notes to adjust the height of the editor.',
  ],
  '2026-12-07': [
    'In Log, show recorded time by project, area, or kind. Expand a total to find its sessions. Use the pencil to adjust the recorded time or change the task’s area and kind. Use the trash button to delete a session.',
  ],
  '2026-12-06': [
    'Plan a day, week, month or custom period. Drag a task into another period to plan it in both. Home remembers your planning period and shows how recorded time was divided between areas.',
    'Add tasks with a project and date in one line, such as “Read draft #atlas !fri” for a Friday deadline. Use ~ for an ongoing stream. Streams follow the active Home view’s filters and sort order.',
    'Drag on the Log calendar to record or adjust a session. In Workspace, you can also edit start and end times in the daily log or explore time by project in the Treemap.',
    'Switch interfaces under User in Classic or Settings → Appearance in Workspace. In Workspace, Ctrl+P (⌘P on Mac) finds tasks, views and actions.',
    'Select a project label on a Workspace task row or Log entry to reveal it in the tree. Collapse the desktop sidebar to show just the navigation icons. Sidebar and folder choices are remembered on this device. New subprojects inherit their parent’s color in both interfaces.',
    'Workspace reopens a running timer when you return. Minimize it to see elapsed time in the status bar. During a Pomodoro, the task row shows the countdown.',
  ],
};

function ui_release_notice(show) {
  const previous = localStorage[RELEASE_KEY];
  localStorage[RELEASE_KEY] = RELEASE_DATE;
  if (!show || !previous || previous == RELEASE_DATE) return;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const firstDay = new Date(today);
  firstDay.setDate(today.getDate() - 6);
  const notes = Object.entries(RELEASE_NOTES).flatMap(([day, changes]) => {
    const released = new Date(day + 'T00:00:00');
    return released >= firstDay && released <= today ? changes : [];
  });
  if (notes.length)
    ui_alert('TaskCentral updates from the past 7 days\n\n' + notes.map(note => '• ' + note).join('\n\n'));
}
