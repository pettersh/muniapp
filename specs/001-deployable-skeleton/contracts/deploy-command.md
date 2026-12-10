# Contract: deploy command

`infra/deploy.sh` is the one command that deploys an installation, used both by other operators and by the pipeline (FR-007b, ADR-021).

Feature 2 adds check 7, the sign-in secrets, two template parameters and a `signIn` field in the JSON summary: see [specs/002-sign-in-and-access/contracts/deploy-command.md](../../002-sign-in-and-access/contracts/deploy-command.md).

## Usage

```sh
infra/deploy.sh --settings <file> --version <version> [--what-if] [--allow-older] [--json]
```

| Argument | Required | Meaning |
| --- | --- | --- |
| `--settings <file>` | yes | Path to the installation's settings file ([settings-file.md](settings-file.md)), anywhere on disk |
| `--version <version>` | yes | A release version (`muniapp-YYYY-MM-DD_HHmm`), or `sha-<40-hex commit>` for the pipeline |
| `--what-if` | no | Shows what would change, and changes nothing |
| `--allow-older` | no | Allows deploying a release older than the one running (see check 6) |
| `--json` | no | Prints a JSON summary on stdout |

**Needs**: `bash`, `az` with Bicep, `git`, `jq`, and a sign-in to Azure (`az login` for operators, OIDC in the pipeline). All of these are available in Azure Cloud Shell.

## Checks before deploying

The command checks the following, and on any failure stops with a clear message and changes nothing:

1. The settings file is valid ([settings-file.md](settings-file.md)), including that `location` is an EU/EEA region.
2. The signed-in account can use `subscriptionId`, and `resourceGroup` exists.
3. The checkout matches the version:
   - for a release, `git describe --exact-match --tags HEAD` equals the version;
   - for `sha-<commit>`, `git rev-parse HEAD` equals the commit.
4. `infra/` has no local changes.
5. The image `<image>:<version>` exists in the registry.
6. **Not older than what runs:** if the installation already runs a release, and the requested version is an older release, the command stops, unless `--allow-older` is given. The guide warns against using it. Versions of the form `sha-<commit>` cannot be ordered, so they are never refused; the guide warns that rolling back to code older than the database's migrations is unsafe.

## What it does

1. Deploys `infra/main.bicep` at resource group scope, with the settings and the version (`image`, `appVersion`).
2. **Domain:** if `customDomain` is set and no managed certificate exists for it yet, it deploys a second time to create the certificate and bind it ([research R7](../research.md#r7-first-time-setup-order-and-the-custom-domain)).
3. Waits until `GET /health` on the app answers `200`, with `version` equal to the requested version, for at most 10 minutes.
4. Prints:
   - the app's address
   - the domain verification ID and the DNS records to create, if `customDomain` is empty or not yet bound
   - the deployed version

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Deployed, and healthy with the requested version |
| `1` | A check failed; nothing was changed |
| `2` | The deployment failed |
| `3` | Deployed, but not healthy with the requested version within 10 minutes |

The pipeline publishes a release only on `0`.

## Output

Human-readable lines on stderr. With `--json`, a JSON summary on stdout:

```json
{ "version": "...", "url": "...", "domainVerificationId": "..." }
```

No secrets or settings values other than those shown above are printed.
