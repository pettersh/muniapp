# Feature Specification: UX update, closer to Microsoft To Do

**Feature Branch**: None. Work happens on `main` (ADR-017).

**Created**: 2026-12-14

**Status**: Draft

**Input**: User description: "feature 3b: UX update, closer to Microsoft To Do". Roadmap feature 3b, from the requirement changes of 2026-12-14.

**Covers**: UX-14, UX-15, UX-16, UX-17, UX-18, UX-19, and the changes of 2026-12-14 to TA-01 (new tasks at the top), TA-04 (no undo), AC-01 and AC-04 (profile picture) (see [requirements](../../docs/requirements.md) and [roadmap](../../docs/roadmap.md)).

**Relies on**: ADR-007, ADR-010, ADR-011, ADR-014, ADR-025

## Overview

Muni's screens were built in features 2 and 3 with text buttons, a large title and a greeting on the home page, a "Back" link with text, and two lines for each list. The project owner uses Microsoft To Do every day and wants Muni to feel the same in the hand: compact, quiet and driven by icons.

This feature reworks the existing screens, without adding new functions:

- **The home page** gets a profile header with the user's picture, name and email address. Tapping it opens a menu with Settings, and the admin page for the administrator. Each list takes one line, with its number of open tasks on the right.
- **Actions become icons**, in the style of Microsoft To Do, each with a name for screen readers.
- **Going back** is a left-pointing arrow at the top left.
- **Text is more compact** on phones.
- **New tasks** go to the top of the list.
- **Deleting a task** can no longer be undone. "Confirm before deleting" still asks first, and is on by default.

The picture comes from the user's Microsoft account, and only the user sees it (ADR-025).

Feature 4 (sharing) is built after this feature, so its new screens follow the same style from the start.

## Clarifications

### Session 2026-12-14

- Q: Should a changed task title on the task page save by itself, or keep the "Save" button? → A: Save by itself when the field loses focus, on Enter, or on going back. An empty title is not saved, and the old title comes back (FR-026).
- Q: Are the text sizes in FR-010 the right targets for a phone at the default text size? → A: Yes, as listed: 15–16 px ordinary text, 16 px list names, 17–18 px display name, at most 24 px list title, 13–14 px secondary text (FR-010).
- Q: After the first deploy, the project owner compared the new-list dialog and the list page with Microsoft To Do on Android and asked to align them further. What changes? → A: The list title moves into the bar between the arrow and the menu, and the menu is a vertical "more" icon. Tasks become cards. The input becomes a card with an empty circle and an arrow button, with a "Set due date" chip below it while the field is in use. The new-list dialog gets a row of color circles, an underlined name field and flat text buttons with Cancel first (FR-027 to FR-030). Emoji or pictures for lists, the sharing icon in the header (feature 4), and the "Remind me" and "Repeat" chips (feature 6 and later) are left out.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A home page like To Do (Priority: P1)

Kari opens Muni. At the top she sees her own picture, her name and her email address, with no large title or greeting. Below are her lists, one line each: a list icon in the list's color, the name, and the number of open tasks on the right, "42" for Groceries and nothing for a list with no open tasks. "New list" sits at the bottom, with a plus icon. She taps her name, and a menu opens with "Settings". As the administrator, she also sees "Admin".

**Why this priority**: The home page is the first thing every user sees, every time (UX-16, UX-19), and settings and the admin page are now reached only through the profile menu.

**Independent Test**: Sign in as a user with a picture at Microsoft and five lists, one of them with no open tasks. Check the header, each list's single line and count, and "New list" at the bottom. Open the profile menu and reach settings. Sign in as the administrator and reach the admin page the same way.

**Acceptance Scenarios**:

