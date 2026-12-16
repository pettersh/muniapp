# Implementation Plan: Install, monitoring and alerts

**Branch**: none, work on `main` (ADR-017) | **Date**: 2026-12-16 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/010-install-monitoring-alerts/spec.md`

## Summary

Make Muni installable and look like an app on every platform, and let the operator know when something is wrong without looking.

The parts of the design:

- **Installing** ([R1](research.md#r1-the-manifest-and-the-icons) to [R4](research.md#r4-knowing-that-muni-is-installed), [contracts/screens.md](contracts/screens.md)):
  - a full manifest, and a new icon in every size the platforms need, made from one SVG source by a script, with the PNGs kept in the repo;
  - one hook, `useInstallPrompt`, which decides between `installed`, `prompt` (Chrome's `beforeinstallprompt`), `apple` (the iPhone guide) and `none`;
  - a closable card on the home page, an illustrated guide for iPhone and iPad, and an install card in Settings. Closing hides them for 14 days, kept in `localStorage`, so it survives sign-out.
- **Error reports from the app** ([R5](research.md#r5-error-reports-what-is-caught-what-is-kept), [R6](research.md#r6-where-the-device-keeps-install-state-and-queued-error-reports), [contracts/error-reports.md](contracts/error-reports.md)):
  - `error`, `unhandledrejection` and a root error boundary feed a reporter, which scrubs, merges repeats and queues in `localStorage`;
  - a public, rate-limited `POST /api/client-errors` writes each report to the log as a `warn` line.
- **Measurements** ([R7](research.md#r7-replication-lag-how-the-server-knows-how-far-behind-the-copies-are), [R11](research.md#r11-the-measurements-names-and-attributes)):
  - OpenTelemetry instruments for response time and errors by route pattern, start time, live connections, replication lag, failed push, late reminders and the reminder check;
  - the replication lag comes from a `ReplicationWatch` that compares the last committed write with Litestream's own counters of files copied and errors, read from its metrics endpoint on the loopback address.
- **Alerts** ([R12](research.md#r12-the-alerts-four-log-search-rules-and-one-action-group), [contracts/infrastructure.md](contracts/infrastructure.md)):
  - a new Bicep module with one action group (the existing `alertEmail`) and four log search alert rules on the measurements in Application Insights;
  - stateful rules that email once when a problem starts and once when it clears, windows that ignore a deployment's gap, and an admin-only test route to prove each rule on the main installation;
  - the budget gains a forecast notification, which also makes Azure give the forecast that the app reads.
- **Health and cost** ([R8](research.md#r8-the-health-figures-where-each-one-comes-from) to [R10](research.md#r10-reading-the-cost-the-budget-resource-read-by-the-apps-identity), [R14](research.md#r14-cost-and-health-in-the-decision-support), [contracts/health-api.md](contracts/health-api.md)):
  - `readInstallationHealth` gathers the figures from the server's own state, its counters and the `reminder` table;
  - `CostReader` reads the budget resource, which holds the month's cost and forecast, with the app's managed identity and the Cost Management Reader role on its resource group, every 6 hours. [ADR-028](../../docs/adr/0028-reading-cost-from-azure-with-the-apps-identity.md) records this decision;
  - one shared function, `assessHealth`, turns figures into warnings, for the health section and for `assessJoinRequest`.
- **Deleted data** ([R13](research.md#r13-deleted-data-in-the-copies)): Litestream's 30-day retention stays, and a test guards it. SQLite's `secure_delete` is turned on, and lists deleted with an account lose their name and task titles, so that nothing of a deleted account outlives the copies. The account deletion page says so.

## Technical Context

**Language/Version**: TypeScript 5.9 on Node.js 24 LTS (`engines: >=22`); Bicep; Bash for the deploy command.

**Primary Dependencies**:

- **No new runtime package**, on the server or in the web app.
- **Existing, newly used**: `@opentelemetry/api`'s metrics API (`metrics.getMeter`), which the SDK in `telemetry.ts` already exports; `@azure/identity` for a management token, already used for Blob Storage.
- **Dev only**: `sharp` in a one-off script that renders the icons from the SVG source ([R1](research.md#r1-the-manifest-and-the-icons)). The PNGs are committed, so the build does not run it.
- **Existing**: Hono, better-sqlite3, Drizzle, Zod, pino, OpenTelemetry, Better Auth, web-push, React 19, React Router 7, React Aria Components, i18next, vite-plugin-pwa, Workbox.

**Storage**:

- **Server**: no migration and no new table ([data-model.md](data-model.md)). Counters, the replication watch and the cost reading live in memory; lateness is counted from the existing `reminder` table.
- **Device**: two `localStorage` keys, `muni.install` and `muni.errors`.
- **Configuration**: one new variable, `COST_BUDGET_ID`, set by the Bicep template, added to `.env.example`.
- **Azure**: an action group, four alert rules and one role assignment, in the Bicep template.

**Testing**:

- **Unit (Vitest)**:
  - shared: `assessHealth`, the extended `assessJoinRequest`, `scrubErrorMessage`, `routeOf`, the schemas;
  - server: `ReplicationWatch`, `HealthCounters`, `CostReader` with a fake token and fetch, the rate limits, and `readInstallationHealth` with injected parts;
  - the Litestream configuration's retention.
- **Integration (Vitest)**: `POST /api/client-errors`, the changed `GET /api/admin/usage` and `GET /api/admin/requests`, the access table, the measurements through an in-memory metric reader, the alert test route, and the log scan.
- **Component (Vitest, Testing Library, axe)**: `useInstallPrompt`, the card, the guide, Settings, the reporter and its queue, the health section, the request card, the error page.
- **End to end (Playwright, Chromium)**: installability, the card, and an offline error reaching the server.
- **Infrastructure (bats, Bicep lint)**: the deploy identity's roles, the alert limits against `healthLimits`, and the deploy command's output.
- **By hand**: the main installation's alerts and cost, an Android phone and an iPhone ([quickstart.md](quickstart.md)).

**Target Platform**: Linux container on Azure Container Apps, one replica always running (ADR-023). Safari on iOS 17+ (with iOS 26's new Safari layout), Chrome on Android 10+, and Chrome, Edge and Safari on computers.

**Project Type**: web service with a single-page app, in the pnpm monorepo, with infrastructure as code.

**Performance Goals**:

- The operator gets an alert email within 20 minutes of a problem starting (SC-004).
- The health section adds at most a few milliseconds to `GET /api/admin/usage`: two small queries and in-memory reads. Azure is never called on the request path.
- The reporter adds nothing to start-up: it registers two listeners, and sends the queue after the first render.

**Constraints**:

- **Privacy** (FR-034): measurements carry route patterns, status classes and counts only; error reports are scrubbed twice; alert emails hold the rule's name and description, and the query result holds no personal data.
- **Cost** (FR-022, SC-009): three alert rules at a 15-minute frequency and one at 5 minutes, about USD 3 a month at most, and a few more metric data points a minute, within NOK 100 a month and 100 MB of logs a day ([R17](research.md#r17-what-monitoring-costs)).
- **OB-07**: nothing outside calls the app on a schedule; the alert rules read the logs, not the app.
- **The deploy identity** may assign only the roles in its condition. Adding Cost Management Reader needs the condition updated by hand on the main installation before the deploy, which the commit's `Upgrade-Note:` says ([R18](research.md#r18-updating-an-installation-and-apps-from-before-this-feature)).
- **Old app versions**: the usage answer's strict schema gains `health`, so an old app's Usage and health page cannot read it until the app updates.

**Scale/Scope**: under 20 users per installation. The feature adds:

- 1 new route (`POST /api/client-errors`), 1 admin-only test route, and 2 changed routes;
- 9 measurements, 4 alert rules, 1 action group, 1 role assignment, 1 budget notification, 1 new ADR;
- 1 manifest with 6 icon files, 1 hook, 3 install components, 1 error boundary, and changes to 5 screens.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Status | How this plan meets it |
| --- | --- | --- |
| I. Requirements and ADRs | Pass | The spec names PWA-01, PWA-05, PWA-10 to PWA-12, NF-02, OB-03, OB-05, OB-07, OB-08, AD-12 and AD-14, and the changes of 2026-12-16 to AC-05 and AD-12. The plan relies on ADR-001, 004, 009, 010, 011, 013, 014, 021, 022, 023, 026 and 027, and goes against none. Reading cost from Azure's management API is a new decision, recorded in a new ADR-028 written with this plan. It supersedes no ADR. Two spec items were sharpened with this plan, without changing a requirement: FR-020 (stateful alerts: one email when a problem starts and one when it clears) and the new FR-031c (lists deleted with an account lose their text, and `secure_delete`), which AC-05 already demands. |
| II. The server decides access | Pass | The health figures come only through `GET /api/admin/usage` and `GET /api/admin/requests`, both `admin` through `protectedRoute`. The alert test route is `admin`. `POST /api/client-errors` is `public` on purpose (errors on the sign-in page), with the origin check, a size limit and rate limits; it reads nothing and returns nothing. The access table covers all of them. |
| III. Offline first | Pass | Installing and the guide work offline once the app is cached. Error reports made offline wait in a queue (OB-03). The health section needs a connection, as the Usage and health page already does (feature 7 FR-022). No synced data changes. |
| IV. One contract | Pass | `installationHealth`, `assessHealth`, `healthLimits`, `clientErrorReport`, `scrubErrorMessage`, `routeOf` and the extended `joinSignals` live in `packages/shared`. The server checks error reports with the same schema the app builds them with. |
| V. Accessible | Pass | React Aria for the guide's dialog, the buttons and the card. Warnings are text with an icon, never color alone. The guide's pictures repeat their step's text. [contracts/screens.md](contracts/screens.md#keyboard-and-screen-reader) states keyboard and screen reader use, and axe runs on every new screen. |
| VI. Privacy and secrets | Pass | No personal data in measurements, error reports or alert emails; the log scan covers the new paths. No new secret: the cost is read with the managed identity. `COST_BUDGET_ID` is a resource ID, not a secret, and is added to `.env.example`. The alert email address stays in the settings file and the action group, and is never printed. |
| VII. Simple and cheap | Pass | No new service, process or database. The alert rules and the action group are Azure Monitor features of the existing workspace, as ADR-014 decided. The cost read is a timer in the server, run every 6 hours. Litestream's metrics endpoint listens on the loopback address only, and is read by the server every 30 seconds. ([R17](research.md#r17-what-monitoring-costs)) counts the cost. |
| VIII. Two languages | Pass | Every new text the user sees comes from `packages/shared/src/i18n/{nb,en}.json` ([contracts/screens.md](contracts/screens.md#new-translation-keys)). Alert emails go to the operator, are written by Azure from the rule's name and description, and are in English (spec FR-032). The error page reads its texts straight from the translations bundled in `@muni/shared`, without i18next, so it needs no hard-coded fallback. |
| Workflow | Pass | Work on `main`. `pnpm lint`, `pnpm build`, `pnpm test`, and in CI `pnpm test:integration`, `pnpm test:e2e` and `pnpm test:infra`, must pass. The commit gets an `Upgrade-Note:` for the deploy identity's condition and the resource provider. |

**Post-design re-check (after Phase 1)**: all pass. The design adds:

- **Routes**: `POST /api/client-errors` (public), `POST /api/admin/alert-test` (admin); changes to `GET /api/admin/usage` and `GET /api/admin/requests`.
- **Server modules**: `health/` (figures, counters, replication watch, cost reader), `telemetry/metrics.ts`, `api/client-errors.ts`.
- **Infrastructure**: `alerts.bicep`, `cost-reader.bicep`, `COST_BUDGET_ID`, the condition file, and the deploy command's output.
- **Screens**: the install card, the guide, the install card in Settings, the health section, cost and health on the request card, and the error page.
- **Document updates**: the spec (FR-020, FR-031c, SC-004, US10), ADR-028 and its row in the ADR table, `docs/deployment.md` (alerts, cost, the new role and provider), `.env.example`, and the roadmap's status.

## Project Structure

### Documentation (this feature)

```text
specs/010-install-monitoring-alerts/
├── plan.md              # This file
├── research.md          # Phase 0: decisions (R1–R19)
├── data-model.md        # Phase 1: device keys, server memory, Azure resources
├── quickstart.md        # Phase 1: how to prove the feature works
├── contracts/
│   ├── error-reports.md     # what is caught, the report, POST /api/client-errors
│   ├── health-api.md        # installationHealth, assessHealth, the decision support
│   ├── infrastructure.md    # measurements, alert rules, action group, cost role, deploy command
│   └── screens.md           # install card, guide, Settings, health section, error page
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/shared/src/
├── api/health.ts             # + installationHealth, assessHealth, healthLimits, HealthWarning
├── api/client-errors.ts      # clientErrorReport, scrubErrorMessage, routeOf
├── api/admin.ts              # usageResponse + health
├── api/join.ts               # joinSignals + health, cost; new warnings and note
├── index.ts                  # + export client-errors
└── i18n/{nb,en}.json         # install.*, health.*, errorPage.*, admin.requests.*, deleteAccount.final
packages/shared/tests/{health,client-errors,join,api-schemas,i18n}.test.ts

