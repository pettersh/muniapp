# Feature Specification: My Day, suggestions and smart lists

**Feature Branch**: None. Work happens on `main` (ADR-017).

**Created**: 2026-12-14

**Status**: Draft

**Input**: User description: "My Day" MD-01 to MD-06, and MD-09. Roadmap feature 5. Extended on 2026-12-14 with the smart lists Important and Planned (UX-10), and with suggestions in My Day (MD-07), both moved from Should to Must, after comparing with screenshots of My Day in Microsoft To Do.

**Covers**: MD-01, MD-02, MD-03, MD-04, MD-05, MD-06, MD-07 (without tasks assigned to the user), MD-09, UX-10 (see [requirements](../../docs/requirements.md) and [roadmap](../../docs/roadmap.md)). Also "Add to My Day" on the task page (section 7.1 of the requirements).

**Relies on**: ADR-009, ADR-010, ADR-011, ADR-012, ADR-013, ADR-014

## Overview

My Day is the user's own list for today. In the morning, Kari picks the tasks she means to do today from her lists, "Buy coffee" from Groceries and "Call the plumber" from Home, and they gather in My Day. Each task stays in its own list, and My Day shows which list it comes from. Completing a task in My Day completes it in its list, and the other way round.

My Day is a single line at the top of the home page, above Important, Planned and the lists, with the number of open tasks in it. Tapping it opens the My Day page, which shows today's date. At midnight, local time, My Day starts empty again. Tasks that were not done stay in their lists, unchanged.

My Day is personal. Other members of a shared list never see that a task is in someone's My Day. It works offline like the lists (feature 3), and follows the user between their own devices, live while the app is open (feature 4).

Next to My Day, the home page gets the two smart lists from Microsoft To Do: **Important**, with every open task marked with a star, and **Planned**, with every open task that has a due date, grouped by when it is due (UX-10). Like My Day, they gather tasks from all the user's lists and show which list each task comes from, and a task done there is done in its list. Unlike My Day, they need no choice by the user: they follow the star and the due date, which the task already has.

On the My Day page, a "Suggestions" button opens a sheet of tasks the user may want today: those due today or earlier, those left over from yesterday's My Day, and those added in the last week. One tap on the plus next to a task puts it in My Day, so the day can be planned from My Day itself, as in Microsoft To Do (MD-07).

Reordering My Day (MD-08), suggesting tasks assigned to the user (part of MD-07), and "Assigned to me" (CO-05) wait until assigning tasks exists, and are not in this feature.

## Clarifications

### Session 2026-12-14

- Q: When the user's devices are in different time zones, whose midnight clears My Day? → A: Each device uses its own local date. An entry belongs to the local date of the device that added it, and each device shows the entries for its own today. While devices disagree about the date, they may show different My Days for a few hours (FR-018). This answers the roadmap's open question for feature 5, and Planned groups tasks by the same local date.
- Q: Can the user type new tasks on the My Day page, and which list do they go into? → A: No. The My Day, Important and Planned pages have no input field; tasks are added in their lists and then added to My Day, starred or given a due date. Muni has no default list (FR-040).
- Q: Should the smart lists Important and Planned (UX-10) be part of the MVP? → A: Yes. UX-10 moved from Should to Must and is in this feature (User Stories 5 and 6, FR-031 to FR-039).
- Q: Microsoft To Do's My Day has a "Suggestions" button that opens a sheet of tasks to add with one tap. Should Muni have it (MD-07)? → A: Yes, a simple version: tasks due today or earlier, tasks from yesterday's My Day that were not completed, and tasks added in the last 7 days. Tasks assigned to the user come with assignment (User Story 7, FR-042 to FR-049).
- Q: After the same comparison, what else changes? → A: The list name under a task is shown in grey secondary text, as in To Do, not in the list's color (FR-008). The My Day, Important and Planned pages show their title large below the bar with the back arrow, with the date below it on My Day, not in the bar as a list page does (FR-007, FR-039). The photo background and the plus button for new tasks are left out (section 7.2 of the requirements, FR-040).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Plan the day from several lists (Priority: P1)

Over breakfast, Kari opens "Groceries" and swipes "Buy coffee", and a sun mark shows the task is in My Day. In "Home" she opens "Call the plumber" and taps "Add to My Day". Back on the home page, the My Day line at the top shows "2". She taps it, sees today's date under the title "My Day", and her two tasks, each with the name of its list below the title.

**Why this priority**: Adding tasks to My Day and seeing them together is what My Day is for (MD-01, MD-02, MD-03). Every other story needs tasks in My Day.

**Independent Test**: With two lists, add one task to My Day by swiping it in the list, and another from its task page. Check the sun mark in both lists, the count on the My Day line, and the My Day page with both tasks and their list names. Remove one, and see it leave My Day and stay in its list.

