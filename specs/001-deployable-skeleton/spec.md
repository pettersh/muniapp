# Feature Specification: Deployable skeleton

**Feature Branch**: None. Work happens on `main` (ADR-017).

**Created**: 2026-12-09

**Status**: Draft

**Input**: User description: "Deployable skeleton (feature 1 in roadmap)"

**Covers**: OS-02, OS-04, OS-05, OS-08, HO-01, HO-02, HO-03, HO-05, HO-06, HO-07, HO-08, HO-09, HO-10, NF-10, NF-12, NF-20, PWA-04, OB-01, OB-04, OB-06, OB-09 (see [requirements](../../docs/requirements.md) and [roadmap](../../docs/roadmap.md))

**Relies on**: ADR-002, ADR-003, ADR-004, ADR-013, ADR-014, ADR-015, ADR-016, ADR-021, ADR-022

## Overview

The deployable skeleton is the smallest version of Muni that can be installed, deployed, kept running and restored. It has no lists, tasks or sign-in yet. It shows a placeholder page and reports whether it is healthy, but everything around it is real: the installation in the operator's own cloud account, automatic deployment on every change, continuous backup of the database, and logging.

Building this first means every later feature is deployed as soon as it is built, and the setup guide is tested before there are any users or data to lose.

## Clarifications

### Session 2026-12-09

- Q: Should someone else deploy Muni by forking the repo and running the same pipeline, or by deploying the ready-built app image this repo publishes, without a copy of their own? → A: Deploy a published, versioned image with one documented command from a plain clone; no fork needed. This repo publishes releases.
- Q: When should a version of Muni become a release that other operators can install? → A: Automatically: every successful deploy to the main installation is also published as a release.
- Q: Should the project owner's pipeline deploy the main installation with the same deploy command that other operators run by hand? → A: Yes: one deploy command for everyone; the pipeline calls it with the main installation's settings.

## Roles in this feature

- **Operator**: the person who sets up and runs an installation. Chooses where the installation goes and holds its secrets. There are two kinds:
  - the **project owner**, whose main installation is deployed by this repo's pipeline on every push to `main`;
  - **other operators**, who clone the repo and deploy a published release with one command, without a fork or a pipeline of their own.
- **Developer**: the person who changes the code. Often the same person as the operator.
- **Visitor**: anyone who opens the app's address in a browser.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Set up a new installation (Priority: P1)

The operator chooses the cloud tenant, subscription and resource group, follows the deployment guide, and ends up with Muni running on their own domain over HTTPS. Nothing in the code names the operator's tenant, subscription or resource group. Other operators do this from a plain clone of the repo by running one documented deploy command with a published release; they need no fork, no pipeline and no code change.

**Why this priority**: Nothing else can be deployed, tested on real phones or used until an installation exists. It also proves that others can run their own installation (HO-07, HO-10).

**Independent Test**: Starting from an empty resource group, follow only [deployment.md](../../docs/deployment.md) and check that the app's address shows the placeholder page and that the health check reports healthy.

**Acceptance Scenarios**:

1. **Given** an empty resource group in an EU/EEA region chosen by the operator, **When** the operator completes the steps in the deployment guide, **Then** the app answers on the operator's domain over HTTPS with a valid certificate.
2. **Given** a completed installation, **When** anyone reads the repository, **Then** they find no tenant, subscription, resource group, secret or personal data belonging to the installation.
3. **Given** a completed installation, **When** the operator inspects the rights of the identity used for deployment, **Then** it has rights only on the installation's resource group.
4. **Given** a completed installation, **When** the operator lists the cloud resources it uses, **Then** all of them are in the region the operator chose, and that region is in the EU/EEA.
5. **Given** another operator with their own tenant and a plain clone of the repo, **When** they follow the guide and run the deploy command with their own settings and a published release, **Then** they get a separate, working installation without a fork, a pipeline of their own or any code change.
6. **Given** an installation made by another operator, **When** a newer release is published and the operator runs the same deploy command with the new version, **Then** the installation is updated and keeps all its data.
7. **Given** another operator's installation, **When** they deploy, **Then** they use their own sign-in to Azure, and nothing about their installation is stored in this repository or in this project's GitHub.