1. **Given** a signed-in user, **When** the home page opens, **Then** the header shows their profile picture, display name and email address, and no large app title or greeting (UX-16).
2. **Given** a user with no picture at Microsoft, **When** the home page opens, **Then** the header shows a circle with their initials in place of the picture.
3. **Given** a user with lists, **When** the home page shows them, **Then** each list takes one line: a list icon in the list's color, the list's name, and the number of open tasks right-aligned on the same line (UX-19, L-03).
4. **Given** a list with no open tasks, **When** it is shown, **Then** no number is shown on its line.
5. **Given** a list name too long for one line, **When** it is shown, **Then** the name is cut with an ellipsis, the count stays visible, and the full name is still read by the screen reader.
6. **Given** the home page, **When** the user taps the profile header, **Then** a menu opens with "Settings", and for the administrator also "Admin". The menu can be closed with a close icon, the device's back button, or Escape (UX-16, NF-03).
7. **Given** a user who is not the administrator, **When** the profile menu is open, **Then** it shows no "Admin" item.
8. **Given** the home page, **When** it is shown, **Then** "New list" is at the bottom of the list of lists, with a plus icon and its label.
9. **Given** the app is offline, **When** the home page opens, **Then** the header still shows the picture, name and email address as they were the last time the app was online.

---

### User Story 2 - Icons, a back arrow and compact text (Priority: P1)

On the list page, Ola sees a left-pointing arrow at the top left, where "Back to home" used to be, and taps it to go back. On the task page he deletes a task with a trash icon. Everything feels tighter: more tasks fit on the screen, and the text is the same size as in To Do. When he turns on the largest text size on his phone, Muni's text grows with it.

**Why this priority**: Icons, the back arrow and compact text apply to every screen (UX-14, UX-15, UX-17, UX-18). The app does not look like To Do without them.

**Independent Test**: Open each screen (home, list, task, settings, admin, sign-in) on a phone, and check that actions in headers and rows are icons, that each icon is read by the screen reader with a name, that "back" is an arrow without text, and that text sizes match the targets in FR-010. Turn on the largest system text size and check that text grows, without cut-off or overlapping text.

**Acceptance Scenarios**:

1. **Given** any screen below the home page, **When** it is shown, **Then** the top left has a left-pointing arrow without text, which goes back to the screen before. The device's back button does the same (UX-17, NF-03).
2. **Given** the arrow, **When** a screen reader reaches it, **Then** it is read as "Back" (FR-012).
3. **Given** a header or a task row, **When** it offers an action such as the list menu, the task's menu, deleting a task or setting a due date, **Then** the action is an icon without text (UX-14).
4. **Given** any icon that is a control, **When** a screen reader reaches it, **Then** it reads the control's name, and the control's touch target is at least 44 by 44 pixels (UX-14, NF-16).
5. **Given** a dialog that asks the user to confirm or cancel, such as deleting a list, **When** it is shown, **Then** its buttons keep their text, so the choice cannot be misread.
6. **Given** a phone at the default system text size, **When** any screen is shown, **Then** the text sizes match FR-010 (UX-18).
7. **Given** the largest system text size, **When** any screen is shown, **Then** all text grows with it, and nothing is cut off or overlaps (NF-15).
8. **Given** the icons, **When** they are compared with Microsoft To Do, **Then** they use the same kinds of symbols (UX-15). For example, a list icon for lists, a plus for new items, a star for important, a calendar for due dates, a trash can for delete, three dots for a menu, a gear for settings, and a left arrow for back.

---

### User Story 3 - New tasks at the top (Priority: P2)

In the store, Kari types "Coffee" in the input field at the bottom of "Groceries" and presses Enter. "Coffee" appears at the top of the list, where she sees it at once, as in To Do. The input field stays at the bottom, ready for the next one.

**Why this priority**: TA-01 was changed so that new tasks go to the top. It changes where tasks land, not whether they can be added.

**Independent Test**: In a list sorted manually with three tasks, add two tasks with Enter between them. See the last one added at the top, the one before it second, and the three older tasks below in their old order. Reload, and check the same order on a second device.

