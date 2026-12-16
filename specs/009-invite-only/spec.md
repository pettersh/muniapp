# Feature Specification: Invite only and requests to join

**Feature Branch**: None. Work happens on `main` (ADR-017).

**Created**: 2026-12-15

**Status**: Draft

**Input**: User description: Make Muni invite-only with exclusive access, with requests to join, approved by the administrator with decision support. Roadmap feature 7b.

**Covers**: AD-06, AD-10, AD-11, AD-13, AD-14, AD-15, and the changes of 2026-12-15 to SH-02 and AC-10, with AC-13 replaced (see [requirements](../../docs/requirements.md), [roadmap](../../docs/roadmap.md) and [ADR-027](../../docs/adr/0027-invite-only-with-requests-approved-by-the-administrator.md)).

**Relies on**: ADR-009, ADR-010, ADR-011, ADR-013, ADR-014, ADR-022, ADR-023, ADR-025, ADR-026, ADR-027. Builds on feature 7's admin page ([specs/008-admin-page](../008-admin-page/spec.md)).

## Overview

Muni is a closed circle that the administrator keeps. Until now, any list owner could bring a new person into Muni by sharing a list with them, and the administrator learned of it afterwards. From this feature on, only the administrator lets new people in (ADR-027).

Kari wants to share "Holiday packing" with her friend Ola, who has never used Muni. She taps "Invite with link", and the share sheet says that new people need the administrator's approval. Ola opens the link and signs in with Microsoft. He reads that Kari has invited him, that Muni is by invitation only, and that the administrator approves new people first. He taps "Ask to join". Petter, the administrator, gets a notification: "New request to join". On the admin page he sees Ola's name and email address, that Kari invited him to a shared list, that Muni has 12 users of a limit of 20, and that Kari has brought in 3 people, all active. The verdict says "Within limits". He taps "Approve". Kari gets a notification that Ola was approved, and when Ola opens the link again, he is in, with "Holiday packing" on his home page.

Someone who finds Muni without an invitation and signs in is told that Muni is by invitation only. Instead of a dead end, they can send a request with a short message. The administrator decides in the same way, without a backer to vouch for them.

The administrator can still let people in directly: by the allowlist (feature 4), or with an invitation link to Muni that is not tied to a list (AD-10). Both are the administrator's own choice, so they need no approval.

The system gives advice, and the administrator decides. Nothing is approved automatically. Cost against the budget and the installation's health join the decision support in feature 8 (AD-12).

## Clarifications

### Session 2026-12-15

- Q: Should anyone be able to ask to join, or only people invited by an owner? → A: Both. A person who signs in without an invitation can send a request without a backer. The administrator can turn this off, and the number of open requests without a backer is limited (FR-018, FR-019).
- Q: How does a person learn the outcome of their request? Muni sends no email. → A: No email. The person sees the outcome when they next open the link or sign in, and the owner who backed the request gets a push notification, so they can tell the person (FR-013, FR-014).
- Q: Is the user limit a hard stop or a warning? → A: A warning. The administrator can approve above the limit after confirming (FR-024).
- Q: Should requests that pass every check be approved automatically? → A: No. Every request is decided by the administrator (FR-010).
- Q: Which decision support comes in this feature? → A: The signals Muni can count from its own data: users against the limit, open requests, active users, and the backer's record. Cost and health come with feature 8 (FR-021, FR-022).

## User Scenarios & Testing *(mandatory)*

### Roles in this feature

- **Administrator**: set in configuration (AC-11). Approves or declines requests, invites people to Muni, sets the user limit, and writes the "Run by" text.
- **Owner**: the owner of a list. Can invite people to the list. An invitation to a person without an account becomes a request the owner backs.
- **Backer**: the owner whose list invitation a request came through.
- **Requester**: a person without an account who has asked to join. Has no access to Muni until approved.
- **User**: anyone with an account.

### User Story 1 - Everyone can see that Muni is invite-only (Priority: P1)

Ola opens Muni's address. The sign-in page says "Muni is by invitation only", and below it, the text Petter wrote: "Run by the Hvammen family". Kari, who already uses Muni, opens the share sheet for a list and reads that people new to Muni need the administrator's approval. In Settings, under "About this Muni", every user can read the same rules.

