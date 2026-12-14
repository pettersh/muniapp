# Feature Specification: Sharing and real-time updates

**Feature Branch**: None. Work happens on `main` (ADR-017).

**Created**: 2026-12-14

**Status**: Draft

**Input**: User description: "feature 4: sharing and real-time updates" for the requirements SH-01 to SH-07, CO-01 to CO-03, L-04, UX-04, AC-05 and AC-12.

**Covers**: SH-01, SH-02, SH-03, SH-04, SH-05, SH-06, SH-07, CO-01, CO-02, CO-03, L-04, UX-04, AC-05, AC-12 (see [requirements](../../docs/requirements.md) and [roadmap](../../docs/roadmap.md)). Also transferring ownership from the role table in section 3 of the requirements, which the owner needs before leaving a list and which AC-05 needs when an owner deletes their account; see Assumptions.

**Relies on**: ADR-008 (as superseded by ADR-024), ADR-009, ADR-010, ADR-011, ADR-012, ADR-013, ADR-014, ADR-022, ADR-023, ADR-024

## Overview

This feature turns Muni from a personal list app into a shared one. The owner of a list creates an invitation link and sends it through the phone's share menu. Whoever opens the link signs in, or creates an account if they have none, and joins the list as an editor. From then on, every member sees the others' changes within 2 seconds while the app is open, and each task shows who added it and who completed it.

The owner sees who the members are, can remove a member, revoke an unused link, and hand the list over to another member. A member can leave. Shared lists are marked on the home page, and the list's header shows how many members it has.

The feature also covers two ways people leave or join the app as a whole. Any user can delete their account and their own data; a shared list they owned passes to the member who has been on it the longest. And the administrator manages the allowlist of email addresses on the admin page, in place of the Key Vault secret from feature 2 (ADR-024), so that invitations and the allowlist, the two ways into the app, are managed inside the app.

Feature 3 built the sync that this feature builds on: the device's own copy, the change queue, and per-field "last change wins" (CO-02). Feature 4 adds live updates on top, so that changes arrive while the app is open, not only when it is opened or comes to the foreground.

## Clarifications

### Session 2026-12-14

- Q: When the administrator removes an address from the allowlist, is the address cleared, or kept on the removed row? → A: Cleared. The row stays, marked as removed, with who removed it and when, but without the address (FR-042). This answers the roadmap's ADR-024 question.
- Q: Is transferring ownership, which is in the role table but has no requirement ID, part of this feature? → A: Yes. The owner can make any member the owner, and can then leave (FR-016, FR-017).
- Q: Does a signed-in invitee join at once, or confirm first? → A: Confirm first. The invitation shows the list's name and the inviter, with "Join" and "No thanks"; declining leaves the link usable (FR-007).
- Q: When a user deletes their account, what happens to the tasks they added or completed in lists that live on? → A: The tasks stay, and show "Deleted user" as who added or completed them. The user's name and email address are removed (FR-031, FR-035).

## Roles in this feature

- **User**: a signed-in person with an account (feature 2).
- **Owner**: the one member of a list who may invite, remove members, revoke invitations, transfer ownership and delete the list (section 3 of the requirements, ADR-009).
- **Editor**: a member who joined through an invitation. May view, add, edit, complete, delete and reorder tasks, and rename the list, and may leave the list.
- **Non-member**: every other user, including the administrator and a removed member. The server refuses them all access to the list.
- **Invitee**: a person who has opened an invitation link but not yet joined. May have an account or not.
- **Administrator**: manages the allowlist on the admin page (AC-12), and has no access to other people's lists.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Invite someone to a list with a link (Priority: P1)

Anna opens "Groceries" and taps the sharing icon in the list's header, which shows "add person" while the list is not shared. She taps "Invite with link", and the phone's share menu opens with a link and a short text. She sends it to her partner Ola in Messenger. Ola opens the link, signs in with Microsoft, sees "Anna has invited you to Groceries" and taps "Join". "Groceries" opens on Ola's phone with all its tasks. On Anna's phone, the header now shows 2 members, and the home page marks the list as shared.

**Why this priority**: Sharing is the reason Muni exists (section 5 of the requirements), and the goal "sharing a list takes fewer than 3 taps" depends on it. Every other story in this feature needs a list with more than one member.

