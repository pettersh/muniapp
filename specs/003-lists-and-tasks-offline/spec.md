# Feature Specification: Lists and tasks, working offline

**Feature Branch**: None. Work happens on `main` (ADR-017).

**Created**: 2026-12-11

**Status**: Draft

**Input**: User description: "Lists and tasks, working offline" for the requirements L-01 to L-03, TA-01 to TA-06, UX-01 to UX-03, UX-05 to UX-09, NF-04 to NF-07, PWA-02, PWA-03 and PWA-07.

**Covers**: L-01, L-02, L-03, TA-01, TA-02, TA-03, TA-04, TA-05, TA-06, UX-02, UX-03, UX-05, UX-06, UX-07, UX-08, UX-09, NF-04, NF-05, NF-06, NF-07, PWA-02, PWA-03, PWA-07 (see [requirements](../../docs/requirements.md) and [roadmap](../../docs/roadmap.md)). UX-01 (suggestions) was removed from the requirements on 2026-12-11. Also marking a task as important from TA-08 (Should), which UX-05 needs; see Assumptions.

**Relies on**: ADR-001, ADR-003, ADR-009, ADR-010, ADR-011, ADR-013, ADR-014, ADR-022, ADR-023

## Overview

This feature gives Muni its core: the user creates lists, adds tasks to them, completes, edits, reorders and deletes tasks, and does all of it with or without a connection. It is built for shopping lists and other lists where the same items come back again and again, so a completed task is kept, and one tap in the "Completed" section puts it back on the list.

The app keeps a copy of the user's lists and tasks on the device and works against that copy first. Changes made offline wait on the device and are sent to the server when the connection returns and the app is open. The app always shows whether it is offline and whether changes are waiting. Opening the app shows the lists at once, also without a connection.

In this feature every list has one member: the user who created it, as owner. Sharing, live updates from other people and showing who added or completed a task come in feature 4. Lists already sync between the user's own devices: a change made on the phone shows on the laptop the next time the laptop opens the app or comes to the foreground.

## Clarifications

### Session 2026-12-11

- Q: When the same task is changed on two devices, does the last change win for the whole task or for each field? → A: For each field. Each field takes the change that reached the server last, and fields only one device changed are kept (FR-032). This also answers the roadmap's CO-02 question for feature 4.
- Q: Should each device keep all of the user's completed tasks, or only recent ones? → A: Only tasks completed in the last 30 days, to save storage on the device. Older completed tasks stay on the server and are shown in the "Completed" section when online (FR-026, FR-010).
- Q: When online, should suggestions also include older completed tasks from the server? → A: Suggestions are removed from the requirements (UX-01). The phone's keyboard and its own word suggestions are enough. FR-021 to FR-023 and SC-010 are removed.
- Q: Should feature 3 include the important star from TA-08 (Should), so that UX-05's important-first sort works? → A: Yes. Marking a task as important is built in this feature (FR-015).
- Q: When the server rejects a change, how should the app tell the user? → A: With a short message that names the list or task and says it could not be saved. The app then shows the server's version, and keeps no list of rejected changes (FR-034).
- Q: Are 100 characters for a list name and 255 for a task title the right limits? → A: Yes. List names have 1–100 characters and task titles 1–255 (FR-006, FR-008).

## Roles in this feature

- **User**: a signed-in person with an account (feature 2).
- **Owner**: the user who created a list. In this feature the owner is the list's only member, and may do everything in the role table in section 3 of the requirements.
- **Non-member**: every other user, including the administrator. The server refuses them all access to the list (ADR-009).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Create a list and add tasks (Priority: P1)

A user opens the app, chooses "New list", names it "Groceries" and lands in the new list. The input field sits at the bottom, right above the keyboard. They type "Milk", press Enter, type "Bread", press Enter, and both tasks are in the list, with the input field ready for the next one. The list's title, buttons and plus button are in the list's color. Back on the home page, "Groceries" shows 2 incomplete tasks.

**Why this priority**: Lists and tasks are the main object of the app (section 4 of the requirements), and every later feature builds on them. This story alone makes Muni useful.

**Independent Test**: Sign in, create a list, add three tasks with Enter between them, go back to the home page and see the list with 3 incomplete tasks. Reload the app and see everything kept.

**Acceptance Scenarios**:

