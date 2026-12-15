# Feature Specification: Admin page

**Feature Branch**: None. Work happens on `main` (ADR-017).

**Created**: 2026-12-15

**Status**: Draft

**Input**: User description: "Admin page" AD-02 to AD-05. Roadmap feature 7.

**Covers**: AD-01 (changed: a second page for the administrator), AD-02, AD-03, AD-04, AD-05, AD-07, AC-14 (see [requirements](../../docs/requirements.md) and [roadmap](../../docs/roadmap.md)). AD-04 builds blocking, which AC-14 describes; AC-14 and AD-07 were moved to Must for this (see Clarifications). The administrator's invitation to Muni (AD-10), first specified here, moved to feature 7b.

**Relies on**: ADR-009, ADR-010, ADR-011, ADR-013, ADR-014, ADR-022, ADR-023, ADR-024 (superseded by ADR-027), ADR-025, ADR-026, ADR-027

## Overview

Petter runs Muni for his family and a few friends. He opens Settings, taps "Admin", and sees everyone who has an account: name, email address, how they sign in, when they joined, when they were last active, how many lists they belong to, and whether they are active or blocked. At the top, the people who joined in the last 30 days stand out, each with how they got in: "Invited by Kari" or "On the allowlist".

A friend's phone is stolen, still signed in to Muni. Petter finds the friend on the admin page and taps "Block". At once, every device signed in to that account is signed out, and the account cannot sign in again. Nothing is deleted. A week later the friend has a new phone, Petter taps "Unblock", and the friend signs in and finds everything as it was.

The admin page shows people, never what they keep in Muni. It shows how many lists someone belongs to, but never a list's name, a task, or anything else written in a list (AD-05, ADR-027). The administrator still has no access to other people's lists.

Feature 4 put the allowlist on the admin page (AC-12, ADR-024). This feature places the users beside it, so that who is in, how they got in, and who may join are managed in one place.

Below "Admin" in the profile menu, a second page for the administrator, "Usage and health", shows how Muni is used, in counts and small charts: how many of the users were active this week, how many tasks were completed each day, how many use sharing, My Day and reminders, and which kinds of devices they use (AD-07). Like the admin page, it shows only totals.

The installation's health (AD-12) comes in feature 8, on the same Usage and health page. Making Muni invite-only, with the administrator's invitation to Muni, requests to join, a user limit and decision support (ADR-027), comes in feature 7b, which builds on this page. A log of rejected sign-ins (AD-08) is not in either.

## Clarifications

### Session 2026-12-15

- Q: AD-04 (block from the admin page) is Must, but AC-14 (blocking) is Should. Which priority applies? → A: Must. AC-14 is moved to the MVP to match AD-04, and blocking is built in this feature. This answers the roadmap's first open question for feature 7.
- Q: When a user is blocked, is ownership of their shared lists transferred to another member, as when an account is deleted (AC-05)? → A: No. The lists stay as they are, with the blocked user as owner, so that unblocking undoes the block completely. Members keep using the lists, but nobody can invite or remove members of a list whose owner is blocked until the owner is unblocked (FR-016). This answers the roadmap's second open question for feature 7 and the question in section 12 of the requirements.
- Q: Should it be possible to invite people to Muni without sharing a list? Who may, and how? → A: Yes, but only the administrator, with a one-time invitation link created on the admin page. It works like a list invitation (SH-02, SH-03), without a list. Ordinary users still bring people in only by sharing a list. AD-10 was added as a Must, and a waitlist was added as AD-11, a Could for a later version. This also answers the question in section 12 of the requirements about how the administrator invites under AC-13. Later the same day, ADR-027 made Muni invite-only, with requests to join approved by the administrator, and the invitation to Muni moved to feature 7b with the other ways in.
- Q: Which usage statistics should the admin page show? → A: Users, active and blocked; active users in the last day, 7 days and 30 days, also as a share of all users; lists, open tasks and completed tasks as plain numbers; tasks completed on each of the last 7 days; the share of users who use sharing, My Day and reminders; and signed-in devices by platform. Users, tasks completed, features and devices are shown as charts. AD-07 was moved to Must and narrowed to these figures. Its database size and last copy to Blob Storage moved to AD-12, the health section, in feature 8. Sign-ups are not repeated as a statistic, since the section of new users covers them (FR-006). Notifications turned on and trends over time are left out; history may come from Azure Monitor in feature 8.
- Q: Should the statistics be on the admin page or on a page of their own? → A: On a page of their own, called "Usage and health" ("Bruk og helse"), shown only to the administrator and reached from the profile menu below "Admin". The admin page is where the administrator acts on people (users, blocking, the allowlist, and in feature 7b requests to join and invitations); the new page is where they look at how Muni is used, and where the installation's health comes in feature 8 (AD-12). AD-01, AD-05, AD-07 and AD-12 were changed to match.

