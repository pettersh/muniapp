# Infrastructure

The Azure setup is described as code in Bicep here, and deployed by GitHub Actions. Nothing in this folder names a tenant, subscription or resource group: each installation sets them in its GitHub environment.

See [ADR-002](../docs/adr/0002-hosting-on-azure-container-apps.md), [ADR-018](../docs/adr/0018-infrastructure-as-code-with-bicep-and-github-actions.md) and the [deployment guide](../docs/deployment.md).
