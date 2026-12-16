# Quickstart: validate install, monitoring and alerts

How to prove feature 8 works, from automated tests to the main installation and real phones. Each step names the spec items it proves.

## Prerequisites

- **For local runs**: the fake Microsoft (`pnpm --filter @muni/server dev:fake-microsoft`), with `ADMIN_EMAIL` set to one of its users. `COST_BUDGET_ID` stays unset, so the cost shows as not configured.
- **For the main installation**: the deploy identity's condition updated with the Cost Management Reader role, and `Microsoft.AlertsManagement` registered, before the deploy ([research R18](research.md#r18-updating-an-installation-and-apps-from-before-this-feature)).
- **For phones**: an Android phone with Chrome, and an iPhone with Safari, with Muni not installed at the start.

## 1. Automated checks

```sh
pnpm lint && pnpm build && pnpm test
pnpm test:integration
pnpm test:e2e
pnpm test:infra
az bicep build --file infra/main.bicep && az bicep lint --file infra/main.bicep
```

**Expected**:

### Shared

- `assessHealth` gives each warning in [contracts/health-api.md](contracts/health-api.md#assesshealth) at its limit, and none just below it.
- `assessJoinRequest` adds `health`, `cost_near_budget`, `cost_over_budget` and the note `cost_unavailable` in the right cases.
- `scrubErrorMessage` removes every task title, list name, email address, URL, UUID and token placed in test messages ([contracts/error-reports.md](contracts/error-reports.md#scruberrormessage)).
- The schemas accept the answers in the contracts, and the strict ones refuse extra fields.
- Both languages have every new key.

### Server

- `ReplicationWatch` computes the lag from writes and copies, and reports no lag when nothing waits (unit, with an injected clock).
- `HealthCounters` sum the last 24 hours and drop older buckets.
- `CostReader` maps a budget answer with and without `forecastSpend`, keeps the last good reading after a failure, and makes no call without `COST_BUDGET_ID` (unit, with a fake fetch and token).
- `POST /api/client-errors` accepts a valid batch, refuses a large or invalid one, and answers `429` beyond each limit (integration).
- `GET /api/admin/usage` returns `health` to the administrator only; the access table covers the new route for every role (integration).
- The measurements are recorded with the expected names and attributes, with an in-memory metric reader, and none carries an ID (integration).
- The log scan finds no names, email addresses, list names, task titles or tokens after error reports and health reads (SC-006).
- The Litestream configuration test still finds `retention: 720h`, and the metrics address on `127.0.0.1` only (FR-031, R7).
- `ReplicationWatch` with the real Litestream and Azurite: a write raises the PUT counter within a few seconds and the lag returns to 0; stopping Azurite raises the error counter and the lag grows.
- Deleting an account that owns a list alone leaves the list and its tasks with `deleted_at`, an empty name and empty titles; a list passed to another member keeps its text.

### Web

- `useInstallPrompt` gives each mode for faked `beforeinstallprompt`, `display-mode`, `navigator.standalone` and user agents, including an iPad that asks for desktop pages.
- The card and guide stay hidden for 14 days after closing, and come back after.
- Nothing about installing shows on `/sign-in`, or in the installed app.
- The reporter catches an uncaught error and a failed promise, merges repeats, keeps at most 50, drops reports older than 7 days, and sends the queue when online.
- The health section shows each figure and warning; the request card shows cost and health.
- axe finds no failures on the card, the guide, the install card in Settings, the health section, the request card and the error page, in both languages and themes (SC-010).

### Infrastructure

- `deploy-identity.bats`: the role GUIDs in the Bicep match the condition file, now with Cost Management Reader.
- A new test checks that the alert limits in `alerts.bicep` match `healthLimits` in the shared package.
- `deploy-args.bats` covers the deploy command's new output line.

### End to end (Playwright, Chromium)

- The installability check: the manifest loads, with icons of 192 and 512 pixels and a maskable icon, and Chromium fires `beforeinstallprompt` (SC-001).
- The install card appears on the home page, "Not now" hides it, and it stays hidden after a reload.
- An error thrown in the app offline reaches the server's log after going online (SC-005).

## 2. Local walkthrough

1. Start the server and the web app. Sign in as the administrator.
2. Open Usage and health. Check the health section: the release `dev`, the start time, backups turned off, a reminder check within the last minute, no errors, and the cost not read on this installation.
3. In the browser console, run `setTimeout(() => { throw new Error("test") })`. Within a minute, the server log has a `client error` line, and the section counts 1 app error (FR-010, FR-023).
4. Open a request to join (feature 7b's quickstart). The decision support shows the health line and "Cost is not available".

## 3. Main installation

1. **Deploy**, after the steps in [R18](research.md#r18-updating-an-installation-and-apps-from-before-this-feature). The deploy command prints that alerts go to the alert email address, without the address.
2. **Azure**: the resource group has the action group and four alert rules, enabled. The app's identity has Cost Management Reader on the resource group, and nothing more.
3. **Health section**: the release matches the deploy, the last copy to Blob Storage is within a few minutes of the last change, and the cost matches Cost Management for the resource group, within Azure's delay.
4. **Alerts**, one at a time, on the main installation outside busy hours (SC-004):
   - **Server errors**: run `scripts/alert-test.sh server-errors` ([R12](research.md#r12-the-alerts-four-log-search-rules-and-one-action-group)), which asks the server's admin-only test route to log errors at the alert's rate. An email arrives within 20 minutes, names the installation and the problem, and holds no personal data.
   - **Late reminders and reminder check**: the same script with `late-reminder` and `reminder-check` writes the measurements the rules watch, as the server would.
   - **Replication**: the same script with `replication`.
   - Check that each alert sends one email while the test lasts, and a "resolved" email after it ends.
5. **A deployment**: deploy again. No alert email comes (FR-020).
6. **Logs**: search Application Insights for the test users' names and email addresses and the list names used, and find none (SC-006).
7. **Cost**: after a week, the resource group's cost with the new rules is within the budget (SC-009).

## 4. Phones

### Android (Chrome)

1. Open the main installation, signed out. No install card shows on the sign-in page.
2. Sign in. Chrome offers its install banner, or Muni's card shows (FR-004, FR-005). Tap "Install". Muni says it was installed, and the card is gone.
3. Open Muni from the home screen: full screen, Muni's icon in a circle without a white edge, and dark startup screen in dark mode (SC-001, FR-003).
4. In the installed app, open every page: no card, and no install row in Settings (SC-003).
5. Time from opening the address to Muni on the home screen: under 1 minute (SC-002).
6. With TalkBack, read the card and close it.

### iPhone (Safari)

1. Open the main installation in Safari, signed out. No guide on the sign-in page.
2. Sign in. The guide opens on the home page. Follow its steps exactly. Muni is on the home screen with its icon (SC-001, SC-002).
3. Open it from the home screen: full screen, no guide, no install row in Settings, and still signed in (SC-003).
4. In Safari again, close the guide with "Got it". Reload: it does not come back. Settings → "Install on home screen" opens it.
5. With VoiceOver, read the guide's steps in order, and close it.
6. Repeat step 2 in Chrome on the iPhone, and check that the steps name Chrome's share button.