1. **Given** a signed-in user on the home page, **When** they choose "New list" and enter a name, **Then** the list is created with them as owner, gets a color, and opens (L-01).
2. **Given** an open list, **When** the user types a task and presses Enter, **Then** the task is added to the list, the input field is emptied and keeps the focus, so they can type the next task at once (TA-01).
3. **Given** an open list on a phone, **When** the keyboard is shown, **Then** the input field sits right above the keyboard, with a shortcut for setting a due date on the task being typed (UX-02).
4. **Given** an open list, **When** it is shown, **Then** its title, buttons and plus button use the list's color, and the color meets the contrast requirements in both light and dark mode (UX-03, NF-16, NF-17).
5. **Given** a user with several lists, **When** they open the home page, **Then** it shows every list they own or are a member of, each with its color, name and number of incomplete tasks (L-03).
6. **Given** a user who enters an empty name or a name longer than the limit, **When** they try to save the list, **Then** the app tells them what is wrong and creates nothing.
7. **Given** a user who enters an empty task or one with only spaces, **When** they press Enter, **Then** nothing is added.

---

### User Story 2 - Complete tasks and bring them back (Priority: P1)

In the store the user taps the circle next to "Milk", and it moves to the "Completed" section at the bottom of the list, which is collapsed. Next week they open the "Completed" section and tap the circle next to "Milk", which puts it back among the incomplete tasks.

**Why this priority**: Completing tasks with one tap is the core action (TA-02), and a collapsed section of completed tasks keeps the list short in the store (TA-03, UX-09). All are Must.

**Independent Test**: Complete a task with one tap and see it move to the collapsed "Completed" section. Open the section, tap the task's circle, and see it incomplete again.

**Acceptance Scenarios**:

1. **Given** an incomplete task, **When** the user taps its check circle, **Then** the task is marked completed and moves to the "Completed" section at the bottom of the list (TA-02, TA-03).
2. **Given** a completed task, **When** the user taps its check circle, **Then** it becomes incomplete and moves back among the incomplete tasks.
3. **Given** a list is opened, **When** it is shown, **Then** the "Completed" section is collapsed, shows the number of completed tasks, and its tasks are shown only when the user opens it (UX-09).
4. **Given** a list with thousands of completed tasks, **When** the user opens the "Completed" section, **Then** the first tasks show at once, the newest completed first, and more are shown in batches as the user scrolls (UX-09).
5. **Given** the app is offline, **When** the user opens the "Completed" section, **Then** it shows the tasks completed in the last 30 days, and says that older completed tasks need a connection.
6. **Given** the app is online, **When** the user scrolls past the tasks completed in the last 30 days, **Then** older completed tasks are fetched from the server and shown in batches.
7. **Given** a completed task, **When** the home page shows the list, **Then** the completed task is not counted among the incomplete tasks.

---

### User Story 3 - Use the app without a connection (Priority: P1)

On the bus with no signal, the user opens Muni from the home screen. The app starts and shows their lists at once, with a clear sign that it is offline. They add "Eggs" to "Groceries", complete "Bread" and rename a task. The app shows that 3 changes are waiting. When the connection returns while the app is open, the changes are sent by themselves, and the sign goes away.

**Why this priority**: Offline use is a Must (NF-04 to NF-06, PWA-02, PWA-03), and the roadmap puts the sync that sharing, My Day and reminders build on in this feature.

**Independent Test**: Open the app once online. Turn on airplane mode, close the app and open it again: the lists show. Add, complete, edit and delete tasks, and see the offline sign and the number of waiting changes. Turn off airplane mode with the app open, and see the changes reach the server (they show on a second device when it opens the app), and the waiting count go to zero.

**Acceptance Scenarios**:

1. **Given** a user who has opened the app online once on a device, **When** they open the app on that device without a connection, **Then** the app starts and shows their lists and tasks (PWA-02, PWA-03).
2. **Given** the app is offline, **When** the user reads, adds, edits, completes, reorders or deletes tasks, **Then** each change shows at once, is kept on the device, also if the app is closed, and waits to be sent (NF-04, PWA-03).
3. **Given** the app is offline, **When** the user creates, renames or deletes a list, **Then** the change shows at once and waits to be sent, like a task change.
4. **Given** the app is offline, **When** any screen is shown, **Then** the app clearly shows that it is offline, and shows when changes are waiting to sync (NF-06).
5. **Given** changes waiting on the device, **When** the connection returns while the app is open, **Then** the changes are sent automatically, in the order they were made, without the user doing anything (NF-05).
6. **Given** changes waiting on an iPhone, **When** the app is closed, **Then** they are sent the next time the app is open with a connection. Nothing is sent in the background (NF-05).
7. **Given** the settings page, **When** the user opens it, **Then** it shows the sync status: everything synced, the number of changes waiting, or offline (UX-07).
8. **Given** a change the server rejects, **When** the app learns of it, **Then** the app shows the user a short message that says which list or task the change was about and that it could not be saved, and shows the list or task as it is on the server.

