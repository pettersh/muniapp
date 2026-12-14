---

description: "Task list for feature 3b, UX update, closer to Microsoft To Do"
---

# Tasks: UX update, closer to Microsoft To Do

**Input**: Design documents from `specs/005-ux-update/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: Included. The spec sets measurable checks for icon names and targets, accessibility, text sizes, new tasks at the top, no undo and the picture's privacy (SC-004 to SC-009, SC-011). The existing tests from features 2 and 3 must be updated where they rely on the old screens ([research R10](research.md#r10-testing)).

**Organization**: Tasks are grouped by user story. Phase 2 holds what every story uses: the icons, the text tokens, `.icon-button` and the back arrow in `Page`. Stories can then be built in any order, but US1 and US2 touch the same pages, so build them in order.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story the task belongs to (US1 to US5 in [spec.md](spec.md))

## Path Conventions

This is a pnpm monorepo (ADR-013):

- `packages/shared/src/` and `packages/shared/tests/` for shared schemas and translations
- `apps/server/src/` and `apps/server/tests/{unit,integration}/` for the server
- `apps/web/src/`, `apps/web/tests/`, `apps/web/e2e/` and `apps/web/scripts/` for the web app

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: A baseline for the before-and-after checks, then the icon source and its generator.

- [ ] T001 Before any screen changes, on the project owner's Android phone at the default text size, take screenshots of today's home page and of a list page with at least 20 incomplete tasks, on the main installation. Count the lists and tasks fully visible on one screen, and record the counts and the date in `specs/005-ux-update/quickstart.md` under a new heading "Baseline (before 3b)". SC-002 is measured against these counts in T057.
- [X] T002 Add `@fluentui/svg-icons` (MIT) as a dev dependency of `apps/web/package.json`, with the script `"icons": "tsx scripts/icons.ts"`. Run `pnpm install` and commit `pnpm-lock.yaml`. Add `tsx` as a dev dependency of `apps/web` if the workspace does not already provide it.
- [X] T003 Write `apps/web/scripts/icons.ts` ([research R1](research.md#r1-icons-fluent-ui-system-icons-generated-into-one-module)):
  - It reads `@fluentui/svg-icons/icons/<name>_24_<style>.svg` for every icon in R1's table, including `rename`, `person`, `local_language` and `arrow_sync`: regular for all, filled for `star` and `checkmark_circle`.
  - It extracts the `d` attribute of every `<path>`, and fails with the icon's name if a file is missing or holds anything but paths.
  - It writes `apps/web/src/components/fluent-icons.ts`: a header comment with Microsoft's MIT notice and the package version, and `export const fluentIcons = { arrowLeft: ["…"], … } as const` with camelCase names.
  - Run it, and commit the generated file.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The icon component, the text tokens and the back arrow. Every story uses them.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T004 Create `apps/web/src/components/icon.tsx`:
  - `Icon({ name, size? })` draws the paths of `fluentIcons[name]` in a 24 × 24 `viewBox`, with `fill="currentColor"`, `aria-hidden="true"` and `focusable="false"`, at `1.25em` by default.
  - Replace every use of `apps/web/src/components/icons.tsx` with `Icon` (`PlusIcon` → `add`, `CalendarIcon` → `calendarLtr`, `CheckCircleIcon` → `circle` or `checkmarkCircleFilled`, `StarIcon` → `star` or `starFilled`, `MoreIcon` → `moreHorizontal`, `DragIcon` → `reOrderDotsVertical`, `BackIcon` → `arrowLeft`), then delete `icons.tsx`.
  - The completed check circle keeps its accent color, and the filled star keeps its color, as in feature 3.
- [X] T005 [P] Add the text tokens to `apps/web/src/styles.css` ([research R2](research.md#r2-text-sizes-that-follow-the-system-on-android-and-on-iphone), spec FR-010):
  - `--rem-scale: 1`, and `--text-body`, `--text-list`, `--text-name`, `--text-title` and `--text-small` as `calc(<rem> * var(--rem-scale))`.
  - `@supports (font: -apple-system-body) { html { font: -apple-system-body; font-family: <the existing stack>; } :root { --rem-scale: calc(16 / 17); } }`.
  - Replace every `font-size` in the file with a token. `h1` uses `--text-title`, and ordinary text uses `--text-body`.
  - Tighten paddings and gaps so text sits closer, but keep every control at least 2.75rem (44 px) high and wide.
- [X] T006 [P] Write `apps/web/tests/text-tokens.test.ts`. It reads `styles.css` and fails on any `font-size` that does not use a `--text-*` token. It checks that the five tokens hold 0.9375rem, 1rem, 1.0625rem, 1.5rem and 0.8125rem, and that the iPhone `@supports` block sets `--rem-scale`. Extend `apps/web/tests/styles.test.ts` if it already reads the file.
- [X] T007 Add `.icon-button` rules to `apps/web/src/styles.css` (spec FR-012): a transparent background, `min-width` and `min-height` of 2.75rem, the icon centered, a visible focus ring, and a hover and pressed state. Icons use `currentColor`. Check that `--color-text` and `--color-muted` give at least 3:1 against the background in both themes in `apps/web/tests/contrast.test.ts`, and add `--color-muted` there if missing.
- [X] T008 Change `apps/web/src/components/page.tsx` ([research R7](research.md#r7-back-navigation)):
  - A `back?: string` prop renders, above the heading, a React Aria `Link` with class `icon-button back-button`, the `arrowLeft` icon and `aria-label={t("common.back")}`, pointing to `back`.
  - A `hideHeading?: boolean` prop keeps the `h1` in the page for screen readers, with the `visually-hidden` class.
  - Remove the `before` prop once every page uses `back`.
- [X] T009 [P] Add the shared translation keys to `packages/shared/src/i18n/en.json` and `nb.json`:
  - `common.back` ("Back" / "Tilbake");
  - `icons.listMenu`, `icons.taskMenu`, `icons.deleteTask`, `icons.dueDate`, `icons.addTask`, `icons.close` ("Close" / "Lukk").

  Keep both files in step; the translation test in `packages/shared/tests/i18n.test.ts` must pass.

**Checkpoint**: Every page still works with the new icons and tokens, and `pnpm test` passes after updating snapshots or queries that looked for the old icons.

---

## Phase 3: User Story 1 - A home page like To Do (Priority: P1) 🎯 MVP

**Goal**: The profile header, the profile menu, one-line list rows and "New list" at the bottom (spec FR-001 to FR-008).

**Independent Test**: Sign in with five lists, one with no open tasks. Check:

- the header shows picture or initials, name and email address, with no title or greeting;
- each list is one line, with no count on the empty list;
- "New list" is at the bottom;
- the profile menu reaches Settings, and Admin for the administrator.

### Tests for User Story 1

- [X] T010 [P] [US1] Rewrite `apps/web/tests/home-page.test.tsx` for the new home page:
  - The header names the user and their email address, and shows initials when `me.picture` is null and an `img` with empty `alt` when it is set.
  - No greeting text, and a visually hidden `h1`.
  - Each list row is one link named "{name}, {n} open tasks", or "{name}, no open tasks" at 0, with no visible number at 0.
  - "New list" is the last item.
  - No settings link outside the menu.
  - axe passes in both themes.
- [X] T011 [P] [US1] Write `apps/web/tests/profile-menu.test.tsx`:
  - The header button opens the menu.
  - The menu shows "Settings", and "Admin" only when `me.isAdmin`.
  - Escape and the close icon close it, and focus returns to the header.
  - Choosing "Settings" goes to `/settings`.
  - axe passes with the menu open.

### Implementation for User Story 1

- [X] T012 [P] [US1] Add the translation keys to `packages/shared/src/i18n/en.json` and `nb.json`:
  - `home.accountMenu` ("Account menu, {{name}}");
  - `home.listRow` with plural forms ("{{name}}, {{count}} open task(s)") and `home.listRowNone` ("{{name}}, no open tasks");
  - `menu.settings`, `menu.admin`.

  Remove `home.greeting`, `home.settingsLink` and `home.listsHeading`, and any other key that no page uses after this story.
- [X] T013 [P] [US1] Create `apps/web/src/components/profile-header.tsx`:
  - A React Aria `Button`, at least 56 px high, holding:
    - a 40 px round picture: an `img` with `src={me.picture}` and empty `alt`, or `UserInitials` when there is no picture or the image fails to load (`onError`);
    - the display name in `--text-name`, and the email address in `--text-small` muted, each on one line with an ellipsis;
    - a `chevronDown` icon.
  - `aria-label={t("home.accountMenu", { name })}`.
  - Spec FR-001, FR-002 and FR-008: the data comes from the stored `me`, so it shows offline.
- [X] T014 [P] [US1] Create `apps/web/src/components/profile-menu.tsx`:
  - A React Aria `DialogTrigger` with a `Modal` and `Dialog`, full screen below 40rem width and a centered panel above. At the top: the same picture, name (with `chevronUp`) and email address, and an `icon-button` with `dismiss`, named `icons.close`. Below a divider: a `Link` with the `settings` icon to `/settings`, and, when `me.isAdmin`, a `Link` with `shieldPerson` to `/admin`. Each item is at least 48 px high.
  - The Android back button closes the menu: push a history entry with `history.pushState` when it opens, close on `popstate`, and go back one entry when it closes another way.
  - Spec FR-003, FR-004; [research R6](research.md#r6-the-home-page-the-profile-header-and-the-profile-menu).
- [X] T015 [P] [US1] Create `apps/web/src/components/list-row.tsx`:
  - One `Link` per list, at least 48 px high, holding:
    - the `textBulletListLtr` icon in the list's color, through the existing `listColorStyle`;
    - the name in `--text-list`, with an ellipsis;
    - the count in `--text-small`, right-aligned, only when above 0.
  - The link's `aria-label` uses `home.listRow` or `home.listRowNone`, and the visible text is `aria-hidden` so it is not read twice.
  - Spec FR-005, FR-006.
- [X] T016 [US1] Rewrite `apps/web/src/pages/home-page.tsx` with `Page hideHeading`, `ProfileHeader` inside a `ProfileMenu` trigger, the list of `ListRow`s, the "fetching" and empty messages as before, and the "New list" row at the bottom. Remove the settings `nav`.
- [X] T017 [US1] Change the trigger in `apps/web/src/components/new-list-dialog.tsx` into a full-width row: the `add` icon, then the label `home.newList`, at least 48 px high, in the accent color. The dialog itself is unchanged, and keeps its text buttons.
- [X] T018 [US1] Add the styles for the header, the menu, the rows and the "New list" row to `apps/web/src/styles.css`, with text tokens only. Remove the styles of `.greeting`, `.list-link` and `.list-mark` once nothing uses them.
- [X] T019 [US1] Update `apps/web/tests/navigation.test.tsx` and any other test that reached `/settings` or `/admin` from a home-page link, so they go through the profile menu.

**Checkpoint**: The home page looks like To Do's, and settings and admin are reached through the menu.

---

## Phase 4: User Story 2 - Icons, a back arrow and compact text (Priority: P1)

**Goal**: Icon controls and the back arrow on every page below home, and compact text everywhere (spec FR-009 to FR-013).

**Independent Test**: Open list, task, settings, admin and sign-in. Check that:

- header and row actions are icons, each found by its name;
- back is an arrow without text, going to the parent page;
- text uses the tokens;
- at the largest system text size, nothing is cut off.

### Tests for User Story 2

- [X] T020 [P] [US2] Write `apps/web/tests/icon-controls.test.tsx`:
  - It renders the list, task, settings and admin pages with test data, and finds every icon control by its name: "Back", "List menu", the task's menu, "Delete task", "Due date", "Add task" and "Important".
  - It checks that each has the class `icon-button`, and no visible text besides the icon.
  - It checks that each page's back link points to the parent route in [research R7](research.md#r7-back-navigation).

### Implementation for User Story 2

- [X] T021 [P] [US2] Change `apps/web/src/pages/list-page.tsx`:
  - Replace `BackHome` with `Page back="/"`.
  - The list title uses `--text-title` in the list's color.
  - The list menu trigger in `apps/web/src/components/list-menu.tsx` uses the `moreHorizontal` icon with `aria-label={t("icons.listMenu")}`.
  - The menu items get icons: `arrowSort` for the sort header, `rename` for rename, `share` for share, `delete` for delete. They keep their text.
- [X] T022 [P] [US2] Change `apps/web/src/components/task-item.tsx`:
  - The row menu trigger uses the `moreHorizontal` icon, named with `task.menu`.
  - The check circle and star use the new icons.
  - The drag handle uses `reOrderDotsVertical`.
  - Row padding is tightened, keeping 44 px targets.
- [X] T023 [P] [US2] Change `apps/web/src/components/task-input.tsx`: the add button is an `icon-button` with the `add` icon, named `icons.addTask`. The due date shortcut is an `icon-button` with `calendarLtr`, named `icons.dueDate`, and shows the chosen date as small text beside it.
- [X] T024 [US2] Change `apps/web/src/pages/task-page.tsx` for icons:
  - `Page back={"/lists/" + listId}`, in place of the "Back to {list}" link.
  - Delete becomes an `icon-button` with the `delete` icon in the page header, named `icons.deleteTask`.
  - The due date control uses `calendarLtr`, and the important control uses the star.

  The "Save" button is removed in T037 (US4), not here.
- [X] T025 [P] [US2] Change `apps/web/src/pages/settings-page.tsx`:
  - `Page back="/"`.
  - Each section's rows get an icon before their text, as named in [research R1](research.md#r1-icons-fluent-ui-system-icons-generated-into-one-module): `person` for the display name, `localLanguage` for language, `delete` for "Confirm before deleting", and `arrowSync` for the sync status. The profile row shows the picture or initials as in `ProfileHeader`.
  - "Sign out" and "Sign out everywhere" become rows with the `signOut` icon and their text.
  - Dialog buttons keep their text.
- [X] T026 [P] [US2] Change `apps/web/src/pages/admin-page.tsx` to use `Page back="/"`. Leave its content as it is.
- [X] T027 [P] [US2] Check `apps/web/src/pages/sign-in-page.tsx` and `apps/web/src/components/code-entry.tsx`: replace any fixed size with tokens. Nothing else changes.
- [X] T028 [US2] Remove the translation keys `common.backHome` and `taskPage.backToList` from `packages/shared/src/i18n/en.json` and `nb.json`, and every other key the pages no longer use. Update `apps/web/tests/list-page.test.tsx`, `apps/web/tests/task-page.test.tsx`, `apps/web/tests/list-menu.test.tsx`, `apps/web/tests/settings-page.test.tsx` and `apps/web/tests/admin-page.test.tsx` to find controls by their new names.

**Checkpoint**: Every page uses icons, the back arrow and the text tokens, and axe passes on each.

---

## Phase 5: User Story 3 - New tasks at the top (Priority: P2)

**Goal**: A new task goes above every task in a manually sorted list, and the page scrolls to it (spec FR-014, FR-015).

**Independent Test**: In a manually sorted list with three tasks, add two. The newest is first, the one before it second, and the three older tasks keep their order, after reload and on a second device.

### Tests for User Story 3

- [X] T029 [P] [US3] In `apps/web/tests/store-changes.test.ts`:
  - `createTask` gives a key before the smallest `sortKey` in the list ([data-model.md](data-model.md#on-the-device), new task `sortKey`; feature 3 data-model.md `Task.sort_key`).
  - Adding 200 tasks in a row keeps every key valid by the shared `sortKey` schema.
  - The order of existing tasks is unchanged.
- [X] T030 [P] [US3] In `apps/web/tests/list-page.test.tsx`: adding "Milk" then "Bread" shows "Bread" first. The input field is empty and keeps the focus. In alphabetical sorting, the new task takes its place by the sort.
- [X] T031 [P] [US3] Add `apps/web/e2e/new-tasks-on-top.spec.ts`: add two tasks, reload, and see the newest at the top. Open a second context as the same user, and see the same order (SC-007).

### Implementation for User Story 3

- [X] T032 [US3] In `apps/web/src/store/changes.ts`, replace `keyAfterLast` with `keyBeforeFirst(listId)`, which is `generateKeyBetween(null, smallest sortKey or null)`, as [data-model.md](data-model.md#on-the-device) "A new task's `sortKey`" defines (within feature 3 data-model.md `Task.sort_key`). Use it in `createTask`, and update its doc comment to cite TA-01 as changed on 2026-12-14 ([research R4](research.md#r4-new-tasks-at-the-top)).
- [X] T033 [US3] In `apps/web/src/pages/list-page.tsx` (or `apps/web/src/components/sortable-tasks.tsx`, where the rows are rendered): after a task is added, scroll its row into view with `scrollIntoView({ block: "nearest" })` without moving the focus from the input field. Skip the scroll when the user prefers reduced motion (the scroll is then instant).

**Checkpoint**: New tasks land at the top on every device.

---

## Phase 6: User Story 4 - Deleting without undo (Priority: P2)

**Goal**: No undo after deleting. The confirmation still applies, and the title saves by itself on the task page (spec FR-016, FR-017, FR-026).

**Independent Test**: Delete a task with "Confirm before deleting" on, and then off. There is never an undo message, and the screen reader hears "Task deleted". On the task page, change a title and go back: it is saved. Empty the title and leave the field: the old title comes back.

### Tests for User Story 4

- [X] T034 [P] [US4] Rename `apps/web/tests/delete-and-undo.test.tsx` to `apps/web/tests/delete-task.test.tsx` and rewrite it:
  - With the setting on, the dialog asks, and confirming deletes. With it off, deleting is at once.
  - No element with the text of the old undo button appears.
  - The announcer says "Task deleted".
- [X] T035 [P] [US4] In `apps/web/tests/task-page.test.tsx`, test the title saving:
  - Blur saves.
  - Enter saves.
  - Unmounting (going back) saves.
  - An unchanged title sends no change.
  - An empty title is not saved, the field shows the old title, and the announcer says why.
  - No "Save" button exists.
- [X] T036 [P] [US4] In `apps/server/tests/integration/sync.test.ts`, keep, or add, a test that `task.restore` is still applied, for devices on the previous version (spec FR-017).

### Implementation for User Story 4

- [X] T037 [US4] In `apps/web/src/pages/task-page.tsx`, remove the title form's "Save" button ([research R9](research.md#r9-saving-the-task-title-by-itself)):
  - The title field keeps a draft.
  - It calls `updateTask` on blur, on Enter, and in an effect cleanup when the page unmounts, only when the trimmed draft differs from the stored title.
  - An empty trimmed draft resets the field to the stored title, and announces `taskPage.titleEmpty`.
- [X] T038 [US4] Move `useDeleteTask` from `apps/web/src/components/undo-toast.tsx` to `apps/web/src/components/delete-task.tsx`:
  - It keeps the confirmation dialog when `confirmDelete` is on, then calls `deleteTask`, and announces `task.deleted`.
  - Update its users, `apps/web/src/components/task-item.tsx` and `apps/web/src/pages/task-page.tsx`.
  - Delete `undo-toast.tsx`, and remove `<UndoToast />` from `apps/web/src/app.tsx`.
- [X] T039 [US4] In `apps/web/src/store/changes.ts`, remove `restoreTask` and the outbox logic for undo before sending (feature 3 local-store rule 3, removed in [data-model.md](data-model.md#on-the-device)). Update the comment on `deleteTask`. Remove the related cases from `apps/web/tests/store-changes.test.ts`. Leave `task.restore` in `packages/shared/src/api/sync.ts` and on the server.
- [X] T040 [P] [US4] Translations in `packages/shared/src/i18n/en.json` and `nb.json`:
  - add `task.deleted` ("Task deleted" / "Oppgaven er slettet") and `taskPage.titleEmpty` ("The title cannot be empty" / "Tittelen kan ikke være tom");
  - remove `task.undo` and any other undo key.

**Checkpoint**: No undo anywhere in the app, and the task page has no "Save" button.

---

## Phase 7: User Story 5 - My own picture (Priority: P3)

**Goal**: The picture from Microsoft, fetched at sign-in, shown only to the user (spec FR-018 to FR-022, ADR-025).

**Independent Test**: Sign in with a picture (Graph stubbed in tests), and see it in `GET /api/me` and the header. Sign in with a `404` or an error from Graph, and see `null` and initials. No other user can get the picture, and the logs hold none.

### Tests for User Story 5

- [X] T041 [P] [US5] Extend `apps/server/tests/integration/sign-in.test.ts`. Stub `fetch` for `https://graph.microsoft.com/` with `vi.spyOn(globalThis, "fetch")`, passing every other URL through, and test:
  - a small JPEG gives `image` as a `data:image/jpeg;base64,` URL (data-model.md `user.image`);
  - a `404` gives `null`;
  - a network error gives `null`, and the sign-in still succeeds;
  - a picture over 64 KB, or of another type, gives `null`;
  - a second sign-in after the picture was removed at Microsoft (`404`) clears it.