## User Scenarios & Testing *(mandatory)*

### Roles in this feature

- **Administrator**: the user set by email address in the installation's configuration (AC-11). Sees the admin page and the Usage and health page, and can block and unblock users.
- **User**: anyone else with an account. Never sees the admin page, the Usage and health page or their data (AD-01).
- **Blocked user**: a user the administrator has blocked. Cannot sign in, and has no signed-in devices.

### User Story 1 - See who uses the app (Priority: P1)

The administrator opens the admin page and sees a list of every user with an account. Each row shows the user's name, email address, sign-in method (Microsoft), the date they signed up, when they were last active, the number of lists they belong to, and whether they are active or blocked. The administrator is on the list too, marked as the administrator.

**Why this priority**: AD-02 is the core of the admin page. Without it the administrator cannot see who has access to their installation, and cannot pick someone to block.

**Independent Test**: With three users, one of whom belongs to two lists (one shared), open the admin page as the administrator and check every column for each user against what is known. Open the page's data as an ordinary user and check that the server refuses.

**Acceptance Scenarios**:

1. **Given** the administrator on the admin page, **When** it loads, **Then** it shows every user with an account, with name, email address, sign-in method, sign-up date, last active, the number of lists they belong to, and status, active or blocked (AD-02).
2. **Given** a user who belongs to two lists of their own and one list shared with them, **When** the admin page shows them, **Then** the number of lists is 3. Deleted lists and lists they have left or been removed from are not counted.
3. **Given** a user who has never been active since they signed up, or whose last activity is unknown, **When** their row is shown, **Then** "last active" says so, rather than showing a wrong date.
4. **Given** the list of users, **When** it is shown, **Then** it is sorted with the most recent sign-up first, and the administrator can also sort it by name and by last active.
5. **Given** a deleted account (AC-05), **When** the admin page is shown, **Then** the deleted account is not in the list, because its personal data is gone.
6. **Given** a user who is not the administrator, **When** they request the admin page or its data, **Then** the server refuses on every request, also from outside the app (AD-01, ADR-009).
7. **Given** a user's row, **When** it is shown, **Then** it shows the user's initials, not their profile picture, because only the user sees the picture (AC-04, ADR-025).

---

### User Story 2 - See new sign-ups and how each user got in (Priority: P1)

At the top of the admin page, a section "New in the last 30 days" lists the users who signed up in that time, newest first, each with how they got in: "Invited by Kari", "On the allowlist", or "Administrator". The same information is shown for every user in the full list.

**Why this priority**: AD-03 is a Must. The administrator needs to see who brought whom in, so that the circle stays known. Until feature 7b, any owner's list invitation can create an account (SH-02 as built in feature 4); after it, the same section shows who backed each approved request.

**Independent Test**: Have one user join through an invitation from another, one through the allowlist, and one more than 30 days ago (set up in test data). Check that the section shows the first two with the right way in and the right inviter, and not the third, and that the full list shows the way in for all three.