---

### User Story 2 - Every change to main is deployed automatically (Priority: P1)

When the developer pushes a change to `main`, it is built, tested and deployed to the installation without manual steps. A change that fails to build or fails its tests never reaches the installation.

**Why this priority**: Every later feature depends on getting changes out safely and without effort (OS-08). Without it, the remaining features would pile up undeployed.

**Independent Test**: Push a visible change (for example a new version number on the placeholder page) and see it live; then push a change with a failing test and see that the live version is unchanged.

**Acceptance Scenarios**:

1. **Given** a working installation, **When** the developer pushes a change to `main` that builds and passes its tests, **Then** the change is live on the installation without any manual step, deployed with the same deploy command other operators use.
2. **Given** a working installation, **When** the developer pushes a change that fails to build or fails a test, **Then** nothing is deployed, the previous version keeps serving, and the developer can see why it failed.
3. **Given** a deployed version, **When** the operator asks which version is running, **Then** they can tell which change in the repository it was built from.
4. **Given** a deployed version that turns out to be broken, **When** the operator rolls back, **Then** the previous version is serving again within 5 minutes, without a new build.
5. **Given** a second installation (for example a temporary test installation), **When** the developer starts a deployment to it by hand, **Then** it is deployed there and the main installation is not touched.
6. **Given** a deployment to the main installation, **When** it succeeds and the app reports healthy afterwards, **Then** that version is published as a release for other operators automatically.
7. **Given** a deployment to the main installation, **When** it fails or the app does not report healthy afterwards, **Then** no release is published.

---

### User Story 3 - Data survives restarts, deployments and disasters (Priority: P1)

The installation stores its data in one database that is continuously copied to backup storage. When the app sleeps, restarts or is deployed, it starts again with all its data. The operator can restore the data as it was at any point in the last 30 days.

**Why this priority**: Every later feature stores data that real people care about. If data can be lost when the app scales to zero or is deployed, nothing else matters (HO-02, HO-03, NF-20).

**Independent Test**: The skeleton stores a small amount of data of its own (for example a record of each start). Write data, let the app go to sleep, deploy a new version, restart it, and check that all data is still there; then restore to an earlier point in time and check that the data matches that point.

**Acceptance Scenarios**:

1. **Given** data written more than 10 seconds ago, **When** the app is stopped, sleeps, is restarted or is deployed, **Then** the data is there when it starts again.
2. **Given** the app is starting, **When** the database has not yet been restored from backup, **Then** the app does not accept requests, and the health check does not report healthy.
3. **Given** the backup storage cannot be reached when the app starts, **When** the app tries to restore, **Then** it does not start with an empty database, and the operator can see the failure in the logs.
4. **Given** any point in time in the last 30 days, **When** the operator follows the restore steps in the deployment guide, **Then** the database is restored as it was at that point.
5. **Given** any moment, including during a deployment, **When** the installation is running, **Then** at most one running copy of the app writes to the database.
6. **Given** stored data, **When** someone gets the storage media or the backup files without the operator's access, **Then** the data is encrypted and cannot be read (NF-10).

---

### User Story 4 - Run the same app locally (Priority: P2)

The developer can run the whole app on their own machine, both directly during development and as the same packaged image that runs in the cloud, without a cloud account.

**Why this priority**: All development and most testing happen locally (ADR-021). It is P2 because the cloud installation can be proved first, but every later feature needs it.

**Independent Test**: On a fresh clone, follow the local development section of the deployment guide and see the placeholder page and a healthy health check, first in development mode and then from the packaged image.

**Acceptance Scenarios**:

