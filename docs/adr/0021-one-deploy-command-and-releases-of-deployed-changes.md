# ADR-021: Infrastructure as code with Bicep, one deploy command, and releases of deployed changes

- **Status:** Accepted
- **Date:** 2026-12-10
- **Supersedes:** ADR-019

## Context

ADR-019 decided how Muni is deployed: Bicep, one deploy command that every installation uses, a GitHub Actions workflow that deploys the main installation on every push to `main`, and a release for every healthy deployment.

Building the workflow in feature 1 ([specs/001-deployable-skeleton](../../specs/001-deployable-skeleton/spec.md)) showed four things ADR-019 did not foresee:

- **Variables are printed in the logs.** GitHub Actions prints a step's `env:` values and its script, with expressions filled in, in the step's log header. A variable is printed in clear, a secret as `***`. The repo is public, so its workflow logs are public. ADR-019 kept the installation settings, which hold the alert recipient's email address, in a variable, so the address would be in every deploy log (OB-02). Masking it in a step does not help: that step's own header prints the variable first ([research R20](../../specs/001-deployable-skeleton/research.md#r20-the-main-installations-settings-in-github)).
- **A job's condition cannot read its environment's variables.** It is evaluated before the job enters the environment. A condition such as "deploy only if this copy of the repo is set up to deploy" therefore cannot use a variable of `production`.
- **Pushes that change nothing that runs are deployed anyway.** The image is tagged with the commit, so every push to `main` made a new revision, with a writer handover (ADR-020), and a release, also when the push changed only documentation or tests. Those releases had nothing new for operators ([research R21](../../specs/001-deployable-skeleton/research.md#r21-pushes-that-change-nothing-deployed)).
- **The deploy identity can hand out any access.** The template gives the app's managed identity access to Key Vault and Blob Storage, so the deploy identity needs the right to create role assignments. Without limits, that right lets whoever controls the pipeline give any role, Owner included, to anyone, and that access would outlive the incident ([research R22](../../specs/001-deployable-skeleton/research.md#r22-the-deploy-identitys-rights)).

The rest of ADR-019's context still holds: others run their own installation from a plain clone, in their own tenant, subscription and resource group (HO-07, HO-10), one person runs the server with under 1 hour of maintenance a month (NF-19), and the repo is public, so no secrets or personal data may live in it (ADR-015, OB-02).

## Decision

**Infrastructure** (unchanged from ADR-019)

- All Azure resources are described in Bicep in `infra/`: the Container App and its environment, the reminder job (ADR-005), Blob Storage for Litestream (ADR-004), Log Analytics and Application Insights with alerts (ADR-014), Key Vault, and the budget alert (HO-06).
- One template is deployed at resource group scope. Nothing in `infra/` names a tenant, subscription or resource group.

**One deploy command for everyone** (unchanged from ADR-019)

- The repo has one deploy command that deploys the Bicep template and a given app version to a resource group. It needs only the Azure CLI and the operator's own sign-in to Azure.
- Installation-specific settings (such as domain, region, environment name and alert recipient) are passed to the command in a settings file that is kept outside the tracked files of the repo. The repo has an example file and ignores the real ones.
- The command uses the infrastructure code that matches the version it deploys, or stops with a clear message if they do not match.
- The infrastructure and the app are always deployed together, by the one command. There is no separate path that deploys only the image or only the infrastructure.
- Secrets and personal data used for configuration of the app (sign-in client secrets, the Better Auth secret, VAPID keys, the administrator and allowlist email addresses) live in Azure Key Vault in the installation's resource group, are set by hand once, and are read by the Container App through a managed identity. The app receives them as environment variables (ADR-015) and does not know about Key Vault.

**The main installation** (changed)

- Every push to `main` is built and tested (OS-08). It is deployed only if it changes something that is deployed, compared with the last release: the app, the image or the infrastructure. A push that changes only documentation, specs, tests, the workflow or linter settings is not deployed or released; its changes go out with the next deployed push. A manual run of the workflow on `main` always deploys.
- A deployed push builds the container image, pushes it to GitHub Container Registry, and deploys it with the same deploy command that other operators use.
- The main installation is the GitHub environment `production`. The installation settings, which hold the alert recipient's email address, are an **environment secret**, `INSTALLATION_SETTINGS`. The workflow masks the email address on its own before any other step runs, writes the settings file from the secret, and calls the command.
- `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID` are **repository variables**. They are not secrets. The deploy job's condition reads `AZURE_CLIENT_ID`, so a copy of the repo without them builds and tests, but does not try to deploy. The resource group is in the settings file.
- The workflow signs in to Azure with OpenID Connect. The deploy identity has rights only on the main installation's resource group: *Contributor*, and *Role Based Access Control Administrator* limited by a condition to assigning only the roles the template gives the app's managed identity, and only to service principals. A test fails if the template assigns a role the condition does not allow.
- The workflow's actions are pinned to a commit, so a moved or compromised tag cannot change what runs with the deploy identity.

**Releases** (changed: one per deployed push, not one per push)

- Every deployment to the main installation that succeeds, and after which the app reports healthy, is automatically published as a release: a git tag, a public image in GitHub Container Registry with the same version, and release notes listing the changes since the previous release, including those of pushes that were not deployed.
- Release numbers are set automatically and always increase.
- A change that needs anything beyond running the deploy command again when updating must say so, and the release notes show it clearly.

**Other installations** (unchanged from ADR-019)

- Other operators clone the repo, check out a release, write their settings file, and run the deploy command. They update by checking out a newer release and running the command again.
- They need no fork, no GitHub account and no pipeline. Nothing about their installation is stored in this repo or in this project's GitHub.

**Environments** (unchanged from ADR-019)

- There is one permanent environment for the project: `production`.
- Development and testing happen locally: the same container image with Docker, and a tunnel to test on real phones over HTTPS.
- When something can only be tested in Azure, a temporary installation is created with the deploy command in its own resource group, and deleted afterwards.

## Consequences

- Anyone can run their own installation from a plain clone, without code changes, and choose when to update.
- Every deployed push tests the exact deploy path other operators use, and every release has already run in the main installation before anyone else gets it.
- Pushes with only documentation or tests cause no restart of the app and no empty release. Releases still come often, one per deployed push, so operators must be able to skip releases and update straight to the newest one without losing data.
- The list of files that are not deployed must be kept right. A file missing from it only causes an extra deploy, never a missed one. Because the comparison is with the last release, a deploy that failed is tried again with the next deployed push.
- The project's production installation is in effect the test environment for releases. A bug that passes the tests and the health check still reaches the release feed; operators can stay on an older release, and the next fix is released automatically.
- The project must keep the image in GitHub Container Registry public, and keep old release images available.
- Changes that need manual steps when updating must be marked by whoever makes them, or operators will miss them. A new role in the template is such a change: the condition on the deploy identity must be updated by hand before the deploy.
- There is no Terraform state and no Azure credentials in GitHub. The main installation's settings, including the alert recipient's email address, are stored in GitHub as an environment secret. FR-005 in the feature 1 spec says configuration with personal data must never be in the deployment pipeline, so it must be updated to allow this one value.
- The Azure IDs and the resource group are not secret and appear in the public workflow logs.
- Someone who controls the pipeline can still deploy any image, which runs with the app's managed identity and can read its data. The limit on role assignments stops access from being handed out, not the pipeline from being misused.
- Pinned actions do not update themselves. They must be updated by hand now and then.
- Some steps are done by hand, once per installation: the resource group, the Key Vault secrets, DNS for the domain, and the Microsoft and Google sign-in registrations. For the main installation also the deploy identity with its limited roles, the repository variables, and the GitHub environment with its secret. They are described in [docs/deployment.md](../deployment.md).

## Alternatives considered

- **Keep ADR-019 as it is:** the email address would be in every public deploy log, the deploy job could not tell whether a copy of the repo is set up to deploy, every push would make a revision and a release, and the deploy identity could hand out any access.
- **Keep the settings in a variable, and mask the email address first:** the masking step's own log header prints the variable before the mask takes effect.
- **Keep the alert recipient in Key Vault instead of GitHub:** the first deployment creates the Key Vault, so it cannot read the address from there.
- **Deploy the infrastructure only when `infra/` changes, and the app only when the app changes:** needs a second deploy path for the image alone, so the main installation no longer tests the command other operators use. An infrastructure-only deploy must know which image runs, a change to both must deploy in the right order, and a release would no longer be one matching template and image.
- **Deploy the infrastructure only by hand:** the same problems, and an infrastructure change could reach a release without having been deployed first.
- **Path filters on the workflow's trigger:** they compare with the previous push only, so a failed deploy would not be tried again, and they would also skip building and testing.
- **Create the role assignments by hand, and give the deploy identity *Contributor* only:** removes a little more risk, but adds a second way to deploy the main installation, a hand step for every new role, lost assignments when a resource is recreated, and the main installation no longer tests the part of the template other operators run.
- **GitOps, with the platform pulling from git, so GitHub needs no rights on Azure:** needs Azure Kubernetes Service instead of Container Apps (ADR-002), a cluster that costs more and needs more upkeep than SC-010 and NF-19 allow, and the Azure resources would still need a push deploy.
- **A separate deploy path for the pipeline**, and **Terraform**: rejected in ADR-019 for the same reasons; nothing has changed.