**Acceptance Scenarios**:

1. **Given** users who signed up in the last 30 days, **When** the admin page is shown, **Then** a section lists them, newest first, with their sign-up date and how they got in (AD-03).
2. **Given** a user who got in through an invitation link, **When** they are shown, **Then** it says they were invited, and by whom, by the inviter's display name as it is now.
3. **Given** a user who got in because their email address was on the allowlist, **When** they are shown, **Then** it says they got in through the allowlist.
4. **Given** the administrator's own account, **When** it is shown, **Then** it says it got in as the administrator (AC-11).
5. **Given** a user who was invited by someone whose account has since been deleted, **When** they are shown, **Then** it says they were invited by a deleted user, without the deleted user's name.
6. **Given** no user signed up in the last 30 days, **When** the admin page is shown, **Then** the section says there are no new users in the last 30 days.
7. **Given** the section of new users, **When** it is shown, **Then** it shows the number of new users in the last 30 days.

---

### User Story 3 - Block and unblock a user (Priority: P1)

The administrator taps "Block" on a user's row. A question explains what blocking does: the user is signed out on every device at once, cannot sign in again, and nothing of theirs is deleted. The administrator confirms, and the row says "Blocked". Later the administrator taps "Unblock", and the user can sign in again and finds their lists and tasks as they were.

**Why this priority**: AD-04 is a Must. It is the administrator's only tool when an account is misused or a device is lost, short of deleting data.

**Independent Test**: With a user signed in on two browsers, one of them with a list page open, block the user from the admin page. Check that both browsers are signed out within seconds, that signing in again is refused with a message that the account is blocked, and that their lists are still there for the other members. Unblock, sign in, and check that everything is as before.

**Acceptance Scenarios**:

1. **Given** an active user on the admin page, **When** the administrator taps "Block", **Then** they are asked to confirm, with an explanation of what blocking does and that it can be undone (AD-04).
2. **Given** the administrator confirms, **When** the user is blocked, **Then** every session of the user ends at once, on every device: open pages are signed out within a few seconds while online, and every other device is signed out at its next request (AC-14).
3. **Given** a blocked user, **When** they try to sign in, **Then** they are told that their account is blocked and that they can contact the administrator, and they are not signed in. No new account is created for them, even if their address is on the allowlist or they come from an invitation.
4. **Given** a blocked user, **When** they were blocked, **Then** none of their lists, tasks, memberships, My Day, reminders or settings are deleted (AC-14).
5. **Given** a blocked user, **When** their reminders fall due, or something happens that would send them a notification, **Then** nothing is sent to their devices.
6. **Given** a blocked user, **When** the admin page is shown, **Then** their status says "Blocked", with when they were blocked.
7. **Given** a blocked user, **When** the administrator taps "Unblock", **Then** the user can sign in again at once, and finds their lists, tasks and settings as they were, with the changes others made in shared lists meanwhile. Reminders that fell due while they were blocked are not sent afterwards.
8. **Given** the administrator's own row, **When** it is shown, **Then** it has no "Block" button, and the server refuses a request to block the administrator (AC-11).
9. **Given** a user who is not the administrator, **When** they request to block or unblock anyone, **Then** the server refuses (AD-01, ADR-009).
10. **Given** a shared list where the blocked user is a member, **When** the other members use the list, **Then** they keep using it as before, and the blocked user still shows as a member.
11. **Given** a shared list owned by the blocked user, **When** the block takes effect, **Then** the blocked user stays its owner. The members keep using its tasks and can leave it, but nobody can invite or remove members until the owner is unblocked (FR-016).

---

### User Story 4 - The admin page never shows what users keep (Priority: P1)

Whatever the administrator does on the admin page, they see counts, never content: how many lists a user belongs to, never a list's name, a task's title, a note, or who shares a list with whom.

**Why this priority**: AD-05 is a Must, and the promise that the administrator cannot read other people's lists (ADR-027, section 3 of the requirements) is what makes it safe for friends and family to use someone else's installation.