**Acceptance Scenarios**:

1. **Given** an open list with incomplete tasks, **When** the user swipes a task, **Then** the task is added to My Day with that one gesture, and its row shows a My Day mark (MD-01).
2. **Given** an open list, **When** the user opens a task's menu in the row, **Then** it offers "Add to My Day", which adds the task with one tap. This is the way for screen reader and keyboard users, and for anyone who does not swipe (MD-01, NF-16).
3. **Given** a task page, **When** the user taps "Add to My Day", **Then** the task is added to My Day, and the control changes to "Added to My Day" with a way to remove it (section 7.1).
4. **Given** the home page, **When** it is shown, **Then** a My Day line sits at the top, above the lists, with a sun icon, "My Day" and the number of incomplete tasks in My Day right-aligned. No number is shown when there are none (MD-02, UX-19).
5. **Given** the My Day line, **When** the user taps it, **Then** the My Day page opens, with the title "My Day", today's date in the user's language, and the tasks in My Day (MD-02).
6. **Given** a task in My Day, **When** the My Day page shows it, **Then** its row shows the task's title, and below it the name of its list in grey secondary text. Tapping the row opens the task page, as from the list (MD-03).
7. **Given** a task in My Day, **When** its list is opened, **Then** the task is still in the list, in its usual place, with the My Day mark (MD-03).
8. **Given** a task in My Day, **When** the user swipes it again, chooses "Remove from My Day" in its menu, or taps the control on the task page, **Then** it leaves My Day and stays in its list unchanged. "Remove from My Day" never deletes the task.
9. **Given** several tasks added to My Day, **When** the My Day page shows them, **Then** the most recently added is at the top.
10. **Given** an empty My Day, **When** the page opens, **Then** it shows a short text that says how to add tasks to My Day.

---

### User Story 2 - Complete a task in either place (Priority: P1)

In the store, Kari ticks "Buy coffee" on the My Day page. It moves to a "Completed" section at the bottom of My Day, and when she opens "Groceries", it is in the list's "Completed" section too. Her partner Ola, who shares "Groceries", sees it completed by Kari, but never sees that it was in her My Day.

**Why this priority**: MD-04 and MD-06 are what make My Day safe to use: a task is done in one place only once, and a shared list does not show anyone's plans for the day.

**Independent Test**: Add a task from a shared list to My Day as user A. Complete it on the My Day page and see it completed in the list, on A's other device and on member B's device. Mark it incomplete again in the list and see it back among the open tasks in My Day. As B, check that nothing in the app or from the server shows that the task is in A's My Day.

**Acceptance Scenarios**:

1. **Given** a task in My Day, **When** the user completes it on the My Day page, **Then** it is completed in its list as well, with the user as the one who completed it, and it moves to a "Completed" section at the bottom of My Day (MD-04, CO-03).
2. **Given** a task in My Day, **When** the user, or another member of a shared list, completes it in the list, **Then** it shows as completed in My Day too (MD-04).
3. **Given** a completed task in My Day's "Completed" section, **When** the user marks it incomplete, in My Day or in the list, **Then** it is incomplete in both and returns to the open tasks in My Day (MD-04, TA-03).
4. **Given** a task in My Day, **When** the user marks it important, changes its title or due date in My Day or in the list, **Then** the change shows in both places, because it is the same task.
5. **Given** a shared list, **When** user A adds one of its tasks to My Day, **Then** no other member can see that, in the app or from the server: not on the list, not on the task page, and not in the live updates (MD-06, AC-04).
6. **Given** two members of a shared list who both add the same task to their My Day, **When** each opens My Day, **Then** each sees the task in their own My Day, and removing it from one My Day leaves the other's unchanged (MD-06).

---

### User Story 3 - A fresh start every day (Priority: P1)

Kari did not get round to "Call the plumber". When she opens Muni the next morning, My Day is empty and shows the new date. "Call the plumber" is still in "Home", open, just as before. She adds it to My Day again.

**Why this priority**: MD-05 is what makes My Day a list for one day, not one more list that grows.

**Independent Test**: Add an open and a completed task to My Day. Move the device's clock past midnight, or wait until midnight, with the app open and with it closed. Check that My Day is empty with the new date, both tasks are in their lists unchanged, and the open one can be added again.

**Acceptance Scenarios**:

1. **Given** tasks in My Day, **When** local midnight passes, **Then** My Day is empty the next time it is shown, whether the app was open or closed, and the page and the home page line show the new day (MD-05).
2. **Given** an incomplete task that was in My Day yesterday, **When** the user opens its list today, **Then** it is there, incomplete and otherwise unchanged (MD-05).
3. **Given** the My Day page is open at midnight, **When** midnight passes, **Then** within a minute the page shows the new date and no tasks, without the user doing anything.
4. **Given** a task that was in My Day yesterday, **When** the user adds it to My Day today, **Then** it is added as for any task.
5. **Given** the device is offline at midnight, **When** midnight passes, **Then** My Day is cleared just the same (MD-09).
6. **Given** the user's devices are in different time zones, **When** midnight passes on one of them, **Then** each device clears My Day at its own local midnight and shows the entries added for its own local date, so for the hours they disagree on the date, the devices may show different My Days (FR-018).