apps/server/src/
├── telemetry/metrics.ts      # the meter and the instruments (R11)
├── health/
│   ├── counters.ts           # HealthCounters: hour buckets for 24 hours
│   ├── cost-reader.ts        # CostReader: the budget resource, every 6 hours
│   └── figures.ts            # readInstallationHealth
├── api/client-errors.ts      # POST /api/client-errors, the rate limits
├── api/admin.ts              # usage + health; requests + health and cost; alert test route
├── join/signals.ts           # joinSignals + health and cost
├── storage/litestream.ts     # render the metrics address (R7)
├── storage/replication-watch.ts # ReplicationWatch: reads Litestream's metrics every 30 s
├── db/write-gate.ts          # tell the watch when a write commits
├── reminders/sender.ts       # lastCheckAt, the check and lateness measurements
├── account/delete.ts         # blank the text of lists deleted with the account (R13)
├── db/client.ts              # PRAGMA secure_delete = ON
├── push/send.ts              # count failed and rejected results
├── live/hub.ts               # the number of open streams
├── app.ts                    # route pattern measurements; server errors into the counters
├── config.ts                 # + COST_BUDGET_ID
└── main.ts                   # start time, the watch, the cost reader's timer

apps/server/tests/
├── unit/{health/counters,storage/replication-watch,health/cost-reader,health/figures,
│         client-errors-limits,litestream-config,account/delete}.test.ts
└── integration/{client-errors,admin,admin-access,join-requests,metrics,alert-test,logs,
                 replication-watch,account-delete}.test.ts

