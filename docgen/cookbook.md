<!--
This document is used for generating the Cookbook section of the TaskCentral UI.
-->
*Document is Work in Progress.*

# Getting Started

## Download as Mobile Apps
TaskCentral was designed to be cross-platform. For example, on Android Chrome,
you can access TaskCentral, click the top right button, and click *Add to Home Screen*.
All UI elements are designed to work smoothly with mobile user interactions.

## Interface
Choose Classic or Workspace when you first open TaskCentral. The choice is
saved with your account and applies on your other devices. You can change it
under *User* in Classic or *Settings → Appearance* in Workspace.

## Create Projects
Select the *Add task* field on Home to see the project choices. You can select
an existing project or create one there. Projects are like tags but with the added benefit of
allowing a hierarchical structure. Filtering allows pattern matching that
recognizes the "." character as a delimiter of hierarchy. For example:

1. Filtering "school.\*" matches:

  a. school.lecture

  b. school.mse1500.hw

  c. school.mse1500.class project.meetings

  d. abc school 123.def

2. Filtering "school\*" matches all of the above plus:

  a. school

  b. school 123

3. Filtering "..hw\*" matches:

  a. school.mse1500.hw

  b. school.cs1100.hw.123

  c. work.hardware.123

These are helpful since you can change the filtering using the *Filter* button.
You can then *Save* the filter so that they appear as shortcuts on every tab.

## Quick Add
The *Add Task...* input in the *Home* tab reads a few markers anywhere in the
name. `#project` sets the project, and a project that doesn't exist yet is
created. `!date` sets the due date and `^date` the earliest date, and a name
that begins with `>` starts the timer as soon as the task is added, and a lone
`~` marks the task as a stream. Dates such
as `tmr`, `fri`, `12/14`, `dec14` and `3d` are understood, as are phrases such
as `next-fri` written with hyphens in place of spaces. While typing, matching
projects are suggested after `#`, and the date that each marker resolves to is
shown under it. For example, `lit review #gs.reading !fri` adds "lit review"
to `gs.reading`, due the coming Friday.

## Editing Time in the Log
Time can be logged or corrected on the calendar of the *Log* tab. Dragging
across empty space draws a new block and asks which task it belongs to, and
dragging a block's top or bottom edge changes when it started or ended.
Dragging the middle of a block moves it, including to another day, and the ×
on a block removes that period. Edits snap to 15 minutes, or to finer steps
when zoomed in with the − and + buttons or Ctrl and the mouse wheel, and
holding Alt turns snapping off. On a phone, long-pressing a block shows its
handles, and long-pressing empty space starts a new block.

A start moved before the task's creation moves its creation date back as
well, and so a timer started late can be corrected without editing the log
by hand.

## Importing Tasks
If you already have a Gantt chart from your project manager, or syllabus from
a college course, batch importing all tasks for the next few months may be a good idea. There are two ways to do this:

#### Method 1
Use the *Import* tab and download the template Excel template. If your data
source already contains tables, just copy-paste and clean up the formatting.
You can also use Excel formulas to easily set-up recurring tasks.

#### Method 2
If you know coding, you can copy-paste your data source to ChatGPT (paid
version is recommended) and tell it to generate the following javascript code
for each task:

```js
task_set(task_new({name: 'Name', priority: 5, weight: 5, project: 'Project', earliest: new Date('MM/DD/YYYY').getTime(), due: new Date('MM/DD/YYYY').getTime(), }))
```

The resulting code can then be pasted into the developer web console.

**Important**: This method requires you manually creating the corresponding *project* before executing.

# Planning

## Areas and Kinds
Areas group projects for planning and reviewing. An area is defined by one or
more project patterns, such as `gs.courses*` or `gs.proj.e2e*, gs.writing*`,
or by a saved filter, which is then applied without its date range. Each task
belongs to the first area that matches it. Areas are edited with the *Areas*
button in the *Plan* tab, where the hours that each area received in the last
four weeks are shown next to it, along with the projects that no area matches
yet. *Suggest from projects* proposes one area for each group of projects that
received a noticeable share of your time.

Kinds label time, such as deep work, overhead or life, and each area can be
given a kind. The list of kinds is edited in the same dialog. A task takes the
area and kind of its project unless another area or kind is chosen in the
task's details.

## Plans
The *Plan* tab is a board for deciding what to work on in a day, a week, a
month or a custom date range such as a trip. The backlog on the left lists the
open tasks of the *Home* tab, with its filter, and the two columns on the right
hold a box for each area in the selected period and the one after it. Dragging
a task from the backlog into a box plans it for that period. Dropping it into
another area's box also moves the task to that area, and dragging it into the
other period plans it there as well, which suits work that spans both. Dragging
it back to the backlog removes it from the box it came from. Planned tasks
leave the backlog, as on a kanban board.

