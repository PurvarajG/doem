# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.2.0] - 2026-12-29

### Added
- Doem copies its database once a day and keeps the last 7 copies on this Mac, in the backups folder beside its data. If the database won't open, it offers to put a copy back and keeps the damaged files. Today warns you when no copy has been made for more than two days, and can try again.
- Settings > Your data exports everything as one JSON file.
- Settings > Today > Hours to plan: how much a day can hold, tasks and events together. It is 8 hours until you change it. What's new asks for your number once.
- The weekly reset has its own name and end. Today offers it from your reset day until you finish it, for up to six days, and the command menu opens it any day. It shows the week ahead, planned against room with carried-over tasks counted, and brings back up to five project tasks without a date that you haven't touched for a while.
- Wrap up can move a leftover to any day of the coming week, and moving a task to a day that is then over says by how much.
- Quick add: type # to pick a project by any part of its name, including names with spaces. Words that will leave the title are marked before you press Return, and Undo brings back the line as you typed it.
- Quick add understands every monday, every day, every week and every month.
- Record time asks when you started, suggests a free slot, and won't cover time that is already tracked.
- Undo for deleting a time entry, moving a project between folders, deleting a folder, and filling a gap in Tracking.
- A welcome for new installs: what Doem does, how many hours you can plan, and your first task.

### Changed
- A day is full when it reaches your hours to plan, not after all your waking hours. Waking hours still set the calendar and tracking.
- Free time leaves out calendar events, on Today, Next 7 days, the Inbox and the weekly reset. The day's schedule places tasks around them. Today's schedule calls empty time Open; Free means what is left of your hours to plan.
- Time already tracked on a task comes off what it still needs. A task over several days is spread over the days it has left.
- Today shows Left to do, with the whole day's plan under it, in place of the comparison with last week. The line under the date counts today's tasks and names carried-over ones apart.
- Tracked is the same number on Today, Tracking and Wrap up. It counts everything you tracked, including activities and the running timer, by calendar day.
- Plan accuracy scores finished tasks only, and leaves out tasks nobody estimated.
- Quick add keeps everyday words. Tom, tod and inbox are only words now; use nodate for no day. Sun, sat, daily, weekly, monthly and 3d count only at the end of the line. 1h 30m adds up to one estimate.
- A task added without an estimate still plans as 30 minutes, shown as about 30m, and the Inbox counts it as missing one.
- Up next leaves an evening task until its time is near.
- A ticked task keeps its place for a second in list views, so the list doesn't move under the pointer.
- Inbox, Carried over, Wrap up and weekly reset rows show their buttons without hovering.
- Today's Day view lists tasks without a time apart from the hours. The calendar's Day and Week views draw meetings at their real length, side by side with tasks at the same time.
- Starting a task while an activity is being timed offers Switch, as it does between two tasks.
- A board's columns are called columns everywhere, and checkboxes are easier to hit.
- On a new install, Claude Code awareness is on. An existing one keeps its setting; the switch is in Settings > Desktop.