**Acceptance Scenarios**:

1. **Given** a list sorted manually, **When** the user adds a task, **Then** it is placed at the top of the incomplete tasks, above every existing task (TA-01).
2. **Given** the user adds several tasks in a row, **When** they look at the list, **Then** the newest is at the top, and the others follow in the reverse order they were added.
3. **Given** a list sorted alphabetically, by due date or with important tasks first, **When** the user adds a task, **Then** it takes its place by that sort, as before.
4. **Given** the user adds a task, **When** it is placed at the top, **Then** the input field stays at the bottom, empty and with the focus (UX-02), and the list scrolls so the new task can be seen.
5. **Given** a task added offline on one device, **When** both devices have synced, **Then** it is at the top on both.

---

### User Story 4 - Deleting without undo (Priority: P2)

Ola deletes a task from its menu. "Confirm before deleting" is on, so the app asks first; he confirms, and the task is gone. No "Undo" message appears. Later he turns the setting off, and a task he deletes is gone at once.

**Why this priority**: TA-04 was changed to remove undo. The setting UX-08 now protects against mistakes.

**Independent Test**: With "Confirm before deleting" on, delete a task, and see the confirmation, then no undo message. Turn the setting off, delete again, and see the task gone at once with no message to undo. Check that the screen reader announces the deletion. On the task page, change a title and go back without tapping anything, and see the new title in the list.

**Acceptance Scenarios**:

1. **Given** "Confirm before deleting" is on, which is the default, **When** the user deletes a task, **Then** the app asks for confirmation first, and after confirming the task is deleted (UX-08).
2. **Given** a task is deleted, **When** it disappears, **Then** no message offers to undo the deletion (TA-04).
3. **Given** "Confirm before deleting" is off, **When** the user deletes a task, **Then** it is deleted at once, without a question.
4. **Given** a screen reader user deletes a task, **When** the task disappears, **Then** the screen reader announces that the task was deleted.
5. **Given** a device that had sent a task's deletion before this update, **When** it later receives an undo from a device on the older version, **Then** the server still applies it, so nothing is lost while devices update.
6. **Given** the task page, **When** the user changes the title and the field loses focus, they press Enter, or they go back, **Then** the new title is saved without a "Save" button. **When** they empty the title, **Then** it is not saved, the old title comes back, and the screen reader says why (FR-026).

---

### User Story 5 - My own picture (Priority: P3)

When Kari signs in, Microsoft asks her to allow Muni to read her profile. After that, her picture from Microsoft is shown in Muni's header. When she changes her picture at Microsoft, Muni shows the new one after her next sign-in. Her family, who share lists with her later, see her initials, not her picture.

**Why this priority**: The picture makes the header look like To Do, but the app works fully without it, and it needs a change to sign-in (ADR-025).

**Independent Test**: Sign in with a Microsoft account that has a picture, and see Microsoft ask for profile access, then the picture in the header. Sign in with an account without a picture, and see initials. Check that no other user can get the picture from the server.

**Acceptance Scenarios**:

1. **Given** a person signing in, **When** Microsoft shows what Muni asks for, **Then** it asks for name, email address and profile (AC-01).
2. **Given** a Microsoft account with a picture, **When** the user has signed in, **Then** their picture shows in the header (UX-16).
3. **Given** the user changes or removes their picture at Microsoft, **When** they next sign in, **Then** Muni shows the new picture, or initials.
4. **Given** a user signed in before this update, **When** they open the app, **Then** they see initials until their next sign-in, and are not signed out to get a picture.
5. **Given** another user, **When** they use the app or call the server, **Then** they can never get this user's picture (AC-04, ADR-025).
6. **Given** Microsoft cannot give the picture during sign-in, **When** the user signs in, **Then** the sign-in still succeeds, and the header shows initials.

---

### Edge Cases