**Why this priority**: AD-15. Users must know the rules before they invite someone, and new people must know why they wait. Every other story depends on people understanding that Muni is closed.

**Independent Test**: Open the sign-in page without a session, refuse a sign-in, open a list's share sheet as an owner, open a list invitation as a person without an account, and open Settings as a user. Check that each says that Muni is by invitation only, in both languages. Check that the administrator's name and email address appear on none of the pages for people without an account, and that the "Run by" text appears there when it is set.

**Acceptance Scenarios**:

1. **Given** the sign-in page, **When** anyone opens it, **Then** it says that Muni is by invitation only, and shows the administrator's "Run by" text if one is set (AD-15).
2. **Given** a person whose sign-in is refused, **When** they are told so, **Then** the message says that Muni is by invitation only, and offers "Ask to join" when requests without a backer are on (User Story 4).
3. **Given** an owner who shares a list, **When** the share sheet or the members view offers to invite, **Then** it says that people who are new to Muni need the administrator's approval before they can join.
4. **Given** a list invitation opened by a person without an account, **When** it is shown, **Then** it says that Muni is by invitation only and that the administrator approves new people first.
5. **Given** any user, **When** they open Settings, **Then** "About this Muni" says that Muni is by invitation only, that the administrator approves new people, and who the administrator is.
6. **Given** a page that a person without an account can see, **When** it is shown, **Then** it never shows the administrator's name or email address, only the "Run by" text if one is set.
7. **Given** the administrator on the admin page, **When** they write or clear the "Run by" text, **Then** the pages for people without an account show the new text, or none, at once.

---

### User Story 2 - An owner invites a new person, who asks to join (Priority: P1)

Kari sends an invitation link to "Holiday packing" to Ola, who has no account. Ola opens it, signs in, and reads: "Kari has invited you to Holiday packing. Muni is by invitation only, so the administrator approves new people first." He may write a short message, and taps "Ask to join". The page says "Request sent. Open this link again to see if you have been let in." In Kari's members view, the invitation now says "Waiting for approval". When Petter approves, Kari gets a notification, Ola gets an account and becomes an editor of the list, and the next time Ola opens the link or signs in, he is in.

**Why this priority**: SH-02 as changed by ADR-027, and AD-11. This is the most common way a new person comes to Muni, and the core of the change.

**Independent Test**: As owner A, invite person B, who has no account. Open the link as B, sign in, and send a request. Check that B has no account and no access, and that A sees "Waiting for approval". Approve it as the administrator, and check that B has an account, is an editor of the list, and that A got a notification. Repeat with a decline, and check that B gets no account, that A is told, and that B sees the outcome on their next sign-in. Check that a person who already has an account still joins a list at once.

**Acceptance Scenarios**:

1. **Given** a person who already has an account, **When** they open a valid list invitation, **Then** they join the list as before, with no approval (SH-02).
2. **Given** a person without an account, who is not on the allowlist, **When** they open a valid list invitation and sign in, **Then** they see who invited them, the list's name, that Muni is by invitation only, an optional message field of up to 280 characters, and "Ask to join" and "No thanks". No account is created.
3. **Given** the person taps "Ask to join", **When** the request is sent, **Then** a request backed by the owner is created, the invitation link is used up and held by the request, and the person is told that their request is waiting.
4. **Given** the person taps "No thanks", **When** they leave, **Then** no request is created, and the link stays usable until it runs out.
5. **Given** a person without an account whose email address is on the allowlist, **When** they open a list invitation and sign in, **Then** they get an account and join the list at once, with no request (AC-10, AC-12).
6. **Given** an open request backed by an owner, **When** the owner opens the members view, **Then** the invitation shows "Waiting for approval", with the requester's name as they gave it at sign-in.
7. **Given** the administrator approves the request, **When** it is approved, **Then** the person's account is created, they become an editor of the list, the request's personal data is cleared, and the backer gets a push notification that their guest was let in.
8. **Given** an approved request, **When** the person next opens the link or signs in, **Then** they are signed in, and the list is on their home page.
9. **Given** the administrator declines the request, **When** it is declined, **Then** no account is created, the backer gets a push notification that the request was not approved, and the person sees "Your request was not approved" if they open the link or sign in within 30 days.
10. **Given** an open request, **When** the person opens the link or signs in again, **Then** they see that their request is waiting, and can withdraw it.
11. **Given** an open request backed by an owner, **When** the owner revokes the invitation, **Then** the request is withdrawn, it leaves the administrator's queue, and the person is told the invitation was withdrawn if they come back.

