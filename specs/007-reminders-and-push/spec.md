# Feature Specification: Reminders and push notifications

**Feature Branch**: None. Work happens on `main` (ADR-017).

**Created**: 2026-12-15

**Status**: Draft

**Input**: User description: "Reminders and push notifications" NO-01, NO-02, PWA-06, HO-04. Roadmap feature 6.

**Covers**: NO-01, NO-02, PWA-06, HO-04 (see [requirements](../../docs/requirements.md) and [roadmap](../../docs/roadmap.md)). Also the reminder on the task page (section 7.1 of the requirements), the reminder shortcut in the input field that UX-02 asks for and feature 3 left for this feature (feature 3 FR-020), and "notifications" on the settings page (section 7.1).

**Relies on**: ADR-001, ADR-005 (superseded by ADR-026 for how reminders are checked), ADR-009, ADR-010, ADR-011, ADR-012, ADR-013, ADR-014, ADR-015, ADR-022, ADR-023, ADR-026

## Overview

Kari has to call the dentist before noon. On the task "Call the dentist" she taps "Remind me" and picks today at 10:00. At 10:00 her phone shows a notification from Muni, "Call the dentist", with the list's name below it. She taps it, and Muni opens on the task.

A reminder is a date and a time on a task. It is personal, like My Day: when Kari sets a reminder on a task in a shared list, the reminder is hers, and the other members neither see it nor get it. Each member can set their own. The reminder is sent from the server, so it arrives when the phone is locked and Muni is closed, as long as the phone is online. It can arrive up to 5 minutes after the chosen time (NO-01).

Before any notification can arrive, the user turns notifications on, once on each device. Muni asks the phone for permission only when the user taps a button for it, never on its own (PWA-06). On an iPhone, notifications only work in the app added to the home screen, so in Safari Muni explains how to add it.

Muni also tells a user when they lose a list: when the owner removes them from it, or deletes it (NO-02). Being added to a list happens today only through an invitation link the user opens themselves, so it sends nothing; the notification for being added comes with SH-08.

Notifications about changes in shared lists (NO-04, NO-05), notifications about tasks assigned to the user (NO-03), the daily summary (UX-12), completing a task from the notification (NO-06) and recognizing times in the task text (UX-11) are not in this feature.

## Clarifications

### Session 2026-12-15

- Q: NO-02 asks for a notification when the user is "invited to" a list. In the MVP a user joins only by opening an invitation link and tapping "Join" themselves (feature 4 FR-007). What should "invited" send? → A: Nothing in this feature. The user already knows, because they joined themselves. The notification for being added comes with adding a user directly by email (SH-08). In the MVP, NO-02 covers being removed from a list and a list being deleted by its owner (FR-020 to FR-024).
- Q: HO-04 and ADR-005 describe a scheduled job that wakes the server when a reminder is due, because the server used to sleep. Since ADR-023 the server always runs. A job, or a check inside the server? → A: A check inside the always-running server, as ADR-023 foresees. It adds no Azure resource and no cost, and checks often enough to keep well within NO-01's 5 minutes. Only the instance that writes the database sends reminders (ADR-022). [ADR-026](../../docs/adr/0026-reminders-checked-by-the-always-running-server.md) supersedes ADR-005, and HO-04, OB-08 (no job to fail) and the hosting table in section 9.1 of the requirements are changed (FR-018).
- Q: A reminder can reach the server after its time, because it was set on a device that synced late, or because the server was down or being deployed. What happens to it? → A: It is sent as soon as the server can, if it is at most 1 hour late. A reminder more than 1 hour late is not sent, and the task page shows it as missed. The limit is fixed, not a setting, and the notification itself also gives up after 1 hour if the phone cannot be reached (FR-019). Together with sending through the change queue (FR-025), this answers the roadmap's open question for feature 6.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Turn notifications on (Priority: P1)

Kari opens Settings on her Android phone. Under "Notifications" it says they are off on this device, with a button "Turn on notifications". She taps it, the phone asks whether Muni may send notifications, and she allows it. The settings now say notifications are on for this device. On her iPhone, in Safari, the same place explains that notifications need Muni on the home screen, and how to add it.