---

### User Story 4 - My Day without a connection, and on all my devices (Priority: P2)

On the underground, without a signal, Kari adds two tasks to My Day and completes one. Everything works as when she is online. When the phone gets a connection, her laptop, which is open on My Day, shows the same tasks within a couple of seconds.

**Why this priority**: MD-09 makes My Day work like the lists. It relies on the device's copy and sync from feature 3 and the live updates from feature 4, so it adds little of its own beyond the rules below.

**Independent Test**: Put a phone in airplane mode. Add tasks to My Day, remove one, and complete one. Reload the app offline and check that My Day is unchanged. Turn the connection on, and see the same My Day on a second device of the same user within 2 seconds of the phone syncing.

**Acceptance Scenarios**:

1. **Given** the device is offline, **When** the user adds a task to My Day, removes one, or completes one, **Then** it works at once, as online, and the change is kept on the device and sent when the connection returns (MD-09, PWA-03).
2. **Given** the app is started offline, **When** the user opens My Day, **Then** it shows the tasks in today's My Day from the device's copy.
3. **Given** a user with the app open on two of their own devices, **When** they add or remove a task from My Day on one, **Then** the other shows the change within 2 seconds while both are online (CO-01).
4. **Given** one device adds a task to My Day and another device of the same user removes it while offline, **When** both have synced, **Then** both show the same result: the change that reached the server last (CO-02).
5. **Given** the same task is added to My Day on two devices while offline, **When** both have synced, **Then** it shows once in My Day, not twice.
6. **Given** settings show the sync status, **When** My Day changes are waiting to be sent, **Then** they count among the changes waiting (UX-07).

---

### User Story 5 - Everything important in one place (Priority: P2)

Ola stars "Renew passport" in "Home" and "Buy a birthday gift" in the shared list "Family". On the home page, the Important line shows "2". He taps it and sees both tasks, each with the name of its list. He completes the gift there, and it is completed in "Family" for the whole family. He removes the star from the passport task, and it leaves Important but stays in "Home".

**Why this priority**: UX-10 is Must since 2026-12-14. The star (TA-08) is already on every task, so Important is a view of what is there, with no new data.

**Independent Test**: Star tasks in two lists, one of them shared. Open Important from the home page, and check the count, the tasks and their list names. Complete one and unstar one there, and check both lists. Have another member star a task in the shared list, and see it in Important within 2 seconds.

**Acceptance Scenarios**:

1. **Given** the home page, **When** it is shown, **Then** an Important line sits below My Day and above Planned, with a star icon, "Important" and the number of incomplete important tasks right-aligned, and no number when there are none (UX-10, UX-19).
2. **Given** the Important line, **When** the user taps it, **Then** the Important page opens, with the title "Important" and every incomplete task marked important in every list the user is a member of, each with the name of its list below the title (UX-10, TA-08).
3. **Given** the Important page, **When** the user completes a task there, **Then** it is completed in its list and leaves the page.
4. **Given** the Important page, **When** the user removes a task's star, **Then** the task is no longer important in its list, and leaves the page.
5. **Given** a shared list, **When** another member marks a task important or completes it, **Then** the user's Important page shows the change within 2 seconds while online. The star belongs to the task, so every member sees it (TA-08).
6. **Given** no important tasks, **When** the page opens, **Then** it shows a short text saying that tasks marked with a star show here.
7. **Given** the device is offline, **When** the user opens Important, **Then** it shows the important tasks from the device's copy, and changes made there are sent later, as in a list.

---

### User Story 6 - See what is due, and when (Priority: P2)

Kari opens Planned from the home page. Under "Earlier" she sees "Pay the electricity bill", due last Friday, in red. Under "Today" is "Call the plumber", under "Tomorrow" "Pick up parcel", and under "Later" "Renew insurance". Each shows its list and due date. She moves "Pick up parcel" to next week on its task page, and it moves to "This week" or "Later".

**Why this priority**: UX-10 is Must since 2026-12-14. Due dates (TA-06) are on tasks already; Planned shows them across lists in one place.

**Independent Test**: Give tasks in three lists due dates of yesterday, today, tomorrow, five days ahead and a month ahead, and one task no due date. Open Planned and check the groups, the order and the count on the home page. Change a due date and complete a task there, and check the lists.

**Acceptance Scenarios**:

