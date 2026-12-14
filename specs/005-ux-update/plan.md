# Implementation Plan: UX update, closer to Microsoft To Do

**Branch**: none, work on `main` (ADR-017) | **Date**: 2026-12-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/005-ux-update/spec.md` (roadmap feature 3b)

## Summary

Rework the screens of features 2 and 3 to look and feel like Microsoft To Do, before feature 4 adds more screens.

- **Icons** ([R1](research.md#r1-icons-fluent-ui-system-icons-generated-into-one-module)): Microsoft's Fluent UI System Icons (MIT). About 20 are generated into one committed module, and drawn by one `Icon` component. Header and row actions become icon controls with names and 44 px targets.
- **Text** ([R2](research.md#r2-text-sizes-that-follow-the-system-on-android-and-on-iphone)): five size tokens in `rem`, matching FR-010. On iPhone, `-apple-system-body` makes them follow Dynamic Type.
- **Home** ([R6](research.md#r6-the-home-page-the-profile-header-and-the-profile-menu)):
  - a profile header with picture, name and email address;
  - a full-screen profile menu with Settings, and Admin for the administrator;
  - one-line list rows with the count on the right, and no count at 0;
  - "New list" at the bottom.
- **Back** ([R7](research.md#r7-back-navigation)): an icon-only arrow to the parent route on every page below home.
- **New tasks at the top** ([R4](research.md#r4-new-tasks-at-the-top)): a fractional key before the first task. No server or data change.
- **No undo** ([R5](research.md#r5-removing-undo)): the toast and `restoreTask` go from the app. The server keeps accepting `task.restore` from older devices.
- **Task page** ([R9](research.md#r9-saving-the-task-title-by-itself)): the title saves by itself on blur, on Enter and when going back.
- **Profile picture** ([R3](research.md#r3-the-profile-picture-adr-025), ADR-025):
  - Better Auth fetches a 96 px picture from Microsoft Graph with `User.Read` at sign-in;
  - the server keeps it in `user.image` after a type and size check;
  - `GET /api/me` returns it to the user alone, and the device keeps it for the offline start.

## Technical Context

**Language/Version**: TypeScript 5.9 on Node.js 24 LTS (`engines: >=22`)

**Primary Dependencies**:

- **New, development only**: `@fluentui/svg-icons` (MIT), used by `apps/web/scripts/icons.ts` to generate `fluent-icons.ts`. Nothing new in the app bundle, apart from the icon paths themselves.
- **Existing**: React 19, React Router 7, React Aria Components, i18next, Dexie 4, dnd-kit, `fractional-indexing`, Hono, Better Auth 1.7 (its Microsoft provider's `profilePhotoSize` and `disableProfilePhoto`).

**Storage**: no migration. `user.image` already exists and is now filled. No Dexie version change.

**Testing**:

- **Unit (Vitest)**: the new key rule; the header, the menu, the list rows and icon names; task page autosave; deleting without undo; the text-token check of `styles.css`; axe on every page.
- **Integration (Vitest)**: sign-in with the picture stubbed at Graph (present, `404`, error); `GET /api/me`; the log scan for picture data.
- **End to end (Playwright)**: existing tests updated, and new tasks at the top.
- **By hand**: next to To Do on the project owner's phone.

**Target Platform**: as before. Safari on iOS 17+ and Chrome on Android 10+, in the browser and installed

**Project Type**: web service with a single-page app, in the pnpm monorepo

**Performance Goals**:

- No slower start than feature 3 (NF-07). The icons are inline paths, and the picture comes with the stored `me`.
- At least 10 lists on one phone screen (SC-001), and 30% more tasks on a list page (SC-002).

**Constraints**:

- **WCAG 2.1 AA**: names, targets, contrast and focus (FR-012, FR-024).
- **The picture**: only for the user themselves, never logged (ADR-025).
- **No new service**, no new environment variable.
- **Old and new app versions must sync together** while phones update (FR-017, R4).

**Scale/Scope**:

- **Pages reworked**: home, list, task, settings, admin, and sign-in for text sizes only.
- **Components**:
  - new: the profile header, the profile menu, the list row and the icon;
  - changed: the task item, the input field and `Page`.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Status | How this plan meets it |
| --- | --- | --- |
| I. Requirements and ADRs | Pass | The requirements were changed first (2026-12-14): UX-14 to UX-19 are new, and TA-01, TA-04, AC-01 and AC-04 were changed. The profile picture has its own ADR (ADR-025). The spec names all of them. The plan relies on ADR-007, 010, 011, 013, 014 and 025, and goes against none. |
| II. The server decides access | Pass | The only server change is the picture. `GET /api/me` already answers only about the signed-in user, and no route returns another user's picture. No new route, and no change to the access layer. |
| III. Offline first | Pass | Every change works offline as before. The picture comes with the stored `me`. New tasks use a key the device makes. The title saves through the outbox. |
| IV. One contract | Pass | `picture` is added to the shared `meResponse` schema, with its type and size rule, used by the server and the app. |
| V. Accessible | Pass | Every icon control has a translated name and a 44 × 44 px target, and icons meet 3:1. The home page keeps a visually hidden `h1`. The profile menu is a React Aria modal with focus restore. List rows read the count in words. Text sizes follow the system on Android and, with R2, on iPhone. axe runs on every page in both themes. |
| VI. Privacy and secrets | Pass | The picture is kept only for its owner, checked for type and size, never logged, and cleared with the account (feature 4). One more Microsoft permission, `User.Read`, is used only to fetch it, and no token is stored. No new secret. |
| VII. Simple and cheap | Pass | No new resource or process. The picture is a few kilobytes in a column that already exists. |
| VIII. Two languages | Pass | Icon names, the menu, list-row readings, "Task deleted" and "The title cannot be empty" are added to `nb` and `en`. Unused undo texts are removed from both. |
| Workflow | Pass | Work on `main`, and the usual checks pass. No `Upgrade-Note:` is needed: Microsoft asks each user for the new permission at their next sign-in, and the operator has nothing to do, because `User.Read` is a delegated permission that personal accounts grant themselves. |

**Post-design re-check (after Phase 1)**: all pass. The design adds:

- **No endpoint and no table.** One field, `picture`, in `GET /api/me` ([contracts/me-api.md](contracts/me-api.md)).
- **A generated module**, `fluent-icons.ts`. It is committed with the MIT notice, and a check that regenerating it changes nothing.
- **One change to feature 4's documents**: account deletion also clears `user.image` (feature 4 research R8 and data model, updated).

## Project Structure

### Documentation (this feature)

```text
specs/005-ux-update/
├── plan.md              # This file
├── research.md          # Phase 0: decisions (R1–R10)
├── data-model.md        # Phase 1: user.image, new task keys, outbox rule 3 removed
├── quickstart.md        # Phase 1: how to prove the feature works
├── contracts/
│   ├── ui.md                # screens, icons, text tokens, back, the profile menu
│   └── me-api.md            # GET /api/me gains picture; sign-in scopes
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/shared/src/
├── api/me.ts                 # + picture
└── i18n/{nb,en}.json         # icon names, profile menu, list rows, delete, empty title; − undo

