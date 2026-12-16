# Data model: Install, monitoring and alerts

Feature 8 adds **no table and no migration**. What it keeps lives in four places:

- **on the device**: in `localStorage`, because it must survive sign-out, which deletes the Dexie database ([research R6](research.md#r6-where-the-device-keeps-install-state-and-queued-error-reports));
- **in the server's memory**: counters since the server started, and the last cost reading ([R8](research.md#r8-the-health-figures-where-each-one-comes-from), [R10](research.md#r10-reading-the-cost-the-budget-resource-read-by-the-apps-identity));
- **as measurements and log lines** sent through OpenTelemetry to Application Insights ([R11](research.md#r11-the-measurements-names-and-attributes));
- **as Azure resources** in the Bicep template: an action group, four alert rules, and a role assignment ([R12](research.md#r12-the-alerts-four-log-search-rules-and-one-action-group), [R10](research.md#r10-reading-the-cost-the-budget-resource-read-by-the-apps-identity)).

The shared schemas are in [contracts/health-api.md](contracts/health-api.md) and [contracts/error-reports.md](contracts/error-reports.md).

## On the device

### Install prompt state (`localStorage`, key `muni.install`)

| Field | Type | Meaning |
| --- | --- | --- |
| `cardClosedAt` | number (ms) or absent | When the install card on the home page was last closed (FR-005) |
| `guideClosedAt` | number (ms) or absent | When the iPhone guide was last closed (FR-007) |

- Read with a Zod `safeParse`, inside `try`, like `muni.about`. A value that does not parse counts as absent.
- The card or guide is shown again when `now - closedAt >= 14 days`. A clock moved back counts as closed now (a `closedAt` in the future hides it).
- Not synced, never sent to the server, and kept across sign-out and a change of user, since it belongs to the device.

### Queued error reports (`localStorage`, key `muni.errors`)

An array of error reports, in the shape of `clientErrorReport` ([contracts/error-reports.md](contracts/error-reports.md)), plus:

| Field | Type | Meaning |
| --- | --- | --- |
| `key` | string | The fingerprint used to merge repeats: kind, message and top frame |
| `queuedAt` | number (ms) | When the report was first queued; dropped after 7 days (FR-012) |

Rules:

- At most 50 reports. A new report beyond 50 drops the oldest.
- A report with the same `key` as one in the queue adds to its `count` and updates `lastAt`, instead of a new entry (US8 scenario 5).
- The queue is sent at start, on the `online` event and right after a new report. A sent batch is removed only after the server answers `202`; `429` and `400` drop the batch (never retried, US8 scenario 4); a network failure keeps it.
- Not in Dexie, because Dexie is deleted at sign-out and errors on the sign-in page have no database yet.

## In the server's memory

### Health counters (`HealthCounters`, per instance)

Hour buckets for the last 24 hours, kept from the start of this instance:

| Counter | Counted where |
| --- | --- |
| `serverErrors` | The request log: answers with status 500 or more, except `503 unavailable` from a closed write gate |
| `clientErrors` | `POST /api/client-errors`: accepted reports, each with its `count` |
| `pushFailed` | The push sender: results `failed` and `rejected` |

- 24 buckets of one hour each; a read sums the buckets newer than 24 hours.
- They start at zero when the instance starts. The health answer gives `countedSince`, the start time when it is less than 24 hours ago (spec edge case "A restart").

### Backup progress (`ReplicationWatch`, per instance)

| Field | Meaning |
| --- | --- |
| `lastWriteAt` | The time of the last write that committed through the write gate |
| `pendingSince` | The time of the first committed write not yet seen in Blob Storage, or none |
| `lastCopyAt` | The time of the read of Litestream's metrics that first saw a new file written to Blob Storage ([R7](research.md#r7-replication-lag-how-the-server-knows-how-far-behind-the-copies-are)) |
| `lastErrorAt` | The time of the read that first saw a new replication error, or a failed read of the metrics |
| `puts`, `errors` | The last values of Litestream's PUT and error counters, to compare with the next read |
| `testUntil` | Set by the alert test route: until then the watch reports a lag of 1,000 seconds |

- `lag = pendingSince ? now - pendingSince : 0`. Nothing pending means no lag, however long ago the last copy was.
- With `BACKUP_MODE=none`, the watch reports `off`.

### Reminder check (`ReminderSender`)

| Field | Meaning |
| --- | --- |
| `lastCheckAt` | When the last run of the reminder timer finished on this instance, whether or not anything was due |

### Cost reading (`CostReader`)

| Field | Type | Meaning |
| --- | --- | --- |
| `spent` | number | The month's cost so far (`currentSpend.amount`) |
| `forecast` | number or null | The forecast for the month (`forecastSpend.amount`), null when Azure gives none |
| `budget` | number | The budget's amount |
| `currency` | string | The billing currency, as Azure gives it |
| `readAt` | number (ms) | When it was read |
| `state` | `ok`, `not_configured`, `unavailable` | Whether there is a reading |

- Read at start and every 6 hours, only when `COST_BUDGET_ID` is set. `forecast` is present only because the budget has a forecast notification ([R10](research.md#r10-reading-the-cost-the-budget-resource-read-by-the-apps-identity)). A failed read keeps the last good reading, with its `readAt`.
- Not personal data. Not stored in the database: a restart reads it again.

## Reminder lateness (from the existing `reminder` table)

No new column. The health section counts, over the last 24 hours:

- **late**: `outcome = 'sent'` and `outcome_at - remind_at > 5 minutes`;
- **missed**: `outcome = 'missed'` (not sent within the hour, feature 6 FR-019).

`outcome_at` is set when the reminder is recorded as sent, after the push services have answered, so it measures what the user notices.

## Measurements (OpenTelemetry)

Nine, listed in [R11](research.md#r11-the-measurements-names-and-attributes). None carries a user, list, task, device or session ID (FR-016).

## Azure resources (Bicep)

| Resource | Module | Notes |
| --- | --- | --- |
| Action group `ag-muni-<env>` | `alerts.bicep` | One email receiver: `alertEmail`, with the common alert schema |
| Four `scheduledQueryRules` | `alerts.bicep` | Replication, late reminders, reminder check stopped, server errors ([R12](research.md#r12-the-alerts-four-log-search-rules-and-one-action-group)) |
| Role assignment, Cost Management Reader | `cost-reader.bicep` | The app's identity on the resource group ([R10](research.md#r10-reading-the-cost-the-budget-resource-read-by-the-apps-identity)) |
| Budget notification `forecast100` | `budget.bicep` | Forecast at 100% of the budget; makes Azure fill `forecastSpend` |
| `COST_BUDGET_ID` | `container-app.bicep` | A new environment variable: the budget's resource ID |

## Changes to existing data

- **`apps/web/public/manifest.webmanifest`** gains a description, icons, theme colors and `lang` ([R1](research.md#r1-the-manifest-and-the-icons)).
- **`packages/shared/src/api/admin.ts`**: `usageResponse` gains `health` beside `stats`.
- **`packages/shared/src/api/join.ts`**: `joinSignals` gains `health` and `cost`. `joinWarnings` gains `health`, `cost_near_budget` and `cost_over_budget`; `joinNotes` gains `cost_unavailable`.
- **Litestream's configuration** gains `addr: 127.0.0.1:9091`, the metrics endpoint on the loopback address ([R7](research.md#r7-replication-lag-how-the-server-knows-how-far-behind-the-copies-are)). `retention: 720h` already meets FR-031, and a test now guards it ([R13](research.md#r13-deleted-data-in-the-copies)).
- **SQLite** gets `PRAGMA secure_delete = ON` at open ([R13](research.md#r13-deleted-data-in-the-copies)).
- **Account deletion**: a list deleted because its owner deleted their account, with no one left, gets `name = ''`, and its tasks `title = ''`, in the same transaction. The rows stay with `deleted_at`.
