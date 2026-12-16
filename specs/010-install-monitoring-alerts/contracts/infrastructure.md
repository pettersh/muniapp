# Contract: measurements, alerts, cost role and the deploy command

What feature 8 adds to the server's telemetry and to the Bicep template (spec US5, US9, FR-015 to FR-022, FR-025a). Decisions in [research R7](../research.md#r7-replication-lag-how-the-server-knows-how-far-behind-the-copies-are), [R10](../research.md#r10-reading-the-cost-the-budget-resource-read-by-the-apps-identity), [R11](../research.md#r11-the-measurements-names-and-attributes), [R12](../research.md#r12-the-alerts-four-log-search-rules-and-one-action-group) and [R18](../research.md#r18-updating-an-installation-and-apps-from-before-this-feature).

## Measurements

The nine measurements and their attributes are listed in [R11](../research.md#r11-the-measurements-names-and-attributes). They are the contract between the server and the alert rules: a rename in `telemetry/metrics.ts` must change the rules' queries in the same commit. A unit test lists the names exported by `metrics.ts`, and the bats test `alert-limits.bats` checks that every name used in `alerts.bicep` is among them (through `packages/shared/dist/health-limits.json`, which also carries the names).

In Application Insights, each measurement lands in the workspace table `AppMetrics`:

| Column | Holds |
| --- | --- |
| `Name` | The measurement's name, such as `muni.reminders.checks` |
| `Sum` | A counter's increase, a gauge's value, or a histogram's sum |
| `ItemCount` | 1 for counters and gauges; the number of values for a histogram |
| `Min`, `Max` | A histogram's or gauge's smallest and largest value |
| `Properties` | The attributes, such as `http.response.status_class` |

## Litestream's metrics endpoint

`apps/server/litestream.yml.template` gains, at the top level:

```yaml
addr: 127.0.0.1:${LITESTREAM_METRICS_PORT}
```

- `renderConfig` gets `LITESTREAM_METRICS_PORT: "9091"`, a constant in `storage/litestream.ts`, not configuration.
- The endpoint answers `GET /metrics` in Prometheus' text format. `ReplicationWatch` reads only the two counter families named in [R7](../research.md#r7-replication-lag-how-the-server-knows-how-far-behind-the-copies-are), summing their lines.
- `infra/restore.sh` keeps its own configuration without `addr`: a one-off restore needs no metrics.

## `alerts.bicep`

```bicep
param location string            // the resource group's region, for the rules
param environmentName string
param workspaceId string         // from the monitoring module's output
param alertEmail string
param tags object = {}
```

- **Action group** `Microsoft.Insights/actionGroups@2023-01-01`, name `ag-muni-<env>`, location `global`, `groupShortName` `muni-<env>` (cut to 12 characters), `enabled: true`, one `emailReceivers` entry: `{ name: 'operator', emailAddress: alertEmail, useCommonAlertSchema: true }`.
- **Four rules** `Microsoft.Insights/scheduledQueryRules@2023-12-01`, kind `LogAlert`, scopes `[workspaceId]`, `enabled: true`, `autoMitigate: true`, `skipQueryValidation: true`, `actions.actionGroups: [actionGroup.id]`, each with one criterion: `timeAggregation: 'Total'` on a `metricMeasureColumn`, `operator` and `threshold` as in the table below, `failingPeriods: { numberOfEvaluationPeriods: 1, minFailingPeriodsToAlert: 1 }`.

| Name | Severity | Frequency, window | Query ends in | Column, operator, threshold |
| --- | --- | --- | --- | --- |
| `alert-muni-<env>-backup` | 1 | PT15M, PT15M | `summarize lag = maxif(Max, Name == "muni.backup.lag"), errors = sumif(Sum, Name == "muni.backup.errors"), copies = sumif(Sum, Name == "muni.backup.copies") \| extend problem = iff(lag > 900 or (errors > 0 and copies == 0), 1, 0)` | `problem`, GreaterThan, 0 |
| `alert-muni-<env>-reminders-late` | 2 | PT15M, PT15M | `summarize late = sumif(Sum, Name == "muni.reminders.late")` | `late`, GreaterThan, 0 |
| `alert-muni-<env>-reminders-check` | 1 | PT5M, PT10M | `summarize checks = sumif(Sum, Name == "muni.reminders.checks")` | `checks`, LessThan, 1 |
| `alert-muni-<env>-server-errors` | 2 | PT15M, PT15M | `where Name == "muni.http.server.duration" \| summarize all = sum(ItemCount), failed = sumif(ItemCount, tostring(Properties["http.response.status_class"]) == "5xx") \| extend problem = iff(failed >= 10 and failed >= 0.05 * all, 1, 0)` | `problem`, GreaterThan, 0 |

- Every query starts with `AppMetrics | where Name startswith "muni."` and ends in a `summarize` without `by`, so it always returns one row ([R12](../research.md#r12-the-alerts-four-log-search-rules-and-one-action-group)). `sumif` over no rows gives 0, which is what fires the reminder check rule when nothing arrives.
- The limits come from `healthLimits` ([R9](../research.md#r9-limits-warnings-and-one-shared-judgement-assesshealth)). `alert-limits.bats` reads them from `health-limits.json` and checks each number in `alerts.bicep`.
- `displayName` is the readable name, such as `Muni (prod): backups are behind`. `description` says what is wrong, where to look (the Usage and health page, then the `AppTraces` table for `component: litestream` or `reminders`), and links `docs/deployment.md#alerts`.

## `cost-reader.bicep`

```bicep
param principalId string   // the app's user-assigned identity
```

- `targetScope = 'resourceGroup'`.
- One `Microsoft.Authorization/roleAssignments@2022-04-01`: `name: guid(resourceGroup().id, principalId, costManagementReader)`, `roleDefinitionId` Cost Management Reader `72fafb9e-0641-4937-9268-a91bfd8191a3`, `principalType: 'ServicePrincipal'`.
- `infra/deploy-identity-condition.txt` gains the GUID in both the write and the delete part; `deploy-identity.bats` then passes.

## `budget.bicep` (changed)

A third notification:

```bicep
forecast100: {
  enabled: true
  operator: 'GreaterThanOrEqualTo'
  threshold: 100
  thresholdType: 'Forecasted'
  contactEmails: contactEmails
}
```

Azure gives `forecastSpend` only to budgets with a forecast notification ([R10](../research.md#r10-reading-the-cost-the-budget-resource-read-by-the-apps-identity)).

## `main.bicep` and `container-app.bicep` (changed)

- `main.bicep` calls `alerts` with the workspace's ID from the monitoring module, and `cost-reader` with the identity's `principalId`. `alertEmail`'s description becomes "Gets the budget and health alerts."
- `container-app.bicep` gets a new parameter `costBudgetId` and the environment variable `COST_BUDGET_ID` with the budget's resource ID, `resourceId('Microsoft.Consumption/budgets', budgetName)` at the resource group.
- No new output.

## The server's configuration

| Variable | Meaning | Default |
| --- | --- | --- |
| `COST_BUDGET_ID` | The full resource ID of the budget to read, `/subscriptions/…/resourceGroups/…/providers/Microsoft.Consumption/budgets/…` | unset: the cost is not read |

Checked in `config.ts` with a pattern for a budget's resource ID; a wrong value stops the server with a message naming the variable, never the value. Added to `.env.example`, empty.

## The deploy command (changed)

- After a successful deploy, `deploy.sh` prints `deploy: alerts: on, sent to the alert email address`, never the address.
- `--what-if` shows the new resources through Azure's what-if, as before.
- No new check before the deploy: a missing role in the deploy identity's condition makes the deployment fail at the role assignment with Azure's own error, which `docs/deployment.md` explains under "Changes that need extra steps".
- `deploy-args.bats` gets the new output line.

## `docs/deployment.md` (changed)

A new section, **Alerts and health**:

- what each of the four alerts means, and what to do;
- how to test them with `scripts/alert-test.sh`;
- the cost on the Usage and health page, and when it is not available ([R10](../research.md#r10-reading-the-cost-the-budget-resource-read-by-the-apps-identity));
- that `alertEmail` gets the budget alerts, the forecast alert and the health alerts.

And changes to existing sections:

- the resource providers to register: `Microsoft.AlertsManagement` added;
- the deploy identity's condition: three roles;
- the settings table: `alertEmail` gets all alerts;
- "Changes that need extra steps": the steps of [R18](../research.md#r18-updating-an-installation-and-apps-from-before-this-feature);
- installs from before this feature, and the icon on iPhone.