- **Very long display names or email addresses** in the header: cut with an ellipsis on one line each; the screen reader reads them in full.
- **A picture that cannot be shown** (damaged or blocked): the header shows initials.
- **Signing out**: the stored picture is removed from the device, with the rest of the user's data (feature 3 FR-035).
- **Another user signs in on the same device**: the header shows the new user's picture, never the previous user's.
- **Many lists**: the home page scrolls; "New list" stays reachable at the bottom.
- **A list whose count is in the thousands**: the count is shown in full, and the name gets less room.
- **Right-to-left text in a list name**: shown as written, the count stays on the right in the app's layout.
- **The profile menu open when the device rotates or the keyboard opens**: it stays open and usable.
- **The keyboard focus**: when the profile menu closes, focus returns to the profile header. When the user goes back with the arrow, focus moves to the new screen's heading, as before.
- **Adding a task when the list is scrolled down**: the list scrolls to the top so the new task can be seen, without hiding the input field.
- **Leaving the task page while offline, or closing the app, with a changed title**: the title is saved on the device when the field loses focus or the user goes back, and synced later, as every change in feature 3. Closing the app while the field still has focus may lose that last edit.
- **Moving a task after adding at the top**: dragging and "Move up/Move down" work as before (TA-05).
- **Devices on the old and new version at once**: a task added on an old device goes to the bottom on that device, and syncs to the place it was given. Nothing breaks, and the next task added on a new device goes to the top.
- **The administrator loses the role** (configuration changed): "Admin" disappears from the profile menu at the next start, and the server refuses the admin page, as before (AD-01).
- **Large text with a long list name and a count**: the line grows taller and wraps the name before the count is hidden.

## Requirements *(mandatory)*

### Functional Requirements

**Home page and profile menu**

- **FR-001**: The home page MUST NOT show a large app title or a greeting. At the top, it MUST show a profile header with the user's profile picture, display name and email address, each on one line (UX-16).
- **FR-002**: When the user has no picture, or the picture cannot be shown, the header MUST show a circle with the user's initials in its place.
- **FR-003**: Tapping the profile header MUST open a menu with "Settings", and for the administrator also "Admin". Settings and the admin page MUST NOT be linked from elsewhere on the home page (UX-16).
- **FR-004**: The profile menu MUST close with a close icon, the device's back button, Escape, or by choosing an item. Focus MUST return to the profile header when it closes without a choice.
- **FR-005**: Each list on the home page MUST take one line: a list icon in the list's color, the list's name, and the number of open tasks right-aligned on the same line. When the list has no open tasks, no number MUST be shown (UX-19, L-03).
- **FR-006**: A list name that does not fit MUST be cut with an ellipsis, so that the count stays visible. The screen reader MUST read the full name and the count in words, such as "Groceries, 42 open tasks".
- **FR-007**: "New list" MUST sit at the bottom of the lists, with a plus icon and its label.
- **FR-008**: The header MUST show the picture, name and email address offline too, as they were the last time the app was online.

**Icons, back navigation and text**

- **FR-009**: Actions in screen headers and in task and list rows MUST be shown as icons without text, where the icon is clear (UX-14). This includes at least: the list menu, the task's menu, setting a due date, marking as important, deleting a task on the task page, adding a task, and going back. Buttons in dialogs that confirm or cancel MUST keep their text.
- **FR-010**: At the default system text size on a phone, text MUST be compact, close to Microsoft To Do (UX-18):
  - ordinary text and task titles 15–16 pixels;
  - list names on the home page 16 pixels;
  - the display name in the profile header 17–18 pixels;
  - the list's title on the list page at most 24 pixels;
  - secondary text, such as the email address, counts and due dates, 13–14 pixels.

  Every size MUST grow and shrink with the system text size (NF-15).
