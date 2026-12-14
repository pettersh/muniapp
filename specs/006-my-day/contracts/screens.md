# Contract: screens for My Day, suggestions and smart lists (feature 5)

The routes, pages and controls this feature adds or changes. The style is feature 3b's ([005 spec](../../005-ux-update/spec.md)). Every text is in `packages/shared/src/i18n/{nb,en}.json` (FR-029).

## Routes

| Path | Page | Back arrow to |
| --- | --- | --- |
| `/my-day` | `MyDayPage` | `/` |
| `/important` | `ImportantPage` | `/` |
| `/planned` | `PlannedPage` | `/` |
| `/lists/:listId/tasks/:taskId?from=my-day\|important\|planned` | `TaskPage`, as before | The page named by `from`; the list when `from` is missing or unknown |

## Home page

Above the lists, a group of three rows in the one-line style of `ListRow` (UX-19, FR-006, FR-031):

| Row | Icon | Color | Count |
| --- | --- | --- | --- |
| My Day | `weatherSunny` | blue | Open tasks in today's My Day |
| Important | `star` | red | Open important tasks |
| Planned | `calendarLtr` | teal | Open tasks with a due date |

- No number is shown when the count is 0.
- The screen reader reads, for example, "My Day, 2 open tasks", as for lists.
- The rows are links, in their own `<ul>` before the lists, with a visible gap between the two groups.

## My Day page

- **Header**: the bar holds the back arrow only. Below the bar, the title "My Day" as a large `h1` in blue (at most 24 px, feature 3b FR-010), and below it today's date in secondary text in the user's language, for example "mandag 14. desember" or "Monday 14 December" (FR-007), from `Intl.DateTimeFormat` with `weekday: "long", day: "numeric", month: "long"`.
- **Open tasks**: `TaskItem` with `listName`, newest added first. No drag handle and no move controls.
- **"Completed"**: a collapsible section, collapsed by default, with today's completed My Day tasks, newest completed first (FR-009). It shows the device's rows only: all of them are on the device.
- **Empty**: the text from FR-011, and no input field (FR-040).
- **"Suggestions"**: a button with the `lightbulb` icon and its label, centred at the bottom of the page above the safe area, in the page's color, always shown (FR-042).

## Suggestions sheet

- **Opening**: the "Suggestions" button opens a modal dialog that slides up from the bottom and covers most of the screen, with a dimmed page behind it.
- **Header**: the heading "Suggestions" (`h2`, the dialog's name) and a close icon ("Close").
- **Sections**: "From yesterday", "Due today or earlier" and "Recently added", each an `h3` with its tasks, in that order, empty ones left out (FR-043).
- **Rows**: `TaskItem` in `suggestion` mode: the circle, the title, the list name in secondary text, the due date, and a plus icon button named "Add «title» to My Day" (FR-044). No star, no menu, no swipe.
- **After the plus**: the row leaves, the announcement "«title» added to My Day" is made, and the focus moves to the next row's plus, or to the close icon when none is left (FR-045).
- **Empty**: "No suggestions right now" (FR-046).
- **Closing**: the close icon, Escape, the device's back button, or a tap on the dimmed page. The focus returns to the "Suggestions" button (FR-047).

## Important and Planned pages

- **Header**: as on My Day, with the title below the bar, in red (Important) or teal (Planned), and no date (FR-039).
- **Important**: `TaskItem` with `listName`, in the order of [data-model.md](../data-model.md#derived-on-the-device).
- **Planned**: one section per group that has tasks, each with an `h2` ("Earlier", "Today", "Tomorrow", "This week", "Later") and its tasks. Overdue dates use the existing `DueLabel`, which says "Overdue" in text (FR-033).
- **Empty**: the text from FR-038, and no input field (FR-040).

## `TaskItem`

| Change | Where |
| --- | --- |
| `listName` prop: the list's name below the title, in secondary text (grey), cut with an ellipsis; the full name is read by the screen reader | My Day, Important and Planned pages, and the suggestions |
| `suggestion` mode: a plus button in place of the star and the menu | The suggestions sheet |
| `inMyDay` prop, from the page's `useMyDayTaskIds(today)` | Every row |
| The sun mark: a small `weatherSunny` icon after the due date when `inMyDay` is true, with the name "In My Day" | Every row, but not on the My Day page |
| Menu: "Add to My Day" or "Remove from My Day", above "Open" | Every row with a menu |
| The swipe to the right ([research R9](../research.md#r9-the-swipe-on-a-task-row)) | Rows of incomplete tasks in a list and on the smart list pages |
| Announcement after a change: "«title» added to My Day" or "«title» removed from My Day" | Every way of adding or removing |
| `href` with `?from=` | The smart list pages |

## Task page

Above the due date, as in Microsoft To Do: a toggle button with the `weatherSunny` icon and its label, "Add to My Day", or "Added to My Day" when the task is in today's My Day (FR-002). Tapping it again removes the task. It has the pressed state for screen readers, and announces the change.

## Colors

The three page colors are the light and dark values of the list colors `blue`, `red` and `teal`, already checked for contrast by `contrast.test.ts` (FR-012, FR-039). A test checks that the pages use those values.

## Keyboard and screen reader

- Every new control is a React Aria control with a name and a 44 × 44 px target (UX-14, FR-028).
- The swipe has the menu item and the task page button as alternatives (FR-005).
- On the Planned page, the group headings are `h2`, so a screen reader can move between them. In the suggestions sheet, the section headings are `h3`.
- The suggestions sheet traps the focus while open, and returns it to the button when closed.
- The new pages set the document title, and move the focus to the heading on arrival, as every page does (feature 3b).