---

### User Story 3 - The administrator decides, with help from the system (Priority: P1)

Petter's phone shows "New request to join". He taps it, and Muni opens the admin page on the request. At the top it says "Within limits", or "2 warnings". Below that are the person's name, email address and message, and who backed them. Then come the numbers behind the verdict: "12 users of 20. With this request and 1 other waiting: 14", "9 of 12 users active in the last 30 days", and "Kari: using Muni since March, has brought in 3 people, 3 active, none blocked". He taps "Approve" or "Decline".

**Why this priority**: AD-11, AD-14, AD-13 and AD-06. Without the queue, nobody new can join. The decision support is what lets the administrator decide with confidence rather than by guesswork.

**Independent Test**: Create requests with and without a backer, with a backer who has brought in a blocked user, and with the users at the limit. Check the notification to the administrator, the verdict and each signal against known data, and that approving above the limit asks for confirmation. Check that an ordinary user cannot see or decide requests.

**Acceptance Scenarios**:

1. **Given** a new request, **When** it is created, **Then** the administrator gets a push notification "New request to join", which opens the admin page on the request (AD-06). It holds no name or email address.
2. **Given** open requests, **When** the administrator opens the admin page, **Then** a "Requests to join" section lists them, oldest first, with the number waiting. The link to the admin page in Settings shows the same number.
3. **Given** a request, **When** it is shown, **Then** it shows the person's name and email address from their sign-in, their message if any, when they asked, when it expires, and how they came: "Invited by Kari to a shared list" or "Asked without an invitation". It never shows the list's name (AD-05).
4. **Given** a request, **When** it is shown, **Then** it shows the decision support: users now against the user limit, with how many there would be if this and the other open requests were approved; active users in the last 30 days against all users; and, for a backed request, how long the backer has used Muni, how many people they have brought in, and how many of those are active or blocked (AD-14).
5. **Given** the signals, **When** the request is shown, **Then** a verdict sums them up as "Within limits" or with each warning written out. The warnings are: approving would take Muni over the user limit; someone the backer brought in has been blocked; and the backer is blocked. A request without a backer is marked "No one in Muni has invited this person", as a note, not a warning.
6. **Given** a request, **When** the administrator taps "Approve" or "Decline", **Then** it is decided at once, and leaves the queue. There is no automatic approval.
7. **Given** approving would take Muni over the user limit, **When** the administrator taps "Approve", **Then** they are asked to confirm, with the numbers, and can approve anyway (AD-13).
8. **Given** a request that is not decided within 14 days, **When** the time passes, **Then** it expires: it leaves the queue, its personal data is cleared, the backer is told, and the person sees that it expired if they come back within 30 days.
9. **Given** a user who is not the administrator, **When** they try to see, approve or decline requests, **Then** the server refuses (AD-01, ADR-009).
10. **Given** cost and health figures, **When** feature 8 builds them, **Then** they join the decision support. In this feature, the request shows no empty or placeholder figures for them.

---

### User Story 4 - Ask to join without an invitation (Priority: P2)

Ola's colleague hears about Muni and signs in. She is told that Muni is by invitation only, with Petter's "Run by" text. She writes "Ola's colleague, he said I could ask", and taps "Ask to join". The page says that her request is waiting, and that she can come back and sign in to see the outcome.

**Why this priority**: AD-11. It turns a refusal into a way to ask, but most new people arrive through an owner's invitation, so this is P2.