1. **Given** the home page, **When** it is shown, **Then** a Planned line sits below Important, with a calendar icon, "Planned" and the number of incomplete tasks with a due date right-aligned, and no number when there are none (UX-10, UX-19).
2. **Given** the Planned line, **When** the user taps it, **Then** the Planned page opens, with every incomplete task that has a due date in every list the user is a member of. Tasks without a due date are not shown (UX-10, TA-06).
3. **Given** the Planned page, **When** it shows the tasks, **Then** they are in groups in this order: "Earlier" (due before today), "Today", "Tomorrow", "This week" (the rest of the next 7 days), and "Later". Groups with no tasks are not shown. Within a group, tasks are ordered by due date, then by title.
4. **Given** a task due before today, **When** it is shown, **Then** its due date is marked as overdue by color and by text, not by color alone (NF-16).
5. **Given** the Planned page, **When** the user completes a task there, **Then** it is completed in its list and leaves the page. **When** they change or remove its due date on its task page, **Then** it moves to its new group, or leaves the page.
6. **Given** the Planned page is open at midnight, **When** midnight passes, **Then** within a minute the tasks move to their new groups: today's go to "Earlier", tomorrow's to "Today".
7. **Given** no tasks with a due date, **When** the page opens, **Then** it shows a short text saying that tasks with a due date show here.
8. **Given** the device is offline, **When** the user opens Planned, **Then** it works from the device's copy, as Important does.

---

### User Story 7 - Plan the day from suggestions (Priority: P2)

Monday morning, Kari opens My Day. It is empty, so she taps "Suggestions" at the bottom. A sheet slides up. Under "From yesterday" is "Call the plumber", which she did not get to. Under "Due today or earlier" is "Pay the electricity bill", and under "Recently added" are "Rye flour" and "Wheat flour" from "Groceries", each with its list's name. She taps the plus next to three of them. Each leaves the sheet and is in My Day. She closes the sheet, and her day is planned without opening a single list.

**Why this priority**: The My Day page has no input field (FR-040). Without suggestions, the user must open each list to fill My Day. With them, as in Microsoft To Do, the day is planned from My Day itself (MD-07).

**Independent Test**: Give a user a task left incomplete in yesterday's My Day, a task due yesterday, a task due today, a task added two days ago, a task added ten days ago, and a task already in today's My Day. Open the suggestions and check the sections, which tasks are in each, and that the last two are not shown. Add one with the plus and see it leave the sheet and appear in My Day. Do the same offline.

**Acceptance Scenarios**:

1. **Given** the My Day page, **When** it is shown, **Then** a "Suggestions" button with a light bulb icon is at the bottom, whether My Day is empty or not (MD-07).
2. **Given** the user taps "Suggestions", **When** the sheet opens, **Then** it shows, in this order, the sections "From yesterday", "Due today or earlier" and "Recently added", each only when it has tasks.
3. **Given** a task that was in yesterday's My Day and is still incomplete, **When** the suggestions open, **Then** it is under "From yesterday".
4. **Given** an incomplete task due today or earlier, **When** the suggestions open, **Then** it is under "Due today or earlier", with its due date shown as in the list, overdue in text (MD-07).
5. **Given** an incomplete task added in the last 7 days, **When** the suggestions open, **Then** it is under "Recently added", newest first.
6. **Given** a task that fits more than one section, **When** the suggestions open, **Then** it is shown once, in the first section it fits.
7. **Given** a task already in today's My Day, completed, or deleted, **When** the suggestions open, **Then** it is not shown.
8. **Given** a suggested task, **When** the user taps the plus next to it, **Then** it is added to My Day, leaves the sheet, and the screen reader says it was added (MD-01). The sheet stays open, so more can be added.
9. **Given** the sheet, **When** the user taps the circle of a suggested task, **Then** the task is completed in its list and leaves the sheet, as in the list.
10. **Given** there is nothing to suggest, **When** the suggestions open, **Then** the sheet says there are no suggestions right now.
11. **Given** the sheet is open, **When** the user taps the close icon, presses the device's back button or Escape, **Then** the sheet closes and the focus returns to the "Suggestions" button.
12. **Given** the device is offline, **When** the user opens the suggestions and adds tasks, **Then** it works as online (MD-09).

---

### Edge Cases

