# Quickstart: proving the deployable skeleton works

Validation scenarios for [spec.md](spec.md). Each one names the user story and success criteria it proves. Commands are given as they will be once feature 1 is built; exact details follow the [contracts](contracts/).

## Prerequisites

- Node.js 24 and pnpm (`corepack enable`)
- Docker, for Azurite and for building the image
- For the Azure scenarios: `az` with Bicep, `jq`, an Azure subscription, and a resource group in an EU/EEA region
- For the domain scenario: a hostname you can add DNS records for

## Q1. Local development (Story 4, SC-008)

```sh
git clone <repo> && cd muniapp
corepack enable && pnpm install
cp .env.example .env
pnpm dev
```

**Expected**:

- `http://localhost:5173` shows the placeholder page, in Bokmål if the browser prefers Norwegian, otherwise English.
- `http://localhost:8080/health` returns `200` with `"status": "ok"` and `BACKUP_MODE=none`.
- The steps take under 15 minutes from a fresh clone.

## Q2. Checks pass (Story 2, SC-003)

```sh
pnpm lint && pnpm build && pnpm test
```

**Expected**: all pass. The tests include:

- the Zod schemas for `/health` and `/api/version`
- the same translation keys in `nb.json` and `en.json`
- axe finding no WCAG 2.1 AA violations on the page, in light and dark mode
- the writer lease handover against Azurite

## Q3. Same image locally, with backup (Story 4, Story 3)

```sh
docker compose up --build        # the app with BACKUP_MODE=azure, and Azurite
```

**Expected**:

- `/health` is `200`, and the page and the API are served from the same container (OS-05).
- `docker compose restart app`: `/health` is `200` again, and the database has two start records.
- `docker compose stop azurite && docker compose restart app`: the app exits with an error and does not start (FR-015).

## Q4. Handover without two writers (Story 3, scenario 5)

Run the integration test, which starts two server instances against Azurite in sequence, the second while the first is still running:

```sh
pnpm --filter @muni/server test:integration -- writer-lease
```

**Expected**:

- The first instance becomes `drained` before the second restores.
- The second has every row the first wrote before the takeover.
- At no point do both instances report `writerLease: true`.

## Q5. First installation in Azure (Story 1, SC-001)

```sh
cp infra/settings.example.json ~/muni-test.settings.json    # fill in the values, leave customDomain empty
az login --tenant <tenant-id>
git checkout <latest release>
infra/deploy.sh --settings ~/muni-test.settings.json --version <latest release>
```

**Expected**:

- Exit code 0.
- The printed address shows the page with the release version, over HTTPS.
- Every resource in the resource group is in the chosen region.
- `git status` shows no changes (SC-011).

Then add the printed DNS records, set `customDomain`, and run the same command again. **Expected**: the page answers on the domain with a valid certificate (HO-09).

## Q6. Push to main is deployed and released (Story 2, SC-002, SC-003)

1. Push a commit to `main`. **Expected**:
   - within 15 minutes the main installation shows `sha-<commit>`;
   - a release `muniapp-YYYY-MM-DD_HHmm` appears, with notes, and its image tag exists.
2. Push a commit with a failing test. **Expected**: `deploy` and `release` are skipped, and the version shown is unchanged.
3. Push two commits within a minute. **Expected**: the newest one ends up deployed.
4. Roll back by running the deploy command with the previous `sha-<commit>` from a checkout of that commit. **Expected**: the previous version serves again within 5 minutes, with no build.

## Q7. Data survives, and the first page after a pause is fast (Story 3, SC-004, SC-005, SC-006)

1. Note the number of start records (through the logs or a restore).
2. Leave the app unused for more than 5 minutes. **Expected**: one replica is still running (ADR-023).
3. Open the page and time it: **Expected**: under 2 seconds.
4. Deploy a new version while a script calls `/health` every second. **Expected**: typically under 30 seconds without a `200`, never more than 60, and every earlier start record is still there.