---

### User Story 4 - Keep lists in step across the user's devices (Priority: P1)

The user adds tasks on the laptop in the evening. Next morning they open Muni on the phone, and the new tasks are there. When they switch back to Muni from another app, it fetches what has changed in the meantime.

**Why this priority**: Using several devices is a Must (AC-07, feature 2), and fetching the latest data on every open is PWA-07. The same sync carries shared lists in feature 4.

**Independent Test**: Sign in on two devices. Make changes on one, then open the app on the other, and see the changes. Make changes on the first while the second is in the background, bring the second to the foreground, and see the changes.

**Acceptance Scenarios**:

1. **Given** a user signed in on two devices, **When** they change lists or tasks on one device and then open the app on the other, **Then** the other device fetches and shows the changes (PWA-07).
2. **Given** the app is in the background, **When** it comes to the foreground with a connection, **Then** it fetches everything that has changed since it last synced (PWA-07).
3. **Given** a device signing in for the first time, **When** sign-in is done, **Then** the app fetches all the user's lists and tasks, and keeps them on the device for offline use.
4. **Given** the same task changed on two devices while one of them was offline, **When** both have synced, **Then** both devices show the same task, the change that reached the server last wins for each field it changed, and the task is not lost or duplicated.
5. **Given** a list or task deleted on one device, **When** another device syncs, **Then** the list or task is removed there too.

---

### User Story 5 - Edit, delete and reorder tasks (Priority: P2)

The user taps a task and changes its title and due date. They delete a task by mistake, and tap "Undo" in the message that shows for 5 seconds, and the task is back. They drag "Bread" to the top of the list, so the list follows the path through the store.

**Why this priority**: Editing, deleting and reordering are Must (TA-04, TA-05, TA-06), but the list is already useful without them.

**Independent Test**: Edit a task's title and due date, and see the change kept after reload. Delete a task, tap "Undo" within 5 seconds and see it back. Delete again and wait, and see it gone. Drag a task to a new place and see the order kept after reload, and on a second device.

**Acceptance Scenarios**:

1. **Given** a task, **When** the user opens it, **Then** they can change its title and set, change or remove its due date (TA-04, TA-06).
2. **Given** a task with a due date, **When** it is shown in the list, **Then** the due date is shown in the user's language format, and a task due before today is marked as overdue in a way that does not rely on color alone.
3. **Given** the setting "Confirm before deleting" is on, which is the default, **When** the user deletes a task, **Then** the app asks for confirmation first (UX-08).
4. **Given** the user has deleted a task, **When** the app shows the message "Task deleted" with an "Undo" button, **Then** tapping "Undo" within 5 seconds brings the task back as it was, at the same place (TA-04).
5. **Given** the user turns "Confirm before deleting" off in settings, **When** they delete a task, **Then** it is deleted without a question, and can still be undone for 5 seconds.
6. **Given** a list sorted manually, **When** the user drags an incomplete task to a new place, by touch or with a mouse, **Then** the task stays in that place, also after reload and on the user's other devices (TA-05).
7. **Given** a keyboard or screen reader user, **When** they want to move a task, **Then** they can move it up or down without dragging, and the screen reader says the new place.

---

### User Story 6 - Sort, rename, delete and share a list (Priority: P2)

The user sorts "Groceries" alphabetically, renames it "Weekend groceries", and sends a copy of it as text to their partner through the phone's share menu. Later they delete an old list, after confirming.

**Why this priority**: Sorting (UX-05), sending a list as text (UX-06) and renaming and deleting lists (L-02) are Must, but the app is useful before them.

**Independent Test**: Change a list's sort order and see it kept after reload and on another device. Rename a list. Share it as text and see the text in the chosen app. Delete a list after confirming, and see it gone from the home page and from a second device.

**Acceptance Scenarios**:

