# Contract: deploy command (changes in feature 2)

This adds to [feature 1's deploy command contract](../../001-deployable-skeleton/contracts/deploy-command.md). The usage, the arguments, the exit codes and checks 1–6 are unchanged. The design is in [research R10](../research.md#r10-configuration-secrets-and-the-deploy-command).

## Check 7: sign-in secrets

The command lists the secrets in the installation's Key Vault through Azure Resource Manager (`Microsoft.KeyVault/vaults/secrets`). This gives names and update times, never values. The deploy identity's Contributor role is enough.

| Situation | Result |
| --- | --- |
| No Key Vault yet (new installation) | Continue without sign-in secrets. After deploying, print the secrets to set and the guide section to follow. |
| Key Vault exists, and none of the required secrets exist, and the running app has no sign-in secrets | Same as a new installation |
| Some, but not all, required secrets exist | **Stop with exit code 1**, change nothing. Name the missing secrets and print the `az keyvault secret set` command for each. |
| The running app references sign-in secrets, and one of them is now missing | **Stop with exit code 1**, change nothing |
| All required secrets exist | Continue. Reference the required secrets, and the optional ones that exist. |

**Required**: `BETTER-AUTH-SECRET`, `MICROSOFT-CLIENT-ID`, `MICROSOFT-CLIENT-SECRET` and `ADMIN-EMAIL`.

**Optional**: `ALLOWED-EMAILS`.

## New template parameters

The command passes these to `infra/main.bicep`:

| Parameter | Value |
| --- | --- |
| `signInSecrets` | The names of the secrets to reference: all the required ones, plus the optional ones that exist. Empty when sign-in is not set up yet. |
| `secretsStamp` | SHA-256 of the sorted `name:updated` pairs of those secrets. Set as `MUNI_SECRETS_STAMP`, so that a changed secret gives a new revision. |

The template also sets `APP_URL` ([runtime-config.md](runtime-config.md)).

## Applying a changed allowlist or administrator

1. Set the new value: `az keyvault secret set --vault-name <vault> --name ALLOWED-EMAILS --value "…"`
2. Run the deploy command again with the version that runs now.

The stamp changes, so a new revision starts and reads the new value. Nothing is built.

## `--what-if` and `--json`

- `--what-if` also runs check 7, and reports the secrets that would be referenced.
- The JSON summary gains `"signIn": "configured" | "not_configured"`.
- No secret value is printed.
