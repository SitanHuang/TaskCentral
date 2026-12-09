---
name: taskcentral
description: Reads and changes the user's TaskCentral data, such as the running timer, tasks, due dates, plans for a day or week, recorded time and reports, projects, areas and settings. Use it when the user mentions TaskCentral, their tasks or todo list, starting or stopping a timer, logging time, planning their day or week, or how they spent their time.
---

# TaskCentral

TaskCentral is the user's task list and time tracker. The `taskcentral` script in this skill's folder sends commands to it and prints a compact reply. When `taskcentral` is not on the PATH, run it as `sh <this skill's folder>/taskcentral`. The token is read from a `token` file beside the script or from `~/.config/taskcentral/token`.

```sh
taskcentral 'now'
taskcentral 'find lit review #gs'
taskcentral write <<'EOF'
add Read draft #atlas !fri
plan $ today
EOF
```

Put commands in single quotes, since the shell would drop a `#project` as a comment and split quoted names. Read commands and write commands go to separate calls, and every line of a write is saved together or not at all.

## Reading

- `now` shows the running timer, time recorded today, plans, due dates and recent tasks. Start here.
- `find <words> [#project] [is:open|done|all|running|stream] [due:<date>] [plan:week] [active:7d] [sort:recent|due] [limit:n]` lists tasks.
- `get <id>` shows a task as JSON, and `get <id> sessions` numbers its recorded sessions.
- `get <path>` shows any stored value, such as `projects/gs.reading`, `areas`, `plans` or `settings`, and `get` alone lists the top-level keys.
- `report [today|week|month|7d|<date>..<date>] [by:project|area|kind|task|day] [#project]` totals recorded time.
- `projects [pattern]` lists projects, most recently used first.
- `help`, `help find`, `help write`, `help report`, `help data` and `help js` give the full syntax.

A task line reads as id, status (`-` open, `>` running, `x` done, `@` recurring template), name, `#project`, `!due`, `^start`, recorded time and flags. Refer to a task by the short id shown.

## Writing

```sh
taskcentral write <<'EOF'
add Review chapter 3 #gs.reading !fri
set $ priority=7 notes="Focus on the methods section"
start abc123
log def456 yesterday 9:00 to 10:30
done 9f8e7d
plan abc123 week
patch settings/pomodoro 25
EOF
```

- `add` takes the app's quick-add text, and later lines refer to the new task as `$`.
- `start <id>` stops any running timer first, and `stop` stops it.
- `done`, `reopen`, `delete`, `hide`, `unhide`, `pin` and `unpin` take one or more ids.
- `set <id> key=value...` changes name, project, due, earliest, until, priority, weight, progress, notes, area, kind, stream and other fields. Values with spaces go in double quotes.
- `log <id> 1h30m` records a session ending now, and `log <id> Dec 7 14:00 to 15:15` records a range. `unlog <id> last` removes one.
- `plan <id>... today|tomorrow|week|next-week|month` and `unplan` edit plans.
- `patch <path> <json>`, `merge <path> <json>` and `unset <path>` edit any stored value, as described by `help data`.
- `undo` reverts the last change made through this integration.

Confirm with the user before deleting tasks or making broad changes. When a write fails, nothing from it was saved, and the reply names the failing line.
