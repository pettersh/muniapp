# Implementation Plan: Deployable skeleton

**Branch**: none, work on `main` (ADR-017) | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/001-deployable-skeleton/spec.md`

## Summary

Build the smallest Muni that can be installed, deployed, kept running and restored:

- **The app**: one container image with a Hono server on Node.js 24 that serves a bilingual React placeholder page, `/health` and `/api/version`. It stores a start record in SQLite.
- **Backup**: Litestream continuously replicates the database to Blob Storage, using the app's managed identity.
- **One writer**: a writer lease on a blob (ADR-022) makes sure only one instance writes at a time, also while Container Apps runs the old and new versions side by side during a deployment ([research R1](research.md#r1-two-copies-of-the-app-can-run-at-once-during-a-deployment)).
- **Infrastructure**: a Bicep template at resource group scope, deployed by one Bash deploy command, `infra/deploy.sh`.
- **Pipeline**: one GitHub Actions workflow builds and tests every push to `main`, deploys the pushes that change what runs with that command, and publishes each healthy deployment as a release (ADR-021).

## Technical Context

**Language/Version**: TypeScript 5 on Node.js 24 LTS (`engines: >=22`); Bash for the deploy command; Bicep for infrastructure

**Primary Dependencies**:

- **Server**: Hono with `@hono/node-server`, `better-sqlite3`, Drizzle ORM and drizzle-kit, `@azure/storage-blob` and `@azure/identity` (writer lease), pino, OpenTelemetry Node SDK with the Azure Monitor and OTLP exporters
- **Web app**: React, Vite, i18next and react-i18next
- **Shared**: Zod
- **In the image**: Litestream v0.5.20

**Storage**: SQLite on the container's local disk, replicated by Litestream to Azure Blob Storage (container `litestream`), with 30 days of history

**Testing**: Vitest (unit and integration), `vitest-axe` (accessibility), Azurite for Blob Storage in integration tests, shellcheck, `az bicep build` with the Bicep linter

**Target Platform**: Linux container on Azure Container Apps (consumption plan, 0–1 replicas), also runnable with Docker anywhere (HO-08); the web page in Safari on iOS 17+ and Chrome on Android 10+

**Project Type**: Web service with a static single-page app, in a pnpm monorepo

**Performance Goals**: first page after scale to zero within 10 s (SC-005); a deployment interrupts service for typically under 30 s and never more than 60 s (SC-006); push to live within 15 min (SC-002)

**Constraints**:

- **One writer**: at most one instance writes the database or runs Litestream.
- **Data loss**: at most 10 s of changes lost after a crash (FR-013).
- **Privacy**: no personal data or secrets in logs.
- **Cost**: idle cost under NOK 100 per month.
- **Logs**: 100 MB per day, kept 30 days.

**Scale/Scope**: one installation per operator, under 20 users; this feature has no user data

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Status | How this plan meets it |
| --- | --- | --- |
| I. Requirements and ADRs | Pass | The spec names its 21 requirement IDs. Relies on ADR-002, 003, 004, 006, 010, 013, 014, 015, 016, 019, 020. The open framework choice in ADR-006 is settled here as Hono ([R9](research.md#r9-server-framework)). The writer lease is decided in ADR-022. |
| II. The server decides access | Pass (nothing to protect yet) | No user data and no sign-in in this feature. The only endpoints are read-only and public: the page, `/health`, `/api/version`. The access layer comes in feature 2. |
| III. Offline first | Pass with stated reason | The placeholder page has no user features to use offline. The service worker comes with lists and tasks in feature 3 (PWA-02), as the roadmap orders. |
| IV. One contract | Pass | The response shapes of `/health` and `/api/version` are Zod schemas in `packages/shared`. The server validates its own output with them in tests, and the web app parses with them. |
| V. Accessible | Pass | The placeholder page is checked with axe in tests: language attribute, heading, contrast in light and dark mode. Keyboard and screen reader: the page has no interactive controls; its content is a heading and text. |
| VI. Privacy and secrets | Pass | No secrets exist in this feature: Litestream and the app use a managed identity, and shared key access is disabled on storage. pino redacts headers and logs no bodies, query strings or IP addresses. `.env.example` is updated with the new variables, and the storage account key variable is removed. |
| VII. Simple and cheap | Pass | Resources are exactly those listed in ADR-021 (Key Vault created empty). Litestream runs inside the one container. No new service. |
| VIII. Two languages | Pass | All page text comes from `packages/shared/src/i18n/{nb,en}.json`. A test fails if a key is missing in either language. |
| Workflow | Pass | Work on `main`. `pnpm lint`, `pnpm build` and `pnpm test` run in CI and must pass before deployment. |

**Post-design re-check (after Phase 1)**: unchanged, all pass. The contracts add no endpoint that changes data from outside, and no secret.

## Project Structure

### Documentation (this feature)

```text
specs/001-deployable-skeleton/
├── plan.md              # This file
├── research.md          # Phase 0: decisions and sources
├── data-model.md        # Phase 1: start record, writer lease, settings, release
├── quickstart.md        # Phase 1: how to prove the feature works
├── contracts/
│   ├── http-api.md          # GET /, /health, /api/version
│   ├── deploy-command.md    # infra/deploy.sh
│   ├── settings-file.md     # installation settings file
│   ├── runtime-config.md    # environment variables of the container
│   └── release.md           # version format, tags, notes, Upgrade-Note trailer
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
apps/
├── server/
│   ├── src/
│   │   ├── main.ts               # start sequence: telemetry → lease → restore → migrate → replicate → listen
│   │   ├── app.ts                # Hono routes: static web app, /health, /api/version
│   │   ├── config.ts             # reads and validates environment variables
│   │   ├── telemetry.ts          # OpenTelemetry setup, exporter chosen by config
│   │   ├── logger.ts             # pino with redaction and correlation ID
│   │   ├── db/
│   │   │   ├── client.ts         # better-sqlite3 + Drizzle, WAL, busy_timeout
│   │   │   ├── schema.ts         # start_records
│   │   │   └── migrate.ts
│   │   ├── storage/
│   │   │   ├── writer-lease.ts   # acquire, renew, take over, hand over, release
│   │   │   └── litestream.ts     # restore and replicate as child processes
│   │   └── health.ts             # restored + writable + lease held
│   ├── drizzle/                  # generated migrations
│   ├── litestream.yml.template
│   ├── tests/
│   │   ├── unit/
│   │   └── integration/          # against Azurite: handover, restore, unreachable backup
│   └── package.json
└── web/
    ├── src/
    │   ├── main.tsx
    │   ├── placeholder-page.tsx
    │   └── i18n.ts
    ├── tests/
    ├── index.html
    └── package.json
