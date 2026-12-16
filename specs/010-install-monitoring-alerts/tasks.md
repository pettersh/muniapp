---

description: "Task list for feature 8, install, monitoring and alerts"
---

# Tasks: Install, monitoring and alerts

**Input**: Design documents from `specs/010-install-monitoring-alerts/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: Included. The spec and plan require:

- a log scan for personal data (SC-006);
- health figures checked against a known state (SC-007);
- axe checks in both languages and themes (SC-010);
- the translation test (SC-011);
- the access table for the new routes (FR-026, R16);
- a bats test that checks the alert limits against the shared limits (FR-024).

[quickstart.md](quickstart.md) section 1 lists the tests.

**Organization**: Tasks are grouped by user story.

- **Phase 2** holds what more than one story uses:
  - the shared health limits and the error report schema;
  - the platform helper;
  - the meter and its instruments;
  - the health counters;
  - the translations.
- **US1 to US4 (P1)** make Muni installable. US2 builds `useInstallPrompt`, which US3 and US4 use.
- **US9 (P2) comes before US5 (P1)**, because the alert rules watch US9's measurements, and the plan builds them in that order.
- **US6 and US7 (P2)** add the health section and the decision support, then **US8 (P2)** the error reports, and **US10 (P3)** deleted data.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story the task belongs to (US1 to US10 in [spec.md](spec.md))

## Path Conventions

This is a pnpm monorepo (ADR-013):

- `packages/shared/src/` and `packages/shared/tests/` for shared schemas, limits and translations
- `apps/server/src/` and `apps/server/tests/{unit,integration}/` for the server
- `apps/web/src/`, `apps/web/public/`, `apps/web/tests/` and `apps/web/e2e/` for the web app
- `infra/` and `infra/tests/` for the Bicep template, the deploy command and their bats tests

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Mark the feature as started. No new runtime package is added ([plan](plan.md#technical-context)).

- [X] T001 Set feature 8's Status to "In progress" in `docs/roadmap.md`, and update the project status paragraph in `AGENTS.md` to say that feature 8 is being built.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: What more than one story uses.

**⚠️ CRITICAL**: Finish this phase before you start a user story.

### Tests for Phase 2

- [X] T002 [P] Write `packages/shared/tests/health.test.ts`. Test `assessHealth` for each warning in [contracts/health-api.md](contracts/health-api.md#assesshealth): it fires at its limit and not just below it. Cover `reminders_stopped`, which is not given in an instance's first 10 minutes. Test that `installationHealth` accepts the contract's examples for each `cost` state and refuses extra fields.
- [X] T003 [P] Write `packages/shared/tests/client-errors.test.ts`. Test that `scrubErrorMessage` removes task titles, list names, email addresses, URLs, UUIDs, long digit runs and tokens, in single, double and back quotes, and cuts the message to 200 characters. Test that `routeOf` turns UUID segments into `:id` and drops the query and fragment. Test that `clientErrorReport` and the batch schema check the field rules and the limit of 1 to 10 reports ([contracts/error-reports.md](contracts/error-reports.md#the-report)).

### Implementation for Phase 2

- [X] T004 [P] In `packages/shared/src/api/health.ts`, add `healthLimits` with the constants in [research R9](research.md#r9-limits-warnings-and-one-shared-judgement-assesshealth). Also add the measurement names in [R11](research.md#r11-the-measurements-names-and-attributes) as `metricNames`, plus `HealthWarning`, the `installationHealth` schema with its `backup`, `reminders`, `errors` and `cost` parts, and `assessHealth`, all as in [contracts/health-api.md](contracts/health-api.md). Make T002 pass.
- [X] T005 [P] Add `packages/shared/src/api/client-errors.ts` with `clientErrorReport`, the batch schema `{ reports }`, `scrubErrorMessage` and `routeOf`, as in [contracts/error-reports.md](contracts/error-reports.md). Export it from `packages/shared/src/index.ts`, and make T003 pass.
- [X] T006 Add a build step to `packages/shared/package.json` that writes `packages/shared/dist/health-limits.json` from `healthLimits` and `metricNames` in `health.ts`. A small script such as `packages/shared/scripts/write-health-limits.ts` can write it, run after `tsc`. The infra tests read this file ([R9](research.md#r9-limits-warnings-and-one-shared-judgement-assesshealth)). Depends on T004.
- [X] T007 [P] Add every new translation key listed in [contracts/screens.md](contracts/screens.md#new-translation-keys) to `packages/shared/src/i18n/nb.json` and `packages/shared/src/i18n/en.json`: `install.*`, `health.*`, the new `admin.requests.*` keys, `errorPage.*` and the changed `deleteAccount.final`. Use the texts in the contract. For the iPhone guide, use the Norwegian iOS button names in [R3](research.md#r3-the-iphone-guide): **Del**, **Legg til på Hjem-skjerm** and **Åpne som webapp**. Make `packages/shared/tests/i18n.test.ts` pass.
- [X] T008 [P] Add `apps/web/src/install/platform.ts` with `isInstalled()` ([R4](research.md#r4-knowing-that-muni-is-installed)), a function that tells when `display-mode` changes, `isAppleMobile()` (an iPad that asks for desktop pages reports a Mac with `maxTouchPoints > 1`), `platformOf()` giving `ios`, `android`, `desktop` or `other`, and `appleBrowser()` giving `safari26`, `safari`, `chrome-edge` or `other` from `Version/`, `CriOS` and `EdgiOS` ([R3](research.md#r3-the-iphone-guide)). Move the checks that `readSupport()` has today into it, and make `apps/web/src/notifications/support.ts` use them. Keep `apps/web/tests/notifications-support.test.ts` passing, and add cases for the new functions to it, or in a new `apps/web/tests/platform.test.ts`.
- [X] T009 [P] Add `apps/server/src/telemetry/metrics.ts`: the meter `muni` from `@opentelemetry/api`'s `metrics.getMeter`, and the nine instruments in [R11](research.md#r11-the-measurements-names-and-attributes), named from `metricNames` in the shared package. The observable gauges take a callback that the server registers at start. Write `apps/server/tests/unit/telemetry/metrics.test.ts`, which checks that the names exported match `metricNames`.
- [X] T010 [P] Add `apps/server/src/health/counters.ts`, `HealthCounters`: 24 one-hour buckets each for `serverErrors`, `clientErrors` and `pushFailed`, with `add(name, n, now)` and `sum(name, now)` over the last 24 hours, and `startedAt` for `countedSince` (`data-model.md` Health counters.serverErrors, .clientErrors, .pushFailed). Write `apps/server/tests/unit/health/counters.test.ts`, which checks that it sums the last 24 hours and drops older buckets, with an injected clock.

**Checkpoint**: shared contract, translations, platform helper, instruments and counters are ready.

---

## Phase 3: User Story 1 - Muni looks and opens like an app (Priority: P1) 🎯 MVP

**Goal**: A full manifest and Muni's own icon, so that Muni installs, opens full screen and looks right on every platform ([R1](research.md#r1-the-manifest-and-the-icons)).

**Independent Test**: Run Chromium's installability check and find no problems, then install Muni on an Android phone, an iPhone and a computer and check the icon and full screen (spec US1).

### Tests for User Story 1

- [X] T011 [P] [US1] Write the installability part of `apps/web/e2e/install.spec.ts`. Check that the manifest loads with `name`, `display: standalone`, icons of 192 and 512 pixels and a maskable icon, that every icon URL answers with an image, that `index.html` links the apple-touch-icon and both `theme-color` metas, and that Chromium fires `beforeinstallprompt` (SC-001).

### Implementation for User Story 1

- [X] T012 [P] [US1] Draw the icon in `apps/web/icons/muni-icon.svg`: a rounded check inside a list shape, in the app's accent color on a solid background. Also draw `apps/web/icons/muni-icon-maskable.svg`, with the mark inside the central 80% circle, and `apps/web/public/icons/favicon.svg`. All are MIT-licensed with the code (ADR-015).
- [X] T013 [US1] Add `sharp` as a dev dependency of `@muni/web`, and write `apps/web/scripts/render-icons.ts`. It renders `icon-192.png`, `icon-512.png`, `maskable-512.png`, `apple-touch-icon.png` (180 × 180, solid background, no transparency) and `favicon.ico` into `apps/web/public/icons/`. Run it, and commit the files. The build does not run the script (R1). Depends on T012.
- [X] T014 [US1] Extend `apps/web/public/manifest.webmanifest` with `description`, `lang: "nb"`, `dir: "ltr"`, the three icons with their `purpose`, and `theme_color` and `background_color` set to the app's light background. Keep `display`, `start_url`, `scope` and `id` as they are (R1).
- [X] T015 [US1] In `apps/web/index.html`, add two `<meta name="theme-color">` tags, one for `prefers-color-scheme: light` and one for `dark`, with the app's background colors from `apps/web/src/styles.css`. Also add `<link rel="icon">` for `favicon.svg` and `favicon.ico`, `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">` and `<meta name="apple-mobile-web-app-title" content="Muni">` (FR-003).
- [X] T016 [US1] Check that the Workbox precache in `apps/web/vite.config.ts` includes `png`, `svg` and `ico` under `icons/`, so that the icons work offline, and that the manifest stays `manifest: false`. Run T011 and `apps/web/e2e/offline-start.spec.ts` (FR-035).