apps/web/
├── public/manifest.webmanifest   # full manifest (R1)
├── public/icons/                 # icon-192.png, icon-512.png, maskable-512.png,
│                                 # apple-touch-icon.png, favicon.svg, favicon.ico
├── index.html                    # theme-color, apple-touch-icon, icon, apple-mobile-web-app-title
├── scripts/render-icons.ts       # one-off: SVG source → PNGs (dev only)
└── src/
    ├── install/
    │   ├── use-install-prompt.ts # the mode, the kept event, the 14-day rule
    │   ├── install-card.tsx      # the home page card
    │   ├── install-guide.tsx     # the iPhone guide dialog
    │   └── guide-*.svg           # the step drawings, light and dark
    ├── errors/
    │   ├── reporter.ts           # listeners, scrub, merge, queue, send
    │   └── error-boundary.tsx    # the root boundary and the error page
    ├── components/install-settings-card.tsx
    ├── components/health-section.tsx
    ├── components/join-request-card.tsx  # + health and cost lines and warnings
    ├── pages/home-page.tsx       # + the card or the guide
    ├── pages/settings-page.tsx   # + the install card
    ├── pages/usage-page.tsx      # + the health section
    ├── api.ts                    # usage schema with health; postClientErrors
    └── main.tsx                  # start the reporter and catch beforeinstallprompt first
