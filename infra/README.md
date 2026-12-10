# Infrastructure

The Azure setup is described as code in Bicep here, together with the one deploy command that every installation uses. Nothing in this folder names a tenant, subscription or resource group: each installation passes them, and its other settings, from outside the repo.

See [ADR-002](../docs/adr/0002-hosting-on-azure-container-apps.md), [ADR-021](../docs/adr/0021-one-deploy-command-and-releases-of-deployed-changes.md) and the [deployment guide](../docs/deployment.md).

## Contents

| Path | What it is |
| --- | --- |
| [main.bicep](main.bicep) | The template, at resource group scope. Resource names come from `environmentName`. |
| [modules/](modules/) | Monitoring, storage, identity, Key Vault, the container app and the budget |
| [deploy.sh](deploy.sh) | The deploy command ([contract](../specs/001-deployable-skeleton/contracts/deploy-command.md)) |
| [restore.sh](restore.sh) | Point-in-time restore of the database ([contract](../specs/001-deployable-skeleton/contracts/restore-command.md)) |
| [lib/settings.sh](lib/settings.sh) | Validation of the settings file, used by both commands |
| [settings.example.json](settings.example.json) | An example settings file with fake values ([contract](../specs/001-deployable-skeleton/contracts/settings-file.md)) |
| [deploy-identity-condition.txt](deploy-identity-condition.txt) | The condition that limits which roles the main installation's deploy identity may assign ([deployment guide](../docs/deployment.md#the-projects-main-installation)) |
| [tests/](tests/) | bats tests for the settings, the deploy command's checks, and that the condition allows exactly the roles the template assigns |

## Use

```sh
infra/deploy.sh --settings ~/muni.settings.json --version <release> [--what-if]
infra/restore.sh --settings ~/muni.settings.json --timestamp 2026-12-09T14:30:00Z
```

Both need `bash`, `az` with Bicep, `jq` and `curl`, all in Azure Cloud Shell. Settings files belong outside the repo; `infra/settings*.json` is ignored, except the example.

## Check

```sh
az bicep build --file infra/main.bicep --stdout > /dev/null
az bicep lint --file infra/main.bicep
pnpm test:infra        # bats tests; needs jq
shellcheck infra/*.sh infra/lib/*.sh
```