**Checkpoint**: Muni is installable, with its own icon.

---

## Phase 4: User Story 2 - Installing on Android and computers (Priority: P1)

**Goal**: Muni's own "Install app" card on the home page and button in Settings, where the browser offers installing ([R2](research.md#r2-installing-on-android-and-computers)).

**Independent Test**: Open Muni in Chrome on Android and on a computer, signed in, and install it from the card and from Settings. The card and button are gone afterwards (spec US2).

### Tests for User Story 2

- [X] T017 [P] [US2] Write `apps/web/tests/install-prompt.test.tsx` for `useInstallPrompt`. With a faked `beforeinstallprompt` event, the mode is `prompt`. Without one, it is `none`. After `prompt()` with `accepted` or `dismissed`, the event is cleared. `appinstalled` clears the event. The card stays hidden for 14 days after `cardClosedAt`, comes back after, and stays hidden when `cardClosedAt` is in the future. A broken `muni.install` value counts as absent (`data-model.md` Install prompt state.cardClosedAt).
- [X] T018 [P] [US2] Write `apps/web/tests/install-card.test.tsx`. The card shows its heading, text, "Install" and "Not now". "Install" calls `prompt()`. With `accepted` the card goes and the announcer says "Muni was installed". "Not now" and `dismissed` set `cardClosedAt` and hide the card. axe finds no failures in both languages and themes.
- [X] T019 [P] [US2] Extend `apps/web/tests/settings-page.test.tsx`: with `mode = prompt`, the install card is shown after the notifications card, and its "Install app" button calls `prompt()`. With `mode = none` it is not shown. Run axe.
- [X] T020 [P] [US2] Add the card part to `apps/web/e2e/install.spec.ts`. Signed in, the card shows on the home page. "Not now" hides it, and it stays hidden after a reload.

### Implementation for User Story 2