**Independent Test**: Create lists and tasks with distinctive names as several users. As the administrator, load the admin page and every request it makes, and search the answers for those names. Check that none appear, and that the administrator still cannot open any of those lists.

**Acceptance Scenarios**:

1. **Given** any user with lists and tasks, **When** the administrator opens the admin page, **Then** neither the page nor the data the server sends to it contains a list name, a task title, a note, a step, or the names of other members of a list (AD-05).
2. **Given** the administrator, **When** they open the admin page, **Then** they get no link to, and no access to, other users' lists (ADR-027, ADR-009).
3. **Given** the number of lists a user belongs to, **When** it is shown, **Then** it is a single count, not broken down per list.

---

### User Story 5 - See how Muni is used (Priority: P2)

The administrator opens the profile menu and taps "Usage and health", below "Admin". A bar chart shows 12 users, 10 active in the last 30 days, 8 in the last 7 days, and 5 today, with "8 of 12 active this week". Next to it are 34 lists, 412 open tasks and 1,980 completed tasks. A column chart shows the tasks completed on each of the last 7 days. Bars show that 7 of 12 users have a shared list, 5 have used My Day this week, and 3 have set a reminder in the last month. Another chart shows 14 signed-in devices: 6 iPhones, 5 Android phones and 3 desktops.

**Why this priority**: AD-07 tells the administrator whether Muni is used, and which parts of it, without reading anything anyone keeps in it. It was moved to the MVP on 2026-12-15. The users, blocking and privacy come first, so this is P2.

**Independent Test**: Set up test data with known users, activity times, lists, tasks completed on known days, shared lists, My Day entries, reminders and sessions from different devices. Open the Usage and health page and check every number and chart against the data, in both languages and both themes, and with a screen reader. Search the answer the page loads for list names and task titles, and find none.

**Acceptance Scenarios**:

1. **Given** the administrator, **When** they open the profile menu, **Then** it has "Usage and health" below "Admin", which opens the page; an ordinary user sees neither, and the server refuses the page's data to them (AD-01).
2. **Given** the Usage and health page, **When** it is shown, **Then** it shows the number of users, with how many are active and how many are blocked (AD-07).
3. **Given** users with known last activity, **When** the statistics are shown, **Then** they show how many users were active in the last day, 7 days and 30 days, as numbers, as a share of all users ("8 of 12 active this week"), and as a bar chart beside the number of users.
4. **Given** lists and tasks, **When** the statistics are shown, **Then** they show the total number of lists, open tasks and completed tasks as plain numbers, without a chart. Deleted lists and tasks are not counted.
5. **Given** tasks completed on different days, **When** the statistics are shown, **Then** a column chart shows the number of tasks completed on each of the last 7 days, today included, by the administrator's local date. A task completed and then deleted still counts; a task marked incomplete again does not.
6. **Given** users who use different features, **When** the statistics are shown, **Then** a bar chart shows how many users have at least one list with another member, have added a task to My Day in the last 7 days, and have set a reminder in the last 30 days, each as a number and a share of all users.
7. **Given** signed-in devices, **When** the statistics are shown, **Then** a bar chart shows how many are iPhones or iPads, Android devices, desktops and others. It never shows which user has which device.
8. **Given** any chart, **When** it is read with a screen reader, or the charts cannot be seen, **Then** the same numbers are available as text (WCAG 2.1 AA, ADR-010).
9. **Given** the statistics, **When** they are shown, **Then** they contain only totals for the whole installation, never a figure for one list, and no list name or task title (AD-05).

---

### Edge Cases