apps/server/src/
└── auth/auth.ts              # User.Read, profilePhotoSize 96, image kept if valid, null otherwise
apps/server/src/api/me.ts     # + picture
apps/server/tests/
├── integration/sign-in.test.ts   # + picture present, 404, error (Graph stubbed)
├── integration/me.test.ts        # + picture only for the user
└── integration/logs.test.ts      # + no data:image

apps/web/
├── package.json              # + @fluentui/svg-icons (dev), script "icons"
├── scripts/icons.ts          # generates src/components/fluent-icons.ts
└── src/
    ├── styles.css            # text tokens, --rem-scale, -apple-system-body, icon-button, rows
    ├── components/
    │   ├── fluent-icons.ts   # generated, MIT notice
    │   ├── icon.tsx          # replaces icons.tsx
    │   ├── profile-header.tsx
    │   ├── profile-menu.tsx
    │   ├── list-row.tsx
    │   ├── page.tsx          # + back prop, hidden h1 option
    │   ├── task-item.tsx     # icon menu
    │   ├── task-input.tsx    # icon add
    │   ├── list-menu.tsx     # icon trigger
    │   ├── new-list-dialog.tsx  # "New list" row at the bottom
    │   └── undo-toast.tsx    # removed; useDeleteTask moves to delete-task.ts
    ├── pages/
    │   ├── home-page.tsx     # header, rows, no settings link
    │   ├── list-page.tsx     # back arrow, scroll to a new task
    │   ├── task-page.tsx     # back arrow, delete icon, autosave title
    │   ├── settings-page.tsx # back arrow, rows with icons
    │   └── admin-page.tsx    # back arrow
    ├── store/changes.ts      # keyBeforeFirst; − restoreTask
    └── app.tsx               # − UndoToast
apps/web/tests/*.test.tsx       # updated and new tests
apps/web/e2e/*.spec.ts          # updated; new tasks at the top

specs/004-sharing-and-real-time/research.md, data-model.md   # account deletion clears user.image
```

**Structure Decision**: the existing monorepo (ADR-013). The work is almost all in `apps/web`. The server change stays in `auth.ts` and `me.ts`.

## Order of work

1. **Foundation**: the icon generator and `Icon`, the text tokens and `--rem-scale`, `.icon-button`, and `Page`'s `back` prop. Then check the styles test and axe on the unchanged pages.
2. **Picture** (US5): the shared schema, `auth.ts`, `me.ts`, and the integration tests with Graph stubbed.
3. **Home** (US1): the profile header and menu, list rows, and the "New list" row.
4. **Icons and back on every page** (US2): list, task, settings and admin.
5. **New tasks at the top** (US3), **no undo** (US4), and **task page autosave**.
6. **Tests and checks**: update the end-to-end tests, the translations, and axe. Then the main installation and the phone next to To Do (quickstart sections 3 and 4).

## Complexity Tracking

No violations to justify. One choice is worth noting:

| Choice | Why needed | Simpler alternative rejected because |
| --- | --- | --- |
| A generated, committed icon module | To Do's own icons (UX-15) without a CSS-in-JS runtime or raw markup injection | `@fluentui/react-icons` brings Griffel; `?raw` imports inject strings and complicate tests |