**Why this priority**: No reminder and no other notification reaches a device that has not turned notifications on (PWA-06). Every other story depends on this one.

**Independent Test**: On a fresh install on Android, open Settings and check that the phone has not asked about notifications. Tap the button, allow, and check the status. Repeat and deny, and check that the app explains how to allow notifications later. On an iPhone, check the text in Safari and the button in the app on the home screen.

**Acceptance Scenarios**:

1. **Given** a device where the user has not turned notifications on, **When** the app starts, opens a page or sets a reminder, **Then** the app never asks the phone for permission by itself (PWA-06).
2. **Given** the settings page, **When** it is shown, **Then** a "Notifications" section shows this device's status: on, off, blocked in the phone's or browser's settings, or not available here, with a short explanation for each (section 7.1).
3. **Given** notifications are off on this device, **When** the user taps "Turn on notifications" and allows it in the phone's question, **Then** this device gets the user's notifications from then on, and the status says on.
4. **Given** the phone's question, **When** the user denies it, or notifications were blocked before, **Then** the app says notifications are blocked, and how to allow them in the phone's or browser's settings. It does not ask again by itself.
5. **Given** an iPhone with Muni open in Safari, not added to the home screen, **When** the user opens the notifications section, **Then** it says that notifications on iPhone need Muni on the home screen, and shows how to add it, instead of the button (PWA-06).
6. **Given** notifications are on, **When** the user taps "Turn off notifications on this device", **Then** this device gets no more notifications from Muni, and the user's other devices are not affected.
7. **Given** the user sets a reminder on a device where notifications are off, **When** the reminder is saved, **Then** the app says that this device will not show it, with a button to turn notifications on, and tells whether another of the user's devices has them on.

---

### User Story 2 - Set a reminder and get it (Priority: P1)

On the task page of "Call the dentist", Kari taps "Remind me". A menu offers "Later today (13:00)", "Tomorrow (Wed 09:00)", "Next week (Mon 09:00)" and "Pick a date and time". She picks a date and time, today at 10:00. The task page now shows "Remind me at 10:00" with a bell, and the task's row in the list shows a small bell and "10:00". At 10:00 her phone, locked in her pocket, shows "Call the dentist" from Muni, with "Home" below it. She taps it, and Muni opens on the task.

**Why this priority**: Reminders are the reason for this feature (NO-01), and are named in the MVP (section 11 of the requirements).

**Independent Test**: With notifications on, set a reminder two minutes ahead on a task, close the app and lock the phone. Check that the notification arrives no earlier than the chosen time and at most 5 minutes after it, shows the task's title and list, and opens the task. Check that the same notification arrives on the user's second device with notifications on, and on no device of another member of the list.

**Acceptance Scenarios**:

1. **Given** a task page, **When** the user taps "Remind me", **Then** they can pick "Later today", "Tomorrow", "Next week" or "Pick a date and time", each showing the time it means (section 7.1).
2. **Given** "Pick a date and time", **When** the user picks a date and a time of day, **Then** the reminder is set for that moment in the device's local time. A time that has already passed cannot be saved.
3. **Given** a task with a reminder that has not been sent, **When** the task page shows it, **Then** it shows a bell, the date and time of the reminder, and a way to change or remove it.
4. **Given** a task with a reminder that has not been sent, **When** its row is shown in a list, My Day, Important or Planned, **Then** the row shows a bell and the reminder's time, visible only to the user who set it.
5. **Given** a reminder whose time has come, **When** the user's device with notifications on is online, **Then** a notification shows the task's title, and below it the list's name, at the earliest at the chosen time and at the latest 5 minutes after it, also when the phone is locked and Muni is closed (NO-01).
6. **Given** a notification from a reminder, **When** the user taps it, **Then** Muni opens on that task's page, or comes to the front on it if it was open.
7. **Given** a user with notifications on on several devices, **When** a reminder is due, **Then** each of those devices shows it.
8. **Given** a reminder has been sent, **When** the task page is shown, **Then** it shows that the reminder was at that time, and the bell is gone from the row. The user can set a new reminder.
9. **Given** the new-task field at the bottom of a list, **When** the user taps its "Remind me" shortcut, **Then** they can pick a reminder for the new task in the same way, before the task is added (UX-02).