1. **Given** an open list, **When** the user picks a sort order, **Then** the incomplete tasks are sorted manually, alphabetically, by due date (soonest first, tasks without a date last) or with important tasks first, and the choice is kept for this user and this list on all their devices (UX-05).
2. **Given** a list sorted other than manually, **When** the user tries to move a task, **Then** the app does not offer dragging, and tells them to switch to manual sorting to move tasks.
3. **Given** an open list, **When** the user marks a task as important, **Then** the task shows a star, and the "important first" sort puts it before the others.
4. **Given** a list the user owns, **When** they rename it, **Then** the new name shows on the home page and on their other devices (L-02).
5. **Given** a list the user owns, **When** they choose to delete it, **Then** the app always asks for confirmation, and after confirming the list and its tasks are gone from the home page and from their other devices (L-02).
6. **Given** an open list, **When** the user chooses to share it as text, **Then** the phone's share menu opens with the list's name and its incomplete tasks as plain text, one task per line (UX-06). Where the device has no share menu, the text is copied, and the app says so.

---

### Edge Cases

- **First start offline**: if the app has never been opened online on this device, it cannot show lists offline. It shows that it needs a connection the first time.
- **Session expires while offline**: the user keeps working offline with the lists on the device. When the connection returns and the server asks for sign-in again, the waiting changes are kept, and sent after the same user has signed in.
- **Another user signs in on the same device**: the previous user's lists, tasks and waiting changes are removed from the device before the new user's data is fetched. Nothing from one user is sent to the server as another user.
- **Sign out with changes waiting**: the app warns that changes not yet synced will be lost, and the user can cancel. Signing out removes the user's lists and tasks from the device.
- **Signed out on all devices from another device**: the next sync is refused. The device then works as when the session has expired.
- **Change to a list deleted on another device**: the change is rejected. The app shows a short message, and removes the list.
- **Edit to a task deleted on another device**: the task stays deleted. The app shows a short message.
- **Undo after going offline or online**: undo works the same with or without a connection, because the delete is first made on the device.
- **The app is closed during the 5 seconds of undo**: the delete stands.
- **The same change sent twice**, for example when the connection breaks before the answer arrives: the server applies it only once.
- **Two tabs or windows on the same device**: they show the same data, and each waiting change is sent once.
- **The device's clock is wrong**: the order of changes on the server does not depend on the device's clock. Due dates and "overdue" use the device's calendar date.
- **Storage on the device is full or cleared by the system**: if the app cannot keep a change on the device, it tells the user that the change was not saved. If the browser has cleared the app's data, the app fetches everything again at the next sign-in or sync; waiting changes that were cleared are lost, and the app cannot know of them.
- **Many completed tasks**: a list with many thousands of completed tasks still opens quickly, because the "Completed" section is collapsed and filled in batches (UX-09).
- **Many lists or tasks at the first sync**: the first sync on a new device can take longer, and the app shows that it is fetching.
- **Text with only spaces, very long text, line breaks, or emoji**: spaces at the start and end are removed, line breaks in a task title are turned into spaces, emoji are allowed, and text over the limit is refused by the app and the server with a message.
- **A task completed more than 30 days ago**: is removed from the device's copy, but not deleted. It stays on the server and in the "Completed" section when online. If the user makes it incomplete again, it is kept on the device again.
- **An older completed task changed on another device**: the change reaches the server as usual. The device learns of it the next time it shows the "Completed" section online, or at once if the change makes the task incomplete.
- **Due date without a time**: a due date is a calendar date. "Due today" and "overdue" follow the device's date.
- **The server cannot be reached, but the device has a connection**: the app treats it as offline, keeps the changes waiting, and tries again later while the app is open.
- **A new version of the app**: waiting changes on the device survive an update of the app.

## Requirements *(mandatory)*

### Functional Requirements

**Lists**

- **FR-001**: The user MUST be able to create a list with a name. The creator MUST become the list's owner (L-01).
- **FR-002**: Every new list MUST get a color automatically from a fixed set of colors that meet WCAG 2.1 AA contrast in light and dark mode. Choosing a color and an icon is L-06, a later feature.
- **FR-003**: The owner MUST be able to rename a list and delete it. Deleting a list MUST always ask for confirmation, whatever the "Confirm before deleting" setting is (L-02).
- **FR-004**: A deleted list and its tasks MUST disappear from all the user's devices. The data MUST be kept on the server marked as deleted, so that other devices learn of the deletion (ADR-011). A trash with restore is L-07, a later feature.
- **FR-005**: The home page MUST show every list the user owns or is a member of, with its color, its name and its number of incomplete tasks (L-03). Lists MUST be shown in the order they were created, oldest first, until the user can reorder them (L-05).
- **FR-006**: A list name MUST have between 1 and 100 characters after spaces at the start and end are removed.