**Independent Test**: As user A, create a list and an invitation link. As user B, who has an account, open the link, sign in and join. See that B has the list with its tasks, as editor, and that A's list shows 2 members and a sharing icon on the home page. Open the same link again as user C and see that it no longer works.

**Acceptance Scenarios**:

1. **Given** the owner has an open list and a connection, **When** they tap the sharing icon and then "Invite with link", **Then** a new invitation link is created and the device's share menu opens with the link and a short text in the owner's language. Where the device has no share menu, the link is copied and the app says so (SH-01).
2. **Given** a person who is not signed in, **When** they open an invitation link, **Then** they are asked to sign in first, and after signing in they come back to the invitation (SH-02).
3. **Given** a person with no account who opens a valid invitation link, **When** they sign in with Microsoft, **Then** an account is created for them, even if they are not on the allowlist, and the account records that they got in by invitation from the owner (SH-02, AC-10).
4. **Given** a signed-in person on a valid invitation, **When** the invitation is shown, **Then** it shows the list's name and the name of the person who invited them, with "Join" and "No thanks". Tapping "Join" makes them an editor of the list and opens it (SH-04).
5. **Given** an invitation link that has been used to join, is more than 7 days old, or has been revoked, **When** anyone opens it, **Then** they are told that the invitation no longer works and to ask for a new one, and they get no access to the list and no account (SH-03).
6. **Given** a list that is shared, **When** the home page shows it, **Then** it carries a sharing icon. A list with only its owner carries none (L-04).
7. **Given** an open list, **When** its header is shown, **Then** the sharing icon shows the number of members when the list is shared, and "add person" when it is not (UX-04).
8. **Given** the owner wants to invite two people, **When** they create a link for each, **Then** each link can be used by one person only (SH-03).
9. **Given** an editor, **When** they open a shared list, **Then** they are not offered to create invitation links, and the server refuses them if they try.

---

### User Story 2 - See each other's changes at once (Priority: P1)

Anna and Ola are in the store with "Groceries" open on both phones. Ola completes "Milk", and it moves to the "Completed" section on Anna's phone almost at once. Anna adds "Coffee", and it shows up on Ola's phone. Ola taps "Coffee" and sees that Anna added it; in the "Completed" section, "Milk" shows that Ola completed it.

**Why this priority**: CO-01 and CO-03 are Must, and a shared shopping list is only useful in the store if both people see the same list without reloading.

**Independent Test**: Open the same shared list on two devices signed in as two members. Add, complete, edit, reorder and delete tasks on one, and see each change on the other within 2 seconds, without touching it. Open a task and see who added it; open the "Completed" section and see who completed each task.

**Acceptance Scenarios**:

1. **Given** two members with the same shared list open and online, **When** one adds, edits, completes, reorders or deletes a task, or renames the list, **Then** the change shows on the other's screen within 2 seconds, without them doing anything (CO-01).
2. **Given** a user with the app open on two of their own devices, **When** they change a list or task on one, **Then** the change shows on the other within 2 seconds.
3. **Given** two members change the same task at about the same time, **When** both changes have reached the server, **Then** both devices show the same task: each field holds the change that reached the server last, fields only one of them changed are kept, and the task is neither lost nor duplicated (CO-02).
4. **Given** a task in a shared list, **When** a member opens it, **Then** it shows who added it, and if it is completed, who completed it and when (CO-03).
5. **Given** a shared list, **When** the "Completed" section is open, **Then** each completed task shows the name or initials of the member who completed it (CO-03).
6. **Given** a list with only its owner, **When** it is shown, **Then** the app does not show who added or completed tasks, since it is always the owner.
7. **Given** a member whose app loses its connection and gets it back, **When** the connection returns, **Then** the app fetches everything it missed, sends its waiting changes, and shows live changes again, without the user doing anything.
8. **Given** a change from another member arrives while the user is looking at the list, **When** it is shown, **Then** the screen does not jump or lose what the user is typing, and a screen reader user is not interrupted for every change.

---

### User Story 3 - See and manage the members (Priority: P2)

Anna taps the sharing icon on "Groceries" and sees the members: herself as owner and Ola as editor, each with name and initials. She also sees the link she sent to her brother last week, still unused, and revokes it. Later she removes a former flatmate from the list; the next time the flatmate's phone syncs, "Groceries" is gone from it.

