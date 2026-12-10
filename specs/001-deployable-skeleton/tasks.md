---

description: "Task list for feature 001: deployable skeleton"
---

# Tasks: Deployable skeleton

**Input**: Design documents from `specs/001-deployable-skeleton/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: Included where the plan, ADR-020 or the constitution require them:

- the writer lease and restore, tested against Azurite (ADR-020)
- translation keys present in both languages (principle VIII)
- accessibility of the page (principle V)
- the shared response schemas (principle IV)
- validation in the deploy command and the release scripts
- privacy of the logs (OB-02)

**Organization**: Tasks are grouped by user story. All three P1 stories have the same priority, so they are ordered by what each needs first: data safety (US3), then the installation (US1), then the pipeline (US2). That way nothing reaches Azure before the writer lease exists.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story the task belongs to (US1–US5 in [spec.md](spec.md))

## Path Conventions

pnpm monorepo, as set out in the plan's Project Structure:

- `apps/server/`, `apps/web/` and `packages/shared/`
- `infra/`, `.github/workflows/` and `scripts/`
- the `Dockerfile` at the repository root

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Workspace, tooling and empty packages, so that `pnpm lint`, `pnpm build` and `pnpm test` run.

- [X] T001 Add root tooling. In `package.json`, add the devDependencies `typescript`, `vitest`, `eslint`, `typescript-eslint`, `eslint-plugin-jsx-a11y`, `prettier`, `bats` and `testcontainers`, and the scripts `format`, `test:integration` (`pnpm -r test:integration`) and `test:infra` (`bats infra/tests scripts/tests`). Create `tsconfig.base.json` (strict, ES2023, `module`/`moduleResolution` NodeNext).
- [X] T002 [P] Create `eslint.config.js`: a flat config with typescript-eslint for all packages, and `eslint-plugin-jsx-a11y` for `apps/web/**`. Create `.prettierrc.json` and `.prettierignore`, matching `.editorconfig`.
- [X] T003 [P] Create the package `@muni/shared`:
  - `packages/shared/package.json`, with dependency `zod` and scripts `build`, `test` and `lint`
  - `packages/shared/tsconfig.json`
  - `packages/shared/src/index.ts`
  - `packages/shared/vitest.config.ts`
- [X] T004 [P] Create the package `@muni/server`:
  - `apps/server/package.json`:
    - dependencies `hono`, `@hono/node-server`, `better-sqlite3`, `drizzle-orm`, `pino`, `zod`, `@azure/storage-blob`, `@azure/identity`, `@muni/shared` (workspace)
    - devDependencies `drizzle-kit`, `tsx`, `@types/better-sqlite3`
    - scripts `dev` (`tsx watch src/main.ts`), `build` (`tsc`), `start`, `test`, `test:integration`, `lint`, `db:generate`
  - `apps/server/tsconfig.json`
  - `apps/server/vitest.config.ts`, with the integration tests in a separate project
- [X] T005 [P] Create the package `@muni/web`:
  - `apps/web/package.json`:
    - dependencies `react`, `react-dom`, `i18next`, `react-i18next`, `@muni/shared`
    - devDependencies `vite`, `@vitejs/plugin-react`, `jsdom`, `@testing-library/react`, `vitest-axe`
  - `apps/web/tsconfig.json`
  - `apps/web/vite.config.ts`, which proxies `/api` and `/health` to `http://localhost:8080`
  - `apps/web/index.html`
- [X] T006 [P] Update `.gitignore`. Add `infra/settings*.json` with the exception `!infra/settings.example.json` (contracts/settings-file.md), and `apps/server/.bin/`. `data/` is already ignored.
- [X] T007 [P] Update `.env.example` to follow [contracts/runtime-config.md](contracts/runtime-config.md):
  - remove `LITESTREAM_AZURE_ACCOUNT_NAME`, `LITESTREAM_AZURE_ACCOUNT_KEY` and `LITESTREAM_AZURE_CONTAINER`
  - add `PORT`, `APP_VERSION`, `DATABASE_PATH`, `BACKUP_MODE=none`, `AZURE_STORAGE_ACCOUNT`, `AZURE_STORAGE_CONTAINER`, `AZURE_STORAGE_ENDPOINT`, `AZURE_STORAGE_ACCOUNT_KEY`, `AZURE_CLIENT_ID`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_SERVICE_NAME` and `LOG_LEVEL`
  - keep the sign-in, push and access variables, which later features need
- [X] T008 Run `pnpm install`, then check that `pnpm lint`, `pnpm build` and `pnpm test` all run and pass with the empty packages. Commit the updated `pnpm-lock.yaml`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: A working app without backup (`BACKUP_MODE=none`): the shared contract, the server, the placeholder page and the container image. Every user story builds on this.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T009 [P] Create the Zod schemas `versionResponse` (in `packages/shared/src/api/version.ts`) and `healthResponse` (in `packages/shared/src/api/health.ts`), following [contracts/http-api.md](contracts/http-api.md): `status` is one of `ok`, `starting`, `drained`, and the four boolean checks. Export both from `packages/shared/src/index.ts`.
- [X] T010 [P] Create the translation files `packages/shared/src/i18n/nb.json` and `packages/shared/src/i18n/en.json`, with the keys `app.name`, `placeholder.comingSoon` and `placeholder.version` (with a `{{version}}` placeholder). Export them with the supported language list from `packages/shared/src/i18n/index.ts`.
- [X] T011 [P] Write the tests for the shared package:
  - `packages/shared/tests/i18n.test.ts`: `nb` and `en` have exactly the same keys, and no value is empty (principle VIII)
  - `packages/shared/tests/api-schemas.test.ts`: valid and invalid examples from contracts/http-api.md
- [X] T012 [P] Implement `apps/server/src/config.ts`. It parses and validates every variable in [contracts/runtime-config.md](contracts/runtime-config.md) with Zod, applies the defaults, and requires `AZURE_STORAGE_ACCOUNT` when `BACKUP_MODE=azure`. On a missing or invalid variable it stops with a clear message that does not include any values. Add tests in `apps/server/tests/unit/config.test.ts`.
- [X] T013 [P] Implement `apps/server/src/logger.ts` with pino, writing JSON to stdout at the level `LOG_LEVEL`.
  - Redact the `authorization`, `cookie` and `set-cookie` headers.
  - The request log records only the method, the route pattern (not the raw URL or query string), the status and the duration. Never client IP addresses or request bodies (OB-02).
- [X] T014 Create the database schema. In `apps/server/src/db/schema.ts`, define the table `start_records`, following data-model.md `StartRecord.id`, `StartRecord.started_at`, `StartRecord.app_version` and `StartRecord.revision`. Add `apps/server/drizzle.config.ts`, then generate the first migration into `apps/server/drizzle/` with `pnpm --filter @muni/server db:generate`.
- [X] T015 Implement `apps/server/src/db/client.ts`, which opens better-sqlite3 at `DATABASE_PATH` (creating the folder if needed) with `journal_mode=WAL` and `busy_timeout=5000` ([research R10](research.md#r10-database-driver-and-migrations)). Implement `apps/server/src/db/migrate.ts`, which runs the Drizzle migrations.
- [X] T016 Implement `apps/server/src/db/write-gate.ts`, the single path for all database writes (ADR-020). It takes a function that reports whether this instance may write, and throws `WriteNotAllowedError` when it may not. With `BACKUP_MODE=none` it always allows writes. Add tests in `apps/server/tests/unit/write-gate.test.ts`.
- [X] T017 Implement `apps/server/src/db/start-records.ts`. `insertStartRecord(version, revision)` writes through the write gate. It sets data-model.md `StartRecord.id` with `crypto.randomUUID()` and `StartRecord.started_at` as UTC ISO 8601, and narrows `StartRecord.app_version` by rejecting an empty string. Add `listStartRecords()`, with tests in `apps/server/tests/unit/start-records.test.ts` against a temporary database file.
- [X] T018 Implement `apps/server/src/health.ts`. It holds the state (`starting`, `ok` or `drained`) and the checks `restored`, `writable`, `writerLease` and `replicating`. `writable` is tested with `BEGIN IMMEDIATE; ROLLBACK`. With `BACKUP_MODE=none`, `writerLease` and `replicating` are always true. It exposes `readiness()` and `liveness()` results that follow [contracts/http-api.md](contracts/http-api.md).
- [X] T019 Implement `apps/server/src/app.ts`, the Hono app:
  - middleware that sets `x-correlation-id` on every response (a UUID for now; US5 replaces it with the trace ID)
  - `GET /api/version` and `GET /health`, with `?probe=live` for liveness
  - the web app's `dist` folder (path from config, default `../web/dist`) served as static files: `/assets/*` with immutable cache headers, `index.html` with `no-cache`, and an SPA fallback for paths without a file extension
- [X] T020 Write `apps/server/tests/unit/app.test.ts`:
  - every response of `/api/version` and `/health` parses with the shared schemas from T009
  - `/health` returns `503` while starting
  - every response has `x-correlation-id`
- [X] T021 Implement `apps/server/src/main.ts` for `BACKUP_MODE=none`: load config → create logger → open the database → migrate → insert a start record → listen on `PORT` → set health to `ok`. On SIGTERM or SIGINT: set the state to `starting`, close the server, close the database, and exit 0.
- [X] T022 [P] Implement `apps/web/src/i18n.ts`: initialize i18next with the shared `nb` and `en` resources. `navigator.languages` values starting with `nb`, `nn` or `no` map to `nb`, everything else to `en`. Set `document.documentElement.lang` to the chosen language.
- [X] T023 [P] Implement the placeholder page in `apps/web/src/placeholder-page.tsx` and `apps/web/src/main.tsx`:
  - an `h1` with the app name, the coming-soon text, and the version
  - the version is fetched from `/api/version` and parsed with the shared `versionResponse` schema, with a translated fallback while loading
  - styles in `apps/web/src/styles.css` with `prefers-color-scheme` light and dark (NF-17), with contrast of at least 4.5:1 in both
  - text that follows the system text size (rem units, NF-15)
- [X] T024 [P] Write `apps/web/tests/placeholder-page.test.tsx`:
  - the page renders in Bokmål and in English depending on the preferred language
  - `lang` is set
  - `vitest-axe` finds no violations
  - it shows the version from a mocked `/api/version`
- [X] T025 Create the `Dockerfile` (multi-stage) and `.dockerignore` at the repository root ([research R16](research.md#r16-cold-start-sc-005)):
  - **Build stage** on `node:24-slim`: corepack, `pnpm install --frozen-lockfile`, then build shared, web and server.
  - **Runtime stage** on `node:24-slim`: production dependencies only (`pnpm deploy --prod`), the web `dist`, and the server `dist` with its `drizzle/` folder.
  - Create `/data` and give the non-root runtime user ownership of it, then run as that user. `EXPOSE 8080`, `CMD ["node", "dist/main.js"]`.
  - Then build it, run it with `BACKUP_MODE=none`, and check that `/health` is `200` and the page loads.

**Checkpoint**: the app runs locally and in a container, without backup.

---

## Phase 3: User Story 3 - Data survives restarts, deployments and disasters (Priority: P1)

**Goal**: The database is restored before start, replicated continuously, written by exactly one instance at a time (ADR-020), and can be restored to any point in the last 30 days.

**Independent Test**: [quickstart](quickstart.md) Q3 and Q4 locally against Azurite: restarts keep the start records, an unreachable Azurite stops the start, and two instances hand over without two writers.

### Tests for User Story 3

- [X] T026 [P] [US3] Create `apps/server/tests/integration/setup/azurite.ts`. It starts `mcr.microsoft.com/azure-storage/azurite` (blob only) with `testcontainers`, creates a fresh blob container per test, and returns the connection settings: endpoint, the account `devstoreaccount1`, and Azurite's published development key.
- [X] T027 [P] [US3] Write `apps/server/tests/integration/writer-lease.test.ts`, with shortened timings passed as options. It covers:
  - acquiring a free lease
  - a takeover, which sets data-model.md `WriterLease.state` to `handover` and `WriterLease.previous_holder` to the old `WriterLease.holder`
  - the old holder detecting the loss on its next renewal and setting `released`
  - the new holder waiting for `released`, and proceeding after the handover timeout when it never comes
  - at no time both instances reporting that they hold the lease
- [X] T028 [P] [US3] Write `apps/server/tests/integration/restore.test.ts`, which runs the Litestream wrapper against Azurite. It covers:
  - an empty container: start with an empty database
  - an existing backup: rows are restored
  - Azurite stopped: restore throws (FR-015)
  - a missing container: restore throws
- [X] T029 [P] [US3] Write `apps/server/tests/integration/handover.test.ts` ([quickstart](quickstart.md) Q4). It starts the built server twice as child processes with `BACKUP_MODE=azure` against Azurite, the second while the first runs. It checks that:
  - the first reports `drained` before the second reports `restored`
  - the second has every start record the first wrote
  - the two never both report `writerLease: true` from `/health`

### Implementation for User Story 3

- [X] T030 [US3] Create `apps/server/scripts/install-litestream.sh`. It downloads Litestream v0.5.20 for linux `amd64` or `arm64` into `apps/server/.bin/litestream`, checks the SHA-256 against checksums pinned in the script, and does nothing if the right version is already there. Call it from a `pretest:integration` script in `apps/server/package.json`.
- [X] T031 [US3] Create `apps/server/litestream.yml.template`: one database at `${DATABASE_PATH}`, replica `type: abs` with `path: db` (unless T039 introduces the backup pointer), and `account-name`, `bucket` and `endpoint` from environment variables, and `account-key` only when `AZURE_STORAGE_ACCOUNT_KEY` is set. Root settings: `snapshot.interval: 24h` and `snapshot.retention: 720h` ([research R4](research.md#r4-history-and-point-in-time-restore)). The server renders it to a temporary file at start.
- [X] T032 [US3] Implement `apps/server/src/storage/blob.ts`, a factory for `BlobServiceClient`:
  - the endpoint is `AZURE_STORAGE_ENDPOINT`, or `https://<account>.blob.core.windows.net`
  - the credential is `StorageSharedKeyCredential` when `AZURE_STORAGE_ACCOUNT_KEY` is set (Azurite only), otherwise `DefaultAzureCredential` with `managedIdentityClientId` set to `AZURE_CLIENT_ID`
- [X] T033 [US3] Implement `apps/server/src/storage/writer-lease.ts`, following data-model.md `WriterLease` and the state diagram there, on the blob `writer.lock` in the backup container.
  - **Metadata**: maintain `WriterLease.holder` (a new UUID per start), `WriterLease.holder_version`, `WriterLease.state`, `WriterLease.previous_holder` and `WriterLease.updated_at`.
  - **Timings**: 15 s lease, renewal every 5 s, 45 s handover timeout, 60 s liveness window. All injectable for tests.
  - **API**: `acquire()` (with takeover and handover wait), `onLost(callback)`, `markReleased()`, `release()`, `isHeld()`, and `othersHoldSince()` for the liveness rule.
  - Failing to reach the blob in `acquire()` throws.
- [X] T034 [US3] Implement `apps/server/src/storage/litestream.ts`:
  - `restore()` runs `litestream restore -if-replica-exists -config <file> <DATABASE_PATH>` and throws on a non-zero exit ([research R3](research.md#r3-restore-on-start-and-an-unreachable-backup))
  - `startReplicating()` spawns `litestream replicate -config <file>` as a child and logs its output through the logger
  - `stop()` sends SIGTERM and waits up to 35 s for the exit
  - `isRunning()`
  - the binary path comes from config: `/usr/local/bin/litestream` in the image, `apps/server/.bin/litestream` in tests
- [X] T035 [US3] Extend `apps/server/src/main.ts` for `BACKUP_MODE=azure`, following the start sequence in [plan.md](plan.md#start-sequence):
  - **Start**: acquire the writer lease → restore → migrate → start replicating → insert a start record → listen → set health to `ok`.
  - **Lease lost**: enter drained mode: the write gate denies writes, Litestream stops, `markReleased()`, and health becomes `drained`.
  - **SIGTERM**: stop accepting requests → stop Litestream → `release()` → exit 0.
  - Any failure before listening exits non-zero.
- [X] T036 [US3] Extend `apps/server/src/health.ts` with the liveness rule from [contracts/http-api.md](contracts/http-api.md): `?probe=live` returns `503` only when drained and no other instance has held the lease for 60 s.
- [X] T037 [US3] Update the `Dockerfile` to download Litestream v0.5.20 to `/usr/local/bin/litestream` with a pinned checksum (the same values as T030), and copy `litestream.yml.template` into the image.
- [X] T038 [US3] Create `compose.yaml` at the repository root:
  - an `azurite` service (blob only)
  - an `app` service built from the `Dockerfile`, with `BACKUP_MODE=azure`, `AZURE_STORAGE_ENDPOINT` pointing to Azurite, and Azurite's development key
  - a named volume, not used for the database, so that a restart starts from the backup
  
  Then check [quickstart](quickstart.md) Q3: a restart keeps the start records, and with Azurite stopped the app exits without starting.
- [X] T039 [US3] **Spike**: point-in-time restore with Litestream v0.5.20 (FR-016). Verify against Azurite whether a database restored with `-timestamp` can be replicated back to the same path. If not, use a backup pointer:
  - the server reads the active replica path from a pointer blob `current-path` in the backup container (default `db`)
  - a restore writes the restored database to a new path, `db-<UTC timestamp>`, and moves the pointer
  - old paths are kept for 30 days
  
  Record the outcome in [research.md](research.md) as R19, and add the pointer to [data-model.md](data-model.md) if it is used. Write `contracts/restore-command.md` for `infra/restore.sh` (arguments, checks, exit codes), in the same form as [contracts/deploy-command.md](contracts/deploy-command.md).
- [X] T040 [US3] Implement `infra/restore.sh --settings <file> --timestamp <RFC3339>`, following the outcome of T039. It needs `az`, `jq` and a Litestream binary (downloaded like T030). It checks the settings (reusing `infra/lib/settings.sh` from T048) and that the signed-in user has *Storage Blob Data Contributor*. It restores, then restarts the app's active revision. Add the restore steps to the *Roll back and restore* section in `docs/deployment.md`.

**Checkpoint**: data survives restarts and handovers locally, and the restore procedure exists.

---

## Phase 4: User Story 1 - Set up a new installation (Priority: P1) 🎯 MVP

**Goal**: An operator creates a working installation in their own tenant, subscription and resource group with one deploy command, on their own domain, with no code changes.

**Independent Test**: [quickstart](quickstart.md) Q5 against a temporary resource group. Until the pipeline exists (US2), push a locally built image `ghcr.io/pettersh/muniapp:sha-<HEAD>` by hand and deploy that version.

- [X] T041 [P] [US1] Create `infra/modules/monitoring.bicep`: a Log Analytics workspace (`PerGB2018`, `workspaceCapping.dailyQuotaGb: 0.1`, `retentionInDays: 30`, OB-09), and workspace-based Application Insights. Outputs: the workspace ID and customer ID, and the Application Insights connection string.
- [X] T042 [P] [US1] Create `infra/modules/storage.bicep`: StorageV2 with a blob container `litestream`, `minimumTlsVersion: TLS1_2`, `allowBlobPublicAccess: false` and `allowSharedKeyAccess: false` (NF-10, [research R15](research.md#r15-encryption-at-rest-nf-10)).
- [X] T043 [P] [US1] Create `infra/modules/identity.bicep`: a user-assigned managed identity. Outputs: its ID, client ID and principal ID.
- [X] T044 [P] [US1] Create `infra/modules/key-vault.bicep`: Key Vault in RBAC mode with soft delete, and the role *Key Vault Secrets User* for the app's identity. It holds no secrets ([research R8](research.md#r8-key-vault-references)). A deleted vault is kept for 90 days (soft delete), so recreating a temporary installation in a resource group with the same name gives a name conflict: the deploy command checks `az keyvault list-deleted` and passes `createMode: 'recover'` when a deleted vault with that name exists, and the guide explains how to purge it instead.
- [X] T045 [P] [US1] Create `infra/modules/budget.bicep`: a `Microsoft.Consumption/budgets` resource at resource group scope, with parameters for the amount, the start date and the recipient. A budget's start date cannot be changed after it is created, so the deploy command passes the first day of the current month only when the budget does not exist yet, and otherwise the existing budget's start date. It notifies at 80 % and 100 % of actual cost (HO-06).
- [X] T046 [US1] Create `infra/modules/container-app.bicep`, following [plan.md](plan.md#design-notes) and [contracts/runtime-config.md](contracts/runtime-config.md):
  - **Environment**: a Container Apps environment (consumption) that sends logs to the workspace.
  - **Identity and roles**: the app has the user-assigned identity, and *Storage Blob Data Contributor* on the storage account.
  - **Scale and ingress**: `minReplicas: 0`, `maxReplicas: 1`, an HTTP scale rule, and external ingress on port 8080 with `allowInsecure: false`.
  - **Probes and shutdown**: startup, readiness and liveness probes as in the plan, and `terminationGracePeriodSeconds: 60`.
  - **Environment variables**: `APP_VERSION`, `BACKUP_MODE=azure`, `AZURE_STORAGE_ACCOUNT`, `AZURE_CLIENT_ID` and `DATABASE_PATH=/data/muni.db`.
  - **Custom domain**: when a domain is given, a custom domain with `bindingType` taken from a parameter, plus a `managedCertificates` resource ([research R7](research.md#r7-first-time-setup-order-and-the-custom-domain)).
- [X] T047 [US1] Create `infra/main.bicep` at resource group scope.
  - **Parameters**: `location`, `environmentName`, `image`, `appVersion`, `customDomain`, `domainStage` (`none`, `certificate`, `bound`), `alertEmail`, `budgetAmount`, `budgetStartDate`.
  - **Contents**: all modules, and resource names derived from `environmentName`. Names that must be unique across Azure get `uniqueString(resourceGroup().id)` added: the storage account is `st` + `environmentName` + the first 8 characters of the unique string, and Key Vault is `kv-muni-` + `environmentName` + the unique string, both at most 24 characters. Otherwise two operators with the same `environmentName` would collide (SC-011).
  - **Outputs**: `url`, `fqdn`, `customDomainVerificationId`, `latestRevision`.
  - Check that `az bicep build --file infra/main.bicep` passes with no linter warnings.
- [X] T048 [P] [US1] Create `infra/lib/settings.sh`, with functions that validate a settings file using `jq`:
  - required fields and types, following data-model.md `InstallationSettings.subscriptionId`, `InstallationSettings.resourceGroup`, `InstallationSettings.location`, `InstallationSettings.environmentName`, `InstallationSettings.customDomain`, `InstallationSettings.alertEmail`, `InstallationSettings.budgetAmount` and `InstallationSettings.image`
  - unknown fields are rejected
  - `location` must be in an EU/EEA allowlist
  - the defaults from [contracts/settings-file.md](contracts/settings-file.md) are applied

  Also create `infra/settings.example.json`, with the fake values from that contract.
- [X] T049 [P] [US1] Write `infra/tests/settings.bats`: a valid example passes, and each of these fails with a clear message: a missing required field, an unknown field, a non-EU region, an invalid `environmentName`, and a negative `budgetAmount`.
- [X] T050 [US1] Implement `infra/deploy.sh`, following [contracts/deploy-command.md](contracts/deploy-command.md):
  - **Arguments**: `--settings`, `--version`, `--what-if`, `--allow-older`, `--json`.
  - **Checks 1–6, in order**. Two need specific methods:
    - the image check uses the anonymous GitHub Container Registry token API with `curl`
    - the older-release check reads the running app's `APP_VERSION` and compares `muniapp-…` versions as text
  - **Deployment**: `az deployment group create` with `budgetStartDate` computed, then the domain passes (`none` → `certificate` → `bound` as needed).
  - **Health**: wait up to 10 min for `/health` to report `200` with the requested version.
  - **Output**: the address, plus the DNS records to create when the domain is not yet bound, and exit codes 0–3.
  - Sources `infra/lib/settings.sh`.
- [X] T051 [P] [US1] Write `infra/tests/deploy-args.bats`, covering argument and checkout checks without calling Azure (with stubbed `az`):
  - a missing `--settings` or `--version` exits 1
  - a version that does not match `HEAD` exits 1
  - local changes in `infra/` exit 1
  - a `muniapp-…` version older than the stubbed running version exits 1 unless `--allow-older` is given
  - a `sha-…` version is never refused as older
- [X] T052 [US1] Update `docs/deployment.md` for operators:
  - remove *Planned* from the sections that are now built
  - use the real file names (`infra/settings.example.json`, `infra/deploy.sh`) and commands
  - say that Azure Cloud Shell has every tool needed
  - describe the DNS step with the output the deploy command prints
  - note that the budget amount is in the billing currency
  - note that a restore needs *Storage Blob Data Contributor*
- [ ] T053 [US1] Validate [quickstart](quickstart.md) Q5 in a temporary resource group in `norwayeast`: install without a domain, add the DNS records for a test hostname, deploy again with the domain, confirm HTTPS works, then delete the resource group. Time the run from the empty resource group to HTTPS on the domain, and record it against SC-001 (under 2 hours) in a *Results* section at the end of `quickstart.md`.

**Checkpoint**: an operator can install Muni from a clone with one command.

---

## Phase 5: User Story 2 - Every change to main is deployed automatically (Priority: P1)

**Goal**: Every push to `main` is built, tested, deployed to the main installation with the deploy command, and published as a release when healthy.

**Independent Test**: [quickstart](quickstart.md) Q6:

- a passing push is live and released within 15 minutes
- a failing push changes nothing
- with two quick pushes, the newest is deployed

- [X] T054 [US2] Create the `ci` job in `.github/workflows/main.yml`, which runs on every push and pull request:
  - checkout, Node.js 24, `corepack enable`, `pnpm install --frozen-lockfile`
  - `pnpm lint`, `pnpm build`, `pnpm test`, `pnpm test:integration` (Docker is available on `ubuntu-latest`) and `pnpm test:infra`
  - `az bicep build --file infra/main.bicep`
  - `shellcheck infra/*.sh infra/lib/*.sh scripts/release/*.sh apps/server/scripts/*.sh`
- [X] T055 [US2] Add the `image` job to `.github/workflows/main.yml`: it needs `ci`, runs only on push to `main`, and has `packages: write`. It builds with buildx and pushes `ghcr.io/${{ github.repository_owner }}/muniapp:sha-<full commit>` (so that a copy of the repo pushes to its own owner and does not fail), with the OCI labels `org.opencontainers.image.revision` and `org.opencontainers.image.source`.
- [X] T056 [US2] Add the `deploy` job to `.github/workflows/main.yml` ([research R14](research.md#r14-pipeline)):
  - needs `image`, `environment: production`, and `if: vars.AZURE_CLIENT_ID != ''`, so that copies of the repo without the environment skip it
  - `concurrency: { group: deploy-production, cancel-in-progress: false }` and `id-token: write`
  - `azure/login` with OIDC from `vars.AZURE_CLIENT_ID`, `vars.AZURE_TENANT_ID` and `vars.AZURE_SUBSCRIPTION_ID`
  - masks the value of `alertEmail` from `vars.INSTALLATION_SETTINGS` with `::add-mask::` before any other step, so the email address never appears in the public logs
  - writes `$RUNNER_TEMP/settings.json` from `vars.INSTALLATION_SETTINGS`, then runs `infra/deploy.sh --settings "$RUNNER_TEMP/settings.json" --version sha-${{ github.sha }} --json`
- [X] T057 [P] [US2] Create `scripts/release/next-version.sh`. It prints the next release version, following data-model.md `Release` (Version row) and [contracts/release.md](contracts/release.md): `muniapp-YYYY-MM-DD_HHmm` in UTC from the current time, with `-2`, `-3` and so on added if that tag already exists.
- [X] T058 [P] [US2] Create `scripts/release/release-notes.sh <from-tag|""> <to-ref>`. It prints Markdown release notes following [contracts/release.md](contracts/release.md):
  - *Before you update*, from `git log --format='%(trailers:key=Upgrade-Note,valueonly)'`, left out when empty
  - *Changes*, from the commit subjects
- [X] T059 [P] [US2] Write `scripts/tests/release.bats` against a temporary git repository:
  - the version format
  - a `-2` suffix on a same-minute collision
  - notes with and without `Upgrade-Note` trailers
  - the first release with no previous tag
- [X] T060 [US2] Add the `release` job to `.github/workflows/main.yml`. It needs `deploy` to succeed, and has `contents: write` and `packages: write`. It computes the version with `scripts/release/next-version.sh`, then publishes the three parts of data-model.md `Release` (Git tag, Image and GitHub release rows):
  - **Image tag**: `docker buildx imagetools create -t ghcr.io/pettersh/muniapp:<version> ghcr.io/pettersh/muniapp:sha-<commit>`
  - **Git tag**: created on the deployed commit and pushed
  - **GitHub release**: `gh release create <version> --notes-file …`, with notes from `scripts/release/release-notes.sh`
- [X] T061 [US2] Update `AGENTS.md`:
  - under *Git workflow*, require an `Upgrade-Note:` trailer on any commit whose update needs more than running the deploy command ([contracts/release.md](contracts/release.md))
  - update *Project status*: the skeleton is being built
- [X] T062 [US2] Update the *The project's main installation* section of `docs/deployment.md`:
  - the `INSTALLATION_SETTINGS` variable, which holds the JSON from contracts/settings-file.md, and that the pipeline masks `alertEmail` in the logs
  - making the package in GitHub Container Registry public after the first image, then running the failed `deploy` job again (until then both the image check and Container Apps' image pull fail)
  - optional required reviewers on `production`
  - rolling back without a build: run `infra/deploy.sh --version sha-<previous>` from a checkout of that commit (FR-010), with a warning never to roll back to code older than the database's migrations
- [ ] T063 [US2] Set up the main installation, following `docs/deployment.md`: create the resource group, the deploy identity with its federated credential and roles, and the `production` environment and its variables. After the first `image` job (or the manual push from US1), open the package `muniapp` in GitHub Container Registry, set its visibility to **Public**, and run the failed `deploy` job again: until then, both the deploy command's image check and Container Apps' image pull fail. Then validate [quickstart](quickstart.md) Q6: a passing push, a failing push, and two quick pushes. Also check that the first deploy creates both role assignments under the condition from [research R22](research.md#r22-the-deploy-identitys-rights), that a push with only documentation changes is built and tested but not deployed, and that the next push with a deployed change deploys and releases ([research R21](research.md#r21-pushes-that-change-nothing-deployed)).

**Checkpoint**: the main installation is deployed on every push to `main`, and releases appear.

---

## Phase 6: User Story 4 - Run the same app locally (Priority: P2)

**Goal**: A developer goes from a fresh clone to a running app, in development mode and from the same image as in Azure, in under 15 minutes, and can reach it from a phone.

**Independent Test**: [quickstart](quickstart.md) Q1 and Q3 on a fresh clone.

- [X] T064 [P] [US4] Make `pnpm dev` at the root run the server (`tsx watch`, with `BACKUP_MODE=none` from `.env`) and Vite together. Load `.env` with Node's `--env-file-if-exists` in the server's `dev` script. Check that `http://localhost:5173` shows the page, and that its API calls reach the server through the proxy.
- [X] T065 [US4] Update the *Local development* section of `docs/deployment.md`. Give the exact steps:
  - `corepack enable`, `pnpm install`, copy `.env`, `pnpm dev`
  - `docker compose up --build` to run the real image with Azurite (compose.yaml from T038)
  - port forwarding in VS Code to port 8080 for testing on a phone over HTTPS
  - how to run `pnpm test:integration`, which needs Docker
- [X] T066 [P] [US4] Add a short *Getting started* section to `README.md`, with links to the local development and deployment sections of `docs/deployment.md` (OS-02).
- [X] T067 [US4] Validate [quickstart](quickstart.md) Q1 from a fresh clone in a new folder, and time it against SC-008 (under 15 minutes).

**Checkpoint**: local development and the local container both work, and are documented.

---

## Phase 7: User Story 5 - See what the installation is doing, within budget (Priority: P2)

**Goal**: Structured logs and traces with a correlation ID and no personal data, vendor-neutral export, and the log cap and budget alert in place.

**Independent Test**: [quickstart](quickstart.md) Q10. The log cap and the budget are created in US1 (T041, T045); this story checks them.

- [X] T068 [US5] Implement `apps/server/src/telemetry.ts`: the OpenTelemetry `NodeSDK` with the HTTP and pino instrumentations. The exporter is chosen as in [research R11](research.md#r11-observability): Azure Monitor when `APPLICATIONINSIGHTS_CONNECTION_STRING` is set, OTLP when `OTEL_EXPORTER_OTLP_ENDPOINT` is set, otherwise none. Load it before the app with `node --import ./dist/telemetry.js dist/main.js`, in the `Dockerfile` `CMD` and the server's `start` script. Add the dependencies to `apps/server/package.json`.
- [X] T069 [US5] In `apps/server/src/app.ts`, take `x-correlation-id` from the active span's trace ID, falling back to a UUID when telemetry is off. Add it to the request's child logger as `correlation_id` (OB-01). Extend `apps/server/tests/unit/app.test.ts` to check that the header and the log field match.
- [X] T070 [P] [US5] Write `apps/server/tests/unit/logging-privacy.test.ts`. It sends a request with an email address in the query string, an `authorization` header and an `x-forwarded-for` IP, captures the log output, and checks that none of these values appear (OB-02, SC-009).
- [X] T071 [US5] In `infra/modules/container-app.bicep`:
  - pass the Application Insights connection string from `infra/modules/monitoring.bicep` as a Container App secret (taken directly from the resource, not from Key Vault) into `APPLICATIONINSIGHTS_CONNECTION_STRING`
  - set `OTEL_SERVICE_NAME=muni`
- [ ] T072 [US5] Validate [quickstart](quickstart.md) Q10 on the main installation:
  - correlated log lines in Application Insights
  - no personal data in them
  - the daily cap and retention
  - the budget amount and recipient

**Checkpoint**: all user stories work and are validated.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T073 [P] Add a secret scan with gitleaks (`gitleaks/gitleaks-action`) to the `ci` job in `.github/workflows/main.yml` (SC-009).
- [X] T074 [P] Update the READMEs with what each folder now contains and how to run it:
  - `infra/README.md`
  - `apps/server/README.md`
  - `apps/web/README.md`
  - `packages/shared/README.md`
- [ ] T075 Run the remaining quickstart scenarios on the main installation:
  - Q7: cold start after scale to zero (SC-005, under 10 s), the pause during a deployment (SC-006, under 30 s), and start records kept (SC-004)
  - Q8: point-in-time restore (SC-007)
  - Q9: other operators deploy an older release, then update (SC-011)
  - SC-010: after the main installation has run with little use for at least a week, read the resource group's cost in Cost Management and project it to a month (under NOK 100)

  Record the measurements in a *Results* section at the end of `specs/001-deployable-skeleton/quickstart.md`. If the cold start misses 10 s, add an open question to `docs/roadmap.md` that a container registry in Azure needs an ADR ([research R16](research.md#r16-cold-start-sc-005)).
- [ ] T076 Update `docs/roadmap.md`: set feature 1 to *Done*, and remove its answered open questions. Set **Status** in `specs/001-deployable-skeleton/spec.md` to *Implemented*.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies.
- **Foundational (Phase 2)**: depends on Setup. Blocks all user stories.
- **US3 (Phase 3)**: depends on Foundational.
- **US1 (Phase 4)**: depends on Foundational. T046 deploys with `BACKUP_MODE=azure`, so the installation is only safe to deploy (T053) after US3.
- **US2 (Phase 5)**: depends on US1, because the pipeline calls `infra/deploy.sh`, and on US3 for the integration tests in `ci`.
- **US4 (Phase 6)**: depends on Foundational. T065 also uses `compose.yaml` from US3 (T038). Can run alongside US1 and US2.
- **US5 (Phase 7)**: depends on Foundational. T071 depends on US1 (T041, T046). T072 depends on US2, which gives a running main installation.
- **Polish (Phase 8)**: depends on all stories.

### Within each phase

- **Foundational**: T014 → T015 → T016 → T017 → T018 → T019 → T020 → T021 run in order. T025 runs last.
- **US3**: T030 → T031, and T032 → T033 → T034 → T035 → T036, then T037 → T038 → T039 → T040. The tests T026–T029 can be written first and should fail until T033–T035 are done.
- **US1**: T041–T045 run in parallel → T046 → T047. T048 and T049 run in parallel → T050 → T051 → T052 → T053.
- **US2**: T054 → T055 → T056. T057–T059 run in parallel → T060 → T061, T062 → T063.

## Parallel Example: User Story 1

```bash
# The independent Bicep modules together:
Task: "Create infra/modules/monitoring.bicep (T041)"
Task: "Create infra/modules/storage.bicep (T042)"
Task: "Create infra/modules/identity.bicep (T043)"
Task: "Create infra/modules/key-vault.bicep (T044)"
Task: "Create infra/modules/budget.bicep (T045)"
# Settings validation alongside them:
Task: "Create infra/lib/settings.sh and infra/settings.example.json (T048)"
Task: "Write infra/tests/settings.bats (T049)"
```

## Parallel Example: User Story 3

```bash
Task: "Create the Azurite test setup (T026)"
Task: "Write writer-lease integration tests (T027)"
Task: "Write restore integration tests (T028)"
Task: "Write handover integration test (T029)"
```

## Implementation Strategy

### MVP first

1. Phase 1 and Phase 2: the app runs locally and in a container.
2. Phase 3 (US3): the data is safe, proved locally.
3. Phase 4 (US1): **stop and validate** with a temporary installation (T053). This is the first point where Muni runs in Azure.

### Incremental delivery

1. Add US2: every push to `main` is deployed and released.
2. Add US4: local development is documented and timed.
3. Add US5: telemetry, privacy test, and validation of the log cap and budget.
4. Polish: the measurements and the remaining quickstart scenarios.

Commit after each task or logical group, on `main`. Each commit must pass `pnpm lint`, `pnpm build` and `pnpm test`, because every push to `main` deploys once US2 is in place.

## Notes

- **[P]** marks tasks that touch different files and have no unfinished dependencies.
- **Manual tasks**: T053, T063, T067, T072 and T075 need an Azure subscription or a person. They validate rather than build.
- **Spike**: T039 can change the design. If it introduces the backup pointer, update data-model.md and runtime-config.md in the same commit.