1. **Given** a fresh clone and the documented tools, **When** the developer follows the local development steps, **Then** the app runs locally and the placeholder page and health check work.
2. **Given** the packaged image built for the cloud, **When** the developer runs it locally with local settings, **Then** it behaves the same as in the cloud, without code changes (HO-08).
3. **Given** a running local app, **When** the developer opens it from a phone through a tunnel, **Then** the phone reaches it over HTTPS.
4. **Given** one packaged image, **When** it runs, **Then** it serves both the web app and the server (OS-05).

---

### User Story 5 - See what the installation is doing, within budget (Priority: P2)

The operator can follow what the app does through structured logs and traces in the monitoring service, without any personal data in them, and is warned before the installation costs too much.

**Why this priority**: Logging must be in place from the first deployment, so problems in later features can be found (OB-01, OB-04). The cost limits protect the operator from surprise bills (HO-06, OB-09). It is P2 because the app works without it.

**Independent Test**: Make some requests to the installation and find them in the monitoring service, each with a correlation ID; check that the log cap and the budget alert exist.

**Acceptance Scenarios**:

1. **Given** a request to the app, **When** the operator looks in the monitoring service, **Then** they find structured log entries for it that share one correlation ID.
2. **Given** any log entry or trace, **When** it is inspected, **Then** it contains no personal data and no secrets, only IDs.
3. **Given** the installation, **When** the operator checks its monitoring settings, **Then** stored logs are capped at 100 MB per day and kept for 30 days.
4. **Given** the installation, **When** its cost reaches NOK 100 in a month, **Then** the operator gets an alert.
5. **Given** a different monitoring tool, **When** the operator wants to send the data there instead, **Then** it is a configuration change, not a code change (OB-04).

---

### Edge Cases

- **First deployment before secrets exist**: the first deployment creates the place where secrets are kept, but the secrets are not there yet. The app must not start in a broken or insecure state, and the guide must say what to do next.
- **Domain not yet verified**: the certificate cannot be issued until the domain's DNS records are in place. The installation must work on its default address until then, and the guide must say how to finish.
- **Deployment while the app sleeps**: a deployment must work whether or not the app is running.
- **Deployment overlap**: while the new version starts, the old one must have stopped writing, so two copies never write to the database at once, even if that means a short pause in service.
- **Failed deployment halfway**: if a deployment fails after the build, the previous version keeps serving.
- **Backup storage unreachable or empty**: on a brand-new installation there is no backup yet, and the app starts with an empty database. On an existing installation, an unreachable backup must stop the start, not lead to an empty database that is then copied over the backup.
- **Health check during start**: the platform must not send requests to the app until the database is restored and can be written to.
- **Concurrent pushes**: two pushes to `main` in quick succession must end with the newest version deployed, not an older one.
- **Expired or missing deploy rights**: a deployment that cannot sign in to the cloud fails clearly and changes nothing.
- **Fork or copy without an installation**: if someone copies the repo to contribute, its pipeline builds and tests but does not try to deploy, and does not fail because no installation is configured.
- **Clone and release out of step**: if another operator's clone holds infrastructure code from a different version than the release they deploy, the deploy command uses the infrastructure code matching the release, or stops with a clear message.
- **Older release than the data**: deploying a release older than the one that last ran must not damage the data; it is refused, or the guide says how to restore first.

## Requirements *(mandatory)*

### Functional Requirements

**Installation**