**Tasks**

- **FR-007**: The user MUST be able to add a task with a single line of text, and pressing Enter MUST add the task and leave the input field empty and ready for the next one (TA-01).
- **FR-008**: A task title MUST have between 1 and 255 characters after spaces at the start and end are removed. Line breaks MUST be turned into spaces.
- **FR-009**: The user MUST be able to mark a task as completed, and as incomplete again, with one tap on its check circle (TA-02).
- **FR-010**: Completed tasks MUST be shown in a "Completed" section at the bottom of the list, newest completed first. The section MUST be collapsed when a list is opened, MUST show how many tasks it holds as of the last sync, and MUST show its tasks only when opened and then in batches, so that a list opens just as quickly with many thousands of completed tasks (TA-03, UX-09). Tasks completed in the last 30 days MUST come from the device, also offline. Older completed tasks MUST be fetched from the server in batches when the user scrolls to them online. Offline, the section MUST say that older completed tasks need a connection.
- **FR-011**: The user MUST be able to edit a task's title and due date (TA-04, TA-06).
- **FR-012**: A due date MUST be a calendar date without a time. It MUST be shown in the format of the user's language, and a task with a due date before today MUST be marked as overdue with text or a symbol, not by color alone.
- **FR-013**: The user MUST be able to delete a task. The app MUST then show a message with an "Undo" button for 5 seconds, and undoing MUST bring the task back as it was, at the same place (TA-04).
- **FR-014**: The settings page MUST have the setting "Confirm before deleting", on by default. When it is on, deleting a task MUST ask for confirmation first (UX-08). The setting MUST be saved on the user's account and apply on all their devices.
- **FR-015**: The user MUST be able to mark a task as important and remove the mark. An important task MUST show a star.
- **FR-016**: Each task MUST keep who created it and who completed it, and when, so that feature 4 can show it (CO-03).

**Order and sorting**

- **FR-017**: In a list sorted manually, the user MUST be able to move an incomplete task to a new place by dragging, by touch and with a mouse (TA-05). There MUST be an alternative without dragging for keyboard and screen reader users. Moving one task MUST NOT change the stored place of the other tasks.
- **FR-018**: The user MUST be able to sort a list's incomplete tasks manually, alphabetically (by the rules of the user's language), by due date (soonest first, tasks without a due date last) or with important tasks first. The choice MUST be saved per user and list, and apply on all the user's devices (UX-05). New lists MUST be sorted manually, with new tasks added at the bottom.
- **FR-019**: When a list is sorted other than manually, the app MUST NOT offer to move tasks, and MUST say how to switch to manual sorting.

**Input field**

- **FR-020**: The input field for new tasks MUST sit at the bottom of the list, right above the on-screen keyboard when it is open, with a shortcut for setting a due date on the new task (UX-02). The shortcut for reminders comes with reminders in feature 6.
- **FR-021 to FR-023**: Removed on 2026-12-11, with UX-01. The app does not suggest tasks while the user types; the phone's keyboard does that.

**List color and sharing as text**

- **FR-024**: The list screen MUST use the list's color for the title, the buttons and the plus button (UX-03).
- **FR-025**: The user MUST be able to send a copy of a list as plain text through the device's share menu: the list name, then each incomplete task on its own line. Where the device has no share menu, the app MUST copy the text and say that it did (UX-06). Sharing as text MUST work offline.

**Working offline and sync**

