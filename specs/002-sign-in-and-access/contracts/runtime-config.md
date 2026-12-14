# Contract: container environment variables (feature 2)

This adds to [feature 1's runtime configuration](../../001-deployable-skeleton/contracts/runtime-config.md). `apps/server/src/config.ts` validates the new variables at start. Its error messages name a variable, never its value. Every variable below is already in [.env.example](../../../.env.example), except `MICROSOFT_AUTHORITY` and `MUNI_SECRETS_STAMP`, which are added.

| Variable | Required | Source in Azure | Meaning |
| --- | --- | --- | --- |
| `APP_URL` | yes in Azure; default `http://localhost:8080` | Template: `https://<customDomain>` once bound, otherwise the app's default address | The app's public address. It is Better Auth's `baseURL`, the only trusted origin, and the origin the CSRF check compares with. |
| `BETTER_AUTH_SECRET` | for sign-in | Key Vault `BETTER-AUTH-SECRET` | At least 32 random characters. Signs cookies and derives keys. |
| `MICROSOFT_CLIENT_ID` | for sign-in | Key Vault `MICROSOFT-CLIENT-ID` | The app registration's client ID. It is not secret, but is kept together with the secret. |
| `MICROSOFT_CLIENT_SECRET` | for sign-in | Key Vault `MICROSOFT-CLIENT-SECRET` | The app registration's client secret |
| `MICROSOFT_AUTHORITY` | no | not set | Default `https://login.microsoftonline.com`. For tests and local development with the fake Microsoft only. Refused when `NODE_ENV=production` and different from the default. |
| `ADMIN_EMAIL` | no | Key Vault `ADMIN-EMAIL` (required by the deploy command) | The administrator's email address (AC-11). Without it, nobody is the administrator. |
| `ALLOWED_EMAILS` | no | Key Vault `ALLOWED-EMAILS`, when it exists | Email addresses that may create an account (AC-12), separated by commas, semicolons or whitespace. Invalid entries are ignored, and only their count is logged. **Removed in feature 4**: the allowlist is in the database and on the admin page ([ADR-024](../../../docs/adr/0024-allowlist-in-the-database.md)). The server ignores the variable, and the deploy command no longer references the secret. |
| `MUNI_SECRETS_STAMP` | no | Template, from the deploy command | A hash of the secrets' names and update times. It is not secret. A change gives a new revision, so changed secret values take effect ([R10](../research.md#r10-configuration-secrets-and-the-deploy-command)). |

**Sign-in turned off**: if any of `BETTER_AUTH_SECRET`, `MICROSOFT_CLIENT_ID` or `MICROSOFT_CLIENT_SECRET` is missing, the server starts with sign-in turned off and logs which variables are missing ([R11](../research.md#r11-running-without-sign-in-configured)).

**Personal data**: `ADMIN_EMAIL` and `ALLOWED_EMAILS` (until feature 4) contain email addresses. They are kept in Key Vault and never logged (OB-02).