- [X] T021 [US2] Add `apps/web/src/install/prompt-event.ts`, which keeps the `beforeinstallprompt` event, with `subscribe`, `get` and `clear`. In `apps/web/src/main.tsx`, listen for `beforeinstallprompt` before React renders, call `preventDefault()` and keep the event. Listen for `appinstalled` and clear the event (R2).
- [X] T022 [US2] Add `apps/web/src/install/use-install-prompt.ts`. It reads the kept event with `useSyncExternalStore`, along with `isInstalled()` and `isAppleMobile()` from `platform.ts`, and gives `mode` (`installed`, `prompt`, `apple`, `none`), `install()`, and the 14-day rule for the card and the guide. The state is stored in `localStorage` under `muni.install`, read with Zod `safeParse` inside `try` like `muni.about` (`data-model.md` Install prompt state.cardClosedAt, Install prompt state.guideClosedAt). Make T017 pass.
- [X] T023 [US2] Add `apps/web/src/install/install-card.tsx` as in [contracts/screens.md](contracts/screens.md#the-install-card-home-page-mode--prompt). It is a `section` with a heading, Muni's icon (decorative), the text, a primary "Install" button and a 44 × 44 "Not now" icon button. Announce "Muni was installed" through `apps/web/src/components/announcer.tsx`, also on `appinstalled`. Make T018 pass.
- [X] T024 [US2] Show the card in `apps/web/src/pages/home-page.tsx`, under the profile menu and above the smart lists, when `mode = prompt` and it has not been closed in the last 14 days. Extend `apps/web/tests/home-page.test.tsx` for this.
- [X] T025 [US2] Add `apps/web/src/components/install-settings-card.tsx` with the `prompt` row from [contracts/screens.md](contracts/screens.md#settings), and place it after the notifications card in `apps/web/src/pages/settings-page.tsx`. Make T019 and T020 pass.

**Checkpoint**: Muni can be installed from its own card and from Settings on Chrome and Edge.

---

## Phase 5: User Story 3 - The install guide on iPhone (Priority: P1)

**Goal**: An illustrated guide on iPhone and iPad, closable for 14 days, opened again from Settings ([R3](research.md#r3-the-iphone-guide)).

**Independent Test**: Open Muni in Safari on an iPhone, not installed. The guide shows after sign-in, closes for 14 days, opens from Settings, and reads well with VoiceOver (spec US3).

### Tests for User Story 3

- [X] T026 [P] [US3] Write `apps/web/tests/install-guide.test.tsx`. With the user agent of Safari 26, Safari 18, Chrome and Edge on iPhone, and Firefox on iPhone, the guide shows the matching steps from R3. Only the Safari 26 steps have pictures. The intro says that reminders need the home screen. "Got it", Escape and the close button set `guideClosedAt` (`data-model.md` Install prompt state.guideClosedAt). Focus moves into the dialog and back. The steps are an ordered list. axe finds no failures in both languages and themes.
- [X] T027 [P] [US3] Extend `apps/web/tests/install-prompt.test.tsx` and `apps/web/tests/home-page.test.tsx`. On an iPhone, and on an iPad that asks for desktop pages, the mode is `apple`. The guide opens once on the home page, stays hidden for 14 days after closing, and comes back after.
- [X] T028 [P] [US3] Extend `apps/web/tests/settings-page.test.tsx`: with `mode = apple`, the install card shows "Install on home screen", which opens the guide even within the 14 days.

### Implementation for User Story 3

- [X] T029 [P] [US3] Draw the three Safari 26 step pictures as SVG in `apps/web/src/install/`, in light and dark versions, such as `guide-step-1.svg` to `guide-step-3.svg` with `-dark` variants. They are drawings made for Muni after Safari in iOS 26, not screenshots (R3).
- [X] T030 [US3] Add `apps/web/src/install/install-guide.tsx`, a React Aria `Modal` with a `Dialog`, as in [contracts/screens.md](contracts/screens.md#the-iphone-guide-home-page-mode--apple). It has the heading, the intro, an `ol` of steps chosen by `appleBrowser()`, the pictures with `alt=""`, and "Got it". Make T026 pass. Depends on T029.
- [X] T031 [US3] Open the guide once on `apps/web/src/pages/home-page.tsx` when `mode = apple` and it has not been closed in the last 14 days. Add the `apple` row to `apps/web/src/components/install-settings-card.tsx`, so that "Install on home screen" opens the guide. Make T027 and T028 pass.

**Checkpoint**: iPhone and iPad users are guided to the home screen.

---

## Phase 6: User Story 4 - No install prompts in the installed app (Priority: P1)

**Goal**: Nothing about installing shows when Muni runs installed, or before sign-in (FR-008, FR-009).

**Independent Test**: Open the installed Muni on every platform, and visit every page: no guide, card or button (spec US4).

### Tests for User Story 4

- [X] T032 [P] [US4] Extend `apps/web/tests/install-prompt.test.tsx`. With `display-mode: standalone`, `fullscreen`, `minimal-ui` or `window-controls-overlay`, or `navigator.standalone`, the mode is `installed`, even with a kept event or an iPhone user agent. A change of the `display-mode` media query changes the mode.
- [X] T033 [P] [US4] Extend `apps/web/tests/home-page.test.tsx`, `apps/web/tests/settings-page.test.tsx`, `apps/web/tests/sign-in-page.test.tsx`, `apps/web/tests/join-page.test.tsx` and `apps/web/tests/welcome-page.test.tsx`. With `mode = installed` there is no card, guide or Settings entry. On `/sign-in`, `/join` and `/welcome` nothing about installing shows in any mode.

### Implementation for User Story 4

- [X] T034 [US4] In `apps/web/src/install/use-install-prompt.ts`, make `installed` win over `prompt` and `apple`, and listen for changes to the `display-mode` query. Make sure the card, the guide and the Settings card are rendered only by pages behind the session guard, never by `sign-in-page.tsx`, `join-page.tsx` or `welcome-page.tsx`. Make T032 and T033 pass.

**Checkpoint**: The installing part (US1 to US4) is complete and can be deployed by itself.

---

## Phase 7: User Story 9 - The server measures what matters (Priority: P2)

**Goal**: The nine measurements, including the replication lag from `ReplicationWatch`, sent through OpenTelemetry without identities ([R7](research.md#r7-replication-lag-how-the-server-knows-how-far-behind-the-copies-are), [R11](research.md#r11-the-measurements-names-and-attributes)).

**Independent Test**: Make requests, open live connections, fail a push, send a reminder late and restart. Each measurement shows the right values with an in-memory reader, and carries no IDs (spec US9).

### Tests for User Story 9

- [X] T035 [P] [US9] Write `apps/server/tests/unit/storage/replication-watch.test.ts` with an injected clock and a fake metrics text. A write sets `pendingSince`. A higher PUT counter sets `lastCopyAt`, and clears `pendingSince` when the last write is at least 2 seconds older. A newer write after a copy moves `pendingSince`. With nothing pending, the lag is 0. A higher error counter or a failed read sets `lastErrorAt` and adds to `muni.backup.errors`. `testUntil` gives a lag of 1,000 seconds. With `BACKUP_MODE=none`, it reports `off`. Cite `data-model.md` Backup progress.lastWriteAt, .pendingSince, .lastCopyAt, .lastErrorAt, .puts, .errors and .testUntil.
- [X] T036 [P] [US9] Extend `apps/server/tests/unit/litestream-config.test.ts`: the rendered configuration has `addr: 127.0.0.1:9091`, on the loopback address only.
- [X] T037 [P] [US9] Write `apps/server/tests/integration/metrics.test.ts` with an in-memory metric reader. Requests to several routes record `muni.http.server.duration` with `http.route` as the pattern (no IDs), the method and the status class, and nothing for `/health`. The start time is recorded once. Live connections, failed and rejected push, late and missed reminders and reminder checks are recorded. Every attribute key is in R11's table, and no value is an ID, path, user agent or address (FR-016).
- [X] T038 [P] [US9] Write `apps/server/tests/integration/replication-watch.test.ts` with Azurite and the real Litestream binary, using `apps/server/tests/integration/setup/azurite.ts`. A write raises the PUT counter within a few seconds and the lag returns to 0. Stopping Azurite raises the error counter, and the lag grows.

### Implementation for User Story 9

- [X] T039 [US9] Add `addr: 127.0.0.1:${LITESTREAM_METRICS_PORT}` at the top of `apps/server/litestream.yml.template`, and the constant `LITESTREAM_METRICS_PORT = "9091"` in `apps/server/src/storage/litestream.ts`, which passes it to `renderConfig`. Leave `infra/restore.sh`'s own configuration without `addr`. Make T036 pass.
- [X] T040 [US9] Add `apps/server/src/storage/replication-watch.ts`, `ReplicationWatch`. It reads `http://127.0.0.1:9091/metrics` every 30 seconds, sums `litestream_replica_operation_total{operation="PUT"}` and `litestream_replica_operation_errors_total`, and keeps `data-model.md` Backup progress.lastWriteAt, Backup progress.pendingSince, Backup progress.lastCopyAt, Backup progress.lastErrorAt, Backup progress.puts, Backup progress.errors and Backup progress.testUntil, with the lag rule given there. It adds to `muni.backup.copies` and `muni.backup.errors`, and gives the lag for the `muni.backup.lag` gauge. It also has `startTest(until)` for the alert test. Make T035 pass.
- [X] T041 [US9] In `apps/server/src/db/write-gate.ts`, call `watch.wrote(now)` after a write commits, through an optional hook so that the gate does not depend on storage. Keep `apps/server/tests/unit/write-gate.test.ts` passing.
- [X] T042 [US9] In `apps/server/src/app.ts`, record `muni.http.server.duration` from the request log middleware with `http.route` (Hono's matched pattern), `http.request.method` and `http.response.status_class`, skipping `/health`. Name the request span `METHOD /pattern`, and set `http.route` on it. Add answers with status 500 or more to `HealthCounters.serverErrors`, except `503 unavailable` from a closed write gate (`data-model.md` Health counters.serverErrors).
- [X] T043 [P] [US9] In `apps/server/src/push/send.ts`, add 1 to `muni.push.failed` with `push.result` (`failed` or `rejected`) and to `HealthCounters.pushFailed` for each such result (`data-model.md` Health counters.pushFailed). Expose `size` from `apps/server/src/live/hub.ts` for the `muni.live.connections` gauge.
- [X] T044 [P] [US9] In `apps/server/src/reminders/sender.ts`, set `lastCheckAt` at the end of every run, also when nothing was due (`data-model.md` Reminder check.lastCheckAt). Add 1 to `muni.reminders.checks` on the instance with the lease, and to `muni.reminders.late` for each reminder sent more than `healthLimits.reminderLateSeconds` after its time and each one missed. Add a `suppressChecksUntil(until)` for the alert test, which leaves out `muni.reminders.checks` but keeps sending. Extend `apps/server/tests/unit/reminders/` for these.
- [X] T045 [US9] In `apps/server/src/main.ts`, keep the time `main()` began. Record `muni.server.start.duration` once the server listens. Create `HealthCounters` and, unless `BACKUP_MODE=none`, start `ReplicationWatch` and hand it to the write gate. Register the gauge callbacks for live connections and backup lag, and stop the watch on shutdown. Make T037 and T038 pass.

**Checkpoint**: The measurements reach Application Insights, and the alert rules have something to watch.

---

## Phase 8: User Story 5 - The administrator gets an email when something is wrong (Priority: P1)

**Goal**: Four log search alert rules and one action group, made by the deploy command, and a test route to prove them ([R12](research.md#r12-the-alerts-four-log-search-rules-and-one-action-group), [contracts/infrastructure.md](contracts/infrastructure.md#alertsbicep)).

**Independent Test**: On the main installation, run `scripts/alert-test.sh` for each kind. One email arrives within 20 minutes for each, and one "resolved" email after (spec US5, quickstart section 3).

### Tests for User Story 5

- [X] T046 [P] [US5] Write `infra/tests/alert-limits.bats`. It reads `packages/shared/dist/health-limits.json` and checks that `infra/modules/alerts.bicep` uses the same lag limit (900), check window (PT10M), error count (10) and share (0.05). It also checks that every `muni.*` name in the rules is in `metricNames`, and that each rule has `autoMitigate: true`. It also checks that nothing in `infra/` defines a `Microsoft.Insights/webtests` resource, so that no outside test calls the app (FR-017, OB-07).
- [X] T047 [P] [US5] Extend `infra/tests/deploy-args.bats` with the new output line `deploy: alerts: on, sent to the alert email address`, and check that the address itself is never printed.
- [X] T048 [P] [US5] Write `apps/server/tests/integration/alert-test.test.ts`. The administrator can post each `alert` kind to `POST /api/admin/alert-test`, and the server records what [R12](research.md#r12-the-alerts-four-log-search-rules-and-one-action-group)'s table says, read with an in-memory metric reader. An unknown kind gives `400`. The log line `alert test` holds only the kind. Add the route to the access table in `apps/server/tests/integration/admin-access.test.ts` for every role in R16.

### Implementation for User Story 5

- [X] T049 [US5] Add `infra/modules/alerts.bicep` as in [contracts/infrastructure.md](contracts/infrastructure.md#alertsbicep). It has the action group `ag-muni-<env>` with `alertEmail` and the common alert schema, and the four `scheduledQueryRules` with their queries, severities, frequencies, windows, `autoMitigate: true` and `skipQueryValidation: true`. Each rule has a `displayName` and a `description` that says what is wrong and where to look, linking `docs/deployment.md#alerts`.
- [X] T050 [US5] In `infra/main.bicep`, call `alerts` with the workspace ID from the monitoring module and `alertEmail`, and change `alertEmail`'s description to "Gets the budget and health alerts." Run `az bicep build` and `az bicep lint` on `infra/main.bicep`. Make T046 pass.
- [X] T051 [US5] In `infra/deploy.sh`, print `deploy: alerts: on, sent to the alert email address` after a successful deploy. Make T047 pass.
- [X] T052 [US5] Add `POST /api/admin/alert-test` to `apps/server/src/api/admin.ts`, declared `admin` through `protectedRoute`, with a shared body schema `{ alert: "replication" | "late-reminder" | "reminder-check" | "server-errors" }` added to `packages/shared/src/api/admin.ts`. It calls `ReplicationWatch.startTest` or `ReminderSender.suppressChecksUntil` for 20 minutes, adds 1 to `muni.reminders.late`, or records 20 `5xx` answers on its own route, and logs `alert test` with the kind. Make T048 pass.
- [X] T053 [US5] Add `scripts/alert-test.sh <kind>`. It reads the base URL from its arguments and the administrator's session cookie from a hidden prompt, never from a file or the command line, posts to the test route, and prints the answer's status only.

**Checkpoint**: The operator gets an email for each of the four problems.

---

## Phase 9: User Story 6 - The health section on the Usage and health page (Priority: P2)

**Goal**: The health section, with the cost read from Azure by `CostReader` ([R8](research.md#r8-the-health-figures-where-each-one-comes-from), [R10](research.md#r10-reading-the-cost-the-budget-resource-read-by-the-apps-identity), [contracts/health-api.md](contracts/health-api.md)).

**Independent Test**: With a known state, open Usage and health and check each figure and warning. As an ordinary user, the server refuses (spec US6, SC-007).

### Tests for User Story 6

- [X] T054 [P] [US6] Write `apps/server/tests/unit/health/cost-reader.test.ts` with a fake token and fetch. It maps a budget answer with and without `forecastSpend`. It keeps the last good reading after a failure, with its `readAt`. It is `unavailable` when nothing has been read, and makes no call and is `not_configured` without `COST_BUDGET_ID`. It logs the status only. Cite `data-model.md` Cost reading.spent, .forecast, .budget, .currency, .readAt and .state.
- [X] T055 [P] [US6] Write `apps/server/tests/unit/health/figures.test.ts` for `readInstallationHealth`, with injected parts. It gives the database size from page count, page size and the WAL. It counts late and missed reminders in the last 24 hours from the `reminder` table as [data-model.md](data-model.md#reminder-lateness-from-the-existing-reminder-table) says. It gives `countedSince` only within 24 hours of the start, `backup.state = off` with `BACKUP_MODE=none`, and the warnings from `assessHealth`.
- [X] T056 [P] [US6] Extend `apps/server/tests/integration/admin.test.ts`: `GET /api/admin/usage` returns `health` that matches the shared schema, with no name, email address, list, task, user or device ID, subscription or resource group in it (FR-027). Extend `apps/server/tests/integration/admin-access.test.ts` so that only the administrator gets it. Extend `apps/server/tests/unit/config.test.ts` for `COST_BUDGET_ID`: it is accepted unset or as a budget resource ID, and a wrong value stops the server with a message that names the variable but not the value.
- [X] T057 [P] [US6] Write `apps/web/tests/health-section.test.tsx`. Check the summary ("Everything looks normal" or the number of warnings, with each warning as text), and every figure in [contracts/screens.md](contracts/screens.md#the-usage-and-health-page-the-health-section). Check backups turned off, `countedSince`, each `cost` state, no forecast, amounts in the currency from Azure, and relative times with the exact time for the screen reader. axe finds no failures in both languages and themes. Extend `apps/web/tests/usage-page.test.tsx` so that the section shows below the usage figures.

### Implementation for User Story 6

- [X] T058 [US6] In `packages/shared/src/api/admin.ts`, change `usageResponse` to `z.strictObject({ stats: usageStats, health: installationHealth })`. Extend `packages/shared/tests/api-schemas.test.ts`.
- [X] T059 [US6] Add `COST_BUDGET_ID` to `apps/server/src/config.ts`, checked with a pattern for a budget's resource ID, and to `.env.example`, empty, with a comment.
- [X] T060 [US6] Add `apps/server/src/health/cost-reader.ts`, `CostReader`. It gets a token for `https://management.azure.com/.default` from `DefaultAzureCredential` with `managedIdentityClientId: AZURE_CLIENT_ID`, and does `GET https://management.azure.com{COST_BUDGET_ID}?api-version=2023-11-01`. It maps the answer into `data-model.md` Cost reading.spent, Cost reading.forecast, Cost reading.budget, Cost reading.currency, Cost reading.readAt and Cost reading.state, and reads at start and every 6 hours. It is never called on the request path. Make T054 pass.
- [X] T061 [US6] Add `apps/server/src/health/figures.ts`, `readInstallationHealth(deps, now)`, from the sources in R8: `config.appVersion`, the start time, the database size, `ReplicationWatch`, `ReminderSender.lastCheckAt`, two counts on the `reminder` table, `HealthCounters`, `LiveHub.size` and `CostReader`. It calls `assessHealth`. Make T055 pass.
- [X] T062 [US6] In `apps/server/src/api/admin.ts`, add `health` from `readInstallationHealth` to `GET /api/admin/usage`. In `apps/server/src/main.ts`, create `CostReader` and its timer, and pass the health parts to the app. Make T056 pass.
- [X] T063 [P] [US6] Add `infra/modules/cost-reader.bicep`, which assigns Cost Management Reader (`72fafb9e-0641-4937-9268-a91bfd8191a3`) to the app's identity on the resource group, as in [contracts/infrastructure.md](contracts/infrastructure.md#cost-readerbicep). Add the GUID to both parts of `infra/deploy-identity-condition.txt`. Make `infra/tests/deploy-identity.bats` pass.
- [X] T064 [US6] Add the `forecast100` notification to `infra/modules/budget.bicep`. Add the `costBudgetId` parameter and the environment variable `COST_BUDGET_ID` to `infra/modules/container-app.bicep`. In `infra/main.bicep`, call `cost-reader` with the identity's `principalId` and pass the budget's resource ID to the container app. Run `az bicep build` and `az bicep lint`. Depends on T063.
- [X] T065 [US6] Add `apps/web/src/components/health-section.tsx` as in [contracts/screens.md](contracts/screens.md#the-usage-and-health-page-the-health-section). Use the summary block, the `dl` rows like `usage-numbers`, warning icons with the warning's text as their name, relative times with a `title`, and `Intl.NumberFormat` with the currency. Use it in `apps/web/src/pages/usage-page.tsx` below the usage figures, with the usage schema from the shared package in `apps/web/src/api.ts`. Make T057 pass.

**Checkpoint**: The administrator sees whether Muni is well without Azure.

---

## Phase 10: User Story 7 - Cost and health in the decision support (Priority: P2)

**Goal**: Each request to join shows the health summary and the cost, and the verdict warns about them ([R14](research.md#r14-cost-and-health-in-the-decision-support), [contracts/health-api.md](contracts/health-api.md#decision-support-changed)).

**Independent Test**: Open a request with Muni healthy, with backups stopped, with the cost at 90% of the budget, and with the cost not available. The verdict changes and names the warning, in both languages (spec US7).

### Tests for User Story 7

- [X] T066 [P] [US7] Extend `packages/shared/tests/join.test.ts`: `assessJoinRequest` adds `health` when there are health warnings other than cost, `cost_near_budget` from 80% and `cost_over_budget` from 100% of the budget for `spent` or `forecast`, and the note `cost_unavailable` for `unavailable` and `not_configured`. Any of these warnings means the verdict does not say "Within limits". Extend `packages/shared/tests/api-schemas.test.ts` for the new `joinSignals`.
- [X] T067 [P] [US7] Extend `apps/server/tests/integration/join-requests.test.ts`: `GET /api/admin/requests` gives each request `health` and `cost`, read once per answer, with no cost warnings under `health`.
- [X] T068 [P] [US7] Extend `apps/web/tests/join-request-card.test.tsx`. Check the health line, the cost line with the forecast, the note "Cost is not available", and each health and cost warning by the same text as the health section, in both languages. Run axe.

### Implementation for User Story 7

- [X] T069 [US7] In `packages/shared/src/api/join.ts`, add `health` and `cost` to `joinSignals`, `health`, `cost_near_budget` and `cost_over_budget` to `joinWarnings`, and `cost_unavailable` to `joinNotes`. Extend `assessJoinRequest` with these, using `assessHealth`'s results. Make T066 pass.
- [X] T070 [US7] In `apps/server/src/join/signals.ts` and `readOpenRequests`, read `readInstallationHealth` once per answer. Put the warnings other than cost and the cost reading into each request's signals. Make T067 pass.
- [X] T071 [US7] In `apps/web/src/components/join-request-card.tsx`, add the health and cost lines and list the new warnings and the note with the keys in [contracts/screens.md](contracts/screens.md#the-decision-support-join-request-card). Make T068 pass.

**Checkpoint**: The decision support shows health and cost.

---

## Phase 11: User Story 8 - Errors in the app reach the server (Priority: P2)

**Goal**: The app reports unexpected errors, also those made offline, to a public, rate-limited endpoint ([R5](research.md#r5-error-reports-what-is-caught-what-is-kept), [R6](research.md#r6-where-the-device-keeps-install-state-and-queued-error-reports), [contracts/error-reports.md](contracts/error-reports.md)).

**Independent Test**: Cause an error online and another in airplane mode. Both reach the server's log, with no personal data, and many reports are limited (spec US8).

### Tests for User Story 8

- [X] T072 [P] [US8] Write `apps/server/tests/unit/client-errors-limits.test.ts` for the three limits in [contracts/error-reports.md](contracts/error-reports.md#limits) in 10-minute windows: 20 for a session, 5 for each client address without a session (kept as a keyed hash), and 200 in all. Use an injected clock.
- [X] T073 [P] [US8] Write `apps/server/tests/integration/client-errors.test.ts`. A valid batch gives `202`, one `warn` log line `client error` per report with `version` and `signedIn`, and adds the counts to `HealthCounters.clientErrors` (`data-model.md` Health counters.clientErrors). An invalid batch gives `400`, a body over 16 KB gives `413`, and going beyond each limit gives `429`. Another origin is refused. The server scrubs the message again. Add the route as `public` to the access table in `apps/server/tests/integration/admin-access.test.ts` for every role in R16.
- [X] T074 [P] [US8] Write `apps/web/tests/error-reporter.test.tsx`. The reporter catches an uncaught error and a failed promise. It ignores errors from other origins, `ResizeObserver loop` and its own errors. It scrubs, and merges repeats by `key` into `count` and `lastAt`. It keeps at most 50 reports and drops those older than 7 days. It sends at start, on `online` and after a new report. It removes a batch only on `202`, drops it on `400` and `429`, and keeps it on a network failure. Cite `data-model.md` Queued error reports.key and Queued error reports.queuedAt.
- [X] T075 [P] [US8] Write `apps/web/tests/error-boundary.test.tsx`. A render error shows the error page, with its heading focused and "Reload", and is reported with `source: render`. The page shows its texts in the device's language, also when i18next was never set up, and the component holds no text of its own. axe finds no failures in both languages and themes.
- [X] T076 [P] [US8] Write `apps/web/e2e/error-reports.spec.ts`. An error thrown in the app while offline reaches the server's log within a minute of going online (SC-005).

### Implementation for User Story 8

- [X] T077 [US8] Add `apps/server/src/api/client-errors.ts` with `POST /api/client-errors`, declared `public` through `protectedRoute`, and the rate limits. Refuse a body over 16 KB before parsing, check it with the shared schema, scrub again, log and count. Register it in `apps/server/src/app.ts`. Make T072 and T073 pass.
- [X] T078 [US8] Add `apps/web/src/errors/reporter.ts`, with the listeners, the scrub with `scrubErrorMessage`, `routeOf`, `platformOf` and `isInstalled`, the top frame under `/assets/`, and merging. Keep the queue in `localStorage` under `muni.errors` (`data-model.md` Queued error reports.key, Queued error reports.queuedAt), and send it. Add `postClientErrors` to `apps/web/src/api.ts`, which never calls `setOffline`. Wrap all the reporter's work in `try` (FR-014). Make T074 pass.
- [X] T079 [US8] Add `apps/web/src/errors/error-boundary.tsx`, the root boundary and the error page from [contracts/screens.md](contracts/screens.md#the-error-page). The page reads `errorPage.*` from `translations` in `@muni/shared` with `pickLanguage(navigator.languages)`, not through i18next, and has no hard-coded text. In `apps/web/src/main.tsx`, start the reporter before rendering, wrap `<App>` in the boundary, and send the queue after the first render. Make T075 and T076 pass.

**Checkpoint**: Errors in the app reach the logs and the health section.

---

## Phase 12: User Story 10 - Deleted data does not live on for ever (Priority: P3)

**Goal**: Copies keep a deleted account's data for at most 30 days, lists deleted with an account lose their text, and the user is told ([R13](research.md#r13-deleted-data-in-the-copies)).

**Independent Test**: Delete an account that owns a list alone. The list and its tasks keep `deleted_at` with empty text. The retention is 30 days, and the confirmation says so in both languages (spec US10).

### Tests for User Story 10

- [X] T080 [P] [US10] Extend `apps/server/tests/unit/litestream-config.test.ts` so that it names FR-031, and checks `snapshot.retention: 720h` and `interval: 24h` in both `apps/server/litestream.yml.template` and the configuration in `infra/restore.sh`.
- [X] T081 [P] [US10] Extend `apps/server/tests/integration/account-delete.test.ts`, and `apps/server/tests/unit/account/` if it fits there. Deleting an account that owns a list alone leaves the list and its tasks with `deleted_at`, `name = ''` and `title = ''`, in the same transaction. A list passed to another member keeps its text. `PRAGMA secure_delete` reads `1` on an opened database.
- [X] T082 [P] [US10] Extend `apps/web/tests/delete-account-page.test.tsx` so that the confirmation says that copies are kept for up to 30 days, in both languages.

### Implementation for User Story 10

- [X] T083 [US10] Run `PRAGMA secure_delete = ON` in `openDatabase` in `apps/server/src/db/client.ts`.
- [X] T084 [US10] In `apps/server/src/account/delete.ts`, when a list is deleted because its owner deleted their account with no one left, set its `name` and its tasks' `title` to `''` in the same transaction. The rows stay with `deleted_at` (ADR-011). Check that the shared row schemas in `packages/shared/src/api/sync.ts` accept an empty name and title when `deleted_at` is set, and change them if they do not. Make T081 pass.
- [X] T085 [US10] Check that `apps/web/src/pages/delete-account-page.tsx` shows `deleteAccount.final` with the new sentence from T007. Make T082 pass.

**Checkpoint**: All user stories are done.

---

## Phase 13: Polish & Cross-Cutting Concerns

**Purpose**: Privacy, documentation, the main installation and the phones.

- [X] T086 [P] Extend `apps/server/tests/integration/logs.test.ts` with error reports, health reads, the alert test and a request decision. The log scan finds no names, email addresses, list names, task titles or tokens (SC-006, FR-034). Extend `apps/server/tests/unit/logging-privacy.test.ts` if it lists log fields.
- [X] T087 [P] Write the **Alerts and health** section in `docs/deployment.md`, and change the existing sections as [contracts/infrastructure.md](contracts/infrastructure.md#docsdeploymentmd-changed) lists. Cover the four alerts and what to do, `scripts/alert-test.sh`, the cost and when it is not available, the limits from FR-018, `Microsoft.AlertsManagement`, the three roles in the condition, "Changes that need extra steps" with R18's steps, and the icon on iPhones that installed Muni before this feature.
- [X] T088 [P] Check that `docs/adr/0028-reading-cost-from-azure-with-the-apps-identity.md` matches what was built, and has its row in `docs/adr/README.md`.
- [X] T089 Run `pnpm lint`, `pnpm build`, `pnpm test`, `pnpm test:integration`, `pnpm test:e2e` and `pnpm test:infra`, plus `az bicep build` and `az bicep lint` on `infra/main.bicep`, and fix what fails (quickstart section 1).
- [X] T090 Do the local walkthrough in [quickstart.md](quickstart.md) section 2. Dropped (2026-12-16): the end-to-end tests cover it.
- [X] T091 Commit and push to `main` with the `Upgrade-Note:` trailer from [R18](research.md#r18-updating-an-installation-and-apps-from-before-this-feature). Feature 7b is built but not deployed yet: deploy it first, with its own upgrade steps, or carry its `Upgrade-Note:` in this commit too. Before the deploy, update the main installation's deploy identity condition with Cost Management Reader and register `Microsoft.AlertsManagement`.
- [X] T092 Check the main installation as [quickstart.md](quickstart.md) section 3 says: the resources, the health section, the cost, each alert with `scripts/alert-test.sh`, no email during a deployment, the log search, and the cost after a week (SC-004, SC-006, SC-009). Done in part (2026-12-16): the resources and the health section are checked on the main installation, and two alerts fired. The alert tests by email, the cost after a week and the rest are dropped.
- [X] T093 Check an Android phone and an iPhone as [quickstart.md](quickstart.md) section 4 says. Include the exact Norwegian iOS button names, and fix `packages/shared/src/i18n/nb.json` if they differ (SC-001 to SC-003). With the phone's largest text size, check that the card, the guide and the health section still read and work (FR-033). On the health section, time how long it takes to tell whether Muni is well (SC-008). Checked 2026-12-16: installing on an Android phone and on Windows 11 works. The iPhone check is dropped (2026-12-16).
- [X] T094 Set feature 8's Status in `docs/roadmap.md` and the project status paragraph in `AGENTS.md` to say what is built, deployed and still open.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies.
- **Foundational (Phase 2)**: after Setup. Blocks every user story.
- **US1 to US4 (Phases 3 to 6)**: after Phase 2. US1 is independent. US2 builds `useInstallPrompt`, which US3 and US4 extend.
- **US9 (Phase 7)**: after Phase 2.
- **US5 (Phase 8)**: after US9, since the rules watch its measurements and the test route uses `ReplicationWatch` and `ReminderSender`.
- **US6 (Phase 9)**: after US9, since the figures read `ReplicationWatch`, `lastCheckAt` and the counters.
- **US7 (Phase 10)**: after US6, since it uses `readInstallationHealth`.
- **US8 (Phase 11)**: after Phase 2. Independent of the other stories. It adds to the health section's app error count once US6 is done.
- **US10 (Phase 12)**: after Phase 2. Independent.
- **Polish (Phase 13)**: after the stories.

### Within Each User Story

- Write the tests first, and see them fail.
- Shared schemas, then the server, then the web app.
- Bicep modules, then `main.bicep`, then the bats tests.

### Parallel Opportunities

- Phase 2: T002 and T003, then T004, T005, T007, T008, T009 and T010 together.
- The installing stories (US1 to US4) touch only the web app and can run beside US9, US8 and US10.
- US8 and US10 can run beside US5, US6 and US7.
- Within US6, the infrastructure (T063, T064) can run beside the server and the web app.

---

## Parallel Example: Phase 2

```text
Tests:  T002 health.test.ts, T003 client-errors.test.ts
Then:   T004 health.ts, T005 client-errors.ts, T007 translations,
        T008 platform.ts, T009 metrics.ts, T010 counters.ts
After T004: T006 health-limits.json
```

## Parallel Example: User Story 9

```text
Tests: T035, T036, T037, T038
Then:  T039 → T040 → T041
       T042, T043, T044 together
       T045 last
```

## Parallel Example: User Story 6

```text
Tests:  T054, T055, T056, T057
Server: T058 → T059 → T060 → T061 → T062
Infra:  T063 → T064
Web:    T065 (after T058)
```

---

## Implementation Strategy

### MVP First (installing, User Stories 1 to 4)

1. Phase 1 and Phase 2.
2. US1: the manifest and the icon.
3. US2 to US4: the card, the guide and no prompts in the installed app.
4. **Stop and validate**: T011 and T020, then a phone.
5. Deploy. This needs no Azure change, so it can ship before the monitoring part.

### Incremental Delivery

1. The MVP, as above.
2. US9 and US5: the measurements and the alerts. Deploy with the `Upgrade-Note`, and prove each alert on the main installation.
3. US6 and US7: the health section, the cost and the decision support. Deploy.
4. US8: the error reports. Deploy.
5. US10: deleted data. Deploy.
6. Polish: the log scan, the docs, the main installation and the phones.

If the deploys are split, the `Upgrade-Note` goes on the first commit that adds `cost-reader.bicep` or `alerts.bicep`. Each step keeps every function from features 1 to 7b working (FR-035).

## Notes

- [P] tasks touch different files and have no dependency on unfinished tasks.
- Every commit must pass `pnpm lint`, `pnpm build` and `pnpm test`, and in the pipeline `pnpm test:integration`, `pnpm test:e2e` and `pnpm test:infra`.
- Every new text comes from the translation files, in both languages.
- No personal data in logs, measurements, error reports or alert emails (ADR-014, OB-02).
- A rename in `telemetry/metrics.ts` changes the queries in `alerts.bicep` in the same commit.