**Independent Test**: Sign in as a person with no account and no invitation. Send a request with a message, and check the administrator's queue. Sign in again and see that the request is waiting, then withdraw it. Fill the queue to the limit, and check that the next person is told Muni is not taking requests now. Turn requests without a backer off, and check that the option is gone.

**Acceptance Scenarios**:

1. **Given** a person without an account, an invitation or a place on the allowlist, **When** their sign-in is refused and requests without a backer are on, **Then** they can send a request with an optional message of up to 280 characters (AD-11).
2. **Given** the person sends a request, **When** it is created, **Then** they are told it is waiting, and that they can sign in again to see the outcome. No account is created.
3. **Given** a person with an open request, **When** they sign in again, **Then** they see that the request is waiting, with when it expires, and can withdraw it. They cannot send a second request.
4. **Given** the number of open requests without a backer has reached the limit, **When** another person's sign-in is refused, **Then** they are told that Muni is not taking requests right now, and that they can ask someone who uses Muni to invite them.
5. **Given** the administrator turns requests without a backer off, **When** a person's sign-in is refused, **Then** they are told that Muni is by invitation only, without "Ask to join". Open requests stay in the queue.
6. **Given** a person whose request was declined or expired less than 30 days ago, **When** they sign in, **Then** they see the outcome, and cannot send a new request until 30 days have passed.

---

### User Story 5 - The administrator invites someone to Muni without a list (Priority: P2)

Petter's sister wants to try Muni, but he has no list to share with her yet. On the admin page he taps "Invite to Muni", and the phone's share menu opens with a link he sends her in a message. She opens it, signs in, and sees "Petter has invited you to Muni", with "Join" and "No thanks". She taps "Join" and gets an account, with an empty home page. No request is made, because the administrator chose her.

**Why this priority**: AD-10. It lets the administrator bring someone in directly, without a list to share and without telling them to sign in by hand, as with the allowlist. The allowlist already does this in a cruder way, so this is P2.

**Independent Test**: As the administrator, create an invitation to Muni and open it in another browser as a person with no account and not on the allowlist. Sign in, join, and check the new account, its empty home page and its row on the admin page. Open the same link again and check that it no longer works. Create a second link, revoke it, and check that it no longer works. As an ordinary user, try to create an invitation to Muni and check that the server refuses.

**Acceptance Scenarios**:

1. **Given** the administrator on the admin page with a connection, **When** they tap "Invite to Muni", **Then** a new one-time link is created and the device's share menu opens with the link and a short text in the administrator's language. Where the device has no share menu, the link is copied and the app says so (AD-10).
2. **Given** a person who is not signed in, **When** they open the link, **Then** they are asked to sign in first, and come back to the invitation afterwards.
3. **Given** a signed-in person with no account on the invitation, **When** it is shown, **Then** it says that the administrator, by display name, has invited them to Muni, with "Join" and "No thanks". It names no list. The person reached it through the administrator's own link, so the name may be shown here.
4. **Given** the person taps "Join", **When** they have no account, **Then** an account is created with no request, it records that they got in by the administrator's invitation, the link is used up, and they land on the home page.
5. **Given** the person taps "No thanks", **When** they have no account, **Then** no account is created, and the link stays usable until it runs out.
6. **Given** a person who already has an account, **When** they open the link, **Then** the app says they already have access and opens the home page, and the link stays unused.
7. **Given** a link that has been used, is more than 7 days old, or has been revoked, **When** anyone opens it, **Then** they are told that the invitation no longer works, and no account is created (SH-03).
8. **Given** the admin page, **When** there are invitations to Muni that still work, **Then** they are shown with when each was created and expires, and the administrator can revoke each one.
9. **Given** Muni is at or over the user limit, **When** the administrator creates an invitation to Muni or adds an address to the allowlist, **Then** they are warned with the numbers, and can go on (AD-13).
10. **Given** a user who is not the administrator, **When** they try to create, see or revoke an invitation to Muni, **Then** the server refuses (AD-01, ADR-009).

---

### Edge Cases

