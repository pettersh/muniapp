# Contract: screens for reminders and notifications (feature 6)

The controls this feature adds or changes. The style is feature 3b's ([005 spec](../../005-ux-update/spec.md)). Every text is in `packages/shared/src/i18n/{nb,en}.json` (FR-036). No new routes.

## Icons

From Fluent UI System Icons (MIT), added to `fluent-icons.ts` like the others (UX-15):

| Name | Fluent icon | Used for |
| --- | --- | --- |
| `alert` | "alert" (a bell), regular | The reminder control, the row's reminder mark, the settings section |
| `alertOff` | "alert off", regular | The notifications section when blocked or off |

## Settings: Notifications

A new card on the settings page, between "Lists" and "Sync", with the `alert` icon and the heading "Notifications" (section 7.1). Its content follows the device's state ([research R12](../research.md#r12-turning-notifications-on-and-what-the-device-can-do)):

| State | Text | Action |
| --- | --- | --- |
| `notConfigured` | "Notifications are not set up on this server." | None |
| `needsHomeScreen` | "On iPhone and iPad, notifications only work when Muni is on the home screen. Tap Share, then Add to Home Screen, and open Muni from there." | None |
| `unsupported` | "This browser cannot show notifications." | None |
| `blocked` | "Notifications are blocked for Muni. Allow them in your phone's or browser's settings for this site, then come back." | None |
| `off` | "Notifications are off on this device. Turn them on to get reminders here." | Button "Turn on notifications" |
| `on` | "Notifications are on on this device." | Button "Turn off notifications on this device" |

- **Offline** (FR-006): the button is disabled, and the text "Turning notifications on needs a connection" is linked to it with `aria-describedby`.
- **While asking**: the button is disabled and says "Turning on …" until the phone's question is answered and the server has saved the subscription.
- **Other devices**: below the state, when the last `GET /api/push` is known: "Notifications are on on 2 of your devices" (pluralised), or nothing when 0.
- **A change of state is announced** through the existing announcer ("Notifications turned on", "Notifications turned off", "Notifications are blocked").

## Task page: Remind me

A row between "Add to My Day" and the due date, in the same row style:

| Reminder state ([data-model.md](../data-model.md#derived-on-the-device)) | Row |
| --- | --- |
| `none`, `skipped` | `alert` icon and "Remind me". Opens the reminder picker |
| `pending` | `alert` icon in the accent color, "Remind me at 10:00", and below it the day ("Today", "Tomorrow", or "Wednesday 16 December"). The row opens the picker to change it; a close icon "Remove reminder" removes it |
| `due` | `alert` icon, "Reminder at 10:00", "Being sent" below |
| `waitingToSend` | `alertOff` icon, "Reminder at 10:00", "Not sent: this device was offline" below (FR-028) |
| `sent` | `alert` icon, "Reminded at 10:00", the day below. The row opens the picker for a new reminder |
| `missed` | `alertOff` icon, "Missed reminder at 10:00", the day below (FR-019). The row opens the picker for a new reminder |

**After saving a reminder** on a device where notifications are not `on` (FR-005), a message below the row:

- the state's short text ("This device will not show reminders" for `off` and `blocked`, the home screen text for `needsHomeScreen`);
- a button "Turn on notifications" when the state is `off`, which calls `turnOn()` in its press handler;
- "Your other device shows reminders" or "None of your devices shows reminders yet", from `meta.push.devices` minus this device, when known.

The message stays until the page is left or notifications are turned on.

## Reminder picker

`apps/web/src/components/reminder-picker.tsx`, opened by a given button, like `DuePicker`.

- **The menu** (React Aria `MenuTrigger`, `Popover`, `Menu`), each item with its time in the user's language ([research R13](../research.md#r13-picking-a-reminder-quick-picks-and-a-date-and-time-dialog)):
  - "Later today" with the time, for example "Later today, 13:00"; left out when after 23:00;
  - "Tomorrow" with the weekday and time, for example "Tomorrow, Wed 09:00";
  - "Next week" with the weekday and time, for example "Next week, Mon 09:00";
  - "Pick a date and time".
- **The dialog** (React Aria `Modal`, `Dialog`), heading "Pick a date and time":
  - a `Calendar` with dates from today, as the due date picker has;
  - a `TimeField` with hour and minute segments, 24-hour or 12-hour as the language does;
  - the chosen moment written out below, for example "Wednesday 16 December at 10:00", in a live region;
  - "Cancel" and "Save". Save is disabled, with the reason "Pick a time later than now", when the moment has passed.
- **Choosing** an item or saving the dialog calls `onChange(remindAt)` and closes. The screen reader announces "Reminder set for Wednesday 16 December at 10:00".

## New-task field: Remind me chip

Next to the "Set due date" chip, a "Remind me" chip with the `alert` icon (FR-009, UX-02, feature 3b FR-028). It opens the same picker, holds the chosen time on the task being typed, and then shows it, for example "10:00" or "Wed 09:00". Its accessible name is "Remind me" or "Reminder: Wednesday 16 December at 10:00". The chip's time is cleared after the task is added, as the due date chip's is.

## Task row

When the user has a `pending` reminder on the task, the row's secondary line shows the `alert` icon and the time (FR-011), after the list name and the due date when they are shown:

| When | Shown |
| --- | --- |
| Today | "10:00" |
| Tomorrow to 6 days ahead | "Wed 10:00" |
| Later | "16 Jan" (with the year when it is not this year) |

The icon is `aria-hidden`. The row's accessible description gains "Reminder 10:00" (or with the day) in the user's language. Rows on the My Day, Important and Planned pages and in the suggestions sheet show it too. Only the user who set the reminder sees it (FR-012).

## Opening from a notification

- **A reminder** opens `/lists/:listId/tasks/:taskId`. Back goes to the list, as for any task opened from its list. When the list is no longer on the device, the task page shows feature 3's "not found" text with a link home.
- **A list notification** opens `/`.
- **An open app** receives the path from the service worker through `postMessage` and navigates with the router, without a reload ([service-worker.md](service-worker.md)).

## Keyboard and screen reader

| Control | Name | Keyboard |
| --- | --- | --- |
| Settings button | "Turn on notifications" / "Turn off notifications on this device" | Enter, Space |
| Task page row | "Remind me", or "Reminder: Wednesday 16 December at 10:00, change" | Enter opens the picker |
| Remove icon | "Remove reminder" | Enter |
| Picker menu | Each item's text with its time | Arrows, Enter, Escape closes and returns the focus |
| Picker dialog | "Pick a date and time" | Tab between the calendar, the time segments and the buttons; arrows change the day and the time segments; Escape closes |
| New-task chip | "Remind me" / "Reminder: …" | Enter opens the picker |

Every control has a touch target of at least 44 by 44 pixels (UX-14) and works in light and dark mode (NF-17). The time segments follow the system text size (NF-15).
