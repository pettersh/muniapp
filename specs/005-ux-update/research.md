# Research: UX update, closer to Microsoft To Do

Decisions for feature 3b, with the reasons and the alternatives considered. The spec is [spec.md](spec.md). This feature reworks screens built in features 2 and 3 ([002 research](../002-sign-in-and-access/research.md), [003 research](../003-lists-and-tasks-offline/research.md)). It adds no server endpoint, no table, and no outbox change type.

## R1. Icons: Fluent UI System Icons, generated into one module

**Decision**:

- **The source.** Add `@fluentui/svg-icons` (MIT, Microsoft's Fluent UI System Icons as plain SVG files) as a dev dependency of `apps/web`.
- **The generator.** A small script, `apps/web/scripts/icons.ts`, run with `pnpm --filter @muni/web icons`, reads the icons Muni uses (the table below), in the 24 px *regular* style and, where needed, *filled*. It writes their path data into `apps/web/src/components/fluent-icons.ts`, with the MIT notice at the top. The generated file is committed.
- **The component.** One `Icon` component draws a path with `fill="currentColor"`, `aria-hidden` and `focusable="false"`. The control around it carries the name (FR-012).
- **What goes.** The hand-drawn icons in `icons.tsx` are replaced. The list colors and Muni's app icon are unchanged (FR-013).

| Use | Fluent icon |
| --- | --- |
| Back | `arrow_left` |
| List on the home page | `text_bullet_list_ltr` |
| New list, add task | `add` |
| Important | `star` (regular, filled) |
| Due date | `calendar_ltr` |
| Delete | `delete` |
| Menu | `more_horizontal` |
| Settings | `settings` |
| Admin | `shield_person` |
| Close | `dismiss` |
| Profile menu open/closed | `chevron_down`, `chevron_up` |
| Check circle | `circle` (regular), `checkmark_circle` (filled) |
| Drag handle | `re_order_dots_vertical` |
| Sort | `arrow_sort` |
| Share as text | `share` |
| Rename a list | `rename` |
| Settings: profile | `person` |
| Settings: language | `local_language` |
| Settings: Confirm before deleting | `delete` (as Delete) |
| Settings: sync status | `arrow_sync` |
| Sign out | `sign_out` |
| For feature 4 | `people`, `person_add` |

**Rationale**:

- These are the icons To Do uses, published by Microsoft under the same license as Muni (OS-01, OS-06).
- The package holds over 13 MB of SVG files, but only the generated paths of about 20 icons reach the app bundle.
- A committed module needs no build-time plugin, renders without `dangerouslySetInnerHTML`, and lets tests and type checks see every icon by name.

**Alternatives considered**:

- **`@fluentui/react-icons`**: brings `@griffel/react`, a CSS-in-JS runtime Muni does not otherwise need.
- **Importing the SVG files with Vite's `?raw`**: injects markup as strings, and each test environment must understand the import.
- **Another icon set, such as Lucide**: not as close to To Do (UX-15).
- **Drawing our own**: slower, and not as close.

## R2. Text sizes that follow the system on Android and on iPhone

**Decision**:

- **Sizes as tokens.** The sizes in spec FR-010 become CSS custom properties in `rem`:

  | Token | Size | Used for |
  | --- | --- | --- |
  | `--text-body` | 0.9375rem (15 px) | Ordinary text, task titles |
  | `--text-list` | 1rem (16 px) | List names on the home page |
  | `--text-name` | 1.0625rem (17 px) | The name in the profile header |
  | `--text-title` | 1.5rem (24 px) | A list's title |
  | `--text-small` | 0.8125rem (13 px) | Email address, counts, due dates |

  Every rule in `styles.css` uses a token, never a fixed size.
- **Android.** Chrome scales `rem` with the system text size, so the tokens follow it as before.
- **iPhone.** Safari ignores the system text size (Dynamic Type) unless the page uses the font `-apple-system-body`. Inside `@supports (font: -apple-system-body)`, `html` gets `font: -apple-system-body`, and `--rem-scale` is set to `16 / 17`. That font is 17 px at the default size, so the tokens, written as `calc(<size> * var(--rem-scale))`, still give the sizes above, and grow and shrink with Dynamic Type (NF-15).
- **Spacing.** Line height and padding shrink with the text, but every control keeps its 44 × 44 px touch target (FR-012).

**Rationale**: the tokens make the sizes in FR-010 one place to check and to change. The iPhone part fixes a gap that features 2 and 3 left open, since their iPhone checks are still pending.

**Alternatives considered**:

- **Pixel sizes**: would not follow the system text size.
- **Viewport units**: would follow the screen width, not the user's setting.
- **Leaving iPhone as it was**: NF-15 would not hold there.

## R3. The profile picture (ADR-025)

**Decision**:

- **Sign-in.** In `auth.ts`, Better Auth's Microsoft provider gets:
  - `disableProfilePhoto: false` and `profilePhotoSize: 96`;
  - the scope `User.Read` beside `openid`, `profile` and `email`.

  Better Auth then fetches `graph.microsoft.com/v1.0/me/photos/96x96/$value` with the access token during the callback, and returns the picture as a data URL in `image`. The access token is still not stored.
- **`mapProfileToUser`** no longer sets `image: undefined`.
- **The user hooks** keep `image` only when it is a `data:image/jpeg` or `data:image/png` URL of at most 64 KB. Otherwise they set it to null.
  - On create, this decides the first picture.
  - On update during the callback, a missing picture also becomes null, so a picture removed at Microsoft, or a failed fetch, gives initials (FR-019, ADR-025).
  - Updates outside the callback cannot change `image`.
- **`GET /api/me`** adds `picture: string | null` ([contracts/me-api.md](contracts/me-api.md)). The app already keeps the last `me` in Dexie for the offline start (feature 3), so the header shows the picture offline too (FR-008). Signing out deletes it with the database (FR-022).
- **Only the user gets it.** `GET /api/me` answers only about the signed-in user. The pull's `people` (feature 4) never includes `image` (FR-020).
- **Logs.** The request log never has bodies, and the auth logger keeps only the first line of messages, so the picture is never logged. The log scan test adds a check for `data:image` (SC-009).
- **Account deletion** (feature 4, research R8) clears `image` with the name and email address. Feature 4's research and data model are updated to say so.
- **Existing sessions** are left alone (FR-021). The picture arrives at the user's next sign-in, when Microsoft asks once for the new permission.
- **Tests.** The integration tests run the server in the test process, so the test stubs `fetch` for `graph.microsoft.com` with a small JPEG, a `404`, and a network error.

**Rationale**:

- Better Auth already does the Graph call. Using it keeps Muni from holding an access token at all.
- A 96 px JPEG is a few kilobytes, which `GET /api/me` and Dexie carry easily.
- The size limit and type check keep anything unexpected out of the database.

**Alternatives considered**:

- **Storing the picture as a file in Blob Storage**: a second store to back up, delete and secure, for a few kilobytes per user.
- **Serving it from its own endpoint**: one more request on every start, and it would need its own offline cache.

## R4. New tasks at the top

**Decision**: `createTask` in `apps/web/src/store/changes.ts` uses `keyBeforeFirst(listId)`: `generateKeyBetween(null, first)`, where `first` is the smallest `sortKey` among the list's tasks on the device. The same rule applies when adding from the input field and from anywhere else.

- In the other sort orders, the task still gets a key before the first, so it is at the top if the user switches back to manual sorting.
- After the change is stored, `list-page` scrolls the new task into view, and the input field keeps the focus (FR-015).

**Rationale**:

- Fractional keys (feature 3 R7) allow a key before the first one without touching other rows, and the server accepts any valid key. So there is no server or data change.
- Devices on the old and new version sync together (spec edge case).
- Adding many tasks in a row gives keys that grow by about one character for every 50 tasks, well inside the 64-character limit.

**Alternatives considered**: a "new tasks at the top" option per list (not asked for); re-keying the list on every add (writes every task).

## R5. Removing undo

**Decision**:

- **What goes.** `UndoToast`, its channel, and the `undoMs` timer are removed. `useDeleteTask` keeps the "Confirm before deleting" dialog, then calls `deleteTask`, and announces "Task deleted" in the polite live region (FR-016).
- **The store.** `restoreTask` is removed from the store, along with local-store rule 3 (undo before sending). The device removes a deleted task from view at once, as before.
- **The server.** The `task.restore` change type stays in the shared schema and on the server, so a device on the previous version can still send it (FR-017). It can be removed in a later feature, once every device has updated.

**Rationale**: the server path is small and tested, and keeping it costs nothing while old app versions may still be open on a phone.

**Alternatives considered**: removing `task.restore` everywhere now (a device not yet updated would get its undo rejected).

## R6. The home page, the profile header and the profile menu

**Decision**:

- **The header** (`profile-header.tsx`) is one button, at least 56 px high, holding:
  - the picture (40 px round), or `UserInitials`;
  - the display name and the email address, each on one line with an ellipsis;
  - a chevron.

  Its name for screen readers is "Account menu, {name}".
- **The `h1`.** The home page's `h1` is visually hidden ("Muni"), so screen readers still find a page heading (FR-024).
- **The profile menu** is a React Aria `Modal` with a `Dialog`, full screen on a phone, like To Do's account sheet. It holds:
  - the picture, name and email address at the top, with a close icon;
  - links to "Settings", and "Admin" when `me.isAdmin`.

  React Aria closes it on Escape and returns focus to the header (FR-004). The Android back button closes it, through a history entry pushed when it opens.
- **The settings link** at the bottom of the home page is removed (FR-003).
- **List rows** (`list-row.tsx`) are one line, at least 48 px high:
  - the `text_bullet_list_ltr` icon in the list's color;
  - the name, with an ellipsis;
  - the count, right-aligned, shown only when above 0.

  The link's accessible name is "{name}, {count} open tasks", or "{name}, no open tasks" (FR-005, FR-006).
- **"New list"** sits at the bottom with the `add` icon and its label, and opens the existing dialog (FR-007).

**Rationale**:

- The menu follows the second screenshot the project owner gave.
- A modal dialog gives focus trapping and restoring for free, and works the same with VoiceOver and TalkBack.

**Alternatives considered**: a dropdown popover (too small for the touch targets To Do uses); a separate account page (one more page load for two links).

## R7. Back navigation

**Decision**: `Page` gets a `back` prop with the parent route:

| Page | Goes back to |
| --- | --- |
| List | Home |
| Task | Its list |
| Settings | Home |
| Admin | Home |

It renders an icon-only link with the `arrow_left` icon at the top left, named "Back" (FR-011, FR-012). The link goes to the parent route, not one step back in the browser's history. The device's back button still uses the history (NF-03).

**Rationale**: a fixed parent behaves the same when a page was opened directly, for example from a link or after a reload, where "one step back" would leave the app.

## R8. Icon controls everywhere else

**Decision**:

| Page | Change |
| --- | --- |
| List | The list menu is a `more_horizontal` icon. Its items keep icon and text, as To Do's menus do |
| Task row | The check circle and star already are icons. The row menu is a `more_horizontal` icon |
| Task | The "Save" button goes (R9). Delete is a `delete` icon in the header. The due date is the `calendar_ltr` icon with the date as text. Important is the star |
| Settings | Rows with icons. Sign out is a row with the `sign_out` icon and its text, because it is an action with consequences |
| Admin | Gets the back arrow. Content unchanged |
| Sign-in | Unchanged, apart from text sizes |

Dialogs keep text buttons (spec assumption). Every icon control uses the `.icon-button` class, which keeps a 44 × 44 px target.

## R9. Saving the task title by itself

**Decision**: The title field on the task page keeps a draft, and saves it with `updateTask(…, { title })`:

- **when** the field loses focus, the user presses Enter, or the user goes back with the arrow or the device's back button (in an effect cleanup on unmount);
- **only if** the draft differs from the stored title after trimming.

A draft that is empty after trimming is not saved. The field shows the stored title again, and the announcer says "The title cannot be empty" (FR-026).

**Rationale**: the outbox already makes each change durable at once (feature 3 FR-028), so saving on blur is as safe as the button was. Unmount covers navigation. The only gap is closing the app while the field still has focus, which the spec accepts.

## R10. Testing

**Decision**:

- **Unit, web app**:
  - `keyBeforeFirst`, including 200 tasks added in a row;
  - the profile header and menu: names, the Admin item only for the administrator, focus returned on close;
  - list rows: one line, the count hidden at 0, the accessible name;
  - every icon control found by its name;
  - task page autosave: blur, Enter, unmount, and an empty title;
  - deleting without undo;
  - axe on home, list, task, settings, admin and sign-in, in both themes and both languages (SC-005).
- **Unit, styles**: a test that `styles.css` has no `font-size` outside the tokens, and that each token matches FR-010.
- **Integration, server**:
  - sign-in with a picture, without one (`404`), and with a Graph error, through a stubbed `fetch`;
  - `GET /api/me` returns `picture` only for the user themselves;
  - the log scan for `data:image` (SC-009).
- **End to end**: the existing Playwright tests are updated for the back arrow, the missing "Save" button and the missing undo. A new check adds two tasks and sees the newest at the top after reload (SC-007).
- **By hand**: SC-001, SC-002 and SC-010 on the project owner's phone next to To Do; the largest system text size on Android, and on iPhone when one is available (SC-006).
