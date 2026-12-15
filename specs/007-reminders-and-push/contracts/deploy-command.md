# Contract: the VAPID keys in configuration and the deploy command (feature 6)

This changes [feature 2's deploy command contract](../../002-sign-in-and-access/contracts/deploy-command.md) (check 7) and [runtime configuration](../../002-sign-in-and-access/contracts/runtime-config.md) ([research R10](../research.md#r10-the-vapid-keys-key-vault-and-the-deploy-command)).

## Environment variables

| Variable | Required | Rule |
| --- | --- | --- |
| `VAPID_PUBLIC_KEY` | With `VAPID_PRIVATE_KEY` | base64url, an uncompressed P-256 public key (65 bytes) |
| `VAPID_PRIVATE_KEY` | With `VAPID_PUBLIC_KEY` | base64url, a P-256 private key (32 bytes). A secret: never logged |
| `VAPID_SUBJECT` | No | `mailto:` or `https:` URL. Default `APP_URL` |

- **Both keys**: push is on.
- **Neither**: push is off. `GET /api/push` gives `publicKey: null`, `PUT /api/push/subscription` answers `409 not_configured`, and the sender settles due reminders as `sent` without sending. The server logs once at start: `push is turned off: VAPID keys missing`.
- **Only one, or a key that does not parse**: the server refuses to start, with `Invalid configuration: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must both be set` or `VAPID_PRIVATE_KEY is invalid`. Never a value.

`apps/server/src/config.ts` gains `push: { mode: "configured", publicKey, privateKey, subject } | { mode: "not_configured" }`. `.env.example` already lists the three variables. Its comment is updated to cite ADR-026, and `VAPID_SUBJECT=` is left empty so that the default applies.

## Key Vault secrets

| Secret | Environment variable |
| --- | --- |
| `VAPID-PUBLIC-KEY` | `VAPID_PUBLIC_KEY` |
| `VAPID-PRIVATE-KEY` | `VAPID_PRIVATE_KEY` |

The template already makes each referenced secret name into the variable of the same name with `_` for `-` (`signInSecrets` in `infra/modules/container-app.bicep`). The template does not change.

## Check 7: an optional pair

`infra/lib/secrets.sh` keeps `SECRETS_REQUIRED` for sign-in, and adds `SECRETS_OPTIONAL_PUSH=(VAPID-PUBLIC-KEY VAPID-PRIVATE-KEY)`:

| In Key Vault | Result |
| --- | --- |
| Both | Both are referenced (added to `SIGN_IN_SECRETS`, and to the stamp, so a changed key starts a new revision). Log: `check 7: push secrets found` |
| Neither | Not referenced. The deployment goes on with push turned off, and the next steps are printed after it: the command that makes the keys, and the two `az keyvault secret set` commands |
| One | The deployment stops with nothing changed, naming the missing one and printing its command |
| The running app references one that is now gone | The deployment stops, as for a missing sign-in secret |

New `bats` tests in `infra/tests/` cover the four rows.

## Making the keys

```sh
pnpm --filter @muni/server exec web-push generate-vapid-keys --json
```

[docs/deployment.md](../../../docs/deployment.md) gets a step "7. Turn on notifications" after "6. Turn on sign-in", with this command and the two `az keyvault secret set --vault-name <vault> --name VAPID-PUBLIC-KEY --value <publicKey>` commands, and the warning that a new pair of keys makes every device turn notifications on again.

## Release note

The commit that adds check 7's pair carries:

```text
Upgrade-Note: Notifications stay off until you add the Key Vault secrets VAPID-PUBLIC-KEY and VAPID-PRIVATE-KEY (docs/deployment.md, step 7 "Turn on notifications") and run the deploy command again. The update works without them.
```