- **FR-026**: The app MUST keep a copy on the device of all the user's lists, all incomplete tasks, and the tasks completed in the last 30 days, and MUST read from and write to that copy first (PWA-03, ADR-011). A task that has been completed for more than 30 days MUST be removed from the device's copy without being deleted.
- **FR-027**: After the app has been opened online once on a device, it MUST start and show the user's lists without a connection (PWA-02).
- **FR-028**: Every change the user makes MUST show at once, MUST be kept on the device even if the app is closed, and MUST wait in order to be sent to the server (NF-04, PWA-03). This MUST apply to creating, renaming and deleting lists, to every change to tasks, and to the sort choice and the "Confirm before deleting" setting.
- **FR-029**: Waiting changes MUST be sent automatically, in the order they were made, as soon as the app is open and the server can be reached (NF-05). The app MUST NOT rely on syncing in the background.
- **FR-030**: The server MUST apply each change only once, even if the app sends it more than once.
- **FR-031**: Every time the app is opened, comes to the foreground, or gets its connection back, it MUST fetch everything that has changed since it last synced, including deletions (PWA-07).
- **FR-032**: When two changes to the same task or list conflict, the change that reaches the server last MUST win for each field it changed. Fields that only one of the changes touched MUST be kept. No task MUST be lost or duplicated by a conflict (ADR-011, CO-02).
- **FR-033**: The app MUST clearly show on every screen when it is offline, and when changes are waiting to sync (NF-06). The settings page MUST show the sync status: everything synced, the number of changes waiting, or offline (UX-07).
- **FR-034**: When the server rejects a change (for example because the list was deleted on another device, the user no longer has access, or the data is invalid), the app MUST drop the change, show the list or task as it is on the server, and tell the user in a short message which list or task could not be saved and why, in plain words. The app MUST NOT keep a list of rejected changes.
- **FR-035**: When a session has expired, waiting changes MUST be kept on the device and sent after the same user signs in again. When another user signs in on the device, or the user signs out, all lists, tasks and waiting changes of the previous user MUST be removed from the device. Before signing out with changes waiting, the app MUST warn the user and let them cancel.
- **FR-036**: If the app cannot keep a change on the device, it MUST tell the user that the change was not saved.

**Access and validation**

- **FR-037**: Every read and change of a list or task MUST go through the shared access layer on the server, which MUST allow it only for members of the list, following the role table in section 3 of the requirements (NF-11, SV-03, ADR-009). The administrator MUST have no access to lists they are not a member of.
- **FR-038**: The server MUST validate every list and task change with the same rules the app uses, including the text limits in FR-006 and FR-008, and MUST reject invalid changes without changing anything (SV-04).
- **FR-039**: The automated access tests from feature 2 MUST cover every list and task action in this feature for owner, editor and non-member (SV-05).

**Speed**

- **FR-040**: The app MUST start and show the user's lists in under 2 seconds on a mid-range phone, online or offline (NF-07). Showing the lists MUST NOT wait for the server.

**Privacy, accessibility and language**

- **FR-041**: Logs, traces and metrics MUST NOT contain list names, task titles or other content, only IDs and counts (OB-02).
- **FR-042**: Every text in this feature that the user sees, including messages about offline, sync, rejected changes and undo, MUST exist in Norwegian (Bokmål) and English (NF-18).
- **FR-043**: Every screen in this feature MUST meet WCAG 2.1 AA (NF-15, NF-16), MUST work in light and dark mode (NF-17), and MUST follow the system text size. In particular:
  - the check circle, star and every other control MUST have a name the screen reader reads, and MUST say whether the task is completed or important;
  - completing, deleting, undoing and moving a task, and a change of offline or sync status, MUST be announced by the screen reader;
  - moving a task MUST be possible without dragging (FR-017);
  - the list's color MUST NOT be the only way to tell lists, states or buttons apart.

### Key Entities

- **List**: a named collection of tasks. Holds a name, a color, when it was created and last changed, and whether it is deleted. Has exactly one owner.
- **Membership**: links a user to a list with a role (owner or editor). In this feature, each list has one membership, the owner's. It also holds the user's sort choice for the list.
- **Task**: one item in exactly one list. Holds a title, a due date (optional), whether it is important, its place in the manual order, when and by whom it was created, when and by whom it was completed (empty when incomplete), when it was last changed, and whether it is deleted.
- **User setting**: the user's "Confirm before deleting" choice, kept on the account with the language choice from feature 2.
- **Waiting change**: a change made on the device that the server has not yet confirmed. Exists only on the device, in the order the changes were made.
- **Sync status**: what the device knows about its sync: whether it is online, how many changes are waiting, and when it last fetched changes from the server.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A new user creates their first list and adds a task within 1 minute of signing in.
- **SC-002**: A user can add 10 tasks in a row without leaving the keyboard or tapping anything but Enter between them.
- **SC-003**: Completing a task takes one tap.
- **SC-004**: The app starts and shows the user's lists in under 2 seconds on a mid-range phone, both online and with no connection.
- **SC-005**: A list with 5,000 completed tasks opens in under 2 seconds on a mid-range phone.
- **SC-006**: With no connection, the user can read, add, edit, complete, reorder and delete tasks, and create, rename and delete lists, with no error and no lost change.
- **SC-007**: 100% of changes made offline reach the server within 10 seconds after the connection returns while the app is open, with no change lost, applied twice or applied out of order.
- **SC-008**: A change made on one device is shown on the user's other device within 5 seconds of opening the app or bringing it to the foreground there.
- **SC-009**: In a test where the same task is changed on two devices while one is offline, both devices end up showing the same task, and no task is lost or duplicated.
- **SC-010**: Removed on 2026-12-11, with UX-01.
- **SC-011**: 100% of list and task requests from non-members are refused by the server, and the access tests cover every list and task action for owner, editor and non-member.
- **SC-012**: The home page, list screen, task screen and settings have no WCAG 2.1 AA failures in an automated check, and every story in this spec can be carried out from start to end with VoiceOver and with a keyboard.
- **SC-013**: 100% of the texts the user sees in this feature exist in both Norwegian (Bokmål) and English.
- **SC-014**: A scan of the logs after list and task changes, offline and online, finds no list names or task titles.