---

### User Story 3 - Change or remove a reminder, or finish first (Priority: P1)

Kari calls the dentist at 09:30, before the reminder. She ticks the task, and at 10:00 nothing arrives. Later she sets a reminder on "Book flights" for Friday, then moves it to Thursday. On Thursday only one notification arrives, at the new time.

**Why this priority**: A reminder for a task that is done, deleted or moved is noise, and teaches the user to ignore Muni's notifications.

**Independent Test**: Set reminders a few minutes ahead on four tasks. Complete one, delete one, move one's time, and remove one's reminder. Check that only the moved one arrives, at its new time. Do the same with the changes made offline, and the device online again before the time.

**Acceptance Scenarios**:

1. **Given** a task with a reminder, **When** the user changes the time, **Then** the reminder is sent at the new time only.
2. **Given** a task with a reminder, **When** the user removes the reminder, **Then** no notification is sent for it.
3. **Given** a task with a reminder, **When** the task is completed before the time, by the user or by another member, **Then** no notification is sent. **When** it is marked incomplete again before the time, **Then** the reminder is sent as set.
4. **Given** a task with a reminder, **When** the task or its list is deleted, or the user leaves the list or is removed from it, before the time, **Then** no notification is sent.
5. **Given** a reminder set, changed or removed on one of the user's devices, **When** the user's other devices are online, **Then** they show the change within 2 seconds while open, or at the next sync (CO-01).
6. **Given** two members of a shared list who each set a reminder on the same task, **When** their times come, **Then** each gets their own reminder, and neither sees or can change the other's (AC-04, ADR-009).

---

### User Story 4 - Reminders set without a connection (Priority: P2)

On the underground, without a signal, Kari sets a reminder on "Buy a birthday card" for 17:00. The task page shows the reminder at once. When the phone reaches a connection at the next station, the reminder goes to the server, and at 17:00 the notification arrives.

**Why this priority**: Everything else in Muni works offline (ADR-011, MD-09). A reminder is sent by the server, so it cannot arrive until the server knows of it, but setting it must work offline like any change. This answers the roadmap's open question for feature 6.

**Independent Test**: Put a phone in airplane mode. Set, change and remove reminders on three tasks. Check that the task pages and rows show them at once, and that the waiting changes count in the sync status. Turn the connection on before the reminders are due, and check that only the expected one arrives, on time, and that a second device of the user shows the same reminders.

**Acceptance Scenarios**:

1. **Given** the device is offline, **When** the user sets, changes or removes a reminder, **Then** it shows at once on the device, is kept in the device's queue of waiting changes, and is sent when the connection returns, like every other change (ADR-011, PWA-03).
2. **Given** a reminder set offline, **When** the device is online again before the reminder's time, **Then** the reminder is sent on time as if it had been set online.
3. **Given** a reminder set offline, **When** the device is still offline at the reminder's time, **Then** the app makes clear on the task page that the reminder has not reached the server, and the reminder is sent when the device syncs if it is then at most 1 hour late, and is otherwise shown as missed (FR-019).
4. **Given** reminders waiting to be sent to the server, **When** settings show the sync status, **Then** they count among the changes waiting (UX-07).
5. **Given** two of the user's devices change the same reminder while offline, **When** both have synced, **Then** both show the change that reached the server last (CO-02), and at most one notification is sent for it.

---

### User Story 5 - Told when a list is taken away (Priority: P2)

Ola is a member of Anna's "Holiday packing" list. Anna removes him. His phone, in his pocket, shows "You no longer have access to Holiday packing". When Anna later deletes "Book club", every member gets "Book club was deleted by its owner".

