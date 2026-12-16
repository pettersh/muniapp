# ADR-028: Reading cost from Azure with the app's identity

- **Status:** Accepted
- **Date:** 2026-12-16

## Context

The administrator decides requests to join with decision support (AD-14, ADR-027), and the Usage and health page shows the installation's health (AD-12). Both should show the month's cost against the budget, so that the administrator can see whether one more user, or a problem, costs money ([feature 8 spec](../../specs/010-install-monitoring-alerts/spec.md), clarification of 2026-12-16).

Only Azure knows the cost. Until now the app has called no Azure management API: it uses its managed identity only for Blob Storage and Key Vault. Each installation already has a monthly budget on its resource group, which emails the operator (HO-06).

## Decision

- The app reads its own installation's budget resource, which holds the month's cost so far, the forecast for the month and the budget's amount, with its user-assigned managed identity.
- The identity gets the built-in role **Cost Management Reader** on the installation's resource group, assigned by the Bicep template, and no other role for this.
- The budget gets a notification on the forecast at 100%, which makes Azure give the forecast, and also emails the operator.
- The server reads the budget at start and every 6 hours, in a timer, and keeps the last reading in memory. Pages and requests show the kept reading, so Azure is never called while a user waits.
- The deploy identity's role assignment condition gains Cost Management Reader, so that the template may assign it. Existing installations add it by hand before updating.
- An installation without the budget's ID, or without the role, works as before, and shows the cost as not available.

## Consequences

- The administrator sees cost against the budget in Muni, without opening Azure.
- Muni depends on one more Azure API. If it changes or fails, only the cost figure is affected.
- The deploy identity may assign three roles instead of two, still only to service principals and managed identities, on its own resource group.
- Cost in Azure is late, from 8 hours to 3 days depending on the subscription type, so the figure is "so far", not live. Some subscription types have no cost data at all.
- The way the app reads cost must be kept in step with Azure's budget API version.

## Alternatives considered

- **Show no cost in Muni**: the decision support would lack what AD-14 asks for, and the operator would have to compare figures in Azure by hand.
- **The Cost Management query and forecast APIs**: two requests with bodies and dates for figures the budget already holds, and limits per tenant.
- **Billing Reader or Reader on the resource group**: broader than needed. Reader does not even include cost data.
- **The operator typing the cost into settings**: never current.