**Why this priority**: Showing members (SH-05) and removing them (SH-06) are Must, but sharing is useful once people can join and see changes.

**Independent Test**: As owner, open the members view of a shared list and see each member's name, initials and role, and the unused invitations. Revoke an invitation and see the link stop working. Remove a member, and see that the server refuses the removed member at once, that the list disappears from their device at its next sync, and that a change they made offline after removal is rejected.

**Acceptance Scenarios**:

1. **Given** a member of a shared list, **When** they open the members view from the sharing icon, **Then** they see every member with display name, initials and role, the owner first (SH-05).
2. **Given** the owner opens the members view, **When** there are invitations that are neither used, expired nor revoked, **Then** they are shown with when they were created and when they expire, and the owner can revoke each one (SH-03).
3. **Given** the owner revokes an invitation, **When** anyone opens that link afterwards, **Then** it no longer works.
4. **Given** the owner, **When** they choose to remove a member and confirm, **Then** the member is removed, the server refuses that person any further access to the list at once, and the members view and member count update for the other members (SH-06).
5. **Given** a removed member with the app open, **When** their app learns of the removal, live or at the next sync, **Then** the list and its tasks are removed from their device, and they are told in a short message that they no longer have access to the list (SH-06).
6. **Given** a removed member who changed the list while offline, **When** their device syncs, **Then** those changes are rejected, and nothing they changed after removal reaches the list (SH-06).
7. **Given** an editor, **When** they open the members view, **Then** they see the members, but are offered neither to remove members nor to see or revoke invitations, and the server refuses them if they try.
8. **Given** a member changes their display name in settings, **When** the other members look at the members view or at who added or completed a task, **Then** they see the new name after their next sync.

---

### User Story 4 - Leave a list, or hand it over (Priority: P2)

Ola no longer needs the "Holiday packing" list Anna shared, so he leaves it, and it is gone from his phone. Anna wants to leave "Book club" that she created, but the others still use it. The app tells her to hand it over first; she makes Kari the owner, and then leaves.

**Why this priority**: Leaving a list is a Must (SH-07). Transferring ownership comes from the role table, and both the owner leaving and AC-05 depend on it.

**Independent Test**: As editor, leave a shared list and see it gone from all your devices, and gone from the members view of the others. As owner of a shared list, try to leave and be told to transfer first; transfer to an editor, see the roles swap for everyone, then leave.

**Acceptance Scenarios**:

1. **Given** an editor of a shared list, **When** they choose "Leave list" and confirm, **Then** they are no longer a member, the list is removed from all their devices, and the other members see one member fewer (SH-07).
2. **Given** an editor who leaves, **When** the list is shown to the others, **Then** the tasks the editor added or completed stay, still showing the editor's name.
3. **Given** the owner of a list with other members, **When** they look for a way to leave, **Then** the app explains that they must make another member the owner first, and offers to do it.
4. **Given** the owner of a shared list, **When** they choose an editor as the new owner and confirm, **Then** that member becomes the owner, the former owner becomes an editor, and every member sees the change.
5. **Given** the owner of a list with no other members, **When** they want to be rid of the list, **Then** they delete it, as in feature 3. They are not offered to leave it.
6. **Given** the owner deletes a shared list, **When** they confirm, **Then** the confirmation has said that the list is deleted for all members, and the list disappears from every member's devices.

---

### User Story 5 - Delete my account (Priority: P2)

Kari stops using Muni. In settings she chooses "Delete account", reads what will happen, and confirms. Her lists that no one else uses are deleted. "Book club", which she owned and shared, now belongs to Ola, who has been on it the longest. Her name is gone from the app; tasks she added in shared lists stay for the others, marked as added by a deleted user. She is signed out on all her devices.

**Why this priority**: AC-05 is a Must and a GDPR right. It sits in this feature because ownership must pass to another member.

**Independent Test**: As user K, own one private list and one shared list, and be an editor in a third. Delete K's account. See that K is signed out everywhere, that the private list is gone, that the shared list now has the longest-standing member as owner, that K is gone from the members of both shared lists, and that K's name and email address are nowhere in the app or the database. Sign in again as K and see that it works only as for a new person.

**Acceptance Scenarios**:

1. **Given** a signed-in user online, **When** they choose "Delete account" in settings, **Then** the app explains what will be deleted, what happens to shared lists, and that it cannot be undone, and asks them to confirm (AC-05).
2. **Given** the user confirms, **When** the account is deleted, **Then** their lists with no other members are deleted, their memberships are ended, their unused invitations stop working, and they are signed out on all their devices.
3. **Given** the user owned a list with other members, **When** the account is deleted, **Then** ownership passes to the member who has been on the list the longest, and that member sees that they are now the owner (section 3 of the requirements).
4. **Given** tasks the user added or completed in lists that live on, **When** other members look at them, **Then** the tasks stay, and show "Deleted user" in place of the user's name.
5. **Given** the account is deleted, **When** anyone looks in the app or the database, **Then** the user's name, email address and sign-in accounts are no longer stored, and only data without personal information remains (AC-05, NF-13).
6. **Given** a deleted user signs in again, **When** they have no invitation and their address is not on the allowlist, **Then** they are treated as a new person and told they need an invitation (AC-10).
7. **Given** a device that was offline while the account was deleted, **When** it reconnects, **Then** its data is removed from the device, its waiting changes are dropped, and it shows the sign-in page.
8. **Given** the app is offline, **When** the user opens "Delete account", **Then** the app says that a connection is needed.

---

### User Story 6 - The administrator manages the allowlist in the app (Priority: P2)

The administrator wants to let their mother into Muni. On the admin page they add her email address to the allowlist, and tell her to sign in. She signs in a minute later and gets an account. Later the administrator removes an address that was added by mistake.

**Why this priority**: AC-12 is a Must, and ADR-024 moves the allowlist from Key Vault to the admin page so that an administrator can manage who may join without Azure. Invitations already let people in, so this is P2.

**Independent Test**: As administrator, add an address on the admin page, and sign in with that address in another browser and get an account, with no deployment. Remove an address, and see that a person with that address and no account can no longer create one, while a person who already has an account still signs in.

**Acceptance Scenarios**:

1. **Given** the administrator on the admin page, **When** they open the allowlist, **Then** they see every address on it, with when it was added (AC-12).
2. **Given** the administrator adds an email address, **When** a person with that address signs in for the first time, **Then** an account is created, with no code change, configuration change or deployment (AC-12).
3. **Given** the administrator enters something that is not an email address, or an address already on the list, **When** they try to add it, **Then** they are told what is wrong, and nothing is added.
4. **Given** an address is written with other upper and lower case or with spaces around it, **When** it is added or compared at sign-in, **Then** it matches regardless of case and spaces.
5. **Given** the administrator removes an address, **When** a person with that address and no account signs in, **Then** no account is created. A person with that address who already has an account still signs in.
6. **Given** a user who is not the administrator, **When** they request the allowlist or try to change it, **Then** the server refuses, whatever the app shows (AD-01).
7. **Given** an installation updated from feature 3, **When** the new version starts, **Then** the allowlist no longer comes from the installation's configuration, and the release notes tell the operator to add the addresses on the admin page.

---

### Edge Cases