- **An installation updated to this version**: users and lists are unchanged. List invitation links that are still open keep working, but a new person who uses one now sends a request instead of getting an account. The release notes say so.
- **A person with an open request opens a second list invitation**, from another owner: they are told that they already have a request waiting. The second invitation stays unused. When the first request is approved, the second invitation works as for any user.
- **A person with an open request is added to the allowlist, or gets an invitation to Muni**: when they next sign in, they get an account through that way in, and their request is withdrawn.
- **The backer deletes the list, leaves it, is removed from it or deletes their account while the request is open**: the request stays in the queue, marked "The invitation's list is no longer available". If approved, the person gets an account but joins no list.
- **The backer is blocked while the request is open**: the request stays, with the warning that the backer is blocked (feature 7).
- **Two administrators, one after another** (the administrator changes in configuration): open requests stay in the queue for the new administrator. The former administrator's invitations to Muni stop working, since only the administrator may let people in.
- **The administrator has notifications off**: requests still arrive, and the count on the admin page link in Settings shows them.
- **A blocked user signs in**: they are told that their account is blocked (feature 7), and are not offered a request.
- **A person whose account was deleted** (AC-05) signs in again: they have no account, and are treated as a new person.
- **The administrator approves a request from a person whose email address now belongs to an account**, for example because they joined through the allowlist meanwhile: no second account is created, and the request is closed as approved.
- **Two people decide on the same request at once**, for example on two of the administrator's devices: the first decision wins, and the second device is told that the request was already decided.
- **A message with links or odd characters**: it is shown as plain text, never as a link or formatting.
- **A user limit lower than the number of users**: allowed. Nobody is removed, and every new way in shows the warning.
- **Making a request, approving and declining offline**: they need a connection, and the app says so.

## Requirements *(mandatory)*

### Functional Requirements

**Invite only**

- **FR-001**: A new account MUST be created only for the administrator, for an email address on the allowlist, through the administrator's invitation to Muni, or when the administrator approves a request to join (AC-10, ADR-027). This MUST NOT be a setting.
- **FR-002**: Muni MUST say that it is by invitation only on the sign-in page, when sign-in is refused, in the share sheet and members view when an owner invites, on a list invitation opened by a person without an account, and in "About this Muni" in Settings (AD-15).
- **FR-003**: Pages that a person without an account can see MUST NOT show the administrator's name or email address, except on the administrator's own invitation to Muni. They MUST show the administrator's "Run by" text when one is set.
- **FR-004**: The administrator MUST be able to write, change and clear a "Run by" text of up to 80 characters on the admin page.

**Requests backed by an owner**

- **FR-005**: A person who already has an account, or whose email address is on the allowlist, MUST join a list from a valid list invitation as before, with no request (SH-02).
- **FR-006**: A person without an account and not on the allowlist who signs in from a valid list invitation MUST be offered to ask to join, with an optional message of up to 280 characters. Sending it MUST create a request backed by the invitation's owner, and MUST use up the link. "No thanks" MUST leave the link unused. If the person withdraws their request, the link MUST work again until it runs out. A declined or expired request leaves the link used up.
- **FR-007**: The owner MUST see a used invitation with an open request as "Waiting for approval" in the members view. Revoking it MUST withdraw the request.
- **FR-008**: When a backed request is approved, the person's account MUST be created, and they MUST become an editor of the list if the list and the backer's ownership still exist. The account MUST record that they got in by a request backed by the owner (AD-03).

**Deciding**

- **FR-009**: The administrator MUST get a push notification for each new request, with no name or email address in it, which opens the admin page on the request (AD-06).
- **FR-010**: The admin page MUST have a "Requests to join" section, oldest first, where the administrator approves or declines each open request. There MUST NOT be automatic approval (AD-11). The link to the admin page in Settings MUST show the number of open requests.
- **FR-011**: Each request MUST show the name and email address from the person's sign-in, their message, when they asked, when it expires, and how they came, without the list's name (AD-05).
- **FR-012**: A request not decided within 14 days MUST expire.
- **FR-013**: The backer MUST get a push notification when their request is approved, declined or expires.
- **FR-014**: When a requester opens the link or signs in, they MUST see the state of their request:
  - **waiting**: they see this, and MUST be able to withdraw the request;
  - **approved**: they are signed in, and see that they have access;
  - **declined** or **expired**: they see the outcome, for 30 days after it;
  - **withdrawn by the owner**: they are told that the invitation no longer works;
  - **withdrawn by themselves**: they can ask again.

  Muni MUST NOT send email.
