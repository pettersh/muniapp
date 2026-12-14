# Quickstart: validate the UX update

How to prove feature 3b works, from automated tests to the main installation and a real phone next to Microsoft To Do. Each step names the spec items it proves.

## Prerequisites

- **For local runs**: as in feature 3, with the fake Microsoft.
- **For the picture**: a personal Microsoft account with a profile picture, used on the main installation. The fake Microsoft gives no picture.
- **For the comparison**: the project owner's phone with Microsoft To Do installed.

## 1. Automated checks

```sh
pnpm --filter @muni/web icons   # regenerates fluent-icons.ts; git diff must be empty
pnpm lint && pnpm build && pnpm test
pnpm test:integration
pnpm test:e2e
```

**Expected**:

- **Icons**: the generated module matches the committed one, and every icon control is found by its name (FR-009, FR-012, SC-004).
- **Text**: the styles test finds no `font-size` outside the tokens, and the tokens match FR-010.
- **Home and menu**:
  - one line per list;
  - no count at 0;
  - accessible names "{name}, {n} open tasks";
  - the menu has Admin only for the administrator, and returns focus on close (FR-001 to FR-007).
- **New tasks**: `keyBeforeFirst` puts each new task first, and 200 in a row stay within the key limit. The end-to-end test sees the newest task at the top after reload (FR-014, SC-007).
- **Delete**: no undo message, the confirmation when the setting is on, and the announcement (FR-016, SC-008). The server still applies `task.restore` (FR-017).
- **Task page**: the title saves on blur, Enter and going back, and an empty title is refused (FR-026).
- **Picture**, with Graph stubbed ([research R3](research.md#r3-the-profile-picture-adr-025)):
  - a picture is stored and returned by `GET /api/me`;
  - a `404` or an error gives `null`, and sign-in still succeeds;
  - no other user can get it;
  - the log scan finds no `data:image` (FR-018 to FR-020, SC-009).
- **Accessibility**: axe finds no violations on home, list, task, settings, admin and sign-in, in both themes and both languages (FR-024, SC-005).
- **Language**: the translation test finds every new key in `nb` and `en` (FR-025, SC-011).

## 2. Local, by hand

```sh
pnpm dev
```

1. **Home.** Open `http://localhost:5173` and sign in. See initials, name and email in the header, and no title or greeting. Create lists until there are 10, and leave one empty: one line each, with no number on the empty one (US1).
2. **Profile menu.** Tap the header: the menu shows Settings, and Admin when signed in as the administrator. Close it with ✕ and with Escape (US1).
3. **Back.** Open a list and a task: each has a back arrow without text, and the browser's back button works (US2).
4. **New tasks.** Add "Milk", then "Bread": "Bread" is at the top, "Milk" second (US3).
5. **Delete.** Delete a task with the setting on, and then off: no undo either time (US4).
6. **Task page.** Change a title and go back without pressing anything: the new title shows in the list (FR-026).

## 3. On the main installation

After the deploy:

1. **The picture.** Sign out, then sign in with a Microsoft account that has a picture. Microsoft asks to allow profile access, and the header shows the picture. Turn on airplane mode and reopen the app: the picture still shows (US5, FR-008).
2. **An existing session.** On a second device signed in before the update, open the app: initials, no sign-out (FR-021).
3. **Logs.** Check Application Insights: no picture data in logs or traces for `/api/auth/*` or `/api/me` (SC-009).

Result (2026-12-14, release muniapp-2026-12-14_1207): steps 1 to 3 pass. For step 3, Log Analytics was searched from 12:00 UTC: 48 requests, 97 traces and 126 dependencies, including one Microsoft sign-in callback. None held `data:image`, base64 JPEG or PNG data (`/9j/`, `iVBORw0KGgo`) or a Graph photo URL, and no request's properties are longer than 66 characters.

## 4. Real phones

- **Android, next to Microsoft To Do**:
  - the home page shows at least 10 lists below the header (SC-001);
  - a list page shows at least 30% more tasks than the baseline recorded before the update (SC-002, tasks T001);
  - settings and admin are 2 taps away (SC-003);
  - the project owner judges layout, text size and icons alike (SC-010).
- **Largest system text size, Android**: nothing cut off or overlapping, except names and email addresses with an ellipsis (SC-006). TalkBack reads every icon control by name, and the list rows as "{name}, {n} open tasks".
- **iPhone, when one is available**: the same, with Dynamic Type at its largest and VoiceOver ([research R2](research.md#r2-text-sizes-that-follow-the-system-on-android-and-on-iphone)).

Result (2026-12-14, release muniapp-2026-12-14_1258): the project owner verified sections 2 and 4 on the main installation and on their Android phone, next to Microsoft To Do, and found them OK (T055, T057). No baseline was taken before the first deploy (T001), so SC-002 was judged side by side with To Do, not counted. The iPhone rows wait until an iPhone is available.