## Q8. Point-in-time restore (Story 3, SC-007)

Follow the restore steps in [docs/deployment.md](../../docs/deployment.md) to a time between two start records.

**Expected**:

- Only the records from before that time are present.
- It takes under 30 minutes.

## Q9. Other operators and updates (Story 1, scenarios 5–7, SC-011)

From a second clone, with a second settings file and resource group:

1. Deploy an older release.
2. Check out the newest release and deploy again.

**Expected**:

- Both deploys work, and the start records from the first are kept.
- `git status` is clean.
- Deploying the older release again stops with exit code 1, unless `--allow-older` is given.

## Q10. Logs, privacy and cost (Story 5, SC-009, SC-010)

1. Call the app a few times, then query Application Insights. **Expected**: each request's log lines share one `x-correlation-id`, and contain no IP addresses, email addresses or secrets.
2. Check the Log Analytics workspace. **Expected**: daily cap 0.1 GB, retention 30 days.
3. Check the budget on the resource group. **Expected**: the amount and recipient from the settings file.
4. Run a secret scan (for example gitleaks) over the repository and the workflow logs. **Expected**: no findings.

## Results

Measured while implementing feature 1. Scenarios that need Azure are filled in when they are run.

| Scenario | Date | Result |
| --- | --- | --- |
| Q1 local development (SC-008) | 2026-12-09 | Passed. From `git clone` to the page on <http://localhost:5173> and `/health` `200` in about 3 s, on WSL2 with Node.js 24, pnpm and Docker already installed, also with an empty pnpm store. Installing Node.js and Docker comes on top. Well under 15 minutes. |
| Q2 checks | 2026-12-09 | Passed. `pnpm lint`, `pnpm build` and `pnpm test` pass: the shared schemas, translation keys, axe on the page in both languages, contrast of the colour tokens in light and dark mode. |
| Q3 same image with Azurite | 2026-12-09 | Passed. `docker compose up --build` gives `/health` `200`; after `docker compose restart app` there are two start records; with Azurite stopped the app exits with code 1 after 8 s without listening (FR-015). |
| Q4 handover | 2026-12-09 | Passed. `pnpm test:integration` starts two servers against Azurite: the first reports `drained` before the second restores, the second has the first's start record, and they never both report `writerLease: true`. |
| Q5 first installation (SC-001) | Partly | The main installation was set up from an empty resource group on 2026-12-10, which found and fixed two gaps in the guide: GitHub's immutable OIDC subject and registering `Microsoft.App`. Custom domain passed on 2026-12-10: with the A and `asuid` TXT records at the registrar and `customDomain` in the settings, the deploy bound `muniapp.no` and got a free certificate (DigiCert/GeoTrust, valid to 2027-06-10); <https://muniapp.no> answers `200` and HTTP redirects to HTTPS (task T053). SC-001's timing for an operator new to Muni is not measured: the project owner decided not to set up a temporary installation. |
| Q6 push to main (SC-002, SC-003) | Passed | Run on 2026-12-10 against the main installation. Step 1 passed: healthy with the new version 4 min 40 s after the push, release and image tag published. Step 2 passed: the failing test stopped `ci`, nothing was deployed. Step 3, first try: the newest push was deployed, but a takeover by the old revision took the site down for about 10 minutes ([research R23](research.md#r23-a-takeover-by-an-older-revision)), fixed in ADR-022. Second try: the second push undid the first and exposed a flaw in the change check ([research R21](research.md#r21-pushes-that-change-nothing-deployed)), fixed by deciding in the `deploy` job. Third try passed: the older run saw a newer commit and did not deploy, the newest was deployed and released, with about 14 s without a `200` during the handover. Step 4 passed: `infra/deploy.sh --version sha-a7720e3…` from a checkout of that commit served the previous version 116 s after the start, without a build. |
| Q7 first page after a pause and deployment pause (SC-004–SC-006) | Passed | Run on 2026-12-10 on the main installation. Cold start after scale to zero: **28.8 s, fails SC-005** (under 10 s). From the platform and app logs: about 9 s until Container Apps started pulling the image, 5.1 s pull (128 MB from GitHub Container Registry), 3 s creating and starting the container, 2.7 s loading Node.js and telemetry, 1 s for the lease, restore and listening, then 7.5 s of probes before the request was served. A second request took 0.06 s. After the startup and readiness probes were changed to run every second (commit `39a96d3`), measured again: **24.4 s**, still failing SC-005. With one replica always running (ADR-023, commit `7650b84`) and SC-005 changed to 2 s: after 7 minutes without requests, one replica was still running and the first request took **0.05 s**, passes. Deployment pause, with `/health` called every second: 11 s without a `200`, passes SC-006 (under 30 s). Start records kept (SC-004): passed; the backup read during Q8 held all 14 start records since the installation was created, across every deploy, the rollback and the scale to zero. See the open question in [docs/roadmap.md](../../docs/roadmap.md). |
| Q8 point-in-time restore (SC-007) | Passed | Run on 2026-12-10 on the main installation. The backup held 14 start records, the last two at 12:38:06Z and 12:43:17Z. `infra/restore.sh --timestamp 2026-12-10T12:40:00Z --yes` finished with exit code 0 after 22 s, and `/health` answered `200` 35 s after the start. Read back from the backup afterwards: the 13 records up to 12:38:06Z, not the one at 12:43:17Z, and a new one from the app's start after the restore. Well under 30 minutes. |
| Q9 other operators (SC-011) | Not run | The project owner decided on 2026-12-10 to validate only what running the main installation needs. Partly covered elsewhere: the rollback in Q6 ran the deploy command from a fresh checkout with a local settings file and the owner's own sign-in, with `git status` clean, and the refusal of older releases is covered by the bats tests. Not covered: deploying with a release name, and a second installation in the same subscription. |
| Q10 logs, privacy and cost (SC-009, SC-010) | Passed | Run on 2026-12-10 on the main installation. Each request's span and log line share the `x-correlation-id` (the trace ID); `/health` is not traced, by design. A search of every telemetry table and the container logs for the last day found no email addresses, no client IP addresses (`client_IP` is `0.0.0.0`; the only IP-like value is the kernel version in `ClientOS`) and nothing key-like. Log Analytics: daily cap 0.1 GB, retention 30 days. Budget: 50 NOK a month, alerts at 80 % and 100 % to the settings file's recipient. gitleaks over the repository (46 commits) and the logs of 18 workflow runs: no findings. The `image` job's log shows the commit author's email address from the push event; it is the same address that every public commit already carries, so it is not new exposure, but operators who want it out of both should commit with their GitHub `noreply` address. The SC-010 cost is measured later (task T075). |
| SC-010 cost after a week (T075) | Preliminary | Read on 2026-12-15 from Cost Management and the container's metrics, with almost no use: four invited users had signed in once or twice, and 2026-12-14 included the feature 5 deploy and its manual checks. Cost 10–14 December per day: Storage about NOK 0.10, Log Analytics about NOK 0.07, Key Vault under NOK 0.01, Container Apps NOK 0, because Muni is the only container app in the subscription and the monthly free grant covers about 8.3 days of the replica, so billing is expected from about 18 December. Replica: CPU averaged about 0.003 vCPU (idle limit 0.01), no hour above the limit; received traffic about 300–420 bytes per second from the server's own background traffic (idle limit 1,000), the busiest hour 930. Minute by minute over 24 hours, the replica was over a limit in about 70 of 1,440 minutes (5 %). Projected month: about NOK 42 for the idle replica plus about NOK 1 per percent of the time active, plus NOK 5 for the other services, so about NOK 50–55, under NOK 100. Too early to conclude: read the cost again in early January, using the daily rate from 19 to 31 December, after the free grant has run out and the users have started using the app. Watch received traffic, which is closer to its limit than CPU. |