- **FR-015**: A person MUST have at most one open request. After a decline or expiry, they MUST NOT be able to send a new request for 30 days.
- **FR-016**: A request's name, email address, sign-in identity and message MUST be cleared when it is approved, declined, withdrawn or expires. After a decline or expiry, only a one-way fingerprint of the sign-in identity MUST be kept, for 30 days, to apply FR-014 and FR-015, and then cleared (NF-13, ADR-027).
- **FR-017**: When the administrator approves, and the person's email address already belongs to an account, Muni MUST NOT create a second account.

**Requests without a backer**

- **FR-018**: A person without an account whose sign-in is refused MUST be offered to ask to join, with an optional message of up to 280 characters, when requests without a backer are on (AD-11).
- **FR-019**: The administrator MUST be able to turn requests without a backer on and off; they are on by default. At most 10 requests without a backer MUST be open at a time. When they are off or the limit is reached, the person MUST be told that Muni is not taking requests now, and that they can ask someone who uses Muni to invite them.

**Decision support**

- **FR-020**: Each request MUST show: the number of users against the user limit, and the number there would be if this and the other open requests were approved; the number of users active in the last 30 days against all users; and, for a backed request, when the backer started using Muni, how many people they have brought in, and how many of those are active and how many are blocked (AD-14).
- **FR-021**: Each request MUST show a verdict, "Within limits" or each warning written out. The warnings MUST be: approving would go over the user limit; someone the backer brought in is blocked; the backer is blocked. A request without a backer MUST be marked as such, as a note.
- **FR-022**: The decision support MUST be built so that feature 8 can add cost against the budget and the installation's health as signals and warnings (AD-12), and MUST NOT show empty figures for them before then.

**User limit**

- **FR-023**: The administrator MUST be able to set a user limit from 1 to 1,000 on the admin page, 20 by default (AD-13). The limit counts users that are not deleted, blocked users included.
- **FR-024**: The limit MUST be soft. Approving a request, creating an invitation to Muni, or adding an address to the allowlist when Muni is at or over the limit MUST warn with the numbers and ask to confirm, and MUST be allowed after confirming.

**Invitation to Muni**

- **FR-025**: The administrator MUST be able to create a one-time invitation link to Muni, not tied to any list, on the admin page, and send it through the device's share menu with a short text in the administrator's language. Where the device has no share menu, the app MUST copy the link and say so (AD-10).
- **FR-026**: An invitation to Muni MUST follow the rules for list invitations from feature 4: hard to guess, never stored in a usable form, sign-in first, confirm with "Join" or "No thanks", usable to join once, and stops working after 7 days or when revoked (SH-03, feature 4 FR-003 to FR-008).
- **FR-027**: Joining through an invitation to Muni MUST create an account with no request, MUST record that the person got in by the administrator's invitation (AD-03), and MUST NOT add them to any list. A person who already has an account MUST be taken to the home page, and the link MUST stay unused.
- **FR-028**: The admin page MUST show the invitations to Muni that still work, with when each was created and expires, and MUST let the administrator revoke each one.

**Access, privacy and logging**

- **FR-029**: Only the administrator MUST be able to see and decide requests, create, see and revoke invitations to Muni, set the user limit, turn requests without a backer on and off, and write the "Run by" text. The server MUST check this on every request through the shared access layer (AD-01, ADR-009).
- **FR-030**: A requester MUST NOT get any access to lists, tasks or users before their request is approved. They MUST only see their own request.
- **FR-031**: The automated access tests MUST cover every action in this feature for the administrator, an owner, an editor, a requester, a person without an account or request, a blocked user and a visitor without a session (SV-05). They MUST check that no non-administrator can create an account without approval.
- **FR-032**: Logs, traces, metrics and notifications MUST NOT contain names, email addresses, messages or sign-in identities of requesters, or list names (ADR-014, OB-02).