**Why this priority**: NO-02 is a Must. Without it, a removed member only learns of it the next time they open the app and find the list gone (feature 4 User Story 3).

**Independent Test**: With two users, both with notifications on, have the owner remove the other from a shared list, and check the notification on the removed member's devices, with the app closed. Have the owner delete a shared list, and check that every other member gets a notification, and the owner none. Have a member leave a list, and check that nobody gets a notification.

**Acceptance Scenarios**:

1. **Given** a member of a shared list with notifications on, **When** the owner removes them, **Then** their devices show a notification that says they no longer have access to the list, with the list's name (NO-02, SH-06).
2. **Given** a shared list, **When** the owner deletes it, **Then** every other member gets a notification that the list was deleted, with its name. The owner gets none.
3. **Given** a member who leaves a list themselves, **When** they leave, **Then** nobody gets a notification (SH-07).
4. **Given** a notification about a removed or deleted list, **When** the user taps it, **Then** Muni opens on the home page, and the list is no longer there after the sync.
5. **Given** the user is added to a list, **When** that happens, **Then** no notification is sent in this feature: in the MVP the user joins by their own choice, through an invitation link (FR-024).

---

### Edge Cases

- **The phone is offline at the reminder's time**: the reminder is sent as usual, and the service that delivers notifications holds it until 1 hour after the reminder's time, or at least 1 minute after it was sent, and delivers it when the phone is online again. If the phone is not online by then, it is lost. This is the limit NO-01 accepts.
- **Notifications blocked in the phone's settings after they were turned on**: the device shows nothing, and the settings page shows "blocked" the next time it is opened.
- **A device that no longer accepts notifications** (the app was uninstalled, the browser's data was cleared, or permission was taken away): the server stops sending to it once the delivering service says so, and the user's other devices are not affected.
- **Signing out**: the device stops getting the user's notifications. **Another user signs in on the same device**: they get only their own notifications, after turning them on.
- **The account is deleted** (AC-05): the user's reminders and devices for notifications are deleted with it, and no notification is sent afterwards.
- **Daylight saving time**: a reminder is a moment chosen in the device's local time. A reminder set for 09:00 tomorrow arrives at 09:00 tomorrow by the clock, also over a change to or from summer time.
- **The user's devices are in different time zones**: the reminder is one moment in time, shown on each device in that device's local time.
- **A reminder in the hour that does not exist** when the clocks go forward (02:00–03:00 on the night summer time starts) cannot be picked; one in the hour that happens twice is sent the first time.
- **A completed task with a reminder from earlier**: the reminder stays on the task, unsent, while the task is completed. If its time passes while the task is completed, it is not sent, and marking the task incomplete afterwards does not send it.
- **The task's title or list is renamed before the reminder**: the notification shows the title and list name at the time it is sent.
- **The user is removed from the list and joins it again later**: reminders from before are not sent and do not come back.
- **Many reminders at the same time**, for example at 09:00, the time of "Tomorrow" and "Next week": each is sent, all within the 5 minutes, without slowing the app for users who are using it.
- **A deployment or restart when reminders fall due**: the reminders are sent as soon as the new server is running, since they are less than 1 hour late, and none is sent twice (FR-017).
- **A reminder on a task in My Day, Important or Planned**: the same reminder, shown on the row there too. Tapping the notification opens the task page, and back goes to the home page.
- **A task title that is long**: the notification shows as much of it as the phone allows.
- **A device on an older version of the app**: it keeps working, does not show reminders, and nothing it does removes them.
- **The removed member is offline**: the notification arrives when the phone is online again, as for reminders; the list is removed from the device at the next sync, as in feature 4.
- **The owner removes a member who has turned notifications off**: nothing is shown on their devices; they learn of it in the app, as in feature 4.

## Requirements *(mandatory)*

### Functional Requirements

**Turning notifications on**

- **FR-001**: The app MUST ask the phone or browser for permission to show notifications only when the user taps a button for it, and never on start, on opening a page, or when a reminder is set (PWA-06).
- **FR-002**: The settings page MUST have a "Notifications" section that shows the status on this device (on, off, blocked, or not available), explains each, and offers to turn notifications on or off on this device. Turning them on or off on one device MUST NOT change the user's other devices.
- **FR-003**: When notifications are blocked, the app MUST say so and explain how to allow them in the phone's or browser's settings, and MUST NOT ask again by itself.
- **FR-004**: On an iPhone or iPad where Muni is not added to the home screen, the section MUST say that notifications need Muni on the home screen and show how to add it, in place of the button (PWA-06).
- **FR-005**: When the user saves a reminder on a device where notifications are not on, the app MUST say that this device will not show it, MUST offer the button from FR-002, and MUST say whether another of the user's devices has notifications on.
- **FR-006**: Turning notifications on MUST need a connection, and the app MUST say so when offline.

**Reminders**

- **FR-007**: The user MUST be able to set one reminder, a date and a time of day, on any task in a list they are a member of, from the task page (section 7.1, NO-01).
- **FR-008**: "Remind me" MUST offer "Later today", "Tomorrow" at 09:00, "Next week" on Monday at 09:00, and "Pick a date and time", each with the date or time it means written out in the user's language. "Later today" MUST NOT be offered when it would fall after midnight. A time that has passed MUST NOT be saved.
- **FR-009**: The new-task field at the bottom of a list MUST have a "Remind me" shortcut next to the due date shortcut, which sets a reminder on the new task in the same way (UX-02, feature 3 FR-020).
- **FR-010**: The task page MUST show a set reminder with a bell and its date and time, and MUST let the user change or remove it. Once sent, the task page MUST show that the reminder was at that time.
- **FR-011**: A task's row, in a list, in My Day, in Important and in Planned, MUST show a bell and the time of the user's own unsent reminder. Its name for the screen reader MUST include "Reminder" and the time.
- **FR-012**: A reminder MUST be personal. Only the user who set it MUST be able to see, change or get it. The server MUST NOT send it, or the fact that it exists, to anyone else, including other members, the list's owner and the administrator, in data, live updates or the list as text (AC-04, ADR-009). Setting, changing or removing a reminder MUST NOT change the task or its "last changed" time.
- **FR-013**: Every request and live message about reminders and devices for notifications MUST go through the shared access layer. A user MUST be able to set a reminder only on a task in a list they are a member of, and MUST only ever read and change their own reminders and devices (ADR-009).

**Sending reminders**

- **FR-014**: When a reminder's time comes, the server MUST send a notification to every device where the user has notifications on, at the earliest at the chosen time and at the latest 5 minutes after it (NO-01).
- **FR-015**: The notification MUST show the task's title, and the list's name, as they are when it is sent. Tapping it MUST open the app on that task's page.
- **FR-016**: A reminder MUST NOT be sent when, at its time, the task is completed or deleted, its list is deleted, or the user is no longer a member of the list.
- **FR-017**: A reminder MUST be sent at most once to each device, also when it was changed on several devices, or when the server restarts or is deployed around its time.
- **FR-018**: Reminders MUST be sent when nobody uses the app, without anything running on the phone. The always-running server MUST itself check for due reminders, at least once a minute, without a new service, job or Azure resource (HO-04, ADR-023, ADR-026). Only the instance that writes the database MUST send them (ADR-022).
- **FR-019**: A reminder that reaches the server after its time, or falls due while the server is down, MUST be sent as soon as the server can, if it is at most 1 hour late. A reminder more than 1 hour late MUST NOT be sent, and the task page MUST show it as missed. A notification MUST carry a lifetime that ends 1 hour after the reminder's time, but at least 1 minute after it is sent, so that the delivering service drops it rather than delivering it later.

**Notifications about lists**

- **FR-020**: When the owner removes a member from a list, the removed user MUST get a notification on their devices with notifications on, saying they no longer have access to the list, with its name (NO-02, SH-06).
- **FR-021**: When the owner deletes a list that has other members, each of them MUST get a notification that the list was deleted, with its name. The owner MUST get none.
- **FR-022**: Leaving a list (SH-07), transferring ownership, and the list being handed over when the owner deletes their account (AC-05) MUST NOT send a notification in this feature.
- **FR-023**: Tapping a notification about a list MUST open the app on the home page.
- **FR-024**: Joining a list through an invitation link MUST NOT send a notification. The notification for being added to a list comes with SH-08 (NO-02, see Clarifications).

**Offline and sync**

- **FR-025**: Setting, changing and removing a reminder MUST work offline like every change in feature 3: saved on the device at once, kept in the change queue, and sent when the connection returns (ADR-011, PWA-03). This answers the roadmap's open question for feature 6.
- **FR-026**: The user's reminders MUST be in the device's copy, so the task page and rows show them when the app is started offline, and MUST sync between the user's own devices within 2 seconds while both are open and online (CO-01, feature 4).
- **FR-027**: When two of the user's devices change the same reminder, the change that reaches the server last MUST win (CO-02).
- **FR-028**: When a reminder's time passes and the device still has the reminder waiting in its queue, the task page MUST show that the reminder had not reached the server.
- **FR-029**: Waiting reminder changes MUST count among the changes waiting in the sync status (UX-07).

**Devices, signing out and deleting the account**

- **FR-030**: Signing out on a device MUST stop that device from getting the user's notifications. Another user who signs in on it MUST get only their own, after turning them on.
- **FR-031**: The server MUST stop sending to a device when the service that delivers its notifications says it no longer accepts them.
- **FR-032**: When the account is deleted (AC-05), the user's reminders and devices for notifications MUST be deleted, and no notification MUST be sent to them afterwards.

**Privacy, accessibility, language and logging**

- **FR-033**: The content of a notification (the task's title and the list's name) MUST be readable only by the user's device, not by the services that deliver it.
- **FR-034**: Logs, traces and metrics MUST NOT contain task titles, list names, reminder times tied to a user, or the addresses of devices that get notifications (ADR-014, OB-02).
- **FR-035**: The reminder controls, the notifications section in settings and the shortcut in the new-task field MUST meet WCAG 2.1 AA (NF-15, NF-16), work in light and dark mode (NF-17), and be usable with VoiceOver, TalkBack and a keyboard. Picking a date and a time MUST be possible without dragging. Each icon control MUST have a name and a touch target of at least 44 by 44 pixels (UX-14). The bell icon MUST follow UX-15.
- **FR-036**: Every text the user sees in this feature, including the notifications, MUST exist in Norwegian (Bokmål) and English (NF-18). A notification MUST be in the language the user chose in settings, or, when they have chosen none, in the language of the device that turned notifications on. Dates and times MUST be written for that language.
- **FR-037**: The keys the server uses to send notifications MUST be set through configuration and kept out of the repo, and every new setting MUST be in `.env.example` (ADR-015). An installation without them MUST run, with the notifications section saying that notifications are not set up on this server.

**Unchanged**

- **FR-038**: Every function from features 2, 3, 3b, 4 and 5 MUST keep working as before. A reminder does not change the task's due date, and does not put the task in My Day, Important or Planned.

### Key Entities

- **Reminder**: one user's reminder on one task: the task, the user, the moment it is for, when it was sent, and whether it was removed. Personal (FR-012). At most one per user and task. Matches Reminder in section 10 of the requirements. Like My Day entries, it syncs only to the user's own devices, and is kept marked as removed rather than deleted, so the other devices learn of it (ADR-011).
- **Device for notifications**: one browser or installed app on one device where a user has turned notifications on, with what the server needs to reach it. Belongs to one user. Matches PushSubscription in section 10 of the requirements. Never shown to other users or logged.
- **Notification**: not stored. What the user's device shows: a reminder (FR-014), or a list taken away (FR-020, FR-021).
- **Task, List and Membership**: from features 3 and 4. Decide which tasks a user may set reminders on, and whether a reminder is still sent.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With notifications on and the phone online, 100% of reminders arrive no earlier than the chosen time and at most 5 minutes after it, also with the phone locked and the app closed.
- **SC-002**: 0 notifications are sent for reminders on tasks that were completed, deleted, or in lists the user had lost, before the reminder's time; and 0 reminders arrive twice on the same device.
- **SC-003**: From the task page, a reminder for tomorrow morning is set in 2 taps, and one for a chosen date and time in under 20 seconds.
- **SC-004**: Turning notifications on from the settings page takes at most 2 taps plus the phone's own question.
- **SC-005**: 0 of the server's answers, live messages and notifications to another user, including members and owners of shared lists and the administrator, reveal a user's reminders.
- **SC-006**: A removed member, and every other member of a deleted list, with notifications on and online, get the notification within 1 minute.
- **SC-007**: In a fresh install, the phone's question about notifications appears 0 times before the user taps the button for it.
- **SC-008**: With the device offline, setting, changing and removing reminders succeed 100% of the time, and are on the user's other devices within 2 seconds after the connection returns, while both are open.
- **SC-009**: The settings page, the task page with a reminder, and the new-task field with the shortcut have no WCAG 2.1 AA failures in an automated check, in both languages and both themes.
- **SC-010**: 100% of the texts the user sees in this feature, including notifications, exist in both Norwegian (Bokmål) and English.
- **SC-011**: The running cost of the installation rises by no more than NOK 10 a month with this feature, and stays within the budget of HO-06.
- **SC-012**: The checks in this spec pass on the main installation with an Android phone and an iPhone with Muni on the home screen.

## Assumptions

- **Reminders are personal**, as section 10 of the requirements has it (Reminder has a user). In a shared list, each member sets their own, and nobody else is told. This matches My Day (MD-06).
- **One reminder per user and task**, as in Microsoft To Do. Repeating reminders and repeating tasks are not in the requirements.
- **The quick picks follow Microsoft To Do**: "Later today" is the next whole hour at least 3 hours ahead; "Tomorrow" and "Next week" are at 09:00, and "Next week" is the coming Monday. The times are not settings. The plan may adjust "Later today" after trying it, as long as the time is shown before it is picked.
- **A reminder is separate from the due date**, as in To Do: setting one does not set the other, and Planned still shows only tasks with a due date (feature 5 FR-033). Feature 3's due date stays a date without a time.
- **The notification shows the task's title and the list's name.** Web push encrypts the content for the receiving device, so the services that deliver it cannot read it (FR-033); the server does not log it (ADR-014).
- **Notifications go to every device where the user turned them on**, not only the one where the reminder was set. Each device is turned on and off by itself.
- **Sent reminders stay on the task**, shown as past on the task page, until the user sets a new one or removes it. They are deleted with the task, the list or the account.
- **The metrics for failed and late notifications** (OB-05) come in feature 8. With no scheduled job, OB-08 now asks for an alert when reminders are sent late or the server stops checking for them (ADR-026); feature 8 builds it. This feature logs failures without personal data, so feature 8 can build on them.
- **An iPhone needs Muni on the home screen** for notifications (iOS 16.4 or newer). The install prompt and guide are improved in feature 8 (PWA-01, PWA-05); this feature shows a short explanation where notifications are turned on.
- **Delivery depends on the phone's and browser's own push service** (Google, Apple, Mozilla, Microsoft). Muni needs no Apple Developer account and no Firebase project (section 9 of the requirements). Battery savers on some Android phones may delay notifications; that is outside Muni's control.
- **NO-02 for a deleted list**: a member whose list is deleted by the owner loses it just as a removed member does, so they are told the same way. Leaving a list, done by the user themselves, sends nothing.
- **Not in this feature**: notifications about changes (NO-04, NO-05), assigned tasks (NO-03, CO-04), a daily summary (UX-12), buttons in the notification (NO-06), recognizing times in the text (UX-11), a notification to the administrator about new users (AD-06), the app icon badge (PWA-08), and adding a user directly by email (SH-08).
