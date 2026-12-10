# Research: Deployable skeleton

Phase 0 for [plan.md](plan.md). Each section records a decision, why it was made, and what else was considered. Facts about Litestream and Azure were checked against the official documentation and source on 2026-12-09; sources are linked.

## R1. Two copies of the app can run at once during a deployment

**Finding**: In single revision mode, Container Apps keeps the old revision running until the new one is ready (passes its startup and readiness probes), and `maxReplicas` applies per revision. During a deployment, and sometimes during platform maintenance, two replicas run at the same time. There is no setting to stop the old revision first. The old replica gets SIGTERM only after the new one is ready, followed by SIGKILL after `terminationGracePeriodSeconds` (default 30). ([revisions](https://learn.microsoft.com/en-us/azure/container-apps/revisions#zero-downtime-deployment), [scale-app](https://learn.microsoft.com/en-us/azure/container-apps/scale-app), [lifecycle](https://learn.microsoft.com/en-us/azure/container-apps/application-lifecycle-management#shutdown))

Litestream has no lock for Azure Blob Storage, and its documentation says that two processes replicating to the same path can make the backup impossible to restore. ([tips](https://litestream.io/tips/))

**Decision**: The server holds a **writer lease**, an exclusive lease on a blob next to the backup, and only the lease holder may write to the database or run Litestream. A new instance takes over the lease from an old one in a handover:

1. The new instance acquires the lease. If another instance holds it, the new one breaks it and takes it over, and records that a handover is in progress.
2. The old instance fails its next lease renewal (it renews every 5 seconds). It immediately stops accepting writes, stops Litestream (which makes a final sync), marks the handover as complete, and stays alive but not ready until the platform stops it. It keeps serving reads.
3. The new instance waits for the handover to be marked complete, at most 45 seconds (5 s renewal + 30 s Litestream shutdown sync + margin), and only then restores the database from the backup.
4. If an instance loses its lease and nobody else holds it for 60 seconds (a network blip, not a takeover), its liveness check fails, so the platform restarts it and it starts cleanly.

This keeps exactly one writer at any time, loses no committed writes in a handover, and cannot deadlock: the new instance never waits for the old one to be stopped by the platform, which only happens after the new one is ready.

**Alternatives considered**:
- *Deactivate the old revision before deploying*: an outage on every deployment, and it does not cover the extra replicas the platform may start during maintenance.
- *Let the new instance wait until the old lease expires*: deadlock, since the old instance is stopped only after the new one is ready.
- *Litestream's `s3lease` wrapper*: S3 only.
- *Move the database off the container*: rejected in ADR-003 and ADR-004.

## R2. Litestream version and authentication

**Finding**: Latest stable is v0.5.20 (2026-12-08). Since v0.5.0, the Azure Blob client falls back to `DefaultAzureCredential` when no account key or SAS token is set, which covers managed identity. With a user-assigned identity, `AZURE_CLIENT_ID` must be set. The identity needs the role *Storage Blob Data Contributor*. ([releases](https://github.com/benbjohnson/litestream/releases), [Azure guide](https://litestream.io/guides/azure/))

**Decision**: Pin Litestream v0.5.20 in the image, with its checksum. Authenticate with the Container App's user-assigned managed identity. The storage account disables shared key access, so there is no storage key anywhere. This answers the roadmap's first question for feature 1.

**Alternatives considered**: An account key in Key Vault: a secret to rotate, for no gain.

## R3. Restore on start, and an unreachable backup

**Finding**: `litestream restore -if-replica-exists` exits 0 only when the storage can be listed and holds no backup. A network or permission error, or a missing container, exits non-zero. ([restore](https://litestream.io/reference/restore/), source `cmd/litestream/restore.go`)

**Decision**: On start, after taking the writer lease, the server runs `litestream restore -if-replica-exists`. A non-zero exit stops the start (FR-015). The storage container is created by the template, so a brand-new installation lists it as empty and starts with an empty database, while an existing installation that cannot reach its backup does not start.

## R4. History and point-in-time restore

**Finding**: In v0.5, retention is global: `snapshot.retention`. Default is 24 h. `restore -timestamp` restores to the last file boundary before the given time. ([config](https://litestream.io/reference/config/))

**Decision**: `snapshot.interval: 24h`, `snapshot.retention: 720h` (30 days, NF-20). `sync-interval` stays at the default 1 s, well within the 10 seconds of FR-013. The guide documents a point-in-time restore with `-timestamp`.

## R5. Litestream as a child process

**Finding**: `litestream replicate`, on SIGTERM or SIGINT, makes a final sync before it exits, capped by `shutdown-timeout` (30 s). ([source](https://github.com/benbjohnson/litestream) `cmd/litestream/replicate.go`)

**Decision**: The server starts `litestream replicate` as its own child process, rather than running under `litestream replicate -exec`. The server must be able to stop Litestream when it loses the writer lease, without stopping itself. `terminationGracePeriodSeconds` is set to 60, so a normal shutdown has time for the final sync.

## R6. When database migrations run

**Decision**: On start, after the restore and before Litestream starts replicating and before the app reports ready. Only the lease holder migrates, so migrations never run twice at once. This answers the roadmap's third question for feature 1.

## R7. First-time setup order and the custom domain

**Finding**: A managed certificate can only be created for a hostname that is already added to the app, so the proven route is two passes: add the domain with binding disabled and create the certificate, then bind it. `bindingType: Auto` may allow a single pass, but it is not documented on Microsoft Learn. DNS needs a `TXT` record `asuid.<name>` with the environment's verification ID, and a `CNAME` to the app's address. ([custom domains](https://learn.microsoft.com/en-us/azure/container-apps/custom-domains-managed-certificates))

**Decision**: The deploy command does both passes itself when a domain is set and its certificate does not exist yet, so the operator still runs one command. Order of first-time setup:

1. Run the deploy command without a domain. It prints the app's default address and the domain verification ID.
2. Add the DNS records.
3. Add the domain to the settings file and run the deploy command again.

Feature 1 needs no secrets: Litestream and the app use the managed identity, and the monitoring connection string comes from the template. Key Vault is created empty, ready for feature 2. The first deployment therefore has no chicken-and-egg problem with secrets. This answers the roadmap's second question for feature 1.

## R8. Key Vault references

**Finding**: A Container App that references a Key Vault secret that does not exist fails to provision its revision. The identity needs *Key Vault Secrets User*. ([manage secrets](https://learn.microsoft.com/en-us/azure/container-apps/manage-secrets), [support post](https://azureossd.github.io/2024/08/27/Troubleshooting-general-secret-issues-on-Container-Apps))

**Decision**: Feature 1 creates Key Vault (RBAC mode) and grants the app's identity *Key Vault Secrets User*, but references no secrets. Feature 2 must handle missing secrets before it adds references. This is noted in the roadmap.

## R9. Server framework

**Decision**: **Hono** on `@hono/node-server`. ADR-006 left the choice between Hono and Fastify to when work starts. Hono starts fast (which matters with scale to zero), has first-class TypeScript types, and Better Auth documents a Hono integration.

**Alternatives considered**: Fastify: mature, with a larger plugin ecosystem, but heavier at startup, and its plugin model is not needed for a small API.

## R10. Database driver and migrations

**Decision**: `better-sqlite3` with Drizzle ORM and `drizzle-kit` migrations, kept as code in `apps/server/drizzle/`. `PRAGMA journal_mode=WAL` and `busy_timeout=5000`, as Litestream recommends.

**Alternatives considered**: `node:sqlite`: built into Node.js, but Drizzle support is younger.

## R11. Observability

**Decision**:
- **Traces and metrics**: the OpenTelemetry Node.js SDK with HTTP instrumentation. The exporter is chosen by configuration: the Azure Monitor exporter when `APPLICATIONINSIGHTS_CONNECTION_STRING` is set, OTLP when `OTEL_EXPORTER_OTLP_ENDPOINT` is set, otherwise none (OB-04).
- **Logs**: `pino`, as structured JSON on stdout, sent to OpenTelemetry through the pino instrumentation.
- **Correlation**: the correlation ID is the trace ID. It is added to every log line and returned in an `x-correlation-id` header (OB-01).
- **No personal data**: request bodies, query strings and client IP addresses are never logged (OB-02).
- **Limits**: Log Analytics has `dailyQuotaGb: 0.1` and `retentionInDays: 30` (OB-09).

**Alternatives considered**: The Azure Monitor OpenTelemetry Distro: simpler, but ties the code to Azure, which goes against OB-04.

## R12. Releases

**Decision**:
- **Version format**: `muniapp-YYYY-MM-DD_HHmm`, the UTC date and time of the release (for example `muniapp-2026-12-09_1432`), with `-2`, `-3` added in the rare case of two releases in the same minute. It is easy to read, always increases, sorts correctly as text, and is valid as both a git tag and an image tag. UTC avoids repeated or missing times when daylight saving time changes.
- **Before a release**: an image is tagged `sha-<commit>` when built.
- **On release**: the same image also gets the version tag, a git tag is made on the commit, and a GitHub release is published.
- **Release notes**: list the commit subjects since the previous release. A commit that needs extra steps when updating carries a trailer `Upgrade-Note: <what to do>`, and these are shown first under *Before you update*.

**Alternatives considered**:
- *Semantic versioning*: needs a person to judge each change, which goes against automatic releases.
- *`vYYYYMMDD.N`* (date and a daily counter): compact, but harder to read, and the counter says nothing about when in the day.
- *Norwegian local time*: more familiar for the project owner, but repeats an hour each autumn and depends on where the reader is.
- *Plain run numbers*: give no sense of age.

## R13. Deploy command

**Decision**:
- **Form**: `infra/deploy.sh`, a Bash script that needs only `az` (with Bicep), `git` and `jq`. All three are available in Azure Cloud Shell, so operators on any OS can deploy from there.
- **Inputs**: a settings file and a version.
- **Matching checks**: it stops unless the checked-out commit matches the version (`git describe --exact-match --tags` for a release, `HEAD` for `sha-<commit>`), and unless `infra/` has no local changes.
- **Deploying**: it deploys `infra/main.bicep` at resource group scope, does the second pass for the domain when needed (R7), then waits until `/health` reports healthy with the new version.
- **Other options**: `--what-if` shows changes without making them.

**Alternatives considered**: A Node.js CLI: operators would need Node.js and the repo's dependencies. A PowerShell version as well: two scripts to keep in step.

## R14. Pipeline

**Decision**: One workflow, `.github/workflows/main.yml`:

| Job | Runs | What it does |
| --- | --- | --- |
| `ci` | on every push and pull request | install, lint, build, test, Bicep build and lint, shellcheck, and integration tests with Azurite; checks whether anything deployed changed since the last release ([R21](#r21-pushes-that-change-nothing-deployed)) |
| `image` | after `ci`, on push to `main` when something deployed changed, or on a manual run on `main` | builds and pushes `sha-<commit>` |
| `deploy` | after `image`, in environment `production`, only if `vars.AZURE_CLIENT_ID` is set | OIDC sign-in, masks `alertEmail` in the logs, writes the settings file from `INSTALLATION_SETTINGS` ([R20](#r20-the-main-installations-settings-in-github)), and runs the deploy command |
| `release` | after `deploy` succeeds | computes the version, tags the image and the commit, and publishes the release |

Deploys use a `concurrency` group without cancelling, so only the newest pending run deploys after the current one. A copy of the repo without the `production` environment skips `deploy` and `release`.

## R15. Encryption at rest (NF-10)

**Finding**: Blob Storage is encrypted at rest with platform keys by default. The Container Apps security baseline states that customer content at rest is encrypted with platform keys by default. ([baseline](https://learn.microsoft.com/en-us/security/benchmark/azure/baselines/azure-container-apps-security-baseline))

**Decision**: Rely on the platform encryption. The storage account also requires TLS 1.2, allows no public blob access, and disables shared key access.

## R16. Cold start (SC-005)

**Finding**: Cold start means pulling the image, provisioning, and starting. Microsoft publishes no typical times, and recommends small images and a registry close to the environment. ([cold start](https://learn.microsoft.com/en-us/azure/container-apps/cold-start))

**Decision**:
- Multi-stage build on `node:24-slim` with production dependencies only, aiming for under 200 MB.
- The startup probe allows up to 60 seconds.
- Cold start time is measured in the quickstart (Q7).
- If 10 seconds is missed because of pulling from GitHub Container Registry, the fix is a registry in Azure, which is a new resource and needs an ADR first (constitution VII).

**Measured** (2026-12-10, quickstart Q7): 28.8 s, and 24.4 s with probes every second. About 17 s are Container Apps scheduling a replica and pulling the image, so neither a registry in Azure nor a faster app reaches 10 s. **New decision**: keep one replica running (ADR-023), and SC-005 becomes 2 s for the first page after a period with no use.

## R17. Web app and languages

**Decision**:
- The placeholder page is React with Vite. It fetches the version from `/api/version`.
- Translations use i18next with react-i18next. The translation files live in `packages/shared/src/i18n/{nb,en}.json`, so the server can use them later.
- The language follows `navigator.languages`: `nb`, `nn` and `no` give Bokmål, anything else gives English.
- A unit test checks that both languages have the same keys (constitution VIII).
- Light and dark mode follow the system setting (NF-17).

## R18. Tooling

**Decision**:
- **Node.js**: 24 LTS in the image and in CI. `engines` stays at `>=22`.
- **Package manager**: pnpm through corepack.
- **Tests**: Vitest everywhere, with `vitest-axe` for accessibility checks of the page.
- **Lint and formatting**: ESLint (typescript-eslint, eslint-plugin-jsx-a11y) and Prettier.
- **Shell and Bicep**: shellcheck for the deploy command, and `az bicep build` with the Bicep linter.
- **Local integration tests**: Azurite in Docker. The developer's machine currently has neither pnpm nor Docker; the quickstart lists them as prerequisites.

## R19. Point-in-time restore with Litestream v0.5.20 (spike, task T039)

**Question**: After restoring a database to an earlier time with `litestream restore -timestamp`, can it be replicated back to the same replica path, or does the restore need a new path and a pointer to it?

**Finding**: Verified against Azurite on 2026-12-09:

1. A database with rows `one`, `two`, `three` (transactions 1–3) was replicated to path `db`.
2. `restore -timestamp` to a time between `two` and `three` gave `one`, `two`.
3. Replicating that restored database to the same path `db`, with `replicate` and with `replicate -once`, worked. Litestream logged that the database was behind the replica and wrote a full snapshot as the next transaction (4).
4. A normal restore then gave the restored state plus any later writes (`one`, `two`, `four`).
5. A restore to a time before step 3 still gave `one`, `two`, `three`, so the history from before the restore is kept.

**Decision**: No backup pointer. A point-in-time restore writes the restored database back to the same path, as the newest state. The app needs no change for it: on its next start it restores the newest state, as always. The steps are in [contracts/restore-command.md](contracts/restore-command.md):

- deactivate the app's revision, so no instance runs, and wait for its writer lease to be released
- take the writer lease (ADR-020)
- `litestream restore -timestamp` to a temporary file
- `litestream replicate -once -force-snapshot` from that file to the same path
- release the lease, and activate the revision again

Litestream's credential chain includes the Azure CLI sign-in, so the command runs as the operator, who needs *Storage Blob Data Contributor* on the storage account.

**Also found**: `litestream restore` refuses to overwrite an existing database. On start the server therefore removes the local database, its `-wal` and `-shm` files and Litestream's local state before it restores, since the backup is the source of truth in `BACKUP_MODE=azure`. An unreachable backup makes `litestream restore` retry for minutes, so the server stops the restore after 60 seconds and exits (FR-015).

## R20. The main installation's settings in GitHub

**Finding** (while building the workflow, task T056): GitHub Actions prints, in the log header of every step, the step's `env:` values and its `run:` script with expressions filled in. A variable's value is printed in clear; a secret's value is printed as `***`. So a step that reads a variable to mask part of it has already printed all of it. Also, a job-level `if:` is evaluated before the job enters its environment, so it cannot read the environment's variables.

**Decision**:

- `INSTALLATION_SETTINGS` is an **environment secret** of `production`, not a variable. It holds the operator's email address (`alertEmail`), which must not appear in public logs (OB-02, SC-009). The first step still masks `alertEmail` on its own, so it stays hidden if something prints it alone.
- `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID` are **repository variables**. They are not secrets, and the `deploy` job's condition `vars.AZURE_CLIENT_ID != ''` can read them. A copy of the repo has none of them, and skips `deploy` and `release`.

ADR-019 said the environment's variables, including the installation settings, are not secrets. [ADR-021](../../docs/adr/0021-one-deploy-command-and-releases-of-deployed-changes.md) supersedes it with this decision.

**Alternatives considered**: Keeping the settings in a variable and masking `alertEmail` first, as first planned: it leaks the address in the masking step's own log. Keeping `alertEmail` out of GitHub, in Key Vault: the first deployment creates Key Vault, so it could not read the address from there.

## R21. Pushes that change nothing deployed

**Finding** (after the pipeline was built): the deploy command deploys the infrastructure and the app together, as one Bicep deployment, and Bicep leaves unchanged resources alone. But the image tag is `sha-<commit>`, so every push to `main` made a new Container App revision, with a writer handover (ADR-020), and published a release, also when the push changed only documentation, specs or tests. Those releases had nothing new for operators.

**Decision**:

- `scripts/release/needs-deploy.sh` compares the commit with the **last release**, not the previous commit, so a change whose deploy failed or was skipped is deployed with the next push.
- The final decision is made in the `deploy` job, where deploys run one at a time, with the releases as they are at that moment. The job does not deploy if a newer commit is already on `main` (that commit's run decides), or if nothing deployed changed since the last release. `release` runs only after a deploy.
- The `ci` job decides only whether to build the image: if deployed files changed since the last release **or since the parent commit**. The parent matters because an older push may be deployed and released before this push's turn, and this push must then be deployable.
- Files that are not deployed: the script lists them: Markdown, `docs/`, `specs/`, tests, `.github/`, agent and editor settings, and linter configuration. Any other file counts as deployed, so a forgotten pattern costs an extra deploy, never a missed one.
- A manual run of the workflow on `main` (`workflow_dispatch`) always deploys, for example to test a change to the workflow itself.
- The infrastructure and the app still deploy together, with the same command other operators use (FR-007b), and a release is still a matching pair of template and image.

**Also found** (Q6 step 3, 2026-12-10): the first version decided in the `ci` job, before waiting for its turn to deploy. Two quick pushes where the second undid the first: the second run found nothing changed since the last release and skipped, and the first run would then have deployed code that was no longer on `main`. The run was cancelled before it deployed. Deciding in the `deploy` job, and never deploying a commit that is no longer the newest, removes this.

This changes FR-008: a push to `main` is always built and tested, but deployed only if it changes something deployed. ADR-019 said every push to `main` deploys; [ADR-021](../../docs/adr/0021-one-deploy-command-and-releases-of-deployed-changes.md) supersedes it with this decision.

**Alternatives considered**:

- Deploying every push, as before: empty releases and needless restarts.
- Deploying the infrastructure only when `infra/` changes, and the app only when the app changes: needs a second deploy path for the image alone, so the main installation no longer tests the command other operators use; an infra-only deploy must know the running image version; a change to both must deploy in the right order; and a release would no longer be one matching template and image.
- Deploying the infrastructure only by hand: the same problems, and an infra change could reach a release without being deployed first.
- Path filters on the workflow trigger (`paths-ignore`): they compare with the previous push only, so a failed deploy would not be retried, and they would also skip `ci`.

## R22. The deploy identity's rights

**Finding**: the template assigns two roles to the app's managed identity, *Key Vault Secrets User* on the Key Vault and *Storage Blob Data Contributor* on the storage account. Creating role assignments needs `Microsoft.Authorization/roleAssignments/write`, which *Contributor* does not have, so the deploy identity also has *Role Based Access Control Administrator* on the resource group. Without limits, that role lets whoever controls the pipeline (a taken-over GitHub account, or a compromised action) give any role, Owner included, to any principal, and that access would outlive the incident. Azure can limit the role with a condition on which roles may be assigned, and to which kind of principal.

**Decision**:

- The deploy identity gets *Role Based Access Control Administrator* with the condition in `infra/deploy-identity-condition.txt`: it may create and delete only assignments of the two roles above, and only for service principals, which includes managed identities. The template sets `principalType: 'ServicePrincipal'` on both assignments, which the condition needs.
- A bats test fails if the template assigns a role that the condition does not allow, so a new role cannot reach `main` without an updated condition. Such a commit needs an `Upgrade-Note`: the condition must be updated by hand before the deploy.
- The workflow's actions are pinned to a commit, with the release in a comment, so a moved or compromised tag cannot change what runs with the deploy identity.

This does not protect the data from someone who controls the pipeline: *Contributor* can still deploy any image, which runs with the app's managed identity. It stops access from being handed out, and from outliving the incident. The condition syntax is checked when the main installation's deploy identity is set up (task T063).

**Alternatives considered**:

- Creating the role assignments by hand, outside the template, and giving the deploy identity *Contributor* only: removes a little more, but adds a second way to deploy the main installation, a hand step for every new role, lost assignments when a resource is recreated, and the main installation would no longer test the part of the template other operators run.
- GitOps from inside the platform, so GitHub has no rights on Azure: needs AKS instead of Container Apps (ADR-002), a cluster that costs and needs upkeep beyond SC-010 and NF-19, and still a push deploy for the Azure resources.

## R23. A takeover by an older revision

**Finding** (validating the main installation, quickstart Q6, 2026-12-10): two quick pushes deployed two revisions in a row. The site was down for about 10 minutes. From the logs:

| Time (UTC) | What happened |
| --- | --- |
| 10:09:17 | The old revision gets its stop signal, releases the lease and stops |
| 10:09:23 | The new revision takes the free lease and starts |
| 10:09:40 | Container Apps starts a replica of the **old** revision again, while the new one is still starting |
| 10:09:41 | The old revision takes the lease over from the new one, as ADR-020 allows every starting instance to do |
| 10:09:43 | The new revision loses the lease and drains |
| 10:10:03 | The platform stops the old revision for good |
| 10:19:42 | Back after the revision was restarted by hand |

The drained instance was never restarted: ADR-020's liveness rule restarts a drained instance only if nobody has taken the lease since it drained, and the old revision had.

**Decision** ([ADR-022](../../docs/adr/0022-single-writer-with-a-blob-lease-and-revision-order.md), which supersedes ADR-020):

- Each instance records its revision (`CONTAINER_APP_REVISION`) in the blob `writer.revisions`, in the order revisions first start, and as `holder_revision` on the lease. An instance never breaks a lease held by a later revision in that list; it waits until the lease is free. A rollback is a new revision, so it still takes over.
- "Another instance holds the lease" now means now, not at any time since draining. A drained instance that has been drained for 60 s and has not seen another holder for 15 s fails its liveness check, is restarted, and takes the free lease.

Both are tested against Azurite, including the incident with two server processes: the new revision keeps writing while the old one waits, and the old one takes over only once the new one stops.

**Alternatives considered**: in ADR-022.