- [X] T042 [P] [US5] Extend `apps/server/tests/integration/me.test.ts`: `GET /api/me` returns `picture` for the signed-in user, and `null` without one. `PATCH /api/me` with a `picture` field is refused or ignored, and the picture is unchanged ([contracts/me-api.md](contracts/me-api.md)).
- [X] T043 [P] [US5] Extend `apps/server/tests/integration/logs.test.ts`: after a sign-in with a picture and a `GET /api/me`, no log line contains `data:image` or the picture's base64 (SC-009).
- [X] T044 [P] [US5] Extend `packages/shared/tests/me.test.ts`: `meResponse.picture` accepts `null`, a JPEG data URL and a PNG data URL up to 64 KB. It refuses other types, `http` URLs, and longer values.

### Implementation for User Story 5

- [X] T045 [US5] In `packages/shared/src/api/me.ts`, add `picture`, nullable, to `meResponse`, following data-model.md `user.image`: a `data:image/(jpeg|png);base64,` URL of at most 65,536 characters. Export a `profilePicture` schema that the server reuses.
- [X] T046 [US5] In `apps/server/src/auth/auth.ts` ([research R3](research.md#r3-the-profile-picture-adr-025)):
  - The Microsoft provider gets `disableProfilePhoto: false`, `profilePhotoSize: 96`, and `scope: ["openid", "profile", "email", "User.Read"]`.
  - `mapProfileToUser` no longer sets `image`.
  - In `databaseHooks.user.create.before`, keep `image` only when `profilePicture` accepts it, else `null`.
  - In `databaseHooks.user.update.before`: on the `/callback` path, set `image` to the validated value or `null`; on other paths, delete `image` from the changes.
  - Update the comments that say the picture is kept out, citing ADR-025.
- [X] T047 [US5] In `apps/server/src/api/me.ts`, return `picture: user.image ?? null` (data-model.md `user.image`), and make sure `PATCH /api/me` cannot set it.
- [X] T048 [US5] In the web app, use `me.picture` in `ProfileHeader`, `ProfileMenu` and the settings profile row (T013, T014, T025). Check that the stored `me` in Dexie (`apps/web/src/session.tsx`) keeps `picture` for the offline start. Update test fixtures that build a `me` object (`apps/web/tests/support.tsx`, `apps/web/tests/store-support.ts`) with `picture: null`.
- [X] T049 [US5] Update the sign-in contract notes in `specs/002-sign-in-and-access/contracts/http-api.md`: one line saying feature 3b added `User.Read` and `picture`, linking to [contracts/me-api.md](contracts/me-api.md) and ADR-025. Do not change feature 2's decisions.

**Checkpoint**: The picture shows after a fresh sign-in, offline too, and only for its owner.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: The end-to-end tests, the full accessibility pass, documentation and the checks on the main installation and the phone.

- [X] T050 Update `apps/web/e2e/offline-changes.spec.ts`, `apps/web/e2e/two-devices.spec.ts`, `apps/web/e2e/offline-start.spec.ts` and `apps/web/e2e/support.ts` for the back arrow, the missing "Save" button, the profile menu and the missing undo. Run `pnpm test:e2e`.
- [X] T051 [P] Run axe on home, list, task, settings, admin and sign-in in both themes and both languages, through the existing page tests, and fix every finding (spec FR-024, SC-005).
- [X] T052 [P] Add a check to `.github/workflows/main.yml`, or to `apps/web/tests/`, that runs `pnpm --filter @muni/web icons` and fails if `apps/web/src/components/fluent-icons.ts` changes.
- [X] T053 [P] Update `apps/web/README.md`: how icons are added (`pnpm --filter @muni/web icons` after adding a name to `scripts/icons.ts`), the text tokens, and the `icon-button` rule.
- [X] T054 Run `pnpm lint`, `pnpm build`, `pnpm test` and `pnpm test:integration`, and fix what fails.
- [ ] T055 Quickstart section 2 locally ([quickstart.md](quickstart.md)): the six steps by hand in a desktop browser with a phone-sized window.
- [X] T056 Commit and push to `main` when the project owner asks. Then quickstart section 3 on the main installation: sign out and in with a Microsoft account that has a picture, check the picture offline, check that a device with an older session shows initials, and check the logs in Application Insights (SC-009).
- [ ] T057 Quickstart section 4 on the project owner's Android phone, next to Microsoft To Do. Measure:
  - SC-001: at least 10 lists on screen;
  - SC-002: 30% more tasks than the baseline recorded in T001;
  - SC-003: settings and admin in 2 taps;
  - SC-006: the largest text size;
  - SC-010: the side-by-side judgement;
  - TalkBack.

  Record the results in [quickstart.md](quickstart.md), and update the Status column for 3b in `docs/roadmap.md`. The iPhone rows wait until an iPhone is available.

## Phase 9: Closer to To Do (added 2026-12-14, after the first deploy)

**Purpose**: The project owner compared the deployed screens with Microsoft To Do on Android (spec Clarifications, FR-027 to FR-030).

- [X] T058 [P] Add `arrow_up` and `more_vertical` to `apps/web/scripts/icons.ts`, and regenerate `fluent-icons.ts`.
- [X] T059 List page (FR-027): `Page`'s `headingInBar` prop puts the `h1` in the bar; the list menu uses `moreVertical`; tasks on a list are cards in `--color-surface`. Tests in `apps/web/tests/list-page.test.tsx`, and contrast on the surface color in `apps/web/tests/contrast.test.ts`.
- [X] T060 Input card (FR-028): `apps/web/src/components/task-input.tsx` and the "Set due date" chip, with `onOpenChange` on `DuePicker`. New keys `taskInput.setDueDate`, and "Add a task" as `taskInput.label`. Tests in `list-page.test.tsx` and `icon-controls.test.tsx`; e2e helpers updated.
- [X] T061 New-list dialog and dialog buttons (FR-029, FR-030): color circles, `createList(name, color)` and `nextListColor()` in `apps/web/src/store/changes.ts`, the underlined field, and Cancel first in the new-list and rename dialogs. Tests in `apps/web/tests/home-page.test.tsx`.
- [X] T062 Run `pnpm lint`, `pnpm build`, `pnpm test` and `pnpm test:e2e`, and fix what fails.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: T001 first, before any screen changes are deployed. Then T002 → T003.
- **Foundational (Phase 2)**: depends on Phase 1. T004 needs T003. T005, T006, T007 and T009 can run in parallel. T008 needs T004.
- **US1 (Phase 3)**: depends on Phase 2.
- **US2 (Phase 4)**: depends on Phase 2. Best after US1, because T025 reuses the picture-or-initials look of T013.
- **US3 (Phase 5)**: depends on Phase 2 only. It can run beside US1 and US2, apart from `list-page.tsx`, which T021 and T033 both change: do T021 first.
- **US4 (Phase 6)**: depends on T024, because both change `task-page.tsx`. Otherwise independent.
- **US5 (Phase 7)**:
  - the server and shared parts, T041 to T047, depend on nothing in this feature, and can start at once;
  - T048 needs T013, T014 and T025.
- **Polish (Phase 8)**: after the stories.

### Within Each User Story

- Write the tests first, and see them fail for the new behavior.
- Translations and shared schemas come before the components that use them.

### Parallel Opportunities

- T005, T006, T007 and T009 in Phase 2.
- In US1: T010 to T015 are separate files. T016 joins them.
- In US2: T021, T022, T023, T025, T026 and T027 are separate files.
- US5's server work (T041 to T047) beside any web story.

---

## Parallel Example: User Story 1

```text
Task: "T013 [US1] Create apps/web/src/components/profile-header.tsx"
Task: "T014 [US1] Create apps/web/src/components/profile-menu.tsx"
Task: "T015 [US1] Create apps/web/src/components/list-row.tsx"
Task: "T010 [US1] Rewrite apps/web/tests/home-page.test.tsx"
Task: "T011 [US1] Write apps/web/tests/profile-menu.test.tsx"
```

## Parallel Example: User Story 5 beside User Story 2

```text
Task: "T046 [US5] apps/server/src/auth/auth.ts: User.Read, profilePhotoSize 96, image rules"
Task: "T047 [US5] apps/server/src/api/me.ts: picture"
Task: "T022 [US2] apps/web/src/components/task-item.tsx: icon menu"
Task: "T023 [US2] apps/web/src/components/task-input.tsx: icon add and due date"
```

---

## Implementation Strategy

### MVP First (User Story 1)

1. Phases 1 and 2: icons, tokens, `.icon-button` and the back arrow.
2. Phase 3 (US1): the home page and the profile menu.
3. **Stop and validate**: the home page next to To Do on the phone.

### Incremental Delivery

1. US1, then US2: the whole app looks the new way. This is the first commit worth deploying.
2. US3 and US4: the two behavior changes.
3. US5: the picture. It changes sign-in, so deploy it as its own commit, and check the consent screen on the main installation (T056).
4. Each commit must pass `pnpm lint`, `pnpm build` and `pnpm test`, and in CI `pnpm test:integration` and `pnpm test:e2e`, because every push to `main` that changes the app is deployed (AGENTS.md).

### Notes

- No migration, no new environment variable and no `Upgrade-Note:` (plan, Workflow row).
- `task.restore` stays on the server until a later feature removes it.
- After this feature, build feature 4: its tasks are generated from `specs/004-sharing-and-real-time/` once 3b is done.