- **FR-011**: Every screen below the home page MUST show a left-pointing arrow without text at the top left, which goes back to the screen before (UX-17). The device's back button MUST do the same (NF-03).
- **FR-012**: Every icon that is a control MUST have a name the screen reader reads, such as "Back", "List menu" or "Delete task", and MUST have a touch target of at least 44 by 44 pixels (UX-14, NF-16). Icons MUST meet a contrast of at least 3:1 against their background in light and dark mode (NF-16, NF-17).
- **FR-013**: Icons MUST follow the style of Microsoft To Do (UX-15): thin outlined icons, with the same kinds of symbols for the same actions, from Microsoft's open Fluent UI System Icons (MIT license) or drawn in the same style. Muni MUST keep its own name, its own app icon and its own list colors.

**New tasks at the top**

- **FR-014**: In a list sorted manually, a new task MUST be placed above every existing incomplete task (TA-01). Placing a task MUST NOT change the stored place of the other tasks, as in feature 3. In the other sort orders, a new task MUST take its place by the sort.
- **FR-015**: After a task is added, the input field MUST stay at the bottom, empty and with the focus, and the list MUST scroll so the new task is visible (TA-01, UX-02).

**Deleting without undo**

- **FR-016**: Deleting a task MUST NOT offer undo (TA-04). When "Confirm before deleting" is on, deleting MUST ask first, as in feature 3 (UX-08). The screen reader MUST announce that the task was deleted.
- **FR-017**: The server MUST still accept an undo sent by a device on the previous version, so that nothing is lost while devices update.

**Profile picture**

- **FR-018**: Sign-in MUST ask the sign-in provider for the user's profile picture in addition to name and email address, and for nothing else (AC-01, ADR-025).
- **FR-019**: The picture MUST be fetched at each sign-in, so a changed or removed picture is followed at the next sign-in. If the picture cannot be fetched, the sign-in MUST still succeed, and the user MUST see initials.
- **FR-020**: Only the user themselves MUST be able to get their picture from the server. It MUST NOT be sent to other users, logged, or shown anywhere but the user's own profile header and settings (AC-04, ADR-025, OB-02).
- **FR-021**: Users signed in before this update MUST NOT be signed out to get a picture. They MUST see initials until their next sign-in.
- **FR-022**: The picture MUST be removed from the device when the user signs out or another user signs in (feature 3 FR-035). It MUST be deleted from the server with the account (AC-05, feature 4).

**Task page**

- **FR-026**: The task page MUST NOT have a "Save" button. A changed title MUST be saved when the field loses focus, when the user presses Enter, or when they go back. A title that is empty after trimming MUST NOT be saved; the field MUST show the old title again, and the screen reader MUST say why. The due date and the important mark save at once, as before.

**Closer to To Do (added 2026-12-14, after the first deploy)**

- **FR-027**: A list page MUST show the list's title in the bar at the top, between the back arrow and the list menu, in the list's color. The list menu MUST be a vertical "more" icon. Tasks MUST be shown as cards with an empty circle at the left and a star at the right, with as little space between them as To Do's cards (requirements, "List").
- **FR-028**: The field for new tasks MUST be a card with an empty circle, the field with the placeholder "Add a task", and an arrow button in the list's color that adds the task. Below the card, while the field has the focus, holds text or has a due date, a "Set due date" chip MUST set the due date, and then show the date. Its name for screen readers MUST contain its visible text. This is the one place where setting a due date has text next to its icon (FR-009).
- **FR-029**: The new-list dialog MUST offer the list colors as a row of circles, with the next color in turn chosen to begin with (FR-002 of feature 3, L-06). The chosen circle MUST be marked by a shape as well as by its color, and each circle MUST have the color's name for screen readers.
- **FR-030**: Dialogs MUST end with flat text buttons at the right, Cancel first and the main action last, as in To Do. The name field in the new-list and rename dialogs MUST be underlined, with its label kept.

**Unchanged**

- **FR-023**: Every function from features 2 and 3 MUST keep working as before, apart from the changes above: lists and tasks offline, sync, sorting, moving tasks, sharing as text, settings, sign-in and the admin page.

