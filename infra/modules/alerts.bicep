// Health alerts by email (feature 8, FR-017 to FR-022; ADR-028). One action group and four log search rules
// over the AppMetrics table, where the server's measurements land (apps/server/src/telemetry/metrics.ts).
// The limits match packages/shared/src/api/health.ts; infra/tests/alert-limits.bats checks that they do.
// Stateful rules (autoMitigate): one email when a problem starts, one when it clears, none in between.

@description('Azure region, for the rules.')
param location string

@description('Short environment name, such as prod.')
param environmentName string

@description('Log Analytics workspace ID, from the monitoring module.')
param workspaceId string

@description('Gets the health alerts.')
param alertEmail string

param tags object = {}

var docs = 'See the Usage and health page, then the AppTraces table in the workspace. More: docs/deployment.md#alerts.'
var base = 'AppMetrics | where Name startswith "muni."'

var rules = [
  {
    key: 'backup'
    title: 'backups are behind'
    description: 'The copies in Blob Storage are more than 15 minutes behind, or every copy fails. Look at "component: litestream" in AppTraces. ${docs}'
    severity: 1
    frequency: 'PT15M'
    window: 'PT15M'
    column: 'problem'
    operator: 'GreaterThan'
    threshold: 0
    query: '${base} | summarize lag = maxif(Max, Name == "muni.backup.lag"), errors = sumif(Sum, Name == "muni.backup.errors"), copies = sumif(Sum, Name == "muni.backup.copies") | extend problem = iff(lag > 900 or (errors > 0 and copies == 0), 1, 0)'
  }
  {
    key: 'reminders-late'
    title: 'reminders are late'
    description: 'A reminder was sent more than 5 minutes late, or missed. Look at "component: reminders" in AppTraces. ${docs}'
    severity: 2
    frequency: 'PT15M'
    window: 'PT15M'
    column: 'late'
    operator: 'GreaterThan'
    threshold: 0
    query: '${base} | summarize late = sumif(Sum, Name == "muni.reminders.late")'
  }
  {
    key: 'reminders-check'
    title: 'reminders are not checked'
    description: 'The server has not checked for due reminders in the last 10 minutes, or has stopped sending measurements. Look at "component: reminders" in AppTraces. ${docs}'
    severity: 1
    frequency: 'PT5M'
    window: 'PT10M'
    column: 'checks'
    operator: 'LessThan'
    threshold: 1
    query: '${base} | summarize checks = sumif(Sum, Name == "muni.reminders.checks")'
  }
  {
    key: 'server-errors'
    title: 'server errors'
    description: 'At least 10 answers failed with a server error, and they are at least 5% of all answers. Look at the failing requests in AppRequests and AppTraces. ${docs}'
    severity: 2
    frequency: 'PT15M'
    window: 'PT15M'
    column: 'problem'
    operator: 'GreaterThan'
    threshold: 0
    query: '${base} | where Name == "muni.http.server.duration" | summarize all = sum(ItemCount), failed = sumif(ItemCount, tostring(Properties["http.response.status_class"]) == "5xx") | extend problem = iff(failed >= 10 and failed >= 0.05 * all, 1, 0)'
  }
]

resource actionGroup 'Microsoft.Insights/actionGroups@2023-01-01' = {
  name: 'ag-muni-${environmentName}'
  location: 'global'
  tags: tags
  properties: {
    groupShortName: take('muni-${environmentName}', 12)
    enabled: true
    emailReceivers: [
      {
        name: 'operator'
        emailAddress: alertEmail
        useCommonAlertSchema: true
      }
    ]
  }
}

resource alertRules 'Microsoft.Insights/scheduledQueryRules@2023-12-01' = [
  for rule in rules: {
    name: 'alert-muni-${environmentName}-${rule.key}'
    location: location
    tags: tags
    kind: 'LogAlert'
    properties: {
      displayName: 'Muni (${environmentName}): ${rule.title}'
      description: rule.description
      severity: rule.severity
      enabled: true
      autoMitigate: true
      skipQueryValidation: true
      scopes: [
        workspaceId
      ]
      evaluationFrequency: rule.frequency
      windowSize: rule.window
      criteria: {
        allOf: [
          {
            query: rule.query
            timeAggregation: 'Total'
            metricMeasureColumn: rule.column
            operator: rule.operator
            threshold: rule.threshold
            failingPeriods: {
              numberOfEvaluationPeriods: 1
              minFailingPeriodsToAlert: 1
            }
          }
        ]
      }
      actions: {
        actionGroups: [
          actionGroup.id
        ]
      }
    }
  }
]