apps/web/tests/{install-prompt,install-card,install-guide,settings-page,error-reporter,
                error-boundary,health-section,usage-page,join-request-card,home-page}.test.tsx
apps/web/e2e/{install,error-reports}.spec.ts

infra/
├── main.bicep                    # + alerts and cost-reader modules; COST_BUDGET_ID
├── modules/alerts.bicep          # action group and four scheduledQueryRules
├── modules/cost-reader.bicep     # Cost Management Reader for the app on the resource group
├── modules/container-app.bicep   # + COST_BUDGET_ID
├── modules/budget.bicep          # + forecast100 notification
├── deploy-identity-condition.txt # + Cost Management Reader
├── deploy.sh                     # prints that alerts are on
└── tests/{deploy-identity,deploy-args,alert-limits}.bats

scripts/alert-test.sh             # calls the alert test route on an installation

docs/adr/0028-reading-cost-from-azure-with-the-apps-identity.md   # new, with this plan
docs/adr/README.md                # + ADR-028
docs/deployment.md                # alerts, cost, the role, the provider, the alert test
.env.example                      # + COST_BUDGET_ID
```

**Structure Decision**: the existing monorepo (ADR-013).

- **The health figures get their own server folder, `health/`**, beside the existing `health.ts` for `/health`. They are read by two admin routes and fed from storage, reminders, push and the request log, so they belong to none of those.
- **The measurements sit in one file, `telemetry/metrics.ts`**, so their names and attributes are in one place, where the alert rules' queries can be checked against them. `telemetry.ts` stays the SDK's start-up file loaded with `--import`.
- **The web app gets `install/` and `errors/` folders**, because each has a hook or module, components and pictures that belong together.
- **The alerts get their own Bicep module**, and the role its own, so the deploy identity test can find its GUID in one place.

## Order of work

1. **Shared**: `health.ts` (`installationHealth`, `assessHealth`, `healthLimits`), `client-errors.ts`, the changes to `admin.ts` and `join.ts`, and the translations, with their unit tests.
2. **Manifest and icons** (US1): the SVG source, the render script, the PNGs, the manifest and `index.html`, and the end-to-end installability check.
3. **Install prompts** (US2 to US4): `useInstallPrompt`, the card, the guide and its drawings, the Settings card, with component tests and axe.
4. **Error reports** (US8): the reporter and the error boundary; `POST /api/client-errors` with its limits; the end-to-end offline test.
5. **Measurements** (US9): `telemetry/metrics.ts`, the route measurements, the start time, live connections, push, reminders, and `ReplicationWatch` with the Litestream events.
6. **Health and cost** (US6, US7): `HealthCounters`, `CostReader`, `readInstallationHealth`, the two routes, the health section, and the request card.
7. **Alerts and infrastructure** (US5): ADR-028, `alerts.bicep`, `cost-reader.bicep`, `COST_BUDGET_ID`, the condition file, the deploy command, the alert test route and script, and the bats tests.
8. **Deleted data** (US10): `secure_delete`, blanking lists deleted with an account, the retention test, and the account deletion text.
9. **Main installation and phones**: the steps in [R18](research.md#r18-updating-an-installation-and-apps-from-before-this-feature), then [quickstart.md](quickstart.md) sections 3 and 4.
10. **Docs**: `docs/deployment.md`, the roadmap's status, and AGENTS.md's project status.

## Complexity Tracking

There are no violations to justify. Five choices are worth noting:

| Choice | Why needed | Simpler alternative rejected because |
| --- | --- | --- |
| The app reads its budget from Azure's management API (ADR-028) | AD-14 and the spec's clarification want cost against the budget in the decision support and the health section | Showing no cost changes AD-14; asking the operator to type the cost is never current |
| Log search alerts on Application Insights, not metric alerts | The rules must fire when the server has stopped sending (absence), and read measurements by name and attribute | Metric alerts on custom metrics need the preview "custom metrics with dimensions" and cannot see absence as well |
| `ReplicationWatch` in the server | Litestream reports what it copied, but not how long a write has waited | Watching only "Litestream is running" misses a running Litestream that cannot reach Blob Storage |
| Error reports in `localStorage`, not Dexie | They must survive sign-out and work on the sign-in page, before the device database exists | Dexie is deleted at sign-out, and is opened only for a signed-in user |
| An admin-only route that emits test measurements | Each alert must be proved on the main installation without breaking backups or reminders | Stopping Litestream or the reminder timer on the main installation would risk real data and real reminders |