- **FR-001**: The cloud resources of an installation MUST be described entirely as code in the repository, so that a new installation needs no hand-made resources beyond those listed in the deployment guide (HO-07).
- **FR-002**: The tenant, subscription and resource group MUST be chosen per installation, outside the code (HO-10). For the main installation, the pipeline's deployment identity MUST have rights only on its resource group. Other operators deploy with their own sign-in to Azure.
- **FR-003**: All resources of an installation MUST be in the region the operator chooses, and the guide MUST tell the operator to choose a region in the EU/EEA (HO-05, NF-12).
- **FR-004**: The app MUST be served only over HTTPS on the operator's domain, with a free managed certificate (HO-09, PWA-04).
- **FR-005**: Secrets and the installation's configuration that contains personal data MUST be kept in the installation's own secret store, never in the repository, and in the deployment pipeline only as a secret (ADR-021, OS-03).
- **FR-006**: The installation MUST run at most one copy of the app, and MUST keep that copy running also when nobody uses it (HO-01, ADR-023).
- **FR-007**: The repository MUST contain a deployment guide that takes an operator from an empty resource group to a working installation, including the steps that cannot be done in code (OS-02). It MUST cover both the main installation's pipeline and other operators' deploy command.

**Releases for other operators**

- **FR-007a**: Every deployment to the main installation that succeeds, and after which the app reports healthy, MUST automatically be published as a release: a numbered version of the app image, available to anyone without signing in, together with the matching version of the infrastructure code. A failed or unhealthy deployment MUST NOT be published. Release numbers MUST increase, so it is always clear which of two releases is newer.
- **FR-007b**: Other operators MUST be able to deploy or update an installation from a plain clone with one documented command, given their settings and a release version, without a fork, a pipeline or a code change. The main installation's pipeline MUST deploy with the same command, so every deployment to the main installation also tests the path other operators use.
- **FR-007c**: Installation-specific settings for other operators (such as domain, region and alert recipient) MUST be kept outside the tracked files of the repository, so that updating the clone never overwrites them and they are never committed by mistake.
- **FR-007d**: An installation MUST be updatable to a newer release without losing data, also when it skips releases in between. Each release MUST list the changes since the previous release, and MUST say clearly when updating to it needs anything beyond running the deploy command again.

**Deployment**

