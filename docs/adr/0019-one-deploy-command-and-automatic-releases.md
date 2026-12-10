# ADR-019: Infrastructure as code with Bicep, one deploy command and automatic releases

- **Status:** Superseded by ADR-021
- **Date:** 2026-12-09
- **Supersedes:** ADR-018

## Context

ADR-018 chose Bicep and GitHub Actions, and assumed that every installation is a GitHub environment in a copy (fork) of the repo, with its own pipeline that builds its own image.

When feature 1 was specified ([specs/001-deployable-skeleton](../../specs/001-deployable-skeleton/spec.md)), it was decided that others should not need a fork, a GitHub account or a pipeline of their own to run Muni. They clone the repo and deploy a ready-built, published version. That needs releases, which ADR-018 did not have, and a way to deploy that works the same for everyone.

The rest of ADR-018 still holds: others must be able to set up their own installation in their own tenant, subscription and resource group (HO-07, HO-10). One person runs the server with under 1 hour of maintenance a month (NF-19). The repo is public, so no secrets or personal data may live in it (ADR-015, OB-02).

## Decision

**Infrastructure** (unchanged from ADR-018)

- All Azure resources are described in Bicep in `infra/`: the Container App and its environment, the reminder job (ADR-005), Blob Storage for Litestream (ADR-004), Log Analytics and Application Insights with alerts (ADR-014), Key Vault, and the budget alert (HO-06).
- One template is deployed at resource group scope. Nothing in `infra/` names a tenant, subscription or resource group.

**One deploy command for everyone**

- The repo has one deploy command that deploys the Bicep template and a given app version to a resource group. It needs only the Azure CLI and the operator's own sign-in to Azure.
- Installation-specific settings (such as domain, region, environment name and alert recipient) are passed to the command in a settings file that is kept outside the tracked files of the repo. The repo has an example file and ignores the real ones.
- The command uses the infrastructure code that matches the version it deploys, or stops with a clear message if they do not match.
- Secrets and personal data used for configuration (sign-in client secrets, the Better Auth secret, VAPID keys, the administrator and allowlist email addresses) live in Azure Key Vault in the installation's resource group, are set by hand once, and are read by the Container App through a managed identity. The app receives them as environment variables (ADR-015) and does not know about Key Vault.

**The main installation**

- On every push to `main`, a GitHub Actions workflow builds and tests the code (OS-08), builds the container image, pushes it to GitHub Container Registry, and deploys it to the main installation with the same deploy command that other operators use.
- The main installation is the GitHub environment `production`. Its variables (`AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_RESOURCE_GROUP`, `AZURE_CLIENT_ID` and the installation settings) are not secrets. The workflow turns them into a settings file and calls the command.
- The workflow signs in to Azure with OpenID Connect. The deploy identity has rights only on the main installation's resource group.
- A copy of the repo without the `production` environment builds and tests, but does not try to deploy.

**Releases**

- Every deployment to the main installation that succeeds, and after which the app reports healthy, is automatically published as a release: a git tag, a public image in GitHub Container Registry with the same version, and release notes listing the changes since the previous release.
- Release numbers are set automatically and always increase. Their exact format is decided in the plan for feature 1.
- A change that needs anything beyond running the deploy command again when updating must say so, and the release notes show it clearly.

**Other installations**

- Other operators clone the repo, check out a release, write their settings file, and run the deploy command. They update by checking out a newer release and running the command again.
- They need no fork, no GitHub account and no pipeline. Nothing about their installation is stored in this repo or in this project's GitHub.

**Environments** (unchanged from ADR-018)

- There is one permanent environment for the project: `production`.
- Development and testing happen locally: the same container image with Docker, and a tunnel to test on real phones over HTTPS.
- When something can only be tested in Azure, a temporary installation is created with the deploy command in its own resource group, and deleted afterwards.

## Consequences

- Anyone can run their own installation from a plain clone, without code changes, and choose when to update.
- Every push to `main` tests the exact deploy path other operators use, and every release has already run in the main installation before anyone else gets it.
- The project's production installation is in effect the test environment for releases. A bug that passes the tests and the health check still reaches the release feed; operators can stay on an older release, and the next fix is released automatically.
- Releases are frequent, one per successful push. Operators must be able to skip releases and update straight to the newest one without losing data.
- The project must keep the image in GitHub Container Registry public, and keep old release images available.
- Changes that need manual steps when updating must be marked by whoever makes them, or operators will miss them.
- There is no Terraform state, and no Azure credentials or installation secrets in GitHub.
- Some steps are done by hand, once per installation: the resource group, the Key Vault secrets, DNS for the domain, and the Microsoft and Google sign-in registrations. For the main installation also the deploy identity and the GitHub environment. They are described in [docs/deployment.md](../deployment.md).

## Alternatives considered

- **Each installation as a fork with its own pipeline (ADR-018):** no release process needed, but others need a GitHub account, must keep their fork in sync, and build their own images.
- **Releases made by hand when the maintainer chooses:** more control over what others get, but someone has to remember to do it, and releases would fall behind.
- **A separate deploy path for the pipeline:** the operators' path would only be tested when someone outside the project used it.
- **Terraform:** works across clouds, but needs a state file that must be stored and protected, and portability of the infrastructure is not a goal (HO-08 is about the container).
