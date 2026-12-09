# Infrastructure

The Azure setup is described as code in Bicep here, together with the one deploy command that every installation uses. Nothing in this folder names a tenant, subscription or resource group: each installation passes them, and its other settings, from outside the repo.

See [ADR-002](../docs/adr/0002-hosting-on-azure-container-apps.md), [ADR-019](../docs/adr/0019-one-deploy-command-and-automatic-releases.md) and the [deployment guide](../docs/deployment.md).
