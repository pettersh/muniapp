# Research: Install, monitoring and alerts

Decisions for feature 8, with the reasons and the alternatives considered. The spec is [spec.md](spec.md). The decisions build on:

- feature 1's telemetry, `/health`, Bicep template and deploy command ([001 research](../001-deployable-skeleton/research.md));
- feature 3's service worker and offline start ([003 research](../003-lists-and-tasks-offline/research.md));
- feature 6's reminder timer and push sender ([007 research](../007-reminders-and-push/research.md));
- feature 7's Usage and health page ([008 research](../008-admin-page/research.md));
- feature 7b's decision support ([009 research](../009-invite-only/research.md)).

The spec has no open questions. Its clarifications of 2026-12-16 settle that the cost is read from Azure, that usage counts are not sent as measurements, and that copies keep deleted data for 30 days. The questions below are how to build it.

## R1. The manifest and the icons

**Decision**:

- `apps/web/public/manifest.webmanifest` stays a static file (vite-plugin-pwa keeps `manifest: false`), and gains:
  - `description`: "Lists and tasks for a small circle", in English, since the manifest has one language;
  - `lang: "nb"`, `dir: "ltr"`;
  - `icons`: `icon-192.png` and `icon-512.png` with `purpose: "any"`, and `maskable-512.png` with `purpose: "maskable"`;
  - `theme_color` and `background_color`: the app's light background, since the manifest cannot follow dark mode;
  - `display: "standalone"`, `start_url: "/"`, `scope: "/"`, `id: "/"`, unchanged.
- `index.html` gains `<meta name="theme-color">` twice, with `media="(prefers-color-scheme: light)"` and `dark`, which browsers use before and over the manifest's color; `<link rel="icon">` for `favicon.svg` and `favicon.ico`; `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">` at 180 × 180; and `<meta name="apple-mobile-web-app-title" content="Muni">`.
- **The icon**: a simple mark made for Muni, a rounded check inside a list shape, in the app's accent color on a solid background. One SVG source, `apps/web/icons/muni-icon.svg`, with a maskable variant whose mark sits inside the central 80% circle. The script `apps/web/scripts/render-icons.ts` renders the PNGs with `sharp`, run by hand when the icon changes; the PNGs are committed. Muni's icon is MIT-licensed with the code (ADR-015).
- The apple-touch-icon has a solid background and no transparency, since iOS fills transparent parts with black.
- Workbox already precaches `png`, `svg` and `ico`, so the icons work offline.
- Safari 26 uses the manifest's icons for the home screen when they are defined; the apple-touch-icon stays for earlier versions. Which one wins when both exist is not documented, so both show the same mark.

**Rationale**: the manifest is the same for every installation, so a static file is the simplest. A dark startup screen cannot come from the manifest, but `theme-color` with `media` covers the system bars, and the app's own CSS paints the page dark at once (spec FR-003). Committed PNGs keep `sharp`'s native binaries out of the build and the image.

**Alternatives considered**:

- **vite-plugin-pwa's generated manifest**: would move a working file into config for no gain.
- **`@vite-pwa/assets-generator` at build time**: a new build dependency with native binaries, for icons that rarely change.
- **One icon for every purpose**: Android crops a non-maskable icon into a circle with a white edge (spec US1 scenario 2).

## R2. Installing on Android and computers

**Decision**:

- `main.tsx` listens for `beforeinstallprompt` before React renders, calls `preventDefault()`, and keeps the event in a small module (`install/prompt-event.ts`) with a subscribe function, which `useInstallPrompt` reads with `useSyncExternalStore`.
- The card and the Settings button call the kept event's `prompt()`, and read `userChoice`. The event is then cleared, since it can be used once.
- `appinstalled` clears the event and announces "Muni was installed", whatever started the install.
- Chrome's own install banner and the install icon in the address bar are left as they are (PWA-05). `preventDefault()` only stops the mini info bar from showing at the same time as Muni's card.

**Rationale**: an early `beforeinstallprompt` fires before React mounts; catching it in `main.tsx` means it is never lost. Chrome's criteria today are a manifest with a name, icons of 192 and 512 pixels, a start URL and a display mode, served over HTTPS, after the user has interacted with the page. A service worker is no longer listed, but Chrome said in 2023 that `beforeinstallprompt` still wanted one with a fetch handler; Muni's Workbox service worker has one, so either way is met.

**Alternatives considered**:

