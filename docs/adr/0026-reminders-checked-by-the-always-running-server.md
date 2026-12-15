# ADR-026: Reminders checked by the always-running server

- **Status:** Accepted
- **Date:** 2026-12-15

## Context

ADR-005 sends reminders as web push from the server. Because the server slept when nobody used the app (ADR-002), it added a scheduled Container Apps Job that checked every 5 minutes for a due reminder, through a time stored in Blob Storage, and woke the server only when one was due (HO-04).

ADR-023 replaced sleeping with one replica that always runs, and noted that the job could then be replaced by a timer in the server. Feature 6 (reminders and push notifications) is the first feature that needs it, so the choice is made now ([feature 6 spec](../../specs/007-reminders-and-push/spec.md), Clarifications).

Requirements that apply: NO-01 (a reminder can arrive up to 5 minutes after its time), HO-04, HO-06 (NOK 100 a month), HO-08 (the same container runs elsewhere without code changes), OB-08 (alert when reminders fail), and the constitution's rule against a new service or always-on process (Principle VII).

## Decision

The server checks for due reminders itself, with a timer, at least once a minute, and sends them as web push with VAPID keys, as in ADR-005. There is no scheduled job, no wake-up endpoint, and no copy of the next reminder's time in Blob Storage. The reminders are read from the database.

Only the instance that holds the writer lease runs the timer and sends reminders (ADR-022), so two revisions during a deployment never both send. A reminder is marked as claimed before it is sent, so a restart in the middle of sending does not send it twice; a crash at that moment can lose that one notification instead.

A reminder that is due while no instance holds the lease, for example during a deployment or a restart, is sent by the next check, as long as it is at most 1 hour late. Later than that, it is not sent and the task shows it as missed. Each notification is also given a lifetime of 1 hour at the push service, so a phone that is offline does not get it later than that.

The rest of ADR-005 is unchanged: web push with VAPID keys, no Apple Developer account and no Firebase, and the phone must be online to get a reminder.

## Consequences

- No new Azure resource: the Bicep template, the deploy command and the deploy identity's roles are unchanged. The remark in ADR-021 that the template describes the reminder job no longer applies.
- No extra cost. A job every 5 minutes would run about 8,600 times a month at the active rate, since the always-running replica already uses the free grant, for an estimated NOK 5–10 a month. The check is a small query on an index, about once a minute, and does not lift the replica out of the idle rate (ADR-023).
- Reminders are more precise: checked every minute, they arrive within about a minute in normal running, well within NO-01's 5 minutes.
- HO-08 gets easier: reminders work the same on a VM, at another cloud provider or locally with Docker, with nothing outside the container.
- Reminders depend on the server running. During a deployment or restart they wait until the new instance holds the lease, normally under a minute (feature 1, SC-006). If the server is down for more than an hour, reminders due in that hour are not sent.
- There is no job that can fail, so OB-08's alert on a failed reminder job, and the same remark in ADR-014, are replaced by an alert when reminders are sent late or the server stops checking for them. OB-05 already measures reminders sent late. Both come in feature 8.
- Many reminders at the same time, for example 09:00, the time of "Tomorrow" and "Next week": the server sends a limited number at a time, and marks them in batches through the write path, so that the burst neither slows the app nor hits the push services' rate limits. At the expected size of an installation (under 20 users, section 12 of the requirements) a burst takes seconds.
- If the server ever goes back to scaling to zero, or to a replica only during the day (ADR-023's fallback), reminders would stop while it is down, and something outside the server would be needed again. That would be a new ADR.

## Alternatives considered

- **Keep the scheduled job (ADR-005).** Follows HO-04 as written, but adds a Container Apps Job to the template, a way for it to call the server securely, a copy of the next reminder's time in Blob Storage that must be kept up to date, and NOK 5–10 a month, all to wake a server that is already awake.
- **A timer that sleeps until the next reminder is due**, instead of checking every minute. Slightly more precise, but every new, changed or removed reminder, from any device, must reset it, and a missed reset means a missed reminder. A check every minute is simpler and precise enough.
- **Send every late reminder however late, or never send late ones.** Sending a reminder hours or days late teaches users to ignore notifications; never sending late ones would lose reminders at every deployment that happens at the wrong moment. One hour covers deployments, restarts and short times offline (feature 6 spec, FR-019).
