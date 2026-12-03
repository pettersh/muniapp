# ADR-014: Monitoring with OpenTelemetry and Application Insights

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

Errors users run into must be detectable and debuggable, without personal data in the logs and within the budget.

## Decision

- The server uses OpenTelemetry and sends logs, traces and metrics to Application Insights.
- The app sends unexpected errors to a dedicated endpoint on the server.
- Log Analytics has a daily cap of 100 MB and 30 days of retention.
- The administrator gets an email alert when Litestream or the reminder job fails, or when the error rate rises sharply.
- No external uptime tests are set up.

## Consequences

- The data volume stays within the free 5 GB per month.
- Others who run the app can send the data to another tool without code changes.
- Without uptime tests the container can sleep. Downtime is detected by the error alerts instead.

## Alternatives considered

Sentry for errors from the app was considered, but adds a service. Logs alone, without traces and metrics, gave too little insight into cold starts, sync and reminders.
