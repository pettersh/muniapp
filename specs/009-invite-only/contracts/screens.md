# Contract: screens (feature 7b)

The screens this feature adds and changes, in the style of features 3b and 7 (ADR-025). Every text comes from `packages/shared/src/i18n/{nb,en}.json` (NF-18). Decisions: [research R16](../research.md#r16-screens).

## The sign-in page

- **Always**, below the Microsoft button: "Muni is by invitation only." Below that, the "Run by" text from `GET /api/about`, when it is set. The page never shows the administrator's name or email address (FR-003).
- **`?error=join_needed`**: the page replaces itself with `/join`, keeping nothing of the error in the address.
- **The code entry**: on the handoff's `join` state, it ends the sign-in and opens `/join`.
- **`not_invited`**, from an older link: "Muni is by invitation only. Sign in again to ask to join."

## The join page, `/join`

The page needs no session. It shows one state from `GET /api/join` ([contracts/join-api.md](join-api.md#get-apijoin)). Every state has:

- the heading "Muni is by invitation only";
- the "Run by" text, if set;
- "Signed in with Microsoft as «email»", with "Use another account". That link clears the pass and starts a sign-in.

| State | Shows | Actions |
| --- | --- | --- |
| No pass (`401`) | "Sign in with Microsoft to ask to join, or to see your request." | "Sign in" |
| `ask`, from a list | "«inviter» has invited you to «list». The administrator approves new people first." | Message field, "Ask to join", "No thanks" |
| `ask`, no backer | "You can ask the administrator to let you in. Write a few words about who you are." With `invitationGone`: "The invitation you used no longer works." first | Message field, "Ask to join", "No thanks" |
| `closed` | "Muni is not taking requests right now. Ask someone who uses Muni to invite you." With `invitationGone`, as above | "Close" |
| `waiting` | "Your request is waiting for the administrator. It expires «date». Open your invitation link again, or sign in, to see if you have been let in." | "Withdraw request" |
| `declined` | "Your request was not approved. You can ask again from «date»." | "Close" |
| `expired` | "Your request expired before the administrator decided. You can ask again from «date»." | "Close" |
| `welcome`, `own` | "«administrator» has invited you to Muni." | "Join", "No thanks" |
| `welcome`, not `own` | "«administrator» has invited you to Muni. Go back to the Muni app where you signed in, to join." | "Close" |
| `member` | "You already have access to Muni." | "Sign in" |

The parts of the page:

- **The message field** is a React Aria `TextField` with a visible label, "Message to the administrator (optional)". It shows "«n» of 280 characters left", which is announced politely when 20 or fewer are left. The count is in code points.
- **"Ask to join"** sends `POST /api/join/request`. The page then shows `waiting`, and announces "Request sent". A `409` shows the state the server gave, with the reason announced.
- **"No thanks" and "Close"** call `DELETE /api/join`, and go to the sign-in page.
- **"Withdraw request"** asks first: "Withdraw your request? You can ask again later." It then calls `DELETE /api/join/request`, and shows the new state.
- **"Join"** calls `POST /api/auth/join/accept`.
  - On `{ ok: true }`, the app loads the session and opens the home page, which is empty.
  - On `member`, it goes to sign-in.
  - On `409`, it shows "This invitation no longer works. Ask the administrator for a new one."
- **Offline**: the actions are disabled, with "You need a connection to ask to join." (FR-033).
- **Text from people**: the list's name and the inviter's name are plain text, never links (spec edge case).

## The invitation to Muni, `/welcome#<token>`

This works as feature 4's `/invite`:

1. The token is kept in the tab under its own key, and taken out of the address bar.
2. **Without a session**: "You have been invited to Muni. Sign in with Microsoft to continue." with "Sign in". The sign-in carries the token as `additionalData.muniInvitation`, and ends on `/join`.
3. **With a session**: the app calls `POST /api/muni-invitations/lookup`, says "You already have access to Muni", forgets the token, and opens the home page.

## Sharing a list

- **The share sheet** (`sharing-button.tsx`) and **the members view** show, next to "Invite with link": "People new to Muni need the administrator's approval before they can join." (FR-002)
- **The members view's invitations**:
  - an entry with `state: "waiting"` shows "«name» · Waiting for approval", where the name is plain text;
  - its revoke button is named "Withdraw invitation for «name»", and asks first: "The request to join will be withdrawn too.";
  - an `active` entry is as before.
- **The share text** sent with a link (`share-text.ts`) gains a sentence: "If you are new to Muni, the administrator approves you first."

## Settings

- **"About this Muni"**, a new card at the bottom: "Muni is by invitation only. «adminName» is the administrator, and approves new people." It also shows the "Run by" text, if set. It uses `GET /api/about`. Offline, it shows the last answer it got, or leaves the name out.
- **The link to the admin page**, for the administrator: "Admin", with a badge for `openJoinRequests` when it is above 0. The link's accessible name then ends with ", «n» requests to join". The link is in the profile menu, not on the Settings page, so the badge is there (changed while building).

## The admin page

Three new sections, in this order, before feature 7's sections:

### 1. Requests to join

The heading is "Requests to join (n)". With none: "No requests waiting."

Each request is a card with an `h3` of the person's name:

1. **The verdict** first:
   - "Within limits" with a check icon; or
   - "«n» warnings" with a warning icon, followed by each warning on its own line:
     - "Approving takes Muni over its user limit (21 of 20)."
     - "Someone Kari brought in has been blocked."
     - "Kari is blocked."
   - The notes follow in normal text:
     - "No one in Muni has invited this person."
     - "The invitation's list is no longer available."
   - The verdict is text with an icon, never color alone (FR-035).
2. **The person**:
   - the email address;
   - the message, in a quote, as plain text;
   - "Asked «relative time»" and "Expires «date»";
   - "Invited by «backer» to a shared list", or "Asked without an invitation".
3. **The numbers**:
   - "Users: «users» of «limit». With this request and «n» other waiting: «ifAllApproved»";
   - "Active in the last 30 days: «active» of «users»";
   - for a backed request: "«backer»: using Muni since «month year», has brought in «broughtIn» people, «broughtInActive» active, «broughtInBlocked» blocked".
4. **"Approve"** and **"Decline"**:
   - "Decline" asks first: "Decline the request from «name»? They can ask again in 30 days."
   - "Approve" goes ahead at once. On `409 over_limit` it asks: "Muni has «users» users, and its limit is «limit». Approve anyway?" with "Approve anyway" and "Cancel".
   - The result is announced ("«name» was let in" / "Request declined"), and the card goes away. Focus moves to the next card's heading, or to the section's heading.
   - `409 decided` says "This request was already decided", and reloads the section.

`/admin?request=<id>` scrolls to that card, and moves focus to its heading. When the request is no longer open, it says "This request was already decided".

### 2. Invite to Muni

- The text: "Invite a person to Muni without sharing a list. The link works once, for 7 days."
- **"Invite to Muni"**:
  - creates the link, with the over-limit dialog as above;
  - opens the device's share menu with "«administrator» has invited you to Muni, a shared to-do app: «link»";
  - without a share menu, copies the link and announces "Link copied".
- **The list of links that still work**: "Created «relative time», expires «date»", each with "Revoke", which asks first.

### 3. Invite-only settings

- **"User limit"**: a number field, 1 to 1,000, with "«users» users now" beside it. It is saved with "Save".
- **"Let people ask to join without an invitation"**: a React Aria `Switch`. It saves at once, and the result is announced. Below it: "«n» of 10 such requests waiting."
- **"Run by"**: a text field of up to 80 characters, with "Shown on the sign-in page. Leave empty to show nothing." It is saved with "Save".

Feature 7's sections follow: new users, all users, and the allowlist. A user's "How they got in" shows the new ways:

- "Asked to join, invited by «backer»";
- "Asked to join";
- "Invited to Muni".

Adding an address to the allowlist shows the over-limit dialog when the server asks for it.

## Notifications

The texts are in [research R9](../research.md#r9-notifications-to-the-administrator-and-to-the-backer). They are sent in the receiver's language, by feature 6's rule.

## Keyboard and screen reader

- **Headings**: every new section has an `h2`, and every request an `h3`, so a screen reader can jump between them.
- **Actions**: every action is a React Aria `Button`, with a touch target of at least 44 by 44 pixels (UX-14). "Approve" and "Decline" name the person: "Approve request from «name»".
- **The verdict** is read first in each card, as text. Warnings are a list, with the count in the heading text.
- **Dialogs** are React Aria `Dialog`s. They trap focus, close with Escape, and return focus to the button that opened them.
- **Results** are announced through the app's live region (`announcer.tsx`).
- **Pages**: the join page's state is in an `h1`, and focus moves to it when the state changes.
- **Contrast and themes**: every text meets 4.5:1, and icons 3:1, in light and dark mode. The contrast test gains the badge and the verdict's icons.
- **Text size**: the system text size is followed. The cards reflow at 200% text, with no horizontal scrolling at 320 pixels.

## New translation keys

Grouped by prefix. Each exists in `nb` and `en`, and the translation test checks both.

| Prefix | For |
| --- | --- |
| `inviteOnly.*` | The shared line "Muni is by invitation only", "Run by", and the share sheet's line |
| `join.*` | The join page: headings, each state's text, the message field, the buttons, the dialogs, the offline text and the announcements |
| `welcome.*` | `/welcome` |
| `settings.about.*` | "About this Muni", and the admin link's badge label |
| `members.waiting.*` | The waiting invitation, and its revoke dialog |
| `admin.requests.*` | The requests section, the verdict, warnings and notes, the numbers, the dialogs and the announcements |
| `admin.muniInvitations.*` | "Invite to Muni", the share text and the list |
| `admin.settings.*` | The three settings |
| `admin.overLimit.*` | The over-limit dialog, shared by approve, invite and the allowlist |
| `admin.via.request*`, `admin.via.muniInvitation` | How a user got in |
| `notification.joinRequest`, `notification.joinApproved`, `notification.joinDeclined`, `notification.joinExpired` | Push bodies |
| `signIn.error.notInvited` | Changed text |
| `shareText.newPeople` | The share text's new sentence |
