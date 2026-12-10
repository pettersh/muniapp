# ADR-023: Hosting on Azure Container Apps with one replica always running

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

ADR-002 runs the server in one container on Azure Container Apps with a minimum of 0 and a maximum of 1 replica, so that it sleeps when nobody uses the app and stays within the monthly free grant. It expected a cold start of a few seconds.

Measured on the main installation, the first request after the app has scaled to zero takes 24–29 seconds (feature 1, quickstart Q7). About 17 seconds of it are Container Apps scheduling a replica and pulling the image, which the app cannot change. Shorter probe periods saved about 4 seconds. A container registry in Azure would save at most part of the 5-second pull. The app scales to zero after about 5 minutes without requests, so nearly every time someone opens it, they wait. The app must feel fast.

Prices for Norway East (Azure retail prices, December 2026, about NOK 9.8 per USD): vCPU NOK 0.000236 per second active and NOK 0.0000294 idle, memory NOK 0.0000294 per GiB-second, after a monthly free grant of 180,000 vCPU-seconds and 360,000 GiB-seconds per subscription. A replica is billed at the idle rate while it uses under 0.01 vCPU and receives under 1,000 bytes per second.

## Decision

The whole server runs in one container on Azure Container Apps, with consumption-based billing and **a minimum of 1 and a maximum of 1 replica**. The container serves the web app, the API and the real-time updates.

The rest of ADR-002 is unchanged.

## Consequences

- No cold start in normal use: the first request after a pause is answered like any other. A cold start only happens after a restart or a deployment, and the deployment pause is covered by its own target (feature 1, SC-006).
- The app costs money also when nobody uses it. With the smallest size (0.25 vCPU, 0.5 GiB), a month of one replica is 657,000 vCPU-seconds and 1,314,000 GiB-seconds. After the free grant, that is about NOK 42 a month if the replica is idle all the time, and about NOK 140 if it is active all the time. With 4–20 users it is idle almost all the time, so the expected cost is NOK 40–60 a month. That is within OS-07 (under NOK 100), but no longer within the free grant.
- The budget alert is raised from NOK 50 to NOK 100 per month, the same as OS-07, so that the normal cost does not set off the 80 % alert (HO-06).
- Watch the real cost in Cost Management (feature 1, SC-010). If it is well above NOK 60, for example because Litestream or telemetry keep the replica from counting as idle, fall back to a scale rule that keeps the replica only during the day, and write a new ADR.
- Other apps in the same subscription share the free grant, so an installation in a busy subscription costs more.
- Reminders still use a scheduled job that wakes the server (ADR-005). With the server always running, that job could later be replaced by a timer in the server. That would be a new ADR.
- Offline support (ADR-011) still matters: it makes the app open at once also when the server restarts or the network is slow.

## Alternatives considered

- **Keep scaling to zero, and relax the cold-start target to about 30 seconds.** Free, but nearly every visit would start with a long wait.
- **Keep one replica only during the day**, with a time-based scale rule (for example 06–24). NOK 30–90 a month, but the first visit at night waits, and the schedule is one more thing to explain. Kept as the fallback.
- **A container registry in Azure.** About NOK 50 a month for a few seconds less of the 24, still far from fast.
- **Other hosting that is always on**, for example App Service B1. About NOK 130 a month for the same result, and a larger change.
- **Offline support alone** (ADR-011). Hides the wait once the app is installed, but it is a later feature, and the first visit in a browser and sign-in would still wait.
