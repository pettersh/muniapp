# Contract: screens (feature 7)

The admin page (`apps/web/src/pages/admin-page.tsx`) is rebuilt around the data of `GET /api/admin` ([admin-api.md](admin-api.md)). A new page for the administrator, Usage and health (`apps/web/src/pages/usage-page.tsx`), shows the statistics of `GET /api/admin/usage` ([research R16](../research.md#r16-statistics-on-a-page-of-their-own-usage-and-health)). The profile menu gets an entry for it. The sign-in page and the code entry get one new message. Every control uses React Aria Components (ADR-010). Every text comes from `packages/shared/src/i18n/{nb,en}.json` (constitution VIII).

## The admin page

Reached from the profile menu's "Admin" (feature 2), shown only to the administrator. The server decides: anyone else gets `403` and "Not available", as today.

**Loading**: the page calls `GET /api/admin` and shows "Loading…" in a `role="status"` region. Offline, it shows `admin.offline` ("The admin page needs a connection") and loads when the device comes online (FR-022). A failure shows `admin.loadFailed` with "Try again".

**Sections**, each an `<h2>` in a `<section aria-labelledby>`, in this order ([research R14](../research.md#r14-the-page)):

### 1. New in the last 30 days

- Heading `admin.new.heading` with the count: "New in the last 30 days (2)".
- The new users' rows (below), newest first, or `admin.new.none` ("No new users in the last 30 days").

### 2. Users

- Heading `admin.users.heading` with the count.
- A sort control, a React Aria `Select` labelled `admin.users.sort`: "Newest first" (default), "Name", "Last active". Name sorts with `Intl.Collator` in the language in use; last active puts unknown last.
- Every user's row.

### The user row

A `<ul>` of `<li>`, each an `<article>`-like group labelled by the user's name:

| Part | Content |
| --- | --- |
| Initials | `UserInitials` with `initials(name)`, `aria-hidden` (FR-005) |
| Name | The display name; "(you)" and `admin.user.administrator` badge on the administrator's row (FR-004) |
| Email | The address, wrapped with `overflow-wrap: anywhere` on a narrow screen |
| Way in | `admin.via.admin` "Administrator", `admin.via.allowlist` "On the allowlist", `admin.via.invitation` "Invited by {{name}}", or `admin.via.invitationDeleted` "Invited by a deleted user" (FR-007) |
| Sign-in method | `admin.method.microsoft` "Microsoft" (the methods joined) |
| Signed up | The date, formatted for the language |
| Last active | A relative time ("today", "3 days ago") with `Intl.RelativeTimeFormat`, in a `<time dateTime>` whose `title` and accessible name hold the full date; `admin.user.neverActive` "Not known" when null |
| Lists | `admin.user.lists_one` / `_other` "{{count}} lists" |
| Status | `admin.status.active` "Active", or `admin.status.blocked` "Blocked {{date}}" with a text label, never color alone |
| Action | "Block" or "Unblock" button, not on the administrator's row (FR-008) |

The row is a card that stacks on a narrow screen and lays the details out in two columns on a wide one. With 100 users the page stays one scrolling list (spec edge case "Many users").

### Blocking

- "Block" (`admin.block`), with the accessible name `admin.blockLabel` "Block {{name}}", opens a React Aria `AlertDialog`:
  - title `admin.block.confirmTitle` "Block {{name}}?";
  - body `admin.block.confirmBody`: "{{name}} is signed out on every device at once and cannot sign in again until you unblock them. Nothing of theirs is deleted, and their shared lists stay as they are.";
  - buttons `admin.block.confirm` "Block" and `common.cancel`. Focus starts on "Cancel".
- On success the row shows "Blocked", focus returns to the row's button, now "Unblock", and `admin.blocked` "{{name}} is blocked" is announced through the page's `Announcer`.
- "Unblock" (`admin.unblock`, `admin.unblockLabel`) opens a shorter `AlertDialog`: `admin.unblock.confirmTitle` "Unblock {{name}}?", `admin.unblock.confirmBody` "{{name}} can sign in again and finds everything as it was." On success, `admin.unblocked` is announced.
- A failure keeps the row as it was, and announces `admin.blockFailed` or, offline, `admin.offline`.

Blocking takes the button and the confirmation: 2 taps (SC-006).

### 3. Who may join

The `Allowlist` component from feature 4, unchanged.

## The Usage and health page

At `/admin/usage`, with the title `usage.title` "Usage and health" ("Bruk og helse") as the page's `<h1>`. Reached from the profile menu's "Usage and health", shown only to the administrator. The server decides: anyone else gets `403` and `admin.notAvailable` "This page is not available", as on the admin page. Feature 8 adds a health section to the same page (AD-12); until then it has only the figures.

**Loading**: the page calls `GET /api/admin/usage?timeZone=<device zone>`, with the zone from `Intl.DateTimeFormat().resolvedOptions().timeZone`, and shows "Loading…" in a `role="status"` region. Offline, it shows `usage.offline` ("This page needs a connection") and loads when the device comes online (FR-022). A failure shows `usage.loadFailed` with `admin.retry` "Try again".

### Figures

All numbers formatted with `Intl.NumberFormat` for the language. The parts come in this order; each chart's `<figcaption>` names it, and "Lists and tasks" has the heading `usage.listsAndTasks`:

| Part | Form | Content |
| --- | --- | --- |
| Users | Bar chart | `usage.users` with total, then "Active in the last 30 days", "7 days", "24 hours", each as a number and "{{count}} of {{total}}" (FR-025, FR-026). Under the chart: "{{active}} active, {{blocked}} blocked" |
| Lists and tasks | Three numbers in a `<dl>` | "Lists", "Open tasks", "Completed tasks" (FR-027) |
| Tasks completed | Column chart | `usage.completedPerDay`: the 7 days, oldest first, each labelled with the short weekday and date, "today" on the last (FR-028) |
| Features | Bar chart | "Share a list", "Used My Day this week", "Set a reminder this month", each "{{count}} of {{total}}" (FR-029) |
| Devices | Bar chart | `usage.devices` with the total, then "iPhone or iPad", "Android", "Desktop", "Other" (FR-030) |

**Charts** ([research R13](../research.md#r13-charts-without-a-chart-library)): a `<figure>` with a `<figcaption>`, holding a `<ul>` where each `<li>` has the label, the number as text, and a bar `<div aria-hidden="true">` sized as a share of the chart's largest value. A chart of zeros shows empty tracks with "0". The bar is `--color-accent` on a track of `--color-surface` with a `--color-border` outline; `contrast.test.ts` checks the accent and the border for 3:1 against the background in both themes.

## The profile menu

For the administrator, the menu's list has "Usage and health" (`menu.usage`) right below "Admin" (`menu.admin`), with the Fluent UI System Icon `dataUsage` (24 regular, MIT), linking to `/admin/usage` the same way "Admin" links to `/admin`. Nobody else sees either entry.

## The sign-in page and the code entry

- `signIn.error.blocked`: "Your account is blocked. Contact the administrator of this Muni if you think this is a mistake." Shown by the sign-in page for `?error=account_blocked`, and by the code entry when the redeem answers `account_blocked` (FR-010).
- The message is in the same `role="alert"` region as the other sign-in errors.

## Keyboard and screen reader

- Every button and the sort control are reachable with Tab, in reading order, with a visible focus ring, and have a touch target of at least 44 by 44 pixels (UX-14).
- Each row is a list item whose accessible name is the user's name; its details are read in the order of the table above. The full date of "last active" is in the accessible name, not only in a tooltip.
- The dialogs trap focus, close with Escape, and return focus to the button that opened them.
- Results of blocking and unblocking are announced (FR-024).
- Charts are read as lists of label and number; the bars are hidden from the screen reader.
- axe runs on the loaded admin page, with blocked and active users and the dialog open, and on the loaded Usage and health page, in both languages and both themes (SC-007, SC-012).

## New translation keys

`admin.offline`, `admin.loadFailed`, `admin.retry`, `admin.new.heading`, `admin.new.none`, `admin.users.heading`, `admin.users.sort`, `admin.users.sort.newest`, `admin.users.sort.name`, `admin.users.sort.lastActive`, `admin.user.administrator`, `admin.user.you`, `admin.user.email`, `admin.user.signedUp`, `admin.user.lastActive`, `admin.user.neverActive`, `admin.user.lists_one`, `admin.user.lists_other`, `admin.user.method`, `admin.method.microsoft`, `admin.via.admin`, `admin.via.allowlist`, `admin.via.invitation`, `admin.via.invitationDeleted`, `admin.status.active`, `admin.status.blocked`, `admin.block`, `admin.blockLabel`, `admin.block.confirmTitle`, `admin.block.confirmBody`, `admin.block.confirm`, `admin.blocked`, `admin.unblock`, `admin.unblockLabel`, `admin.unblock.confirmTitle`, `admin.unblock.confirmBody`, `admin.unblock.confirm`, `admin.unblocked`, `admin.blockFailed`, `menu.usage`, `usage.title`, `usage.offline`, `usage.loadFailed`, `usage.users`, `usage.active.month`, `usage.active.week`, `usage.active.day`, `usage.share`, `usage.activeBlocked`, `usage.listsAndTasks`, `usage.lists`, `usage.openTasks`, `usage.completedTasks`, `usage.completedPerDay`, `usage.today`, `usage.features`, `usage.feature.sharing`, `usage.feature.myDay`, `usage.feature.reminders`, `usage.devices`, `usage.device.ios`, `usage.device.android`, `usage.device.desktop`, `usage.device.other`, `signIn.error.blocked`. `admin.moreToCome` is removed.