- **The task is deleted**, by the user or another member: it disappears from My Day at once, and is not listed anywhere as a My Day task.
- **The list is deleted, or the user leaves it or is removed from it**: its tasks disappear from the user's My Day. If the user is later added to the list again, yesterday's My Day items do not come back, and today's do not either.
- **The task moves to the completed section of its list and is older than 30 days**: not possible within one day; My Day only holds today's tasks, so all of them are on the device (feature 3 FR-026).
- **A completed task is added to My Day**: allowed. It shows in My Day's "Completed" section.
- **A task in My Day is completed by another member of a shared list**: it shows as completed in the user's My Day, with that member as the one who completed it.
- **A device shared in the family**: signing out removes My Day from the device with the rest of the user's data (feature 3 FR-035). Another user who signs in sees their own My Day, never the previous user's.
- **The device's clock is wrong**: My Day follows the device's clock and date. A device with a clock set to the wrong day shows that day's My Day.
- **The app is in the background at midnight and brought to the front**: My Day shows the new day as soon as the app is in front, before any sync.
- **Adding at 23:59 offline, syncing after midnight**: the task belongs to the day it was added, so it does not show in the new day's My Day.
- **Many tasks in My Day**: the page scrolls; there is no limit on how many tasks My Day holds.
- **Long list names** under a task in My Day: cut with an ellipsis on one line; the screen reader reads them in full.
- **Swiping by mistake**: swiping again, or "Remove from My Day", takes the task out; nothing is lost, because the task itself never changes when it is added or removed.
- **Swiping while a screen reader is on**: the screen reader's own gestures take over, and the task's menu offers the same action (NF-16).
- **Sorting the list** alphabetically, by due date or by importance (UX-05) does not change My Day's order, and My Day has no sort choice of its own.
- **The account is deleted** (AC-05): the user's My Day items are deleted with it.
- **A task is both important and due**: it shows in both Important and Planned, and in My Day if it was added there. It is the same task in all of them.
- **Smart lists and lists the user has left**: tasks of a list the user is no longer a member of, or a deleted list, are not shown in Important or Planned.
- **Smart lists are never personal to one member**: a star or due date set by another member of a shared list shows in every member's Important and Planned. Only My Day is personal.
- **Many important or planned tasks**: the pages scroll; there is no limit.
- **Completed tasks in the smart lists**: not shown. A task completed by mistake is brought back from its list's "Completed" section (TA-03).
- **Suggestions from shared lists**: a task added by another member in the last 7 days is suggested under "Recently added", as the user's own are. The suggestions are worked out on the device, and nobody else sees them.
- **Many suggestions**: "Recently added" shows at most the 20 newest; the other sections show all their tasks, and the sheet scrolls.
- **Yesterday on a device that was offline yesterday**: "From yesterday" shows the entries the device knows of. Entries made yesterday on another device arrive with the next sync.
- **The suggestions are open at midnight**: they are worked out again for the new day within a minute, as My Day is.
- **Devices on the old and new version at once**: a device without My Day keeps working with lists and tasks. It does not show My Day, and nothing it does removes tasks from My Day.

## Requirements *(mandatory)*

### Functional Requirements

**Adding and removing**