- **The administrator blocks a user who is offline with changes waiting**: the changes stay on the device and are not sent, because the device is signed out at its next request. If the user is unblocked and signs in on that device again, the waiting changes are sent then, as after any new sign-in (feature 3).
- **A blocked user opens an invitation link**: they cannot sign in, so they cannot join. The link stays unused and valid until it runs out (SH-03).
- **Invitation links the blocked user created**: they stop working while the user is blocked, so a blocked user cannot bring new people in through links handed out before. They work again after unblocking if they have not run out.
- **A user is blocked while the administrator's page is out of date**: blocking or unblocking someone already blocked or unblocked does nothing harmful, and the page shows the current status afterwards.
- **A blocked user is on the allowlist**: the allowlist only decides who may create a new account (feature 4 FR-040). The blocked user stays blocked.
- **The administrator's email address changes in configuration** (feature 2 FR-025): the former administrator becomes an ordinary user and can be blocked; the new administrator cannot be.
- **A blocked user is the only other member of a shared list**: the owner keeps the list, and may remove the blocked user as any other member (SH-06).
- **Deleting a blocked user's account**: the user cannot do it, because they cannot sign in, and the administrator cannot delete accounts in this feature. The account stays blocked until unblocked.
- **Many users**: the installation is for a small circle, under 20 users (section 12 of the requirements). The page shows all of them at once, without pages, and stays usable on a phone with 100.
- **An installation with only the administrator**: the statistics show 1 user and zeros, and the charts show empty bars with their numbers, not an error.
- **A user signed in on the same phone in Safari and in the app on the home screen**: these are two signed-in devices in the count, because Muni cannot tell that they are the same phone.
- **A device type Muni does not recognize**: it is counted as "other".
- **Blocked users in the statistics**: they count among all users and as blocked, but their devices are signed out, so they have none in the device count.
- **The admin page or the Usage and health page while offline**: each needs a connection, like the allowlist (feature 4), and says so when offline.
- **A user with a very long name or email address**: the row wraps or shortens it on a narrow screen, and the full value is still available to the screen reader.
- **Last active**: it is updated when the user uses the app; the page shows it as a relative time such as "today" or "3 days ago", with the full date available.

## Requirements *(mandatory)*

### Functional Requirements

**Users**

- **FR-001**: The admin page MUST list every user with an account that is not deleted, with display name, email address, sign-in method, sign-up date, last active, the number of lists the user belongs to, and status, active or blocked (AD-02).
- **FR-002**: The number of lists MUST count the lists the user is a member of now, as owner or editor, that are not deleted.
- **FR-003**: The list MUST be sorted with the most recent sign-up first by default, and MUST be sortable by name and by last active.
- **FR-004**: The administrator's own row MUST be marked as the administrator.
- **FR-005**: Rows MUST show the user's initials, not their profile picture (AC-04, ADR-025).

**New sign-ups and how users got in**

- **FR-006**: The admin page MUST have a section with the users who signed up in the last 30 days, newest first, with their number, sign-up date and how they got in (AD-03).
- **FR-007**: For every user, the admin page MUST show how they got in: as the administrator, through the allowlist, or through an invitation, with the inviter's current display name. When the inviter's account is deleted, it MUST say "a deleted user".

**Blocking**

- **FR-008**: The administrator MUST be able to block and unblock any user other than themselves from the admin page, after confirming (AD-04, AC-14).
- **FR-009**: Blocking MUST end every session of the user at once. Open pages that are online MUST be signed out within 5 seconds, and live updates to the user MUST stop. Every other device MUST be signed out at its next request.
- **FR-010**: A blocked user MUST NOT be able to sign in. The sign-in MUST tell them that their account is blocked and that they can contact the administrator. No new account MUST be created for their sign-in identity.
- **FR-011**: Blocking MUST NOT delete or change the user's lists, tasks, memberships, My Day, reminders or settings (AC-14). Unblocking MUST let the user sign in again at once and find their data as it was.
- **FR-012**: While a user is blocked, no notification MUST be sent to them, and reminders that fall due MUST NOT be sent, then or after unblocking.
- **FR-013**: While a user is blocked, invitation links they created MUST NOT let anyone join.
- **FR-014**: The admin page MUST show when a blocked user was blocked. Blocking and unblocking MUST be recorded with who did it and when.
- **FR-015**: The server MUST refuse to block the administrator (AC-11).
- **FR-016**: A shared list owned by a blocked user MUST stay with the blocked user as owner. Ownership MUST NOT pass to another member, as it does when an account is deleted (AC-05). Other members MUST keep using shared lists as before (see Clarifications).