- **FR-008**: Every push to `main` MUST build and test the code, and, only if both succeed, deploy it to the main installation (OS-08). A push that changes only files that are not deployed, such as documentation and tests, is not deployed; its changes are deployed with the next push that changes something deployed ([research R21](research.md#r21-pushes-that-change-nothing-deployed)).
- **FR-009**: Each deployed version MUST be traceable to the change in the repository it was built from.
- **FR-010**: The operator MUST be able to roll back to the previous version without a new build.
- **FR-011**: The developer MUST be able to deploy by hand to another installation (for example a temporary test installation) without affecting the main installation.
- **FR-012**: The deployment MUST sign in to the cloud without a stored password or key.

**Data**

- **FR-013**: The app MUST store its data in a single database that is continuously copied to backup storage, so that at most the last 10 seconds of changes can be lost after a crash (HO-03).
- **FR-014**: On start, the app MUST restore the database from backup storage before it accepts any request (HO-02).
- **FR-015**: If an existing installation's backup cannot be reached on start, the app MUST NOT start with an empty database.
- **FR-016**: Backup storage MUST keep history for 30 days, and the operator MUST be able to restore the database as it was at any point in that period (NF-20).
- **FR-017**: Stored data, including backups, MUST be encrypted at rest (NF-10).
- **FR-018**: The skeleton MUST store a small amount of its own data (for example a record of each start), so that durability can be tested before real features exist.

**App**

- **FR-019**: One packaged image MUST contain both the web app and the server (OS-05), and MUST run in the cloud, on another provider or locally without code changes (OS-04, HO-08).
- **FR-020**: The app MUST show a placeholder page that names the app and the running version, in Norwegian (Bokmål) or English according to the browser's language (NF-18), and that meets WCAG 2.1 AA (NF-15, NF-16). The page has no interactive controls. Screen readers (VoiceOver, TalkBack) read its heading, text and version in order, in the language set in the page's `lang` attribute, and the text follows the system text size.
- **FR-021**: The app MUST have a health check at `/health` that reports healthy only when the database has been restored and can be written to, and the platform MUST use it to decide when the app is ready (OB-06).

**Observability and cost**

- **FR-022**: The app MUST write structured logs with a correlation ID per request (OB-01).
- **FR-023**: Logs, traces and metrics MUST contain no personal data and no secrets (OB-02).
- **FR-024**: Logs and traces MUST be sent in a vendor-neutral format, so that another monitoring tool can be used with a configuration change only (OB-04).
- **FR-025**: Stored logs MUST be capped at 100 MB per day and kept for 30 days (OB-09).
- **FR-026**: The installation MUST have a budget alert at NOK 100 per month that notifies the operator (HO-06).

### Key Entities

- **Installation**: one running copy of Muni with its own cloud resources, domain, secrets and data. Defined by the operator's choice of tenant, subscription, resource group, region and domain. The main installation is `production`; temporary installations can be created and deleted.
- **Deployed version**: the build of the app that is running in an installation, identified by the change in the repository it was built from. An installation keeps earlier versions available for rollback.
- **Release**: a numbered version published automatically after each successful deployment to the main installation: one app image and the matching infrastructure code, with notes on what changed since the previous release and whether updating needs extra steps. The main installation runs every change to `main`; other operators choose which release to run.
- **Database backup**: the continuous copy of an installation's database, with 30 days of history, from which the database is restored on every start and after a disaster.
- **Start record**: a small record the skeleton writes each time it starts (time and version), used only to test that data survives restarts and deployments.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An operator who has not set up Muni before can go from an empty resource group to a working installation on their own domain in under 2 hours, following only the deployment guide.
- **SC-002**: A change pushed to `main` is live on the main installation within 15 minutes, with no manual step.
- **SC-003**: 100% of changes that fail to build or fail a test are stopped before they reach any installation, and the previous version keeps serving.
- **SC-004**: After a sleep, restart or deployment, 100% of data written more than 10 seconds before the stop is present.
- **SC-005**: After a period with no use, the first visitor sees the placeholder page within 2 seconds (ADR-023).
- **SC-006**: A deployment interrupts service for typically under 30 seconds, and never more than 60 seconds.
- **SC-007**: The operator can restore the database to a chosen point in the last 30 days in under 30 minutes, following the deployment guide.
- **SC-008**: A developer can go from a fresh clone to the app running locally in under 15 minutes.
- **SC-009**: A scan of the repository, the deployment logs and the app's logs finds zero secrets and zero personal data.
- **SC-010**: An idle installation costs under NOK 100 per month (OS-07).
- **SC-011**: Another operator can go from a plain clone to a working installation, and later update it to a newer release, with zero changes to tracked files in the repository.

## Assumptions

- The hosting, database, backup, monitoring and deployment choices are already made in ADR-002, ADR-003, ADR-004, ADR-014 and ADR-021. This spec does not reopen them.
- The placeholder page does not work offline. It has no user features to use offline, and the service worker comes with lists and tasks in feature 3 (PWA-02). This is the reason constitution principle III requires the spec to state.
- The placeholder page may be public. It shows no data, and sign-in comes in feature 2.
- A short pause in service during a deployment (SC-006) is acceptable, as ADR-002 already accepts that the server is gone for a few seconds during updates. Avoiding two writers to the database takes precedence over zero-downtime deployment.
- "At most the last 10 seconds" is how this spec makes "a few seconds" in HO-03 measurable.
- Keeping one copy of the app running costs about NOK 40–60 a month, which is accepted so that the app never waits for a cold start (ADR-023).
- The project owner has an Azure subscription, a domain with access to its DNS, and the GitHub repository. Other operators need an Azure subscription, a domain and a clone of the repository, but no GitHub account.
- Releases for other operators and the shared deploy command are decided in ADR-021, which supersedes ADR-019 and ADR-018 before it.
- Sign-in registrations, push keys and the administrator and allowlist settings are described in the guide but not used until later features.
- The questions listed for feature 1 in the [roadmap](../../docs/roadmap.md) (how the backup is reached, the order of first-time setup steps, when database migrations run) are technical and are settled in the plan.