Choose *Add task* at the top of a period to search by task or project name.
Selecting an existing task keeps its project and area. To create a task for
the period, enter its name and choose *Create and plan*. The planning button
on each task in *Home* and *Plan* lets you assign it to a period, remove it,
or change its area. On a planned row, the same menu lets you move or copy the
task to the other period or change its order within the area.

Due dates are never changed by planning. When a new day, week or month
begins, the open tasks of the latest plan of that length are carried into the
new one, and so a weekly plan keeps working without being recreated every
week. A notice on the *Home* tab links to the board whenever this happens.

The head of each column shows the time tracked in that period by kind, and the
chart button shows the same split over recent periods. The history button adds
the tasks that got time in a period without being planned to its boxes, under
*Also worked on*. Dragging one of them into a box plans it.

Open tasks without dates that haven't been touched in four weeks are listed
under *Gone quiet*, below the backlog. The infinity icon marks a task as a
stream, the clock snoozes it until the next day, week or month starts, and the
check mark completes it.

## Streams
Some tasks never finish, such as lectures, meetings or chores, and are kept
for tracking time. A task is marked as a stream with the *Stream* checkbox in
its details or when adding it, with a `~` in the quick-add text, or by
right-clicking its row on the *Home* tab and clicking the infinity icon. Streams
are listed under the other tasks on the *Home* tab, except pinned ones, which
stay at the top of the task list. The *Stream* option of the filter shows only
streams or leaves them out. Streams count toward the *Log*, *Trackers* and
*Metrics* tabs like any other task, and are never listed as gone quiet.

# Philosophy

## On Task Scheduling

*Task Scheduling* may be a term often associated with operating systems, but
its principles deeply resonate with human productivity:

1. **The Illusion of Multitasking**: At its core, task scheduling in computing
   environments, especially for single-core CPUs, is about creating the
   illusion of multiple processes running seamlessly in parallel. Humans, just
   like these CPUs, can really only work on one task at a time.

2. **Throughput vs. Latency**: *Throughput* signifies the number of tasks or
   actions completed over a sustained duration. It's about quantity and
   efficiency. *Latency*, on the other hand, focuses on consistency. It's about
   ensuring tasks are completed within their designated time frames.

TaskCentral implements an algorithm inspired by those used in operating system
to recommend the best possible task for users to work on next:

1. **Providing the shortest list possible**: Looking at a long list of tasks
   reduces clarity and increases useless cognitive demands. Users specify an
   optional **earliest** date that a task may be worked on and an **until**
   date for the latest date that a task remains relevant. Users may also choose
   to **snooze** a task until later. The *Filter* button under each tab
   controls what tasks are to be displayed. In the *Home* tab, the button on
   the left of the *Filter* button (usually says "Ready") allows users to
   change the *modeset* of the listing, which changes both the filter and the
   sorting algorithm.

2. Users specify the **weight** of each task. This tells the system the relative
   *volume of work* that must be put in to reach completion.

3. Users specify the **priority** of each task. This is the *importance* value
   \- the relative penalty of missing the deadline.

4. After completing some work, users can update the **progress** of each task.
   To maximize concurrency, task ordering depreciates exponentially as progress
   increases. As a task nears completion, the depreciation reverses direction.
   This ensures tasks don't become obsolete as they near completion but still
   retain a degree of urgency to push them to the finish line.

## On Time Tracking
The time tracking in TaskCentral isn't just about analytical insights; it's a
compass guiding your focus.

The ultimate goal is to achieve maximum throughput without compromising on
latency. But, it's a tricky balance:

1. **The Cost of Context Switching**: Constantly shifting between tasks can
   drain us, much like how it impacts system resources. Distractions such as
   emails and texts also negatively impact productivity. It's beneficial to
   immerse in one task for extended periods.

2. **Addressing Time-Critical Processes**: However, certain tasks demand timely
   attention. For instance, while your computer juggles between updating the
   cursor and running a heavy Excel calculation, you might need to check your
   emails amidst a busy day. These tasks define the Minimum Interrupt
   Frequency for which interrupts can occur.

3. **Maximizing Focus**: The aim is to extend our focus on a single task as
   much as possible. Yet, it's limited by two factors: (1) The frequency
   demanded by time-sensitive tasks and (2) The Maximum Continuous
   Concentration Time — after which the cost of mental fatigue surpasses the
   price of shifting tasks.

The Maximum Continuous Concentration Time and the Minimum Interrupt Frequency
for time-sensitive tasks are implemented in TaskCentral via the Pomodoro timer
feature. Users can tune the exact minutes in the *User* tab. After starting a
task, click the middle button on the timer screen to start the Pomodoro
countdown. The web page will beep when time is up (make sure your volume is
turned on).

By having a fullscreen timer ticking in front of you, there is psychological
pressure applied to encourage staying on-focus as well as completing the task
as soon as possible.

Wondering what percentage of each project you have spent in the past three
months? Or you need to convert the total hours into billable wages? Head to the
*Metrics* tab and have a look at the *Data Series* dropdown. If you're a power
user, you may go to the *User* tab and export time-tracking data as ledg
timeclock files.