**Privacy and access**

- **FR-017**: The admin page, the Usage and health page, and the data the server sends to them MUST NOT contain the names or content of any list or task, or which users share a list, only counts (AD-05, ADR-027).
- **FR-018**: Only the administrator MUST be able to read the data of the admin page and the Usage and health page, or block and unblock users. The server MUST check this on every request through the shared access layer, and the administrator MUST still have no access to other users' lists (AD-01, ADR-009).
- **FR-019**: The automated access tests MUST cover every action in this feature for the administrator, an ordinary user, a blocked user and a visitor without a session, and MUST check that the data of both pages holds no list or task names (SV-05, AD-05).
- **FR-020**: Logs, traces and metrics MUST NOT contain names, email addresses or other personal data about the users shown or blocked; they MAY contain the outcome and counts (ADR-014, OB-02).

**Page, language and accessibility**

- **FR-021**: The users, the new sign-ups and the allowlist from feature 4 MUST be on the admin page together, so that who is in, how they got in and who may join read as one place (ADR-024). Feature 7b adds its parts to the same page. The usage statistics MUST be on a separate page, "Usage and health", shown only to the administrator and reached from the profile menu below "Admin" (AD-01, AD-07). Feature 8 adds the installation's health to it (AD-12).
- **FR-022**: The admin page and the Usage and health page MUST need a connection, and MUST say so when offline.
- **FR-023**: Every text in this feature, including the message to a blocked user at sign-in, MUST exist in Norwegian (Bokmål) and English (NF-18). Dates MUST be written for the user's language.
- **FR-024**: The admin page, the Usage and health page and the blocked-user message MUST meet WCAG 2.1 AA (NF-15, NF-16), work in light and dark mode (NF-17), follow the system text size, and be usable with VoiceOver, TalkBack and a keyboard. The confirmation and its result MUST be read by the screen reader. Each control MUST have a name and a touch target of at least 44 by 44 pixels (UX-14).

**Usage statistics**

- **FR-025**: The Usage and health page MUST show the number of users that are not deleted, with how many are active and how many are blocked (AD-07).
- **FR-026**: The Usage and health page MUST show how many users were active in the last 24 hours, the last 7 days and the last 30 days, each also as a share of all users, using each user's last active time.
- **FR-027**: The Usage and health page MUST show the total number of lists, open tasks and completed tasks that are not deleted, as plain numbers.
- **FR-028**: The Usage and health page MUST show the number of tasks completed on each of the last 7 days, by the administrator's local date. It MUST count tasks that are still completed, including those deleted after being completed.
- **FR-029**: The Usage and health page MUST show how many users, and what share of all users, have at least one list with another member, have added a task to My Day in the last 7 days, and have set a reminder in the last 30 days.
- **FR-030**: The Usage and health page MUST show the number of signed-in devices by platform: iPhone or iPad, Android, desktop, and other. It MUST NOT show or send to the page which user has which device.
- **FR-031**: The active users, tasks completed per day, use of features and devices MUST be shown as simple bar or column charts. Each chart MUST show its numbers, MUST have a text alternative with the same numbers, MUST meet WCAG 2.1 AA in both themes, and MUST NOT rely on color alone (NF-15, NF-16, NF-17).

**Unchanged**

- **FR-032**: Every function from features 2 to 6 MUST keep working as before for users who are not blocked.

### Key Entities