### Fixed
- A task's title, notes and tags save as you type, so Esc or closing the window doesn't lose them. If a save fails, the text stays in its field with Try again, also after you open another task, day or page, until you discard it or quit Doem. Descriptions of tracked time do the same.
- A date typed in a task's panel or on the calendar saves once, when you finish, not on every key.
- Titles, notes, quick-add lines, the notepad and descriptions of tracked time are never cut. Text over a limit is refused with a message, and task notes can be up to 100,000 characters.
- A brain dump is kept until you add it, even if you leave the page.
- The next copy of a repeating task keeps its checklist, unticked, and its number of days. Repeat can be set back to Never.
- Monthly tasks on the 29th to 31st return to their day after a shorter month. One that already slipped to the 28th needs its date set once.
- Delete forever keeps the time you tracked, under the task's name.
- The Focus Work category can't be deleted, and comes back at startup if it is missing, so task timers always work.
- Finishing a task or moving it to the trash stops its timer, and stopping a timer clears it everywhere at once.
- A task that expires stays until its last day is over.
- Messages say where tasks really go: a project task without a date stays in its project, not the Inbox.
- Moving a task to another day takes it out of Today's 3 however you move it, unless its days still include today, and Undo puts it back. Push back a week moves the date too, and can be undone.
- Remove their dates, under Carried over, works when one of the tasks spans several days.
- The commit target on a Today row works with the mouse. Double-clicking a checkbox or a button on a row acts on one task, not two, and double-clicking Delete on a session deletes one. Tasks finished in a row share one Undo, and messages name the task.
- D opens a list of days to pick from. It used to move the task to tomorrow.
- After X, T, Y or D, J and K carry on from the same place in the list. Task keys act on the task that has keyboard focus before the one under the pointer.
- A task you have just kept, moved or edited leaves Gone quiet.
- Task titles in the weekly reset's Gone quiet list stay readable at the default window width in Comfortable density.
- When Claude Code awareness is off, Doem reads no Claude Code files, including at launch.
- The whole open folder takes a dropped project, including Drag projects here.
- Sessions, board cards and project totals go by your own day, and cards and totals count the running timer.
- Durations and numbers are no longer cut off on cards and tiles, and the capture window keeps what you type readable beside its details.
- Date and time icons show in dark mode.
- VoiceOver hears the name of every page, and hears once when a timer stops, a gap is filled, a task joins today or a priority changes. An open task no longer reads its timer out every second.
- The tour only asks for keys the page can receive.
- Error messages and Undo show beside an open task, not behind it, so you can read and click them.
- In Tracking's Day ribbon, clicking a second entry shows that entry's description, not the first one's.
- If Doem's server stops, it starts again by itself, and offers Restart if that keeps failing.
- Other web pages on this Mac can no longer add or trash tasks through Doem.
- Editing a session's minutes can't cover other tracked time or end in the future, and editing its note no longer changes its length.
- A break chosen after time away is no longer refused for overlapping the timer it stopped.
- Mark as break records a rest category other than Sleep, such as Personal, unless Sleep is the only one.
- Turning Spans multiple days on or off says what happened, not that the task moved.
- Dragging any day of a multi-day task on the calendar moves it by as far as you dragged.
- Undo works after a task is made to span several days.
- Cmd Z runs Undo from an empty text field, so it works right after adding a task that offers Undo.
- Old time entries that you deleted no longer come back at the next start.
- A database with a part that can't be read is no longer copied over the good backups.
- Changing the project of a finished task keeps it finished.
- Reminders for a new day are set while Doem stays open.
- Time tracked on a task in the trash keeps its name and project.
- An estimate and other number settings save when you press Return or leave the field, so clearing and retyping works.
- Quick add leaves "in 30m" in the title instead of reading it as 30 months.
- Record time and filling a gap refuse time in the future.
- Moving a multi-day task's start past its finish moves the finish too.
- The menu bar lists high priority tasks first.