- **Invitation opened by someone already a member**, including the owner: the app opens the list and says they are already a member. The link is not used up.
- **Two people open the same link**: the first to join gets in. The second is told that the invitation has been used, and is not given an account through it.
- **Invitation opened, then declined**: "No thanks" leaves the link unused, so it can still be used by someone else until it expires. A person who signed in through the link, had no account and declines gets no account.
- **A person without an account signs in through a link, then neither joins nor declines**: the link is held for them until it is used or expires, so no one else can join with it or get an account through it. Others who open it are told it no longer works. The owner can revoke it and create a new one.
- **Invitation link opened on an iPhone where the app is installed**: the link opens in Safari, which has its own sign-in (feature 2, research R3). The person joins in Safari, and the list shows in the installed app at its next sync.
- **Invitation link opened offline**: the app says that joining needs a connection.
- **Creating an invitation offline, or for a list not yet sent to the server**: the app says that inviting needs a connection, and creates no link. Once the list has reached the server, inviting works.
- **The owner removes a member while that member is offline**: the member keeps seeing the list on their device until it syncs. Then the list is removed and their waiting changes to it are rejected, with one short message, not one per change.
- **The owner deletes a shared list while an editor is offline and editing it**: as in feature 3, the editor's changes are rejected when they sync, and the list is removed from their device with a short message.
- **The list is renamed or the owner changes name after an invitation was sent**: the invitation shows the list's and owner's names as they are when it is opened.
- **Owner transfers ownership while offline**: transferring ownership, removing members and revoking invitations need a connection, and the app says so. Leaving a list also needs a connection, so that the list is not removed from the device before the server knows.
- **Ownership is transferred while the new owner is offline**: they become the owner on the server at once, and see it at their next sync.
- **A member is removed and invited again**: a new link works as for anyone. They join as a new editor; their old tasks still show their name.
- **Live connection breaks or the server restarts during a deployment**: the app falls back to what feature 3 does, reconnects by itself, and fetches what it missed. No change is lost, and the app does not show the offline sign during a short break while the device still has a connection, unless sending changes fails.
- **App in the background**: live updates are not received in the background. When the app comes to the foreground, it fetches what changed (PWA-07) and resumes live updates.
- **Many changes at once**, for example another member reordering a long list: the screen updates once the changes have arrived, without flickering task by task.
- **A user's own change coming back live**: the app does not show it twice or undo what the user has typed since.
- **Deleting the account of the administrator**: allowed. The administrator stays set in configuration (AC-11), so the person can sign in again and gets a new, empty account.
- **Deleting an account whose email address is on the allowlist**: the address stays on the allowlist, because the administrator manages the allowlist, so the person can create a new account later.
- **Deleting an account with changes waiting on another device**: those changes are dropped when that device next connects.
- **Two members with the same initials**: the members view shows the full name next to the initials, so they can be told apart.
- **Removing the last remaining address on the allowlist**: allowed. Then only the administrator and people with an invitation can create an account.
- **An address that was removed from the allowlist and added again**: it works as a new entry.

## Requirements *(mandatory)*

### Functional Requirements

**Invitation links**

- **FR-001**: The owner of a list MUST be able to create an invitation link for it and send it through the device's share menu, with a short text in the owner's language. Where the device has no share menu, the app MUST copy the link and say so (SH-01).
- **FR-002**: Creating an invitation MUST need a connection, and the list MUST already be on the server. Offline, the app MUST say that inviting needs a connection.
- **FR-003**: An invitation link MUST be usable to join once. It MUST stop working when someone has joined with it, 7 days after it was created, or when the owner revokes it. Each link MUST be for one person, and the owner MUST be able to create several (SH-03).
- **FR-004**: The server MUST NOT store an invitation link in a form that can be used to open it. A link MUST be hard to guess, and a guessed or broken link MUST give no information about the list.
- **FR-005**: A person who opens an invitation link MUST sign in before they see the invitation, and MUST come back to the invitation after signing in (SH-02).
- **FR-006**: A person with no account who signs in from a valid invitation MUST get an account even if they are neither the administrator nor on the allowlist, and the account MUST record that they got in by invitation, and from whom (SH-02, AC-10, AD-03). The setting in AC-13 is not built in this feature, so an invitation can always create an account.
- **FR-007**: A signed-in invitee MUST see the list's name and the inviter's name, and MUST choose to join or not. Joining MUST make them an editor (SH-04) and open the list. Declining MUST leave the link unused, and MUST NOT create an account for a person who had none.
- **FR-008**: A link that is used, expired or revoked MUST tell the person that the invitation no longer works and that they can ask for a new one, and MUST give no access and create no account.
- **FR-009**: A person who is already a member and opens an invitation to the list MUST be taken to the list, and the link MUST stay unused.
- **FR-010**: The owner MUST see the invitations to the list that still work, with when each was created and expires, and MUST be able to revoke each one.

**Members**