packages/
└── shared/
    ├── src/
    │   ├── api/                  # Zod schemas: health, version
    │   └── i18n/                 # nb.json, en.json
    └── package.json
infra/
├── main.bicep                    # resource group scope
├── modules/                      # monitoring, storage, identity, key-vault, container-app, budget
├── deploy.sh                     # the one deploy command
├── restore.sh                    # point-in-time restore
├── lib/settings.sh               # settings file validation
├── tests/                        # bats tests for settings and deploy arguments
├── settings.example.json
└── README.md
scripts/
├── release/                      # next-version.sh, release-notes.sh
└── tests/                        # bats tests for the release scripts
.github/workflows/main.yml        # ci → image → deploy → release
Dockerfile                        # multi-stage: build web + server, add Litestream
compose.yaml                      # app + Azurite for local testing
.dockerignore
.env.example                      # updated
docs/deployment.md                # filled in with real commands
```

**Structure Decision**: use the existing pnpm workspace layout from ADR-013 (`apps/server`, `apps/web`, `packages/shared`), with infrastructure in `infra/` (ADR-021). The Dockerfile sits at the repository root because the image is built from all three packages.

## Design notes

### Start sequence

The server's start sequence, in `apps/server/src/main.ts`:

1. Start telemetry and the logger.
2. Acquire the writer lease. If another instance holds it, take it over and wait for the handover to complete, at most 45 s ([R1](research.md#r1-two-copies-of-the-app-can-run-at-once-during-a-deployment)).
3. Restore the database with `litestream restore -if-replica-exists`. A non-zero exit stops the process (FR-015).
4. Run the migrations.
5. Start `litestream replicate` as a child process.
6. Write a start record.
7. Listen. `/health` reports ready.

On SIGTERM it stops accepting requests, stops Litestream (which makes a final sync), releases the lease, and exits.

If it loses the lease while running, it goes into **drained** mode: it stops writes, stops Litestream, and marks the handover as complete. `/health` then reports not ready, and reports not alive once it has been drained for 60 s and no other instance holds the lease, so the platform restarts it and it takes the free lease. An instance of an older revision never takes the lease over from a newer one ([ADR-022](../../docs/adr/0022-single-writer-with-a-blob-lease-and-revision-order.md), [research R23](research.md#r23-a-takeover-by-an-older-revision)).

### Probes

| Probe | Path | Settings |
| --- | --- | --- |
| Startup | `/health` | period 2 s, failure threshold 30 (60 s) |
| Readiness | `/health` | period 5 s |
| Liveness | `/health?probe=live` | period 10 s, failure threshold 3 |

`terminationGracePeriodSeconds` is 60.

### Azure resources

All created by `infra/main.bicep`, all in the location from the settings file:

- **Log Analytics** (100 MB per day, 30 days) and **Application Insights**
- **Storage account**: Blob only, container `litestream`, TLS 1.2, no public access, no shared key
- **User-assigned managed identity**, with *Storage Blob Data Contributor* on the storage account and *Key Vault Secrets User* on Key Vault
- **Key Vault**: RBAC mode, soft delete, empty
- **Container Apps environment** (consumption)
- **Container app**: 0–1 replicas, external ingress on port 8080, HTTPS only. Environment variables come from [runtime-config.md](contracts/runtime-config.md).
- **Budget** on the resource group, with the amount and recipient from the settings file

The reminder job (feature 6) and the alerts (feature 8) are not part of this feature.

### Roles

| Identity | Roles | Scope |
| --- | --- | --- |
| Pipeline deploy identity | Contributor, and Role Based Access Control Administrator limited to the two roles below ([research R22](research.md#r22-the-deploy-identitys-rights)) | the main installation's resource group |
| App's managed identity | Storage Blob Data Contributor | the storage account |
| App's managed identity | Key Vault Secrets User | Key Vault |
| Operator | their own | for their own installation |

## Complexity Tracking

No principle is violated. One addition goes beyond what the ADRs describe, and is recorded here:

| Addition | Why needed | Simpler alternative rejected because |
| --- | --- | --- |
| Writer lease with handover (`writer-lease.ts`) | Container Apps runs the old and new versions at the same time during a deployment, and Litestream has no lock for Azure. Two writers would corrupt the backup ([R1](research.md#r1-two-copies-of-the-app-can-run-at-once-during-a-deployment)). | Deactivating the old version first gives an outage on every deployment and does not cover platform maintenance. Waiting for the old lease to expire deadlocks. |

Every later feature that writes data depends on the writer lease, so it is decided in [ADR-022](../../docs/adr/0020-single-writer-with-a-blob-lease.md).

## Open points for later features

- **Feature 2 (sign-in)** adds the first Key Vault secret references. A missing secret makes the revision fail to provision ([R8](research.md#r8-key-vault-references)), so the deploy command must check that the secrets exist before it references them.
- **Cold start** must be measured after the first deployment. If it misses 10 s, an Azure container registry needs an ADR ([R16](research.md#r16-cold-start-sc-005)).
- **The budget amount** is in the subscription's billing currency. The settings file takes the amount, and the guide tells operators billed in another currency than NOK to convert it.