## Assumptions

- **Sharing comes later.** In this feature, every list has one member, its owner. Sharing, invitations, members, live updates within 2 seconds (CO-01) and showing who added or completed a task (CO-03) come in feature 4. The data needed for CO-03 is kept from this feature on (FR-016).
- **Conflicts are resolved per field.** The roadmap asks for feature 4 whether "the last change wins" applies to the whole task or to each field (CO-02). Sync is built here, and a user's own devices can already conflict, so this spec settles it: per field (FR-032, confirmed 2026-12-11). The last change is the one that reaches the server last, not the one with the latest device clock.
- **Recent completed tasks are stored on the device.** The roadmap asks whether all completed tasks are stored on the device (ADR-011) or only some (UX-09). The device keeps those completed in the last 30 days, to save storage (FR-026, decided 2026-12-11). Older completed tasks are only on the server, and are seen online.
- **No suggestions.** UX-01 was removed from the requirements on 2026-12-11: the phone's keyboard suggests words, and a completed task is brought back with one tap in the "Completed" section. This also settles the roadmap's question about TA-09 and suggestions.
- **Rejected changes and text limits.** The roadmap asks how rejected changes are shown and which length limits apply. Answered on 2026-12-11: a short message naming the list or task, and the server's version is shown, with no list of rejected changes kept (FR-034); list names 1–100 characters and task titles 1–255 characters (FR-006, FR-008). Section 12 of the requirements is updated.
- **Important tasks are pulled in.** UX-05 (Must) includes sorting with important tasks first, which needs the star from TA-08 (Should). This spec includes marking a task as important (FR-015, decided 2026-12-11) so UX-05 can be met. The smart list Important (UX-10) is not included.
- **List colors are automatic.** UX-03 (Must) uses the list's color, but choosing the color and icon is L-06 (Should). This spec gives each new list a color automatically (FR-002). Choosing it comes with L-06.
- **Not in this feature**: a note on a task (TA-07), removing all completed tasks (TA-09), reordering lists (L-05), the trash (L-07), search (L-08), the smart lists (UX-10), date recognition in the text (UX-11), reminders (NO-01, feature 6), My Day (feature 5), and the install prompt and web manifest (PWA-01, PWA-05, feature 8). The app's files are stored on the device so that it starts offline (PWA-02), but installing the app to the home screen is improved in feature 8.
- **Changes from other devices** arrive when the app is opened, comes to the foreground or gets its connection back (PWA-07). Live updates while the app stays open come with real-time in feature 4.
- **No background sync.** On iPhone, changes are sent only while the app is open (NF-05). The same rule applies on Android, so both platforms work the same (NF-03).
- **The "Confirm before deleting" setting** is saved on the account, like the language choice in feature 2, so it applies on all the user's devices. Deleting a list always asks, because L-02 requires it.
- **A due date has no time.** A time of day belongs to reminders (NO-01, feature 6).
- **The device's local data** belongs to the signed-in user, and is removed when they sign out or another user signs in (FR-035), because phones and laptops are sometimes shared in a family.
- **A mid-range phone** means a phone sold in the middle of the price range in the last 3 years, running Chrome on Android or Safari on iPhone (NF-01).
- The local copy, the change queue and the offline start are built with the choices in ADR-010 and ADR-011, and all writes on the server go through its write path (ADR-022). This spec does not reopen those choices.