**Connection, language and accessibility**

- **FR-033**: Sending, withdrawing and deciding requests, inviting to Muni, and changing the settings in this feature MUST need a connection, and the app MUST say so when offline.
- **FR-034**: Every text in this feature, including notifications and share texts, MUST exist in Norwegian (Bokmål) and English (NF-18). A requester sees the language of their device.
- **FR-035**: Every page and control in this feature MUST meet WCAG 2.1 AA (NF-15, NF-16), work in light and dark mode (NF-17), follow the system text size, and be usable with VoiceOver, TalkBack and a keyboard. The verdict and its warnings MUST be read by the screen reader, and MUST NOT rely on color alone. Each control MUST have a name and a touch target of at least 44 by 44 pixels (UX-14).

**Unchanged**

- **FR-036**: Every function from features 2 to 7 MUST keep working as before for people who already have an account, including list invitations to them.

### Key Entities

- **Request to join**: a person without an account asking to join. Holds their name, email address and sign-in identity from Microsoft, an optional message, the list invitation it came through if any, its state (open, approved, declined, withdrawn, expired), when it was made, and when and by whom it was decided. Personal data is cleared once it is decided (FR-016). Matches JoinRequest in section 10 of the requirements.
- **Invitation**: from feature 4. A list invitation to a person without an account now leads to a request.
- **Invitation to Muni**: the administrator's one-time link that is not tied to a list (AD-10). It follows the rules of a list invitation, and is kept apart from list invitations (see the [plan's research R11](research.md#r11-the-invitation-to-muni-its-own-table-joined-through-the-pass)).
- **Installation settings**: the user limit, whether requests without a backer are on, and the "Run by" text. Set by the administrator.
- **User**: from features 2 to 7. Records how the user got in, now also by approved request with its backer, or by the administrator's invitation.
- **Allowlist entry**: from feature 4. Unchanged; still a direct way in.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In the access tests, 0 accounts are created by anyone but the administrator without an approved request, through every way a non-administrator can try.
- **SC-002**: With notifications on, the administrator gets a new request within 1 minute of it being sent.
- **SC-003**: The administrator can read a request with all its signals on one screen of a phone, and decide it, in under 30 seconds.
- **SC-004**: After approval, a person who opens the link again is in the list within 1 minute, with no other step.
- **SC-005**: Each of the five places in FR-002 says that Muni is by invitation only, in both languages, and 0 pages for people without an account show the administrator's name or email address.
- **SC-006**: After a request is decided, a search of the database finds 0 copies of the requester's name, email address or message in the request, and 0 fingerprints older than 30 days.
- **SC-007**: Every number in the decision support matches a count made by hand from test data.
- **SC-008**: A scan of the logs after requests, decisions, expiries and invitations to Muni finds no names, email addresses, messages or list names.
- **SC-009**: The pages in this feature have no WCAG 2.1 AA failures in an automated check, in both languages and both themes.
- **SC-010**: 100% of the texts in this feature, including notifications, exist in both Norwegian (Bokmål) and English.

## Assumptions

- **Feature 7 comes first.** This feature adds sections to its admin page, and uses its blocking and its record of how users got in.
- **Requests are decided by one administrator.** Muni has one, set in configuration (AC-11).
- **Requesters are identified by their Microsoft sign-in**, which confirms their email address. Requests can only be sent after signing in, which limits spam.
- **No email.** The backer is the natural messenger for a backed request, because they sent the link. A person without a backer must come back and sign in. Email would need a service and its own ADR.
- **The limits are fixed, not settings**: 14 days for a request, 30 days before a declined person can ask again, 10 open requests without a backer, and 280 characters for a message. The plan may adjust them.
- **Cost and health** in the decision support come with feature 8 (AD-12), which also decides whether the app reads figures from Azure. At this size, cost hardly changes with each user, so capacity and activity are the main signals.
- **Waitlist**: the earlier AD-11 waitlist is replaced by requests without a backer.
- **Not in this feature**: automatic approval, email, cost and health signals (feature 8), adding an existing user directly by email (SH-08), and the administrator deleting a user's account.