- **Only Chrome's banner**: PWA-05 asks for Muni's own button, and the banner does not come back for a while after it is dismissed.
- **Showing the card at once to signed-out visitors**: an install before sign-in on iPhone gives a separate cookie jar (feature 2 research R3), so prompts wait for sign-in everywhere, for one rule.

## R3. The iPhone guide

**Decision**:

- **When**: `mode = apple` when the device is an iPhone, iPod or iPad (an iPad asking for desktop pages reports a Mac with `navigator.maxTouchPoints > 1`), and Muni is not installed (R4). This detection moves from feature 6's `readSupport()` into `install/platform.ts`, which both use.
- **Which steps**, chosen from the user agent:

  | Browser | Detected by | Steps |
  | --- | --- | --- |
  | Safari 26 or newer | `Version/26` or higher | 1. Tap **⋯** next to the address bar, then **Share**. 2. Scroll down and tap **Add to Home Screen**. 3. Keep **Open as Web App** on, and tap **Add**. |
  | Safari before 26 | `Version/` below 26 | 1. Tap the **Share** button. 2. Tap **Add to Home Screen**. 3. Tap **Add**. |
  | Chrome, Edge on iPhone | `CriOS`, `EdgiOS` | 1. Tap the **Share** button in the address bar. 2. Tap **Add to Home Screen**. 3. Tap **Add**. |
  | Other browsers | anything else | 1. Open the browser's share menu, and tap **Add to Home Screen**. 2. If it is not there, open Muni in Safari. |

  The Safari version is read from `Version/`, not from `iPhone OS`, since Safari 26 no longer raises the OS version in its user agent.
- **The pictures**: one SVG drawing per Safari 26 step, made for Muni (not screenshots), in light and dark. The older Safari and other browsers get the text steps with the Safari 26 drawings left out, to avoid pictures that do not match.
- Each step's text names the button exactly as iOS does in the chosen language: Norwegian iOS says **Del**, **Legg til på Hjem-skjerm** and **Åpne som webapp**. The exact Norwegian labels are checked on a real iPhone in Norwegian before release (quickstart section 4).

**Rationale**:

- iOS 26 changed the steps: the Share button sits behind **⋯** in Safari's compact tab bar, and every site added to the home screen opens as a web app by default, with an **Open as Web App** switch (WebKit's Safari 26 notes). Earlier versions still have the Share button in the toolbar. One guide for both would describe a button the user cannot see.
- Since iOS 16.4, Chrome and Edge on iPhone can add to the home screen from their share menu. Firefox's support is not confirmed, so it gets the generic text with Safari as a fallback.
- Drawings rather than screenshots stay correct across light and dark, sizes and languages, and contain no one's data.

**Alternatives considered**:

- **Screenshots**: break with each iOS update, and do not match dark mode or Norwegian.
- **Only text**: PWA-10 asks for an illustrated guide.
- **Detecting the Safari toolbar layout** (compact, bottom, top): not exposed to the page. The Safari 26 text says "next to the address bar", which fits all three layouts.

**Not confirmed from a primary source**, to check on a real iPhone with iOS 26 (quickstart section 4): that `navigator.standalone` and `display-mode: standalone` still report an installed Muni, and the exact button names. Apple has no page with the exact steps; the steps above follow WebKit's notes and MacRumors' guide of August 2025.

## R4. Knowing that Muni is installed

**Decision**: `isInstalled()` is true when any of these is true:

- `matchMedia("(display-mode: standalone)").matches`, or `fullscreen`, or `minimal-ui`, or `window-controls-overlay`;
- `navigator.standalone === true` (iPhone and iPad);
- the document was opened from the manifest's start URL with `?source=pwa`; not used, because it would change `start_url` and with it the app's identity in Chrome.

It is checked at start and whenever the `display-mode` media query changes. Feature 6's `readSupport()` already has the same two checks; both move into one shared helper, `install/platform.ts`, which `notifications/support.ts` then uses.

Muni does not try to tell, from inside the browser, whether it is also installed (spec US4 scenario 2). `getInstalledRelatedApps` does not report a web app to itself in a normal tab on all platforms, and not at all on iPhone.

**Rationale**: these are the only checks that work across Chrome, Edge, Safari and installed apps on computers. A prompt in the browser while Muni is also installed is closable, which the spec accepts.

**Alternatives considered**: remembering on the device that Muni was installed: removed apps would never be offered again (spec edge case).

## R5. Error reports: what is caught, what is kept

**Decision**: see [contracts/error-reports.md](contracts/error-reports.md). In short:

- three sources: `error`, `unhandledrejection` and a root error boundary;
- errors from other origins, `ResizeObserver` warnings, and the app's own handled errors are left out;
- the report holds the kind, a scrubbed message, the top frame in the app's own files, the route pattern, the platform, whether it runs installed, the times and a count;
- the release is added by the server, which logs the version it runs. An app older than the server is recognized by its asset file names in `frame`, which carry the build's hash.

**Rationale**:

- **Privacy (OB-02)**: messages are the only place user text can reach. They are scrubbed by one shared function on both sides, so an old or changed app still cannot put user text in the log. Stacks are cut to one frame of the app's own files, since frames of other origins and extensions say nothing useful and may hold URLs.
- **Volume**: one frame, 200 characters, and merged repeats keep each report under 1 KB, well within the 100 MB daily log cap.
- **The release**: the web app is built once per commit, before a release name exists (ADR-021), so it cannot know its release. The server's version and the asset hash together tell whether the app was current.

**Alternatives considered**:

- **Full stacks with source maps**: larger reports, and source maps would have to be served or uploaded somewhere.
- **A third-party error service** (Sentry): rejected by ADR-014.
- **Sending `console.error`**: catches handled errors too, and libraries log freely.

## R6. Where the device keeps install state and queued error reports

**Decision**: `localStorage`, under `muni.install` and `muni.errors`, read with Zod `safeParse` inside `try`, as `muni.about` already is. Shapes and rules in [data-model.md](data-model.md#on-the-device).

**Rationale**:

- Dexie is deleted on sign-out and on a change of user (`resetDatabase`), but both values belong to the device: a person who signs out has still closed the guide, and an error on the sign-in page has no database to go to.
- Both are small: a 50-report queue is at most about 50 KB.
- `localStorage` is synchronous, so the reporter can queue from inside an `error` handler without waiting.

**Alternatives considered**:

- **A second Dexie database for the device**: more code for two small values.
- **`sessionStorage`**: lost when the app is closed, which is when offline errors matter.

## R7. Replication lag: how the server knows how far behind the copies are

**Decision**:

- **Turn on Litestream's metrics endpoint on the loopback address only**: the configuration template gains `addr: 127.0.0.1:${LITESTREAM_METRICS_PORT}`, with the port fixed in code (`9091`). Nothing outside the container can reach it, since the Container App exposes only the app's port.
- **The server reads it every 30 seconds** (`ReplicationWatch`, in `storage/replication-watch.ts`), and keeps the two counters it needs, summed over their labels:
  - `litestream_replica_operation_total{operation="PUT"}`: a file written to Blob Storage;
  - `litestream_replica_operation_errors_total`: a failed call to Blob Storage.
- **The server knows when writes commit**: `WriteGate.run` calls `watch.wrote(now)` after a write returns. Every write in the server goes through the gate (ADR-022).
- **The lag**:
  - a write sets `pendingSince` if it is not set;
  - a read that finds the PUT counter higher than before sets `lastCopyAt` to the time of the read, and clears `pendingSince` when the last write is at least 2 seconds older than the read (Litestream syncs every second);
  - otherwise, if a newer write came after the copy, `pendingSince` becomes that write's time;
  - `lag = now - pendingSince`, or 0.
- **Errors**: a read that finds the error counter higher sets `lastErrorAt`, and adds the increase to the measurement `muni.backup.errors`. Each new PUT adds to `muni.backup.copies`.
- **The metrics endpoint failing to answer** counts as an error, since then Litestream cannot be watched.
- **With `BACKUP_MODE=none`**, there is no watch, and the health section says that backups are turned off.

**Rationale**:

- **Lag means waiting writes**. When nobody writes, Litestream uploads nothing new but compactions and the daily snapshot, so "the newest file in Blob Storage" or "the last upload" cannot tell an idle Muni from a broken one. Comparing what the server wrote with what Litestream copied can.
- **The metrics endpoint is Litestream's stable interface.** v0.5.20 has no "last sync" metric and no metric for the replica's position. A successful sync to the replica is logged only at debug level ("replica sync"), so reading logs would mean raising the log level and depending on message text. The PUT and error counters are exported for every replica call (`internal/internal.go`).
- **Litestream's heartbeat** (`heartbeat-url`) pings only when every database had a successful sync within the interval. Whether an idle database counts is not confirmed, so it could ping nothing at night and look broken.
- **The control socket** (`GET /list` with `last_sync_at`) is off by default, and has the same open question for an idle database.
- **Litestream exiting** is already handled: the server stops itself, and the platform restarts it (feature 1). The watch covers the case that matters, a running Litestream that cannot reach Blob Storage.

**Alternatives considered**:

- **Listing the newest blob's time**: cannot tell idle from broken (above).
- **Parsing "sync error" log lines**: they are rate-limited by Litestream, and the text could change. The error counter says the same without parsing.
- **Debug logging with "replica sync" lines**: exact positions, but depends on debug messages and parses a line every second while writing.

**To confirm in the integration tests** (Azurite, the real Litestream binary): that a write is followed by a higher PUT counter within a few seconds, and that stopping Azurite raises the error counter.

## R8. The health figures: where each one comes from

**Decision**:

| Figure | Source |
| --- | --- |
| Release, start time | `config.appVersion`, and the time `main()` began |
| Database size | `PRAGMA page_count` × `PRAGMA page_size`, plus the size of the `-wal` file |
| Last copy, lag, last error | `ReplicationWatch` ([R7](#r7-replication-lag-how-the-server-knows-how-far-behind-the-copies-are)) |
| Last reminder check | `ReminderSender.lastCheckAt`, set at the end of every run, also when nothing was due |
| Late and missed reminders | Two counts on the `reminder` table over the last 24 hours ([data-model.md](data-model.md#reminder-lateness-from-the-existing-reminder-table)) |
| Server errors, app errors, failed push | `HealthCounters` in memory, from the start of this instance |
| Live connections | `LiveHub.size` |
| Cost | `CostReader`'s last reading ([R10](#r10-reading-the-cost-the-budget-resource-read-by-the-apps-identity)) |

The figures are gathered when the page asks, by `readInstallationHealth`. Only the instance holding the writer lease answers requests in practice (one replica, ADR-023); during a handover the new instance answers with its own, fresh counters, and `countedSince` says so.

**Rationale**:

- Everything comes from what the server already knows or already stores. Nothing is queried from Application Insights, which would need another role and an API call on the request path.
- Counts that must survive a restart (late and missed reminders) come from the database, which already records each outcome with its time. Error counts are kept in memory: storing them would mean writes for every error, and the logs in Application Insights keep the full history for 30 days.

**Alternatives considered**:

- **Querying Application Insights for the error counts** (the Log Analytics query API with the app's identity): the history would survive restarts, but needs Log Analytics Reader for the app, an API call for each page view, and Muni's figures would then depend on Azure, which AD-12's "without Azure" argues against.
- **A `health_counter` table**: writes on every error and every push failure, for figures that the logs already keep.

## R9. Limits, warnings, and one shared judgement: `assessHealth`

**Decision**: the limits are constants in `packages/shared/src/api/health.ts`:

| Constant | Value | From |
| --- | --- | --- |
| `backupLagSeconds` | 900 (15 minutes) | spec FR-018 |
| `reminderLateSeconds` | 300 (5 minutes) | NO-01 |
| `reminderCheckSeconds` | 600 (10 minutes) | spec FR-018, ADR-026's one-minute timer |
| `serverErrorsPerDay` | 10 | warning only; the alert uses the rate in R12 |
| `clientErrorsPerDay` | 20 | warning only |
| `costWarnShare` | 0.8 | the budget alert at 80% (HO-06) |

`assessHealth` turns the figures into warnings ([contracts/health-api.md](contracts/health-api.md#assesshealth)). The health section and `assessJoinRequest` use it, so the app never judges on its own, as feature 7b decided for the verdict.

A bats test reads `alerts.bicep` and checks that each rule's threshold matches the shared constant (via a small JSON file that a build step writes from `health.ts`, `packages/shared/dist/health-limits.json`), so the email and the page warn at the same point (FR-024).

**Rationale**: one place for the limits, checked against the alerts, keeps the page and the emails from disagreeing.

**Alternatives considered**: limits in configuration: no one needs to change them per installation yet, and the tests would have to cover every value.

## R10. Reading the cost: the budget resource, read by the app's identity

**Decision**:

- **What is read**: the installation's own budget resource, which the template already creates (`budget-muni-<env>`), with `GET https://management.azure.com{COST_BUDGET_ID}?api-version=2023-11-01`. Its answer holds:
  - `properties.amount`: the budget;
  - `properties.currentSpend.amount` and `.unit`: the month's cost so far, and the currency;
  - `properties.forecastSpend.amount`: the forecast for the month.
- **The forecast needs a forecast notification on the budget**: Azure gives `forecastSpend` only when the budget has a notification with `thresholdType: Forecasted`. `budget.bicep` gains `forecast100`: a forecast at 100% of the budget emails `alertEmail`. That is also a useful warning in itself, before the money is spent.
- **Who reads**: the app's user-assigned identity, with a token from `@azure/identity`'s `DefaultAzureCredential` (`managedIdentityClientId: AZURE_CLIENT_ID`) for `https://management.azure.com/.default`, as Blob Storage already uses.
- **The role**: the built-in **Cost Management Reader** (`72fafb9e-0641-4937-9268-a91bfd8191a3`) on the installation's resource group, assigned by a new module `cost-reader.bicep`. It reads cost data and budgets, and nothing else.
- **When**: at start, then every 6 hours, by a timer in the server (`CostReader`). Each instance reads on its own; with one replica that is 4 reads a day. A failed read is logged with the status only, keeps the last good reading, and is tried again at the next timer.
- **`COST_BUDGET_ID`**: the budget's full resource ID, set by the template as an environment variable. Unset, the reader does nothing, and the cost shows as `not_configured`.
- **What is shown**: `spent`, `forecast` (or none), `budget`, `currency` and `readAt` ([contracts/health-api.md](contracts/health-api.md)).

**Rationale**:

- **One small read with one narrow role.** The budget already holds the month's cost, the forecast and the amount, in the billing currency. The Cost Management query and forecast APIs would need two POST requests, a request body for each, dates in the right time zone, and handling of `204` without data.
- **Every 6 hours is enough.** Budgets are evaluated about once a day, and cost data arrives 8 to 72 hours late, depending on the subscription type. Microsoft recommends calling at most once a day; 4 small reads a day are far inside the limits. The figure is "so far", as the spec says.
- **Never on the request path**: opening the page or a request reads the cached figure, so Azure being slow or down never slows Muni.

**Limits, written in `docs/deployment.md`**:

- Some subscription types have no cost data in Azure (Sponsorship, Azure for Students, classic CSP); there the cost shows as not available.
- Under an Enterprise Agreement, account owners must have "view charges" turned on for Cost Management Reader to see cost.
- The first day of a new installation has no cost yet.

**Alternatives considered**:

- **The Cost Management query and forecast APIs**: more requests and code for the same figures, and query limits per tenant (12 query units per 10 seconds).
- **Billing Reader**: a broader role (`Microsoft.Billing/*`), not needed.
- **Reader on the resource group**: does not include cost data, and would show every resource's settings to the app.
- **The operator typing the cost into settings**: never current.

## R11. The measurements: names and attributes

**Decision**: one meter, `muni`, in `apps/server/src/telemetry/metrics.ts`. Without telemetry configured, the OpenTelemetry API returns no-op instruments, so the code needs no checks.

| Name | Kind | Unit | Attributes | Recorded |
| --- | --- | --- | --- | --- |
| `muni.http.server.duration` | histogram | ms | `http.route` (the pattern), `http.request.method`, `http.response.status_class` (`2xx` to `5xx`) | Every answer except `/health`, from the request log middleware |
| `muni.server.start.duration` | histogram | ms | none | Once, when the server is ready: from process start to listening |
| `muni.live.connections` | observable gauge | 1 | none | Read from `LiveHub.size` at each export |
| `muni.backup.lag` | observable gauge | s | none | From `ReplicationWatch` at each export; not recorded with `BACKUP_MODE=none` |
| `muni.backup.copies` | counter | 1 | none | Each new file Litestream wrote to Blob Storage, as the watch reads it ([R7](#r7-replication-lag-how-the-server-knows-how-far-behind-the-copies-are)) |
| `muni.backup.errors` | counter | 1 | none | Each failed call to Blob Storage, and each failed read of Litestream's metrics |
| `muni.push.failed` | counter | 1 | `push.result` (`failed`, `rejected`) | In the push sender |
| `muni.reminders.late` | counter | 1 | none | Each reminder sent more than 5 minutes late, and each one missed (not sent within the hour) |
| `muni.reminders.checks` | counter | 1 | none | At the end of every reminder run on the instance with the lease |

- The error rate per endpoint is the share of `5xx` in `muni.http.server.duration`'s count.
- The request span also gets `http.route` and its name is set to `METHOD /pattern`, so Application Insights groups requests by route, not by paths with IDs (OB-05, OB-02).
- No attribute holds an ID, a path, a user agent or an address (FR-016). The test reads the exported points with an in-memory reader and checks every attribute key against this table.
- The export interval stays 60 seconds.

**Rationale**:

- Names follow OpenTelemetry's style with a `muni.` prefix, so they are easy to find in the `AppMetrics` table and do not clash with the HTTP instrumentation's own metrics.
- The HTTP instrumentation's metrics have no route, since Hono matches routes after Node's server hands over; a histogram from the request log middleware, which already knows the pattern, gives the route without a second router.
- Counters rather than log lines for reminders and push keep the alert queries simple and cheap.
- The usage counts from AD-07 are not sent (spec clarification).

**Alternatives considered**:

- **The HTTP instrumentation's `http.server.request.duration`**: no route; the route would have to be set on the span and copied, which the metric does not do.
- **Only log lines, with alerts on `AppTraces`**: works, but parsing text is fragile and log volume counts against the cap.

## R12. The alerts: four log search rules and one action group

**Decision**: a new module, `infra/modules/alerts.bicep`, with:

- **One action group**, `ag-muni-<env>`, location `global`, short name `muni-<env>` (at most 12 characters), with one email receiver, `alertEmail`, and the common alert schema.
- **Four log search alert rules** (`Microsoft.Insights/scheduledQueryRules@2023-12-01`, kind `LogAlert`), scoped to the installation's Log Analytics workspace, reading the `AppMetrics` table, where the Azure Monitor exporter writes OpenTelemetry measurements (`Name`, `Sum`, `ItemCount`, `Min`, `Max`, `Properties`):

| Rule | Query, in short | Frequency | Window | Fires when |
| --- | --- | --- | --- | --- |
| `Muni (<env>): backups are behind` | `muni.backup.lag` max, `muni.backup.errors` sum and `muni.backup.copies` sum | 15 min | 15 min | lag > 900 s, or errors > 0 and no copies in the window |
| `Muni (<env>): reminders are late` | `muni.reminders.late` sum | 15 min | 15 min | sum > 0 |
| `Muni (<env>): reminders are not checked` | `muni.reminders.checks` sum, as one `summarize count()` row even when empty | 5 min | 10 min | sum < 1 |
| `Muni (<env>): server errors` | `muni.http.server.duration` `ItemCount`, all and with `http.response.status_class == "5xx"` | 15 min | 15 min | 5xx ≥ 10 and 5xx ≥ 5% of all |

- Each query ends in `summarize` without `by`, so it returns exactly one row, also when the table has no data in the window: that is how "not checked" fires when the server has stopped sending anything (Kusto's `summarize` over empty input returns one row).
- **Stateful** (`autoMitigate: true`): a rule that fires sends one email, and sends no more while the problem lasts; it sends a "resolved" email when it clears. That meets FR-020's "no new email for the same ongoing problem" without `muteActionsDuration`, which Terraform's provider documents as not combinable with `autoMitigate`.
- **Deployments**: the handover between revisions (ADR-022) takes under 2 minutes. The "not checked" window of 10 minutes, and 15 minutes for the lag, ignore it (FR-020).
- **`skipQueryValidation: true`**, because the `AppMetrics` table may not exist yet when a new installation is deployed.
- **No identity on the rules**: they run with the permissions of the identity that deployed them, the deploy identity, which can read its own workspace. No new role.
- **The description** of each rule says what is wrong and what to look at, in English, and names the Usage and health page and `docs/deployment.md#alerts`. Azure's email holds the rule's name, the description, the resource group and the time, and a link to the results. The query result holds counts only (FR-021).
- **Severity**: 1 (error) for backups and reminders not checked; 2 (warning) for late reminders and server errors.

**Proving the alerts** (quickstart section 3): an admin-only route, `POST /api/admin/alert-test` with `{ "alert": "replication" | "late-reminder" | "reminder-check" | "server-errors" }`, makes the server record what the rule watches, as if the problem happened:

| `alert` | What the server does, for 20 minutes or once |
| --- | --- |
| `replication` | The watch reports a lag of 1,000 seconds for 20 minutes |
| `late-reminder` | Adds 1 to `muni.reminders.late` |
| `reminder-check` | Leaves out `muni.reminders.checks` for 20 minutes; the timer still runs and sends reminders |
| `server-errors` | Records 20 answers with status class `5xx` on the route `/api/admin/alert-test` |

It logs `alert test` with the kind. The health section shows the same warnings during a test, which is expected. `scripts/alert-test.sh <kind>` calls it with the administrator's session cookie from the browser, read from a prompt, never from a file.

**Rationale**:

- **Log search rules on `AppMetrics`** see absence (the server stopped), read measurements by name and attribute, and combine several measurements in one rule. Metric alerts on custom metrics need Application Insights' "custom metrics with dimensions" option, and handle absence poorly.
- **Four rules, one per problem**, so each email says what is wrong in its name. One rule split by a dimension costs the same and makes the email less clear.
- **5-minute frequency only where it matters**: a stopped reminder check must be noticed within 20 minutes (SC-004), and a 15-minute rule over a 10-minute window could take 25. The others are measured from when the limit was crossed.
- **The test route** proves the whole path, from the measurement to Application Insights to the rule to the email, on the main installation, without stopping backups or reminders.

**Alternatives considered**:

- **Alerts sent by Muni itself** (email or push): cannot fire when Muni has stopped; email would need a service.
- **Application Insights smart detection** for failures: not configurable to these four problems, and it alerts on its own judgment.
- **`muteActionsDuration: PT6H`** instead of stateful rules: then the alert never resolves by itself, and the operator cannot see that it cleared.
- **Availability tests**: forbidden by OB-07.

## R13. Deleted data in the copies

**Decision**:

- Litestream's configuration keeps `snapshot.retention: 720h` (30 days) and `interval: 24h`. The existing unit test for the configuration now names FR-031, and `infra/restore.sh`'s own copy of the configuration is checked by the same test.
- `deleteAccount.final` says that copies keep the data for up to 30 days ([contracts/screens.md](contracts/screens.md#account-deletion-changed)).
- Deleted rows stay with `deleted_at` (ADR-011, spec FR-031b): nothing changes in sync.

- **Lists deleted together with an account lose their text.** Today `deleteAccount` deletes a list the user owned alone by setting `deleted_at`, and the list's name and its tasks' titles stay in the row. That would keep the user's own content in the database for good, which AC-05 forbids. From this feature, when an account deletion deletes a list, the same transaction sets the list's `name` and each of its tasks' `title` to `""`. The rows stay, with `deleted_at` (ADR-011, FR-031b), so devices still learn of the deletion; the shared row schemas accept an empty name and title.
- **SQLite's `secure_delete` is turned on** (`PRAGMA secure_delete = ON` in `openDatabase`), so that text overwritten or deleted is zeroed in the file, not left in free pages, where a later daily snapshot would copy it past the 30 days.

**Rationale**:

- **Litestream 0.5 honors the retention**: snapshots older than `retention` are deleted, the newest is always kept, and files below the oldest kept snapshot are deleted too (`db.go` `EnforceSnapshotRetention`). So the copies hold a deleted account's data for at most about 30 days plus one snapshot interval.
- **Free pages**: a snapshot copies every page of the database, including free pages, which may still hold deleted text. `secure_delete` closes that path, at the cost of a few more bytes written per change, which a database of a few megabytes does not notice.
- **Lists deleted with the account**: the text belongs to the deleted user alone, since nobody else was a member. Lists that pass to another member keep their content, which is now theirs.
- The retention and telling the user are what AC-05 and GDPR need. The 30 days match the restore window in `docs/deployment.md`.

**Alternatives considered**:

- **Shorter retention**: would shorten the restore window that NF-20 asks for.
- **Running `VACUUM` after each account deletion**: rewrites the whole file, and Litestream then uploads it all; `secure_delete` does the same work only for the pages that change.

## R14. Cost and health in the decision support

**Decision**:

- `readOpenRequests` gets the installation's health and cost from `readInstallationHealth`, once per answer, and puts them in each request's `signals` ([contracts/health-api.md](contracts/health-api.md#decision-support-changed)).
- `assessJoinRequest` adds a `health` warning when there are health warnings other than cost, and the cost warnings from `assessHealth`, and the note `cost_unavailable`. Cost warnings are not repeated under `health`.
- The request card shows two new lines, and lists each health warning by the same text as the health section.

**Rationale**: feature 7b's FR-022 built the decision support to be extended here, without empty figures before. One health reading for all requests keeps the answer fast.

**Alternatives considered**: a separate call from the card for health: two answers that could disagree, and more requests on a phone.

## R15. ADR-028: reading cost from Azure with the app's identity

**Decision**: write [ADR-028](../../docs/adr/0028-reading-cost-from-azure-with-the-apps-identity.md), status Accepted, with this plan. It records that:

- the app reads the budget resource of its own resource group, with its user-assigned managed identity and the built-in role Cost Management Reader on the resource group, and nothing more;
- the read is a timer in the server, every 6 hours, not on the request path;
- the deploy identity's condition gains that one role, so the template can assign it;
- an installation without the variable or the role shows the cost as not available.

It supersedes no ADR. ADR-014 already decided the alerts and their tool.

**Rationale**: the app has called no Azure management API before. It is a new dependency on Azure, a new role, and a change to what the deploy identity may assign, which AGENTS.md says needs an ADR.

## R16. Access: the new routes

**Decision**:

| Route | Access | Why |
| --- | --- | --- |
| `POST /api/client-errors` | `public` | Errors on the sign-in page and from signed-out visitors must be reported (spec US8 scenario 6). It reads and returns nothing; the origin check, size limit and rate limits guard it |
| `GET /api/admin/usage` (changed) | `admin` | Unchanged; now with `health` |
| `GET /api/admin/requests` (changed) | `admin` | Unchanged; now with health and cost in the signals |
| `POST /api/admin/alert-test` | `admin` | Emits test measurements for one alert ([R12](#r12-the-alerts-four-log-search-rules-and-one-action-group)) |

The access table in the integration tests gets the two new routes for every role in feature 7b's FR-031: the administrator, an owner, an editor, a requester, a blocked user and a visitor without a session. A blocked user's session is already refused for `admin`; for `public`, a blocked user's report is accepted like a visitor's, which leaks nothing.

## R17. What monitoring costs

**Decision**: accept the cost below, which keeps the installation within NOK 100 a month (HO-06), and check it on the main installation after a week (SC-009).

| Item | Price (USD a month, Azure's retail prices) | Muni |
| --- | --- | --- |
| Log search rule at 15 minutes | 0.50 per time series | 3 rules, 1 time series each: 1.50 |
| Log search rule at 5 minutes | 1.50 per time series | 1 rule: 1.50 |
| Email from the action group | first 1,000 a month free | 0 |
| The new measurements in `AppMetrics` | log ingestion, within the free 5 GB | about 10 points a minute, under 20 MB a month |
| The budget read | free | 0 |
| **In all** | | **at most about USD 3, about NOK 33** |

- Azure's pricing page says the first time series of each log search rule is free; if so, the rules cost nothing. The plan does not count on it.
- The daily log cap of 100 MB (OB-09) is untouched: the measurements add well under 1 MB a day, and error reports are limited (R5).

**Rationale**: the four problems in OB-08 cannot be watched for less without dropping the 20-minute goal. The rest of the installation's cost is mostly the always-running replica (ADR-023); feature 1's cost check is still open, and this feature's check after a week covers both.

**Alternatives considered**: all four rules at 15 minutes (USD 2): a stopped reminder check could take 25 minutes to notice.

## R18. Updating an installation, and apps from before this feature

**Decision**:

- **Before the deploy, on the main installation and any other installation**, two manual steps, in the commit's `Upgrade-Note:`:
  1. update the deploy identity's role assignment condition with the Cost Management Reader role ID, from the new `infra/deploy-identity-condition.txt` (as `docs/deployment.md` describes for the condition);
  2. register the resource provider `Microsoft.AlertsManagement` in the subscription, if it is not registered, since the deploy identity cannot register providers.
- **The deploy command** then creates the action group, the alert rules and the role assignment, and sets `COST_BUDGET_ID`. No new secret, and no new setting: the alerts use the existing `alertEmail`.
- **Apps from before this feature**: the Usage and health page of an old app refuses the new `health` field and shows "Could not load" until the service worker updates the app at the next start. The request card of an old app refuses the new signals the same way. Both are seen only by the administrator, for a few minutes.
- **Installs from before this feature**: phones that added Muni to the home screen before it had an icon keep the old icon until it is removed and added again, on iPhone. Android updates the icon from the manifest on its own, within a day. `docs/deployment.md` says so.

**Upgrade-Note text**:

```text
Upgrade-Note: Before updating, add the Cost Management Reader role (72fafb9e-0641-4937-9268-a91bfd8191a3) to the deploy identity's role assignment condition, as in infra/deploy-identity-condition.txt, and register the resource provider Microsoft.AlertsManagement in the subscription.
```

## R19. Screens

**Decision**: see [contracts/screens.md](contracts/screens.md). The main choices:

- **The card sits on the home page**, under the profile menu, where a signed-in user lands; it is closable and quiet, not a modal, because Chrome's own banner may show at the same time.
- **The iPhone guide is a modal dialog**, opened once on the home page, because iPhone has no install button for the user to find, and the guide must be read before acting.
- **Settings always has the entry**, so a closed card or guide is never lost.
- **The health section comes after the usage figures**, starts with the summary, and uses the same figure rows as the usage figures. Warnings carry text and an icon.
- **The error page** is the only new full page. It keeps the user's trust by saying that changes are saved on the device, which is true: the outbox is written before anything is shown (ADR-011).
