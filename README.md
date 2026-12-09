1. [Philosophy](#philosophy)
2. [Screenshots](#screenshots)
4. [Sign Up](#the-platform)

## Philosophy

TaskCentral is an opinionated TODO-style platform designed to **reduce cognitive load** by showing only the tasks relevant at a given moment. Inspired by scheduling algorithms in operating system kernels, it recommends what to work on next with the aim of **maximizing throughput**.

You can give each task a **priority** (its importance), a **weight** (its volume of work) and an earliest possible start date. Start dates help narrow the daily list, and priority and weight help order the tasks you can work on.

You can use it as a simple list if you'd like. It can also scale to your workflow with **dependency trees, stress forecasts, Pomodoro timers, time tracking and productivity graphs**.

Read more here: [The Cookbook](docgen/cookbook.md)

Interested in trying out? [Sign up here](https://docs.google.com/forms/d/e/1FAIpQLSczc8NBAMxY-9PZbda7xmbfMyiSVn6H3UEaBHoq_7BEegP9kw/viewform?usp=sf_link)

The platform is eternally free.

### Screenshots

![Ready tasks beside the plans for this week and next, with project folders in the sidebar](imgs/workspace-home.png)

I originally hand-coded TaskCentral for myself and for students at Vanderbilt. When I redesigned it, I kept the original interface as **Classic**. The newer **Workspace** layout above puts the daily task list beside the weekly plan.

**Weekly planning.** The backlog sits beside the plans for this week and next. This week’s bars show how recorded time was divided between Product research and Studio operations.

![Weekly Plan with a backlog, tasks grouped by area for this week and next, and 6.1 hours recorded this week](imgs/week-plan.png)

**Time tracking on a phone.** Start a focus timer for a task, then minimize it to return to the list with the countdown still in view. Later you can check or correct the session in the daily log.

<p>
  <a href="imgs/focus-phone.png"><img src="imgs/focus-phone.png" width="225" alt="Full-screen Pomodoro for Research reading with elapsed and remaining time"></a>
  <a href="imgs/running-phone.png"><img src="imgs/running-phone.png" width="225" alt="Home with 6:27 left on Research reading and 18:33 elapsed in the status bar"></a>
  <a href="imgs/log-phone.png"><img src="imgs/log-phone.png" width="225" alt="Saturday’s four sessions with their start, end and duration"></a>
</p>

**Time by project.** The Treemap shows how much time went into each project. Open a project to see the breakdown by subproject.

![Atlas accounts for 4.25 of 6.08 recorded hours this week and Studio for 1.83](imgs/project-time.png)

<details>
<summary>Task details, calendars, forecasts and other views</summary>

![Classic Home with its colored project labels and top navigation](imgs/classic-home.png)

![Task editor with Markdown notes and the two prerequisites for drafting a field guide](imgs/task-detail.png)

![A weekly calendar of recorded work beside Saturday’s list of sessions](imgs/session-log.png)

![Gantt timeline of dated tasks across the coming weeks](imgs/gantt.png)

![Tracker with 4.25 hours of research recorded against a four-hour weekly goal](imgs/trackers.png)

![Relative stress forecast rising around December 10 and falling towards zero later in the month](imgs/forecast.png)

</details>

## AI assistants

Claude, ChatGPT, Claude Code, Codex and other MCP clients can read and change your tasks, plans and recorded time. Create a token under Settings → AI integration, which shows a connector URL for Claude and ChatGPT, a prompt that has a command-line agent such as Claude Code or Codex install the TaskCentral skill and command, and a skill file to download for apps where no connector can be added. Each token can be limited to reading or revoked, and the latest changes made with a token can be undone on the same page.

The commands are those of the AI service in [`ai/`](ai), which runs the app's own JavaScript libraries in Node, and so the commands follow the app as it changes. The Rust server starts the service on the first request and saves its changes, and the service exits when idle. `node ai/test.js` checks the commands against the current libraries.

## The Platform
Originally, I developed this platform for personal use. The platform is open to public and eternally free-for-use. Because I am hosting this with personal funds, I use Google Forms to prevent too many accounts overloading the server.

[Sign Up Here](https://docs.google.com/forms/d/e/1FAIpQLSczc8NBAMxY-9PZbda7xmbfMyiSVn6H3UEaBHoq_7BEegP9kw/viewform?usp=sf_link)