### Known issues
- An export can't be imported yet.
- A new install makes its first backup the second time you open Doem, or the next day.
- The capture window has no Undo.
- Task rows show the full estimate, while totals use what is left.
- Events marked as free in Calendar still take time.
- Tasks added before this version count as estimated.
- The Mac menu still only lists Wrap Up the Day.
- Today's own Day view doesn't show calendar meetings (the calendar's Day view does).
- "next tuesday" keeps the word next in the title and picks the coming Tuesday.
- Tracking compares this week so far with the whole of last week.
- In a small window, a running timer can push the last sidebar links out of view until you scroll.
- Tasks you finish without tracking time don't use up the day's hours.
- Deleting a project can't be undone.
- Reopening a repeating task removes its unstarted next one, including any subtasks you added to that next one.
- Un-archiving a project whose name was reused leaves two active projects with the same name.
- Text typed in the last half second before Doem quits can be lost.
- A quick-add line that fails to save comes back over what you typed since.
- When Doem answers slowly, a timer you stop right after starting can come back in the sidebar. The saved time is right; stop it again or reload to clear it.
- A tracking category can't be un-archived.
- Mark as break while an activity is being timed files the time under Personal, but it keeps the activity's name.
- On Today, after T and Undo on Up next, the next key does nothing until you press J.
- If a description is still saving when you start a timer, the old text can show until the next refresh.
- A session edited to end later in the current minute can overlap a timer started straight after, by less than a minute.
- Cmd Z in an empty quick-add field within six seconds of adding a task undoes the add, even if you typed and deleted other text since.
- A meeting that crosses midnight doesn't show on the next day.
- Double-clicking Switch can add a time entry of almost no length.
- Very large numbers can fail with "Something went wrong".
- An activity's typical minutes can't be cleared once set.

## [1.1.0] - 2026-11-17

### Added
- Fill a gap in parts. Type a time to cut a gap, then give each part a description and a category or task. Parts left without one stay as gaps.
- Doem now records when your Mac was locked or asleep, whether or not a timer runs, and keeps the last 14 days on this Mac. When you fill a gap these show as hints (Mac locked, Mac unlocked, Mac asleep, Mac woke) next to your usual wake time. A hint changes nothing until you tap it.
- What's new lists these changes once after the update.

### Changed
- The gap form asks "What did you do?" first and no longer picks a category for you.
- A day's first gap starts where the previous day's last entry ended, so last night is one gap on the morning's page. If the previous day has no entries, it starts at the day start. Gaps are no longer cut at the waking hours, and a past day shows no gap after its last entry.
- Gaps that began the night before are labelled Overnight.
- An entry without a task or activity is named by its description, not its category. Recent entries shows the category as a coloured dot, a task's or activity's note on a second line, and the description first when editing.
- The waking hours in Settings now only set the usual-wake hint, capacity and the calendar.

### Known issues
- Lock and sleep times are only recorded while Doem is running.
- The Day ribbon's own editor still calls the description a note.
- Whether a board's template row was closed is remembered on this Mac only. If Doem's local storage is cleared, the row can show again on boards that are still empty.
- On Today, a task row's hover buttons cover its commit target, so committing with the mouse doesn't work there. Point at the task and press `*`.
- Reopening a repeating task removes its unstarted next one, including any subtasks you added to that next one.
- Un-archiving a project whose name was reused leaves two active projects with the same name.

## [1.0.4] - 2026-11-16

### Added
- Folders for projects. Click New folder in the sidebar, then drag projects onto a folder (or onto the Projects heading to take them out), or pick a folder in Project settings. Click a folder to collapse it; double-click to rename it. Deleting a folder keeps its projects.
- Edit board columns on the board. Click a column name to rename it. Each column's menu moves it left or right, sets a limit, or deletes it. Done, and a board's last open column, can't be deleted.
- Add a column from the board: click +, type a name, and press Enter. The field stays open for the next one. A name like Ideas or To do makes a backlog column, Waiting or On hold makes a blocked one, and anything else a working one.
- Board templates: Standard, Simple, Software, Content and Pipeline. An empty board offers them in a row above the columns, which hides once you pick one or close it. Any board can switch in Project settings > Board template. Switching moves each task to the column with the same name, then the same type; done tasks stay done and no task is completed by a switch.
- Save your own board templates: Project settings > Board template > Save these columns as a template. Saved templates show on every empty board and can be deleted without changing boards made from them.
- What's new lists these changes once after the update.

### Changed
- In Project settings, Board template sits just above Lanes.

### Known issues
- Whether a board's template row was closed is remembered on this Mac only. If Doem's local storage is cleared, the row can show again on boards that are still empty.
- On Today, a task row's hover buttons cover its commit target, so committing with the mouse doesn't work there. Point at the task and press `*`.
- Reopening a repeating task removes its unstarted next one, including any subtasks you added to that next one.
- Un-archiving a project whose name was reused leaves two active projects with the same name.

## [1.0.3] - 2026-11-16

### Added
- An in-app tour of how Doem is meant to be used: catch tasks in the Inbox, give them a day, plan the week, commit on Today, time the work, wrap up, and review in Tracking. It runs on your real pages, lights up each part it explains, and three steps let you try it (add a task, commit to one, start or stop the timer). Start it from What's new or the profile menu (Take the tour).
- What's new opens once after this update with the list of changes below, and again from the profile menu.
- Project settings manages lanes: rename, reorder, limit, retype or remove a lane. New lanes go before Done.
- Settings lists archived projects with Un-archive.
- The README and the release page show the Terminal command for when macOS says the unsigned app is damaged: `xattr -cr "/Applications/Doem.app"`.

### Changed
- Adding a task to a lane no longer schedules it for today. Type a day, like tomorrow, to date it.
- The Inbox holds only unsorted tasks. A project task with no date is that project's backlog.
- Deleting a project from the sidebar says how many tasks lose their project, the same as Settings.
- `#name` in quick add no longer matches archived projects.

### Fixed
- Moving a card down its own lane, or after trashing one, put it a slot off.
- A repeating task finished by dragging it to Done or changing its lane did not create the next one. Reopening a task now takes back its next one if it hasn't been started.
- Restoring a finished task from Trash brought it back open. It comes back finished, in Done.
- Multi-day tasks showed only on their first day in Next 7 days. They show on every day they span and count once.
- Switching a repeat from every 2 weeks to monthly dropped the interval. It keeps every 2.
- Removing a lane left its tasks showing in the old lane until a reload.

### Known issues
- On Today, a task row's hover buttons cover its commit target, so committing with the mouse doesn't work there. Point at the task and press `*`.
- Reopening a repeating task removes its unstarted next one, including any subtasks you added to that next one.
- Un-archiving a project whose name was reused leaves two active projects with the same name.

## [1.0.2] - 2026-11-15

### Added
- Settings › Appearance › Interface size: Auto, Compact or Comfortable. Compact is the size of a native Mac app: smaller controls, rows and spacing, with text one step smaller. Comfortable is the size Doem had before. Auto, the default, uses Compact on laptop screens and 1080p displays and Comfortable on larger displays. It goes by the screen, so resizing the window never changes the size of anything.

### Changed
- In a window under 920px tall (a 13" or 14" MacBook), KPI tiles on Today, Inbox, Tracking and the wrap-up fold to one line each, and the page header takes less room, so the list starts higher.
- On a large display, pages stop growing at 1536px wide and centre.

### Known issues
- In Compact, narrow KPI tiles can cut a label short, for example "Week…". The numbers stay visible.

## [1.0.1] - 2026-11-15

### Added
- Task keys act on the task under the pointer, so hovering a task and pressing Backspace moves it to trash. They work on board cards, kanban cards, Up next, week items, the day panel and calendar chips, not only list rows. Backspace also trashes the task open in the task panel.
- New task keys: the arrow keys (like J and K), Y to move to today, 1, 2 and 3 to set priority, 0 to clear it, Delete to trash, and Esc to clear the selection.
- Calendar keys: the arrow keys page, T jumps to today, and D, W and M switch between day, week and month.
- The Calendar page reads events from the Mac's Calendar app, so every account added there shows up (iCloud, Google, Exchange, subscriptions). It is read-only. macOS asks for Calendar access the first time. Without access, Doem falls back to the iCloud connection as before.

### Known issues
- The app is not signed, so macOS may ask for Calendar access again after an update.

## [1.0.0] - 2026-11-13

### Changed
- The app is now called Doem. It was called Tempo before. The name, lockup, mark and macOS icon are new.
- The v2 redesign: a new shell with a translucent sidebar, a refreshed top bar, and new styling for task rows, panels, cards and pickers in light and dark themes.
- Today is rebuilt around committed tasks, an Up next row, carried-over tasks, a day timeline and a done-today list.
- Calendar, Tracking, Next 7 days, project boards, Settings and the end-of-day wrap-up follow the same design language.

### Added
- A menu bar menu, opened by either click: the running timer with Stop Tracking, today's tracked total, pinned activities, today's tasks and tasks tracked earlier today. Picking one starts timing it without opening the window. The menu bar shows activity timers as well as task timers, and times past an hour as `1:02:34`.
- The quick capture shortcut can be recorded in Settings > Desktop, with a reset to the default.
- A once-a-day check for a newer release. The packaged app sends a GET request to `api.github.com/repos/PurvarajG/doem/releases/latest`. No data about you is sent.
- A README, an MIT licence and a release checklist.

### Fixed
- An activity timer started from the Tracking page now shows in the sidebar card and the top bar on every page, and after a restart.

### Migration
- On first launch, Doem moves data from the Tempo (or earlier DayPlan) data folder into its own folder, including the database, desktop settings, theme choice and sidebar state. If the old app is still running, the move waits until it has quit. Keep your own backup before upgrading if the data matters.

### Known issues
- The app is not signed or notarized. macOS asks for a one-time right-click, Open (or Open Anyway in System Settings, Privacy & Security) on first launch.
- At a window size of 1440 by 900 the sidebar Completed row can sit under the sidebar foot.
- The Up next row can truncate its last meta item.
- Apple Silicon only. There is no Intel build.

## [0.1.3]

### Added
- Focus-first design tokens and shared interface primitives.
- A week-planning grid for Next 7 days, a two-pane Settings layout, and a focus band on project pages.

### Changed
- Calendar and Tracking restyled; page headers unified; the sidebar became an opaque charcoal rail; project colours now come from one palette.

### Fixed
- The focus card no longer glows and the week grid no longer collapses.
- The tracking settings validator no longer truncates collapse keys.

## [0.1.2]

### Added
- Day and week views in the calendar.
- A complete dark mode and an in-app mark and wordmark.

### Changed
- Layout hierarchy refined; the window is reliably draggable.

### Fixed
- Category and task pickers in Tracking are no longer clipped.
- The macOS app bundle is now always sealed when packaged.

## [0.1.1]

### Fixed
- The DMG download opens outside the hosted site.
- Releases are published through the workflow action.

## [0.1.0]

- First release of the Tempo desktop app for Apple Silicon Macs.