- **FR-011**: Every member MUST be able to see the list's members with display name, initials and role, the owner first. Members with the same initials MUST be told apart by their full name (SH-05).
- **FR-012**: The owner MUST be able to remove a member, after confirming. From that moment the server MUST refuse the removed person every read and change of the list (SH-06).
- **FR-013**: When a device learns that its user is no longer a member of a list, live or at its next sync, it MUST remove the list and its tasks, drop any waiting changes to them, and tell the user once, in a short message, that they no longer have access to the list (SH-06).
- **FR-014**: Changes to a list from a person who is no longer a member MUST be rejected by the server, also when they were made offline before the device learned of the removal (SH-06).
- **FR-015**: An editor MUST be able to leave a list, after confirming. The list MUST then be removed from all their devices (SH-07). Leaving MUST need a connection.
- **FR-016**: The owner MUST NOT be able to leave a list that has other members. The app MUST explain that ownership must be transferred first, and offer to do it.
- **FR-017**: The owner MUST be able to make another member the owner, after confirming. The former owner MUST become an editor. A list MUST always have exactly one owner (ADR-009).
- **FR-018**: Removing a member, revoking an invitation and transferring ownership MUST need a connection, and the app MUST say so when offline.
- **FR-019**: When the owner deletes a shared list, the confirmation MUST say that the list is deleted for every member, and the list MUST disappear from every member's devices (L-02, feature 3 FR-003, FR-004).
- **FR-020**: Tasks a member added or completed MUST stay in the list when the member leaves or is removed, and MUST still show that member's name.

**Marking shared lists**

- **FR-021**: The home page MUST mark each list that has more than one member with a sharing icon, which the screen reader reads as shared (L-04).
- **FR-022**: The list's header MUST show a sharing control: the number of members when the list is shared, and an "add person" icon when it is not. For the owner it MUST lead to inviting and the members view; for an editor, to the members view (UX-04).

**Real-time updates**

- **FR-023**: While the app is open and online, a change a member makes to a list or its tasks MUST be shown to every other member who has the app open within 2 seconds on a normal network connection, without them doing anything (CO-01). This MUST also apply between the same user's own devices.
- **FR-024**: Live updates MUST include changes to tasks, to the list's name, and to its members and owner, and a list being deleted.
- **FR-025**: The server MUST send a live update about a list only to that list's current members, and MUST check membership through the shared access layer for every live message (ADR-009, ADR-012, SV-03). A removed member MUST receive no live updates about the list from the moment they are removed.
- **FR-026**: When live updates are interrupted, the app MUST reconnect by itself and fetch everything it missed, as in feature 3's sync. No change MUST be lost or shown twice because live updates were interrupted. The app MUST NOT rely on live updates for correctness: what it fetches at open, foreground and reconnect (PWA-07) MUST be enough.
- **FR-027**: Conflicting changes MUST be resolved per field, the change that reaches the server last winning, as built in feature 3 (CO-02, feature 3 FR-032). A change arriving live MUST NOT overwrite a change the user has made on the device that is still waiting to be sent.
- **FR-028**: A change arriving live MUST NOT move the focus, clear what the user is typing, or interrupt a drag. Changes from others MUST NOT each be announced by the screen reader.

**Who added and completed**

- **FR-029**: In a shared list, the task screen MUST show who added the task, and for a completed task who completed it and when (CO-03).
- **FR-030**: In a shared list, each task in the "Completed" section MUST show who completed it (CO-03).
- **FR-031**: Names MUST be the members' current display names. A user whose account is deleted MUST be shown as "Deleted user". A list with only its owner MUST NOT show who added or completed tasks.

**Deleting an account**

- **FR-032**: The user MUST be able to delete their account from settings, after reading what will happen and confirming. Deleting MUST need a connection, and MUST NOT be possible to undo (AC-05).
- **FR-033**: When an account is deleted, the server MUST delete the user's lists that have no other members, end all the user's memberships, make all the user's invitations stop working, and end all the user's sessions on all devices.
- **FR-034**: For each list the user owned that has other members, ownership MUST pass to the member who has been on the list the longest (section 3 of the requirements), and every member MUST see the new owner.
- **FR-035**: After deletion, the user's name, email address and sign-in accounts MUST no longer be stored. Tasks the user added or completed in lists that live on MUST remain without the user's personal data, and MUST be shown as added or completed by "Deleted user" (AC-05, NF-13). Data in backups is handled in feature 8.
- **FR-036**: A device that comes online after its user's account was deleted MUST remove the user's data from the device, drop the waiting changes, and show the sign-in page.
- **FR-037**: A person whose account was deleted MUST be treated as a new person if they sign in again.

**Allowlist on the admin page**