- **FR-001**: The user MUST be able to add any task in any list they are a member of to My Day, with one swipe on the task's row in the list, and with one tap on "Add to My Day" in the task's menu in the row (MD-01).
- **FR-002**: The task page MUST have "Add to My Day". When the task is in today's My Day, the control MUST say "Added to My Day" and MUST offer to remove it (section 7.1).
- **FR-003**: The user MUST be able to remove a task from My Day by the same swipe, by "Remove from My Day" in the task's menu, on the task page, and from the task's row on the My Day page. Removing a task from My Day MUST NOT change or delete the task.
- **FR-004**: A task that is in today's My Day MUST show a My Day mark (a sun icon) in its row in the list, visible only to the user (MD-03, MD-06). Its name for the screen reader MUST say "In My Day".
- **FR-005**: The swipe MUST have an alternative that needs neither a swipe nor a drag, for screen reader, switch and keyboard users (FR-001's menu item), and the screen reader MUST announce "Added to My Day" or "Removed from My Day" (NF-16, WCAG 2.5.1).

**The home page and the My Day page**

- **FR-006**: The home page MUST show a My Day line at the top, above the lists, in the same one-line style as a list: a sun icon, "My Day", and the number of incomplete tasks in today's My Day, right-aligned. When there are none, no number MUST be shown (MD-02, UX-19).
- **FR-007**: Tapping the My Day line MUST open the My Day page. Its header MUST show the back arrow in the bar at the top (UX-17), then, below the bar, the title "My Day" as a large heading, and below it today's date written out in the user's language, such as "Monday 14 December" or "mandag 14. desember".
- **FR-008**: The My Day page MUST show the incomplete tasks in today's My Day, the most recently added first, as cards in the same style as a list's tasks (feature 3b): a circle to complete, the title, a star, and below the title the name of the task's list in secondary text, as Microsoft To Do shows it (MD-03). The task's due date MUST show as in the list.
- **FR-009**: The My Day page MUST show the completed tasks in today's My Day in a "Completed" section at the bottom, collapsed by default, newest completed first, as in a list (TA-03, UX-09).
- **FR-010**: Tapping a task on the My Day page MUST open its task page. Going back MUST return to My Day.
- **FR-011**: An empty My Day MUST show a short text saying how to add tasks, such as "Add tasks from your lists, or tap Suggestions, to plan your day".
- **FR-012**: The My Day page MUST use one fixed color for its title and controls, as a list uses its own color (UX-03). The color MUST meet the contrast of NF-16 in light and dark mode.

**Same task in both places**

- **FR-013**: A task in My Day MUST be the same task as in its list. Completing, marking incomplete, editing, marking as important, deleting and setting a due date MUST give the same result in My Day and in the list, on all devices of all members of the list (MD-04).
- **FR-014**: Adding a task to My Day or removing it MUST NOT change the task, its place in the list or its "last changed" time, and MUST NOT be sent to other members of the list (MD-06).

**Clearing at midnight**

- **FR-015**: My Day MUST hold only the tasks added on the current day by the device's local date. When local midnight passes, My Day MUST be empty, without a job on the server and without the user doing anything (MD-05).
- **FR-016**: If the My Day page or the home page is open at midnight, it MUST show the new day within one minute. If the app comes to the front after midnight, it MUST show the new day at once.
- **FR-017**: Clearing My Day MUST NOT change any task. Incomplete tasks MUST stay in their lists as they were (MD-05).
- **FR-018**: Each device MUST use its own local date and time zone. A My Day entry MUST belong to the local date of the device that added it, and each device MUST show the entries for its own local date. No time zone is saved for the user.

**Personal**

- **FR-019**: What a user has in My Day MUST be visible only to that user. The server MUST never send it to anyone else, including the other members of a shared list, the list's owner and the administrator, in data, live updates, invitations or the list as text (MD-06, AC-04, ADR-009).
- **FR-020**: Every request and live message about My Day MUST go through the shared access layer. A user MUST be able to add a task to My Day only when they are a member of its list, and MUST only ever read and change their own My Day (ADR-009).
- **FR-021**: When the user is no longer a member of a list, or the task or list is deleted, the task MUST no longer show in their My Day, on any device, after the next sync.

**Offline and sync**

- **FR-022**: Adding to and removing from My Day MUST work offline as every change in feature 3: saved on the device at once, kept in the change queue, and sent when the connection returns (MD-09, PWA-03, ADR-011).
- **FR-023**: Today's My Day MUST be in the device's copy, so the My Day page and the count on the home page work when the app is started offline (MD-09).
- **FR-024**: My Day MUST sync between the user's own devices. With the app open and online on both, a change on one MUST show on the other within 2 seconds (CO-01, feature 4).
- **FR-025**: When two of the user's devices change whether the same task is in My Day, the change that reaches the server last MUST win (CO-02). Adding the same task twice MUST give one entry, not two.
- **FR-026**: Waiting My Day changes MUST count among the changes waiting in the sync status (UX-07).
- **FR-027**: When the user signs out, or another user signs in on the device, the user's My Day MUST be removed from the device with the rest of their data (feature 3 FR-035). When the account is deleted, the user's My Day entries MUST be marked deleted on the server, tied only to the anonymised user row (AC-05, feature 4).

**Accessibility, language and logging**

- **FR-028**: The My Day, Important and Planned pages, the suggestions sheet, their lines on the home page, the mark and the controls MUST meet WCAG 2.1 AA (NF-15, NF-16), work in light and dark mode (NF-17), and be usable with VoiceOver, TalkBack and a keyboard. Each icon control MUST have a name and a touch target of at least 44 by 44 pixels (UX-14).
- **FR-029**: Every text the user sees in this feature, including the date, the empty text and the names read by the screen reader, MUST exist in Norwegian (Bokmål) and English (NF-18).
- **FR-030**: Logs, traces and metrics MUST NOT contain task titles, list names, or which tasks a user has in My Day (ADR-014, OB-02).

**Smart lists: Important and Planned**

- **FR-031**: The home page MUST show, below My Day and above the lists, an Important line (a star icon) and a Planned line (a calendar icon), in the same one-line style as a list, each with the number of incomplete tasks it holds, right-aligned, and no number when there are none (UX-10, UX-19).
- **FR-032**: The Important page MUST show every incomplete task marked important in every list the user is a member of (UX-10, TA-08).
- **FR-033**: The Planned page MUST show every incomplete task with a due date in every list the user is a member of, in the groups "Earlier", "Today", "Tomorrow", "This week" and "Later", by the device's local date. Groups with no tasks MUST NOT be shown. Within a group, tasks MUST be ordered by due date, then by title. Overdue dates MUST be marked by text as well as color (UX-10, NF-16).
- **FR-034**: On both pages, tasks MUST be shown as cards in the same style as on the My Day page, with the name of each task's list below the title (FR-008). Tapping a task MUST open its task page, and going back MUST return to the smart list.
- **FR-035**: A task MUST leave a smart list as soon as it no longer belongs there: when it is completed, loses its star (Important), or loses its due date (Planned). A task MUST move to a new group when its due date changes, and when local midnight passes.
- **FR-036**: The smart lists MUST be views of the tasks themselves: completing, starring, editing or deleting a task there MUST give the same result as in its list, for every member (TA-08, CO-01). The smart lists MUST hold no data of their own.
- **FR-037**: The smart lists MUST work offline from the device's copy, and MUST show changes from other members and the user's other devices within 2 seconds while online (MD-09 by analogy, CO-01).
- **FR-038**: An empty smart list MUST show a short text saying what shows there.
- **FR-039**: Each smart list MUST use one fixed color for its title and controls, as a list does (UX-03), meeting the contrast of NF-16 in light and dark mode. Like My Day, its title MUST be a large heading below the bar with the back arrow (FR-007).
- **FR-040**: The My Day, Important and Planned pages MUST NOT have an input field for new tasks. Tasks are added in their lists (TA-01), and reach My Day from the lists or from the suggestions (FR-042). The empty texts (FR-011, FR-038) MUST say how tasks get there.

**Unchanged**

- **FR-041**: Every function from features 2, 3, 3b and 4 MUST keep working as before. Sorting lists (UX-05) is unchanged; the smart lists have no sort choice.

**Suggestions (added 2026-12-14)**

- **FR-042**: The My Day page MUST have a "Suggestions" button with a light bulb icon at the bottom, which opens a sheet of suggested tasks (MD-07).
- **FR-043**: The sheet MUST show the user's incomplete tasks that are not deleted and not in today's My Day, in these sections, in this order, each shown only when it has tasks:
  1. **"From yesterday"**: tasks in yesterday's My Day, by the device's local date, most recently added first;
  2. **"Due today or earlier"**: tasks with a due date of today or earlier, by due date, then by title (MD-07);
  3. **"Recently added"**: tasks created in the last 7 days, newest first, at most 20.

  A task MUST be shown once, in the first section it fits.
- **FR-044**: Each suggested task MUST show the circle to complete it, its title, the name of its list in secondary text, its due date when it has one, and a plus button whose screen reader name says "Add «title» to My Day".
- **FR-045**: Tapping the plus MUST add the task to My Day as FR-001 does, remove it from the sheet, and announce it. The sheet MUST stay open. Completing a task in the sheet MUST complete it in its list and remove it from the sheet.
- **FR-046**: When there is nothing to suggest, the sheet MUST say so.
- **FR-047**: The sheet MUST be a dialog that closes with a close icon, the device's back button or Escape, and returns the focus to the "Suggestions" button. While it is open, the focus MUST stay inside it. It MUST meet FR-028 and FR-029 like the pages.
- **FR-048**: The suggestions MUST be worked out on the device from its copy, so they work offline (MD-09), and MUST NOT be stored or sent anywhere. They follow the device's local date (FR-018), and are worked out again when the date changes (FR-016).
- **FR-049**: Tasks assigned to the user (part of MD-07) MUST NOT be suggested until assigning tasks exists (CO-04, version 1.1).

### Key Entities

- **My Day entry**: one task in one user's My Day for one day. Belongs to the user, points to a task, and holds the local date it was added for, and when it was added, which gives the order on the My Day page. Personal (MD-06). Removing a task from My Day marks the entry as removed, so the user's other devices learn of it (ADR-011). Matches MyDayItem in section 10 of the requirements; its `sort_order` is not used until MD-08.
- **Suggestion**: not stored. A task the device offers for today's My Day, worked out from yesterday's My Day entries, due dates and when tasks were created (FR-043).
- **Task**: from feature 3. Unchanged. A task can be in the My Day of several users at once, each without the others knowing. Its star (important) and due date decide whether it shows in Important and Planned.
- **Smart list**: Important or Planned. Not stored: a view of the tasks in the user's lists, worked out on the device from the star and the due date.
- **List and Membership**: from features 3 and 4. Decide which tasks a user may add to My Day, and whose My Day a task leaves when a member leaves.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: From an open list, a task is added to My Day with one swipe, or with two taps through its menu.
- **SC-002**: From the home page, My Day opens with one tap.
- **SC-003**: The user can plan a day of five tasks from three lists in under 1 minute.
- **SC-004**: 100% of completions made in My Day show in the task's list, and the other way round, on every device of every member, after sync.
- **SC-005**: 0 of the server's answers and live messages to another user, including members and owners of shared lists and the administrator, reveal what is in a user's My Day.
- **SC-006**: Within 1 minute after local midnight, My Day is empty on an open device, and 0 tasks have changed as a result.
- **SC-007**: With the device offline, adding, removing and completing tasks in My Day succeed 100% of the time, and are on the user's other devices within 2 seconds after the connection returns, while both are open.
- **SC-008**: The My Day page opens in under 1 second on a mid-range phone, also offline (NF-04).
- **SC-009**: The My Day, Important and Planned pages and the home page have no WCAG 2.1 AA failures in an automated check, in both languages and both themes.
- **SC-010**: 100% of the texts the user sees in this feature exist in both Norwegian (Bokmål) and English.
- **SC-011**: 100% of incomplete important tasks, and 100% of incomplete tasks with a due date, in the user's lists show in Important and Planned respectively, in the right group, also offline; and no others.
- **SC-012**: From the home page, Important and Planned each open with one tap, in under 1 second on a mid-range phone, also with 1,000 open tasks across the user's lists.
- **SC-013**: From an empty My Day, the user can add five suggested tasks without leaving the My Day page, in under 30 seconds.
- **SC-014**: 100% of suggested tasks fit FR-043, also offline, and 0 tasks already in today's My Day, completed or deleted are suggested.

## Assumptions

- **The swipe**: a swipe to the right on a task's row adds the task to My Day, or removes it when it is in My Day. A swipe to the left is left free for later. The direction is a guess; the plan may change it after trying it on a phone, as long as one swipe does one thing.
- **My Day is a line on the home page that opens its own page**, as in Microsoft To Do and section 7.1 of the requirements ("Then My Day, and the user's lists"). The tasks are not shown on the home page itself.
- **Completed tasks stay in My Day until midnight**, in their own section, as in Microsoft To Do, so the user sees what they have done today.
- **Order**: newest first, matching new tasks at the top of a list (TA-01, feature 3b). Reordering My Day (MD-08) is a Should requirement and comes later. The data model's `sort_order` is kept for MD-08.
- **No sort choice, no "share as text", no rename and no delete for My Day**: it is not a list. The task page's "Delete" still deletes the task from its list, as it always does; the My Day page offers "Remove from My Day" in the task's menu so this is not confused.
- **The date of an entry** is the device's local date when the task was added. The entry is shown only on that date. This is how section 10 of the requirements clears My Day without a job on the server. Each device uses its own local date (FR-018); a user travelling between time zones may see their devices disagree about My Day for a few hours, which is accepted to keep a time zone setting out of the app.
- **Old entries** on the server are kept with the date they were added, as ADR-011 keeps deleted rows. Whether old entries are deleted after some time, to keep data to a minimum, is decided in the plan; they are never shown again either way, and are deleted with the account.
- **Only incomplete and today's completed tasks** are in My Day, so the device always has them: feature 3 keeps incomplete tasks and those completed in the last 30 days on the device.
- **Feature 6 (reminders)** is not needed. The task page's "Add to My Day" control sits with the due date; the reminder control comes in feature 6.
- **Smart lists are always shown** on the home page. To Do lets the user hide them in settings; Muni does not, until someone asks.
- **Planned's groups** follow To Do: "Earlier", "Today", "Tomorrow", "This week" (the 7 days from today) and "Later". Weeks are not tied to Monday or Sunday, so no week-start setting is needed.
- **Completed tasks** are not shown in Important and Planned, unlike My Day, which keeps today's completed tasks. A smart list is about what is left to do, and its completed tasks could be many and older than the 30 days kept on the device.
- **The smart lists are not personal**: they show the star and the due date, which belong to the task and are shared by all members (TA-08). This needs no change to the data model.
- **Suggestions follow To Do, simplified.** To Do's sheet also has sections for upcoming tasks and tasks assigned to the user. Muni starts with the three in FR-043, which need no new data: due dates, yesterday's My Day entries and the time a task was created are already on the device. "Recently added" covers 7 days and at most 20 tasks, so the sheet stays short in a big shopping list.
- **The list name in grey**: To Do shows the list's name under a task in grey secondary text. Muni does the same, which also keeps the text's contrast the same for every list color.
- **No photo background, no plus button, no page menu**: To Do's My Day has a photo background, a plus button for new tasks and a menu with sorting and themes. They are not in this feature, and are recorded for a later version as Could requirements: MD-10 (a new task on the My Day page, in a list the user picks), MD-11 (a menu with a sort choice) and UX-20 (a photo background).
- **No input field on My Day, Important or Planned** (FR-040). In To Do, a task typed there goes into the default "Tasks" list. Muni has none, and a list picker next to the field would add a control that no Must requirement asks for.
- **"Assigned to me"** (CO-05) and a default "Tasks" list, as in To Do, are not part of this feature. Assigning tasks does not exist yet, and Muni has no default list.
- **The app icon badge** with My Day's count (PWA-08) and the "My Day" shortcut on the app icon (UX-13) are Could requirements and not part of this feature.