- **User**: from feature 2 and 4. Already records how the user got in, who invited them, and when they were last active. Gains whether they are blocked, when, and by whom.
- **Membership**: from features 3 and 4. Counted for the number of lists a user belongs to; never shown per list on the admin page.
- **Session**: from feature 2. Every session of a blocked user is ended. Gains the device's platform, for the device count.
- **Allowlist entry**: from feature 4. Shown on the same page; unchanged.
- **Invitation**: from feature 4. Gives who invited a user; links from a blocked user stop working while they are blocked.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The administrator can tell, for any user, how they got in and when they were last active, within 10 seconds of opening the admin page.
- **SC-002**: After the administrator blocks a user, every open page of that user that is online is signed out within 5 seconds, and 100% of their later requests and sign-in attempts are refused until they are unblocked.
- **SC-003**: After a user is blocked and unblocked, 100% of their lists, tasks, memberships and settings are as they were, apart from changes others made in shared lists.
- **SC-004**: A search of everything the admin page and the Usage and health page load finds 0 list names, task titles, notes or step texts.
- **SC-005**: The access tests cover every action in this feature for the administrator, an ordinary user, a blocked user and a visitor without a session, and 100% of actions a role may not take are refused.
- **SC-006**: Blocking a user takes at most 2 taps from their row, plus confirming.
- **SC-007**: The admin page, the Usage and health page and the blocked-user message have no WCAG 2.1 AA failures in an automated check, in both languages and both themes.
- **SC-008**: 100% of the texts the user sees in this feature exist in both Norwegian (Bokmål) and English.
- **SC-009**: A scan of the logs after opening the admin page and the Usage and health page, blocking, unblocking and a refused sign-in finds no names or email addresses.
- **SC-010**: The admin page shows 100 users within 2 seconds on a phone on a mobile connection.
- **SC-011**: Every number in the statistics matches a count made by hand from test data with known users, activity, tasks and devices.
- **SC-012**: The statistics and their charts have no WCAG 2.1 AA failures in an automated check, and every number in a chart can be read with VoiceOver.

## Assumptions

- **Blocking is built in this feature as a Must.** AC-14 was moved to Must on 2026-12-15 to match AD-04 (see Clarifications).
- **Sign-in method is Microsoft for everyone today.** The column shows the methods linked to the account, so that Google and Apple (AC-02, AC-03) appear there when they come.
- **"Last active" is the time the server last saw the user**, as recorded since feature 2, not a time from the device.
- **Deleted accounts are not listed.** Their rows hold no personal data (feature 4), so there is nothing to show. They are not counted in the statistics either.
- **Blocked users stay members of shared lists**, and other members see them as before. The owner can remove them as any member (SH-06).
- **Reminders and notifications missed while blocked are not sent later**, in line with feature 6's rule that a reminder more than 1 hour late is not sent.
- **The administrator cannot delete another user's account** in this feature; AC-05 lets each user delete their own.
- **The admin page and the Usage and health page are not updated live.** Each shows the state when it was opened; the admin page also after each block or unblock.
- **The statistics are counted when the Usage and health page is opened**, from what Muni already stores. The only thing stored for them is a coarse platform on each signed-in device (iPhone or iPad, Android, desktop, other), since Muni does not keep the browser's User-Agent ([plan research R10](research.md#r10-the-platform-of-each-signed-in-device)). There is no history beyond what the stored times give: tasks completed per day come from when each task was completed. Trends over time may come in feature 8, by sending the counts as metrics to Azure Monitor.
- **Small numbers**: in a circle of under 20 users, a total such as "1 Android device" may point to one person. This is accepted: the administrator already sees each user's account, and the statistics add nothing about anyone's lists.
- **Not in this feature**: the health section of the Usage and health page, with the database size and the last copy to Blob Storage (AD-12, feature 8), trends over time, notifications turned on, everything in feature 7b (AD-06, AD-10, AD-11, AD-13 to AD-15), a log of rejected sign-ins (AD-08), and search or filters beyond sorting, which a circle of under 20 users does not need.