- **FR-038**: The administrator MUST be able to see, add and remove email addresses on the allowlist on the admin page. A change MUST apply to the next sign-in, without a code change, configuration change or deployment (AC-12, ADR-024).
- **FR-039**: Addresses MUST be compared without regard to case or spaces at the start and end. The app and the server MUST reject an entry that is not an email address, or an address already on the list, with a message saying why.
- **FR-040**: The allowlist MUST decide only who may create a new account. Removing an address MUST NOT block or remove an existing account (feature 2 FR-016).
- **FR-041**: Only the administrator MUST be able to read or change the allowlist. The server MUST check this on every request (AD-01, ADR-009).
- **FR-042**: When an address is removed from the allowlist, the address MUST be cleared (NF-13). The entry MUST be kept, marked as removed, with who removed it and when, but without the address (ADR-011). Adding the same address again MUST create a new entry.
- **FR-043**: The allowlist MUST no longer be read from the installation's configuration. The release that makes this change MUST tell operators, under *Before you update*, to add their addresses on the admin page. The deployment guide and the configuration example MUST no longer mention the old setting (ADR-024).

**Access, validation and tests**

- **FR-044**: Every action in this feature MUST go through the shared access layer on the server, following the role table in section 3 of the requirements (NF-11, SV-03, ADR-009). The app MAY hide controls, but the server MUST refuse an action the role does not allow.
- **FR-045**: The server MUST validate every request in this feature with the same rules the app uses (SV-04).
- **FR-046**: The automated access tests MUST cover every action in this feature for owner, editor, non-member, removed member, administrator and a visitor without a session, including live updates (SV-05).

**Privacy, accessibility and language**

- **FR-047**: Logs, traces and metrics MUST NOT contain names, email addresses, list names, task titles or invitation links, only IDs and counts (OB-02, ADR-014).
- **FR-048**: Every text in this feature that the user sees, including the share text with the link, the invitation page, messages about lost access, and the admin page, MUST exist in Norwegian (Bokmål) and English (NF-18).
- **FR-049**: Every screen in this feature MUST meet WCAG 2.1 AA (NF-15, NF-16), work in light and dark mode (NF-17), and follow the system text size. In particular:
  - the sharing icons MUST be read by the screen reader as "shared" or "add person", and with the number of members;
  - initials MUST be read as the member's name, not as letters;
  - joining, leaving, removing a member, revoking an invitation, transferring ownership and losing access MUST be announced;
  - every action MUST be possible with a keyboard.

### Key Entities

- **Invitation**: an invitation to one list, created by its owner. Holds a secret that only the link carries (the server keeps only a form that cannot open it), who created it, when it was created and expires, and when it was used and by whom, or revoked. Usable once.
- **Membership**: links a user to a list with the role owner or editor, and when the user joined. Exactly one membership per list is the owner. "Longest on the list" is decided by when the user joined.
- **Member (as shown)**: a member's display name, initials and role, as other members of the same list see it. Members see no email addresses.
- **Task**: from feature 3. Who added it and who completed it are shown to members in shared lists; for a deleted user, these point to no person.
- **User**: from feature 2. Records how they got in, now also by invitation and from whom. When deleted, their personal data is removed.
- **Allowlist entry**: an email address that may create an account, who added it and when, and who removed it and when. A removed entry keeps no address.
- **Live update**: a message from the server telling a member's open app that a list it holds has changed. Sent only to current members. Not stored.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: From an open list, the owner reaches the device's share menu with a new invitation link in at most 2 taps.
- **SC-002**: A person with an account goes from opening an invitation link to seeing the shared list in under 1 minute, on Android and iPhone.
- **SC-003**: In a test with two phones on a normal network, each of 20 changes made on one phone shows on the other within 2 seconds.
- **SC-004**: In a test where two members change the same task at the same time, both devices end up showing the same task, with each field holding the change that reached the server last, and no task lost or duplicated.
- **SC-005**: 100% of uses of an invitation link that is used, expired or revoked are refused, with no access and no account.
- **SC-006**: 100% of requests and live messages about a list from a removed member are refused from the moment of removal, and the list is gone from their device within 5 seconds of its next sync.
- **SC-007**: After live updates are interrupted for up to 5 minutes and resume, the app shows the same data as the server within 5 seconds, with no change lost or shown twice.
- **SC-008**: After an account is deleted, a search of the database finds the user's name or email address in no row outside the allowlist, which the administrator manages, and every shared list the user owned has exactly one owner, the longest-standing member.
- **SC-009**: The administrator adds an address to the allowlist and the person can create an account within 1 minute, with no deployment.
- **SC-010**: The access tests cover every action in this feature, including live updates, for owner, editor, non-member, removed member, administrator and a visitor without a session, and 100% of actions a role may not take are refused.
- **SC-011**: The invitation page, the members view, the delete-account flow and the admin page's allowlist have no WCAG 2.1 AA failures in an automated check, and every story in this spec can be carried out from start to end with VoiceOver and with a keyboard.
- **SC-012**: 100% of the texts the user sees in this feature exist in both Norwegian (Bokmål) and English.
- **SC-013**: A scan of the logs after inviting, joining, removing, live updates, deleting an account and changing the allowlist finds no names, email addresses, list names, task titles or invitation links.