**Accessibility and language**

- **FR-024**: Every screen MUST still meet WCAG 2.1 AA (NF-15, NF-16), work in light and dark mode (NF-17), and be usable with VoiceOver, TalkBack and a keyboard.
- **FR-025**: Every new or changed text that the user sees, including the icons' names, the profile menu, and the screen reader's reading of list lines, MUST exist in Norwegian (Bokmål) and English (NF-18).

### Key Entities

- **User**: from feature 2. Gains a profile picture: a small image from the sign-in account, fetched at each sign-in, seen only by the user (ADR-025).
- **Task**: from feature 3. A new task's place in the manual order is now above the first task, instead of below the last.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On a phone at the default text size, the home page shows at least 10 lists on one screen, without scrolling, below the profile header.
- **SC-002**: On a phone at the default text size, a list page shows at least 30% more tasks on one screen than before this feature.
- **SC-003**: Settings are reached from the home page in 2 taps, and the admin page in 2 taps for the administrator.
- **SC-004**: 100% of icon controls have a name the screen reader reads, and a touch target of at least 44 by 44 pixels.
- **SC-005**: The home, list, task, settings, admin and sign-in pages have no WCAG 2.1 AA failures in an automated check, in both languages and both themes.
- **SC-006**: At the largest system text size, no text on any screen is cut off or overlaps, apart from list names, display names and email addresses cut with an ellipsis.
- **SC-007**: In a manually sorted list, 100% of tasks added on an updated device appear at the top, also after reload and on a second device.
- **SC-008**: No screen offers undo after a task is deleted.
- **SC-009**: 100% of requests by other users for a user's picture are refused, and a scan of the logs finds no picture data.
- **SC-010**: The project owner, comparing Muni's home and list pages side by side with Microsoft To Do on the same phone, judges them alike in layout, text size and icons.
- **SC-011**: 100% of the texts the user sees in this feature exist in both Norwegian (Bokmål) and English.

## Assumptions

- **No new functions.** This feature changes how existing screens look and two behaviors (TA-01, TA-04). My Day, the smart lists Important, Planned and Assigned to me (UX-10, CO-05), search (L-08), and the sharing icon on the home page (L-04, feature 4) are not added. Their places in the To Do layout are left free: the profile header has no search icon until search exists, because an icon that does nothing would be misleading.
- **Dialogs keep text.** Confirmations such as deleting a list keep "Delete" and "Cancel" as text, as To Do does, because a misread icon there would cost data.
- **"New list" keeps its label**, as in To Do, next to its plus icon.
- **Settings and admin keep their content.** Only how they are reached changes: through the profile menu. Signing out stays in settings. The profile menu has no items for adding or managing accounts, because several accounts in one app are deliberately left out (section 7.2 of the requirements).
- **Icons**: Microsoft publishes its Fluent UI System Icons under the MIT license, the same license as Muni (OS-01, OS-06). Using them or icons in their style gives Muni a To Do-like look without copying Microsoft's name, logo, app icon or colors.
- **Text sizes** are set for phones. On a wider screen the same sizes are used, since the app is designed for mobile (section 2 of the requirements).
- **The picture** follows ADR-025: fetched from Microsoft at 96 by 96 pixels at each sign-in, stored with the account, and shown only to the user. Microsoft asks every user for the extra permission once, at their next sign-in. Existing sessions last up to 90 days, so some users see initials for a while; nobody is signed out to speed that up.
- **The order key for tasks** from feature 3 already allows placing a task before the first one, so moving new tasks to the top changes no stored data, and devices on the old and new version can sync together.
- **Undo on the server** stays, so a device that has not yet been updated can still undo a deletion it made. The app itself no longer offers it.
- **Feature 4** is specified and planned already. Its new screens (members, invitation, delete account, the sharing control) follow this feature's style, and its spec says so.
