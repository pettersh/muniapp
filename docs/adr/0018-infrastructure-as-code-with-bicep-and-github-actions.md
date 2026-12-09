# ADR-018: Infrastructure as code with Bicep, deployed by GitHub Actions

- **Status:** Superseded by ADR-019
- **Date:** 2026-12-09

## Context

ADR-015 says the Azure resources are described as code, but left the tool open (Bicep or Terraform). Nothing says how the app gets from the repo to Azure, where secrets are kept, or which environments exist.

Others must be able to set up their own installation (HO-07), each in their own Azure tenant, subscription and resource group. One person runs the server with under 1 hour of maintenance a month (NF-19), and there are fewer than 20 users. The repo is public, so no secrets or personal data may live in it (ADR-015, OB-02).

## Decision

**Infrastructure**

- All Azure resources are described in Bicep in `infra/`: the Container App and its environment, the reminder job (ADR-005), Blob Storage for Litestream (ADR-004), Log Analytics and Application Insights with alerts (ADR-014), Key Vault, and the budget alert (HO-06).
- One template is deployed at resource group scope. Installation-specific values, such as the environment name, domain and region, are parameters. Nothing in `infra/` names a tenant, subscription or resource group.

**Where an installation goes**

- Each installation is a GitHub environment (for example `production`) with the variables `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_RESOURCE_GROUP` and `AZURE_CLIENT_ID`. These are not secrets.
- The person who sets up an installation creates the resource group and a deploy identity by hand, once. The deploy identity has rights only on that resource group.
- GitHub Actions signs in to Azure with OpenID Connect (a federated credential bound to the GitHub environment), so no Azure password or key is stored in GitHub.

**Deployment**

- On every push to `main`, one GitHub Actions workflow builds and tests the code (OS-08), builds the container image, pushes it to GitHub Container Registry tagged with the commit, and deploys the Bicep template with that image tag to the `production` environment.
- The image is public, so Container Apps pulls it without registry credentials.

**Secrets**

- Secrets and personal data used for configuration (sign-in client secrets, the Better Auth secret, VAPID keys, the administrator and allowlist email addresses) live in Azure Key Vault in the installation's resource group. They are set by hand when the installation is set up.
- The Container App reads them through a managed identity, and receives them as environment variables (ADR-015). The app itself does not know about Key Vault.

**Environments**

- There is one permanent environment: `production`.
- Development and testing happen locally: the same container image with Docker, and a tunnel (for example VS Code port forwarding) to test on real phones over HTTPS.
- When something can only be tested in Azure, a temporary environment is created from the same template in its own resource group and GitHub environment, and deleted afterwards.

## Consequences

- Whoever sets up an installation decides the tenant, subscription and resource group, and can see exactly which rights the deploy identity has.
- There is no Terraform state to store, lock or protect.
- No Azure credentials and no installation secrets live in GitHub.
- Key Vault is one more resource, at a cost of a few kroner a month at most.
- Some steps cannot be done in Bicep and are done by hand, once: the resource group, the deploy identity, the Key Vault secrets, DNS for the domain, and the Microsoft and Google sign-in registrations. They are described in [docs/deployment.md](../deployment.md).
- Every push to `main` deploys to production. Before launch, production is in effect the test environment. After launch, mistakes are rolled back with Container Apps revisions, and data is restored with Litestream (30 days of history).
- Bicep ties the infrastructure code to Azure. The container itself still runs anywhere (HO-08).

## Alternatives considered

- **Terraform:** works across clouds, but needs a state file that must be stored and protected, and portability of the infrastructure is not a goal (HO-08 is about the container).
- **Secrets as GitHub environment secrets** passed to the Container App on each deploy: one less resource, but the values would be copied into GitHub, and a new installation would have to trust GitHub with them.
- **A permanent test environment:** closer to production, but doubles the DNS, sign-in registrations, secrets and alerts to keep up, for a handful of users.
- **Deploying by hand from a developer machine:** no pipeline to build, but easy to forget a step, and no record of what was deployed.