## Assumptions

- **Transferring ownership is included.** It is in the role table in section 3 of the requirements, which says the owner must transfer ownership before leaving a shared list, but it has no requirement ID of its own. Without it the owner of a shared list could never leave it, and AC-05 already needs to pass ownership on. It is built here (FR-016, FR-017, confirmed 2026-12-14).
- **Joining asks first.** A signed-in invitee sees the list's name and the inviter and taps "Join", rather than joining the moment the link opens, so that a link opened by mistake does not add a list. Declining leaves the link usable (FR-007, confirmed 2026-12-14).
- **Invitations always create accounts.** The setting in AC-13 (Should) is not built, so the restriction in SH-02 does not yet apply. Inviting by email address (SH-08), the 50-member limit (SH-09) and QR codes (SH-10) are not included.
- **Push notifications come later.** NO-02 (push when invited to or removed from a list) belongs to feature 6. In this feature a removed member learns of it in the app (FR-013).
- **Live updates only while the app is open.** There is no background sync (NF-05), so changes made while the app is in the background arrive when it comes to the foreground (PWA-07). The 2-second goal applies while the app is open and online.
- **Real-time comes from the same server** that serves the app, to members of the changed list only (ADR-012, ADR-009). This spec does not choose between the possible ways of sending live updates; the plan does.
- **Conflicts were settled in feature 3.** Per field, the change that reaches the server last wins (CO-02, feature 3 FR-032, answered 2026-12-11). This feature makes sure live updates follow the same rule.
- **What is shown of other members** is their display name and initials. Members never see each other's email addresses (NF-13).
- **Deleted users.** Tasks and lists that live on after an account is deleted keep no link to the person, and show "Deleted user" (FR-035, confirmed 2026-12-14). Whether data in Litestream backups is deleted too is the roadmap's open question for feature 8.
- **An address removed from the allowlist is cleared.** ADR-024 leaves to this feature whether removing an address also clears it, as personal data no longer needed. It is cleared, and the entry keeps only who removed it and when (FR-042, NF-13, confirmed 2026-12-14). This answers the roadmap's open question for feature 4.
- **The admin page in this feature** holds the allowlist. The list of users, sign-ups and how each user got in (AD-02, AD-03) come in feature 7, which places them beside the allowlist, so that users, invitations and the allowlist read as one place to manage who may join (ADR-024). The data feature 7 needs, such as which invitation a user came through, is recorded from this feature on (FR-006).
- **The allowlist moves without an import.** ADR-024 decides that the old configuration value is not imported. The main installation never set it, so it has nothing to move. The release notes tell other operators what to do (FR-043).
- **Inviting, joining, leaving, removing, transferring, revoking, deleting an account and managing the allowlist need a connection.** They change who may see a list or use the app, so the server must decide them at once. Everything else about a shared list works offline as in feature 3.
- **The new screens follow feature 3b's style.** The requirements were changed on 2026-12-14 (UX-14 to UX-19): icons in place of text buttons, a back arrow without text, compact text, and one-line lists on the home page. Feature 3b is built before this feature, so the members page, the invitation page, the delete-account page and the sharing control follow that style. Profile pictures are shown only to their owner (ADR-025), so members see each other's initials, as this spec says.
- The access layer from feature 2, the sync and the device's copy from feature 3, and the server's single write path (ADR-022) are built on, and this spec does not reopen those choices.
