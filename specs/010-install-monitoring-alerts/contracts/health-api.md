# Contract: health figures and the decision support

The health section of the Usage and health page (AD-12, spec US6, FR-023 to FR-027), and cost and health in the decision support of requests to join (AD-14, spec US7, FR-028 to FR-030). Decisions in [research R8](../research.md#r8-the-health-figures-where-each-one-comes-from), [R9](../research.md#r9-limits-warnings-and-one-shared-judgement-assesshealth), [R10](../research.md#r10-reading-the-cost-the-budget-resource-read-by-the-apps-identity) and [R14](../research.md#r14-cost-and-health-in-the-decision-support).

## `GET /api/admin/usage` (changed)

Access unchanged: `admin`. The answer gains `health` beside `stats`, as feature 7's schema comment foresaw:

```ts
usageResponse = z.strictObject({ stats: usageStats, health: installationHealth })
```

An app from before this feature parses with the old strict schema, which refuses the new field: its Usage and health page shows "Could not load" until it updates. The service worker updates it at the next start ([R18](../research.md#r18-updating-an-installation-and-apps-from-before-this-feature)).

### `installationHealth`

Shared schema in `packages/shared/src/api/health.ts`, beside feature 1's `healthResponse`:

| Field | Type | Meaning |
| --- | --- | --- |
| `release` | string | `APP_VERSION` of the instance that answered |
| `startedAt` | number (ms) | When that instance started |
| `databaseBytes` | number | `page_count × page_size` of the database, plus the WAL file |
| `backup` | object | below |
| `reminders` | object | below |
| `errors` | object | below |
| `liveConnections` | number | Open live streams on this instance |
| `cost` | object | below |
| `assessment` | `{ warnings: HealthWarning[] }` | From `assessHealth` ([R9](../research.md#r9-limits-warnings-and-one-shared-judgement-assesshealth)) |

`backup`:

| Field | Type | Meaning |
| --- | --- | --- |
| `state` | `on`, `off` | `off` with `BACKUP_MODE=none` |
| `lastCopyAt` | number or null | When Litestream last wrote to Blob Storage |
| `lagSeconds` | number | How long the oldest write not yet copied has waited; 0 when nothing waits |
| `lastErrorAt` | number or null | When Litestream last reported a replication error, within 24 hours |

`reminders`:

| Field | Type | Meaning |
| --- | --- | --- |
| `lastCheckAt` | number or null | When the reminder timer last finished a run |
| `late` | number | Reminders sent more than 5 minutes late in the last 24 hours |
| `missed` | number | Reminders not sent within the hour in the last 24 hours |

`errors`:

| Field | Type | Meaning |
| --- | --- | --- |
| `server` | number | Server answers with status 500 or more in the last 24 hours |
| `client` | number | Errors reported by the app in the last 24 hours |
| `pushFailed` | number | Push requests that failed or were rejected in the last 24 hours |
| `countedSince` | number or null | The instance's start, when it is less than 24 hours ago; null otherwise |

`cost`, a union on `state`:

| `state` | Other fields | Meaning |
| --- | --- | --- |
| `ok` | `spent`, `forecast` (number or null), `budget`, `currency`, `readAt` | A reading from Azure |
| `unavailable` | `readAt` (number or null) | Azure could not be read; `readAt` is the last good reading's time, if any |
| `not_configured` | none | No `COST_BUDGET_ID`: a local or test installation |

When the last good reading is kept after a failure, the state is still `ok`, with its old `readAt`. `unavailable` means no reading at all since the start.

## `assessHealth`

A shared function in `packages/shared/src/api/health.ts`, used by the server to fill `assessment`, and by the request decision support. The app never judges on its own.

```ts
assessHealth(health: Omit<InstallationHealth, "assessment">, now: number): HealthAssessment
```

| Warning | When | Same as the alert |
| --- | --- | --- |
| `backup_behind` | `backup.state = on` and `lagSeconds > 900` | Replication |
| `backup_error` | `backup.lastErrorAt` within the last 15 minutes | Replication |
| `reminders_stopped` | `reminders.lastCheckAt` is null or older than 10 minutes, and the instance has run more than 10 minutes | Reminder check |
| `reminders_late` | `reminders.late + reminders.missed > 0` | Late reminders |
| `server_errors` | `errors.server >= 10` | Server errors (the alert also needs 5% of requests in 15 minutes) |
| `client_errors` | `errors.client >= 20` | none: app errors get no alert, only a warning here |
| `cost_near_budget` | `cost.state = ok`, and `spent` or `forecast` at 80% of `budget` or more, below 100% | Budget alert at 80% |
| `cost_over_budget` | `cost.state = ok`, and `spent` or `forecast` at 100% of `budget` or more | Budget alert at 100% |

The limits are constants in the same file (`healthLimits`), so the alert rules in Bicep and the warnings can be checked against each other by a test ([R12](../research.md#r12-the-alerts-four-log-search-rules-and-one-action-group)).

An empty `warnings` reads "Everything looks normal" (FR-024).

## Decision support (changed)

`joinSignals` in `packages/shared/src/api/join.ts` gains two fields:

| Field | Type | Meaning |
| --- | --- | --- |
| `health` | `{ warnings: HealthWarning[] }` | The same `assessHealth` result as the health section, without cost warnings |
| `cost` | the `cost` union above | The same reading |

`assessJoinRequest` gains:

| Warning or note | When |
| --- | --- |
| warning `health` | `health.warnings` is not empty; the card lists each health warning by its text |
| warning `cost_near_budget` | as in `assessHealth` |
| warning `cost_over_budget` | as in `assessHealth` |
| note `cost_unavailable` | `cost.state` is `unavailable` or `not_configured` |

A warning means the verdict does not say "Within limits" (spec US7 scenario 2). The figures are counted once for all requests in one answer of `GET /api/admin/requests`.

## The server side

- `apps/server/src/health/figures.ts`: `readInstallationHealth(deps, now)` gathers the figures from the sources in [R8](../research.md#r8-the-health-figures-where-each-one-comes-from), and calls `assessHealth`. Used by both routes.
- Neither answer holds a name, an email address, a list or task, an ID of a user or device, or the subscription and resource group (FR-027). The budget's resource ID stays in the server.
- Both routes log `outcome` only, as before.
