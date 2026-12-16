# Deployment

How to run your own installation of Muni on Azure, how the project's main installation is deployed, and how to develop and test locally. The decisions behind this guide are in [ADR-002](adr/0002-hosting-on-azure-container-apps.md), [ADR-021](adr/0021-one-deploy-command-and-releases-of-deployed-changes.md) and [ADR-022](adr/0022-single-writer-with-a-blob-lease-and-revision-order.md).

## Overview

- All Azure resources are created by the Bicep template [infra/main.bicep](../infra/main.bicep).
- One deploy command, [infra/deploy.sh](../infra/deploy.sh), deploys the template and a given version of the app to a resource group. Everyone uses it: you by hand, and the project's own pipeline.
- Every successful deployment of the project's main installation is published as a **release**: a version such as `muniapp-2026-12-09_1432`, a public container image with the same tag, and release notes.
- To run your own installation, you clone the repo, pick a release and run the deploy command with your own settings. You need no fork, no GitHub account and no code changes.

## What you need

- An Azure subscription, and the role **Owner** on the resource group you deploy to (or **Contributor** and **Role Based Access Control Administrator**). The template grants the app's managed identity access to Blob Storage and Key Vault, which needs the second role.
- `bash`, `az` with Bicep, `git`, `jq` and `curl`. [Azure Cloud Shell](https://shell.azure.com) has all of them, so you can deploy from a browser on any computer.
- A clone of the repo.
- Later, a domain you control, with access to its DNS records. You can start without one.

## Set up your own installation

### 1. Choose where it goes

Sign in to the tenant you want, pick the subscription, and create the resource group in Norway East or another EU/EEA region (NF-12, HO-05):

```sh
az login --tenant <tenant-id>
az group create --name <resource-group> --location norwayeast --subscription <subscription-id>
```

All resources are created in the region from your settings file. The deploy command refuses regions outside the EU/EEA.

The subscription must be registered for the resource providers the template uses. Most are registered in most subscriptions, but `Microsoft.App` (Container Apps) often is not, and without it the deployment fails with `MissingSubscriptionRegistration`. Registering needs rights on the subscription, not only the resource group, so do it once yourself, also for the main installation, whose deploy identity cannot:

```sh
for ns in Microsoft.App Microsoft.OperationalInsights Microsoft.Insights Microsoft.KeyVault Microsoft.Storage Microsoft.ManagedIdentity Microsoft.Consumption Microsoft.AlertsManagement; do
  az provider register --namespace "$ns" --subscription <subscription-id> --wait
done
```

### 2. Pick a release

Releases are listed on the repo's [Releases page](https://github.com/pettersh/muniapp/releases). Read the release notes, then check out the release you want, so that the infrastructure code matches the app version:

```sh
git clone https://github.com/pettersh/muniapp.git
cd muniapp
git checkout <release>          # for example muniapp-2026-12-09_1432
```

### 3. Write your settings file

Copy [infra/settings.example.json](../infra/settings.example.json) to a place outside the repo, and fill it in:

```sh
cp infra/settings.example.json ~/muni.settings.json
```

| Field | What to put there |
| --- | --- |
| `subscriptionId` | Your subscription ID |
| `resourceGroup` | The resource group from step 1 |
| `location` | The same region, for example `norwayeast` |
| `environmentName` | A short name, 3–12 lowercase letters and digits, used in resource names, for example `home` |
| `customDomain` | Leave it empty for now (step 5) |
| `alertEmail` | Where the budget alerts, the forecast alert and the health alerts go |
| `budgetAmount` | Monthly budget, default 100. It is in your subscription's **billing currency**: if you are not billed in NOK, convert NOK 100 to your currency. |
| `image` | Leave it as it is, unless you publish your own images |

The file holds your email address, so keep it out of the repo. The repo also ignores `infra/settings*.json`, so a settings file there is never committed by mistake. Unknown fields are rejected, so typos are caught.

### 4. Deploy

```sh
infra/deploy.sh --settings ~/muni.settings.json --version <release>
```

The command first checks the settings, your access to the subscription and resource group, that the checkout matches the release, that `infra/` has no local changes, and that the image exists. If anything is wrong it stops, says what, and changes nothing. With `--what-if` it shows what would change, without changing it.

It then creates all resources and waits until the app reports healthy with the new version, at most 10 minutes. The first deployment takes about 5–10 minutes. At the end it prints the app's address, such as `https://ca-muni-home.<random>.norwayeast.azurecontainerapps.io`, and the DNS records for your domain:

```text
deploy: address: https://ca-muni-home.happyfield-1234abcd.norwayeast.azurecontainerapps.io
deploy: version: muniapp-2026-12-09_1432
deploy: to use your own domain, create these DNS records, set customDomain and run this command again:
deploy:   TXT    asuid.<your domain>    0123456789ABCDEF...
deploy:   CNAME  <your domain>    ca-muni-home.happyfield-1234abcd.norwayeast.azurecontainerapps.io
```

Exit codes: `0` deployed and healthy, `1` a check failed and nothing was changed, `2` the deployment failed, `3` deployed but not healthy in time. The full contract is in [specs/001-deployable-skeleton/contracts/deploy-command.md](../specs/001-deployable-skeleton/contracts/deploy-command.md).

The first deployment has no secrets to set: the app reaches Blob Storage with its managed identity, and Key Vault is created empty. Sign-in stays turned off until you set its secrets in step 6, and the command ends by printing which ones.

### 5. Connect your domain

1. Create the two DNS records the deploy command printed, at your DNS provider:
   - a `TXT` record `asuid.<your domain>` with the verification ID, which proves the domain is yours;
   - a `CNAME` record from your domain to the app's address. For a domain without a subdomain, such as `example.com`, a CNAME is not allowed: create an `A` record to the IP address the command printed instead.
2. Wait until the records are visible, usually a few minutes. You can check with `nslookup -type=TXT asuid.<your domain>`.
3. Set `customDomain` in your settings file, and run the same deploy command again.

The command adds the domain, creates a free managed certificate (HO-09), and binds it. This takes a few minutes. If the records are not in place yet, it stops with exit code 2 and prints them again; the app keeps working on its default address.

### 6. Turn on sign-in

People sign in with a personal Microsoft account (Outlook.com, Hotmail, Live). Only the administrator, the addresses on the allowlist and people with an invitation link can create an account (ADR-008). The administrator keeps the allowlist on the admin page (ADR-024).

1. **Register the app at Microsoft.** In the [Microsoft Entra admin center](https://entra.microsoft.com), go to *App registrations* and choose *New registration*:
   - **Supported account types**: *Personal Microsoft accounts only*.
   - **Redirect URI**: platform *Web*, `https://<your domain>/api/auth/callback/microsoft`. Use the app's default address instead if you have no domain yet, and add the domain's URI when you connect it.
   - Under *API permissions*, keep only the delegated Microsoft Graph permissions `openid`, `profile` and `email`.
   - Under *Certificates & secrets*, add a client secret. Copy its **value**, and note its expiry date (see [Renew the Microsoft client secret](#renew-the-microsoft-client-secret)).
   - Copy the **Application (client) ID** from the *Overview* page.
2. **Give yourself access to the secrets.** The deploy command found or created the Key Vault; its name starts with `kv-muni-`. Give yourself the role **Key Vault Secrets Officer** on it:

   ```sh
   vault=$(az keyvault list --resource-group <resource group> --query "[?tags.app=='muni'].name | [0]" -o tsv)
   az role assignment create --role "Key Vault Secrets Officer" \
     --assignee "$(az ad signed-in-user show --query id -o tsv)" \
     --scope "$(az keyvault show --name "$vault" --query id -o tsv)"
   ```

3. **Set the secrets**, all four required ones before you deploy again:

   ```sh
   az keyvault secret set --vault-name "$vault" --name BETTER-AUTH-SECRET --value "$(openssl rand -base64 48)"
   az keyvault secret set --vault-name "$vault" --name MICROSOFT-CLIENT-ID --value <client ID>
   az keyvault secret set --vault-name "$vault" --name MICROSOFT-CLIENT-SECRET --value <client secret value>
   az keyvault secret set --vault-name "$vault" --name ADMIN-EMAIL --value <your email address>
   ```

4. **Run the deploy command again** with the version that runs now. It prints `sign-in: configured`.
5. **Sign in as the administrator**, open the admin page from the profile menu, and add the addresses of the people who may create an account under *Allowlist*.

The secrets never leave Key Vault: the template references them by name, and the app's managed identity reads them when a revision starts. The deploy command reads only their names and update times.

**If some secrets are missing**, the deploy command stops before it changes anything (check 7), names the missing secrets, and prints the command that sets each. This also happens when a secret the running app uses has been deleted. Set the secrets and run the command again. The full contract is in [specs/002-sign-in-and-access/contracts/deploy-command.md](../specs/002-sign-in-and-access/contracts/deploy-command.md).

### 7. Turn on notifications

Reminders reach a device as push notifications (ADR-026). They need a pair of keys that identify your installation to the push services. Without the keys, everything else works and the settings page says notifications are not set up.

1. **Make a pair of keys** in the repository:

   ```sh
   pnpm --filter @muni/server exec web-push generate-vapid-keys --json
   ```

2. **Set them in Key Vault**, both of them (you have the role from step 6):

   ```sh
   az keyvault secret set --vault-name "$vault" --name VAPID-PUBLIC-KEY --value <publicKey>
   az keyvault secret set --vault-name "$vault" --name VAPID-PRIVATE-KEY --value <privateKey>
   ```

3. **Run the deploy command again** with the version that runs now. It prints `push: configured`.

Keep the keys. **A new pair of keys makes every device turn notifications on again**, because the push services only accept the key a device subscribed with. If only one of the two secrets is set, the deploy command stops before it changes anything and prints the command for the other. The full contract is in [specs/007-reminders-and-push/contracts/deploy-command.md](../specs/007-reminders-and-push/contracts/deploy-command.md).

## Update your installation

1. Read the release notes for every release since the one you run. The section **Before you update** lists anything you must do beyond running the deploy command.
2. Check out the new release and run the deploy command with the same settings file:

   ```sh
   git fetch --tags
   git checkout <newer release>
   infra/deploy.sh --settings ~/muni.settings.json --version <newer release>
   ```

You can skip releases and go straight to the newest one. Your data is kept: the app restores its database from the backup on every start.

## Change who may sign in

The administrator adds and removes addresses on the admin page, under *Allowlist*. A change works at the next sign-in, with no deployment. Taking an address off the allowlist stops new accounts for it; an account that exists already keeps working. Members of a list can also invite people with a link.

Before feature 4, the allowlist was the Key Vault secret `ALLOWED-EMAILS`. It is no longer used: after updating, add the addresses on the admin page, and then delete the secret.

To change the administrator, set the secret, then run the deploy command with the version that runs now:

```sh
az keyvault secret set --vault-name <vault> --name ADMIN-EMAIL --value <the new administrator's address>
infra/deploy.sh --settings ~/muni.settings.json --version <the running version>
```

Nothing is built. The secret's update time changes, so a new revision starts and reads the new value.

### Renew the Microsoft client secret

The client secret expires; Microsoft allows at most 24 months. Before it does, add a new client secret to the app registration, set it with `az keyvault secret set --vault-name <vault> --name MICROSOFT-CLIENT-SECRET --value <new value>`, and run the deploy command with the running version. Then delete the old client secret at Microsoft. If it expires first, nobody can sign in until you do this, but people who are signed in already stay signed in.

<a id="alerts"></a>

## Alerts and health

Muni watches itself and emails `alertEmail` when something is wrong, so you do not have to look. The alerts are made by the deploy command, in the resource group, and they only read what the server sends to Application Insights (counts and times, never a name or a title). Nothing outside calls the app: there is no availability test.

### The four alerts

An alert sends one email when a problem starts and one when it clears, and none in between. A deployment's handover takes under two minutes and does not trigger any of them.

| Alert | It means | What to do |
| --- | --- | --- |
| **Muni (`env`): backups are behind** | A change has waited more than 15 minutes to be copied to Blob Storage, or every copy fails. | Open **Usage and health** in the app and look at *Backup*. Search the `AppTraces` table in the Log Analytics workspace for `component: litestream`. Check that the storage account is up and that the app's identity still has *Storage Blob Data Contributor* on it. |
| **Muni (`env`): reminders are late** | A reminder was sent more than 5 minutes late, or missed. | Look at *Reminders* in the health section. Search `AppTraces` for `component: reminders`. |
| **Muni (`env`): reminders are not checked** | The server has not checked for due reminders for 10 minutes, or it has stopped sending anything. | The app may be down or restarting. Look at the Container App's revisions and logs in the portal. |
| **Muni (`env`): server errors** | At least 10 answers failed with a server error, and they are at least 5 % of all answers in 15 minutes. | Search `AppTraces` for the failing requests (`route`, `status`) and `AppExceptions`. |

The limits are the same as on the Usage and health page, from one place in the code, so the page and the emails warn at the same point.

### Try an alert

To prove that an alert reaches your inbox, make the server act out the problem. It records what the rule watches, for up to 20 minutes, without stopping backups or reminders:

```sh
scripts/alert-test.sh <replication|late-reminder|reminder-check|server-errors> https://<your address>
```

The script asks for the administrator's session cookie, such as `__Secure-better-auth.session_token=...`, copied from the browser's developer tools (Application, Cookies, the value as shown, URL-encoded). It reads it from a hidden prompt, never from a file or the command line, and prints the answer's status only. Expect the email within about 20 minutes, and the "resolved" email some 20 to 40 minutes after the test ends. The health section shows the same warnings during a test.

### The health section and the cost

**Usage and health** has a *Health* section below the usage figures: release, start time, backup, database size, reminders, errors in the last 24 hours (counted from the server's start, which the page says), live connections and cost. A summary at the top says "Everything looks normal" or lists the warnings. The same facts appear on each request to join, so you can decide with the system's state in view.

The cost comes from the installation's own budget (`budget-muni-<env>`), read by the app every 6 hours with its managed identity and the *Cost Management Reader* role on the resource group. The budget has a notification for a forecast of 100 %, which is also what makes Azure give a forecast. The figure is the month so far. It shows as not available when:

- the subscription type has no cost data in Azure (Sponsorship, Azure for Students, classic CSP);
- under an Enterprise Agreement, account owners have not turned on "view charges" for Cost Management;
- the installation is less than a day old, or Azure is slow: cost data arrives 8 to 72 hours late.

A failed read keeps the last good reading and its time.

### Reports of errors in the app

The app reports unexpected errors, with the message scrubbed of anything in quotes, addresses, IDs and long numbers, and without a user, list or task. They appear as `client error` warnings in `AppTraces` and are counted on the health page. Muni keeps a short queue on the device and sends it when it is back online.

## Roll back and restore

### Roll back the app

Check out the earlier release and run the deploy command with it. No build is needed. The command refuses to deploy a release older than the one running, because the newer version may already have changed the database, and older code may not work with it. Only add `--allow-older` if the release notes of the newer releases say it is safe:

```sh
git checkout <earlier release>
infra/deploy.sh --settings ~/muni.settings.json --version <earlier release> --allow-older
```

### Restore the data to a point in time

The backup keeps 30 days of history (NF-20). [infra/restore.sh](../infra/restore.sh) restores the database as it was at a given time. It stops the app while it runs, typically a few minutes, then starts it again.

1. You need the role **Storage Blob Data Contributor** on the installation's storage account, which is not part of Owner. Give it to yourself:

   ```sh
   storage=$(az storage account list -g <resource-group> --subscription <subscription-id> --query "[?tags.app=='muni'].id | [0]" -o tsv)
   az role assignment create --role "Storage Blob Data Contributor" --assignee "$(az ad signed-in-user show --query id -o tsv)" --scope "$storage"
   ```

   It can take a few minutes before the role works.

2. Run the restore with the time to restore to, in RFC 3339 with a time zone. The database is restored as it was at the last change before that time:

   ```sh
   infra/restore.sh --settings ~/muni.settings.json --timestamp 2026-12-09T14:30:00+01:00
   ```

3. Open the app. It restores the restored state on its first start.

The restore keeps the history from before it, so you can restore again to another time if you chose the wrong one. If the command fails after it stopped the app, it prints how to start the app again. The full contract is in [specs/001-deployable-skeleton/contracts/restore-command.md](../specs/001-deployable-skeleton/contracts/restore-command.md).

## Remove an installation

Delete the resource group. Key Vault is kept, deleted, for 90 days (soft delete). If you later create an installation with the same `resourceGroup` and `environmentName`, the deploy command recovers that vault. To free the name now instead, purge it:

```sh
az keyvault list-deleted --subscription <subscription-id> --query "[?properties.tags.app=='muni'].name" -o tsv
az keyvault purge --name <vault name> --subscription <subscription-id>
```

## The project's main installation

This section is for the project owner. The main installation is deployed by [.github/workflows/main.yml](../.github/workflows/main.yml) on every push to `main` that changes something deployed, with the same deploy command as above.

### One-time setup

1. Create the resource group and register the resource providers as in step 1 above.
2. Create a deploy identity: an app registration or a user-assigned managed identity, with a federated credential for GitHub Actions: issuer `https://token.actions.githubusercontent.com`, audience `api://AzureADTokenExchange`, and the subject that GitHub sends for the environment `production`. The subject must match exactly. The repo uses GitHub's immutable subjects, which hold the numeric IDs of the owner and the repo, so that someone who later takes over the name cannot sign in as the deploy identity. The main installation's subject is `repo:pettersh@2064929/muniapp@1478505517:environment:production`. For another repo, get the first part with `gh api repos/<owner>/<repo>/actions/oidc/customization/sub --jq .sub_claim_prefix` and add `:environment:production`. The Azure sign-in step of a failed deploy also prints the subject it sent, as `subject claim`. GitHub Actions then signs in to Azure with OpenID Connect, and no password or key is stored in GitHub (FR-012).
3. Give the deploy identity the role **Contributor** on the resource group only. Then give it **Role Based Access Control Administrator** on the resource group, limited by the condition in [infra/deploy-identity-condition.txt](../infra/deploy-identity-condition.txt): it may only assign the three roles the template gives the app's managed identity (*Key Vault Secrets User*, *Storage Blob Data Contributor* and *Cost Management Reader*), and only to service principals and managed identities. Without the condition, anyone who controls the pipeline could give any role, Owner included, to anyone (research R22). From the root of a clone:

   ```sh
   rg=$(az group show --name <resource-group> --subscription <subscription-id> --query id -o tsv)
   az role assignment create --assignee <deploy identity client ID> --role Contributor --scope "$rg"
   az role assignment create --assignee <deploy identity client ID> \
     --role "Role Based Access Control Administrator" --scope "$rg" \
     --condition "$(cat infra/deploy-identity-condition.txt)" --condition-version 2.0
   ```

   If a later release assigns another role, its release notes say so under *Before you update*: update the condition on this role assignment with the new file before that deploy, with `az role assignment update` or in the portal under the resource group's **Access control (IAM)**.
4. In the repo, under **Settings → Secrets and variables → Actions**, add these **repository variables**. None of them are secrets. They are repository variables, not environment variables, because the workflow decides whether to deploy before it enters the environment, and a copy of the repo without them skips deploying:

   | Variable | Value |
   | --- | --- |
   | `AZURE_CLIENT_ID` | Client ID of the deploy identity |
   | `AZURE_TENANT_ID` | Tenant ID |
   | `AZURE_SUBSCRIPTION_ID` | Subscription ID |

5. Under **Settings → Environments**, create the environment `production`. Add required reviewers if you want to approve each deployment by hand; by default every push deploys without one. Add one **environment secret**:

   | Secret | Value |
   | --- | --- |
   | `INSTALLATION_SETTINGS` | The settings file as JSON, in the format of step 3 above |

   It is a secret because it holds your email address, and workflow logs in a public repo are public: GitHub prints the value of a variable in the log of every step that uses it, but never a secret. The workflow also masks `alertEmail` on its own, before any other step runs, so it stays hidden if something prints it.

6. Push to `main`. The `image` job publishes `ghcr.io/pettersh/muniapp:sha-<commit>`. The first time, the package is private, so the `deploy` job fails: the deploy command's image check and Container Apps' image pull both need anonymous access. Open the package **muniapp** under the owner's **Packages** on GitHub, set its visibility to **Public** under **Package settings**, and run the failed `deploy` job again.
7. Connect the domain as in step 5 above, by adding `customDomain` to the `INSTALLATION_SETTINGS` secret once the DNS records are in place.

### What happens on every push to main

1. `ci` builds, lints and tests the code, including the integration tests against Azurite, the Bicep template and the shell scripts. If that fails, nothing is deployed.
   It also checks whether anything that is deployed changed since the last release or the previous commit. If the changes are only documentation, specs, tests, the workflow or linter settings, the run stops here: nothing is deployed or released, and those changes go out with the next push that changes something deployed. The list is in [scripts/release/needs-deploy.sh](../scripts/release/needs-deploy.sh). To deploy anyway, run the workflow by hand on `main` under **Actions → main → Run workflow**.
2. `image` builds the container image and pushes it as `sha-<commit>`.
3. `deploy` runs one at a time, and a newer push waits for the one in progress. When its turn comes, it does not deploy if a newer commit is already on `main` (that commit's run decides), or if nothing deployed changed since the last release. Otherwise it runs `infra/deploy.sh --version sha-<commit>` with the settings from `INSTALLATION_SETTINGS`. So the newest commit on `main` is what ends up deployed.
4. `release` runs only if the deploy command reported the new version healthy. It publishes a release: the image tag `muniapp-YYYY-MM-DD_HHmm` (UTC), a git tag on the deployed commit, and release notes with the changes since the previous release.

A copy of the repo without the `production` environment builds and tests, but skips `deploy` and `release`.

### Roll back the main installation

Roll back without a build by deploying an earlier commit's image from a checkout of that commit (FR-010):

```sh
git checkout <earlier commit>
infra/deploy.sh --settings <file with the same JSON as INSTALLATION_SETTINGS> --version sha-$(git rev-parse HEAD)
```

Versions of the form `sha-<commit>` cannot be ordered, so the command never refuses them as older. **Never roll back to code older than the database's migrations**: if a newer commit added a migration, the older code may not work with the database. Restore the data to a time before the migration instead, or fix forward.

### Changes that need extra steps

If a change needs anything beyond running the deploy command when updating, for example a new secret in Key Vault, add an `Upgrade-Note:` trailer to its commit message. The release notes list these under **Before you update**:

```text
Add Microsoft sign-in

Upgrade-Note: Add the Key Vault secrets MICROSOFT-CLIENT-ID and MICROSOFT-CLIENT-SECRET before updating.
```

The release with install, monitoring and alerts (feature 8) needs two steps before the deploy, on the main installation and on any other installation:

1. Update the deploy identity's role assignment condition with the new [infra/deploy-identity-condition.txt](../infra/deploy-identity-condition.txt), which also allows *Cost Management Reader* (`72fafb9e-0641-4937-9268-a91bfd8191a3`).
2. Register the resource provider `Microsoft.AlertsManagement` in the subscription if it is not registered. The deploy identity cannot register providers, and without it the deployment fails at the alert rules.

If the deploy fails at the role assignment with `AuthorizationFailed`, the condition was not updated. Then the deploy creates the action group, the four alert rules and the role assignment, and sets `COST_BUDGET_ID`. No new secret or setting is needed.

Phones that added Muni to the home screen before it had an icon keep the old icon on iPhone until Muni is removed and added again. Android updates the icon from the manifest within a day. An app from before this release shows "Could not load" on the Usage and health page, and on requests to join, until it updates itself at the next start.

## A temporary test installation

When something can only be tested in Azure (scaling to zero, cold starts, the domain), create a new resource group and run the deploy command against it with its own settings file and its own `environmentName`. To deploy what you have checked out, use its commit's image, which the pipeline publishes for every push to `main`:

```sh
infra/deploy.sh --settings ~/muni-test.settings.json --version sha-$(git rev-parse HEAD)
```

Delete the resource group when you are done.

## Local development

### Run the app in development mode

You need Node.js 24 and Docker (for the image and the integration tests).

```sh
corepack enable
pnpm install
cp .env.example .env
pnpm dev
```

- <http://localhost:5173> shows the web app, served by Vite with live reload. Its API calls go to the server through Vite's proxy.
- <http://localhost:8080/health> is the server. `.env` sets `BACKUP_MODE=none`: no backup and no writer lease, with the database in `data/muni.db`.

Sign-in works locally against a fake Microsoft, which asks for an email address and a name instead of a password. Set these in `.env`:

```sh
BETTER_AUTH_SECRET=<at least 32 random characters, for example from openssl rand -base64 48>
MICROSOFT_CLIENT_ID=local
MICROSOFT_CLIENT_SECRET=local
MICROSOFT_AUTHORITY=http://localhost:8090
ADMIN_EMAIL=admin@example.com
```

Then start the fake next to the app with `pnpm --filter @muni/server dev:fake-microsoft`. Sign in as `admin@example.com`, and add other addresses on the admin page. Keep `APP_URL=http://localhost:5173`, the address the browser uses. Without the first three variables the server starts with sign-in turned off.

### Run the same image as in Azure

```sh
docker compose up --build
```

This runs the image from the [Dockerfile](../Dockerfile) with `BACKUP_MODE=azure` against Azurite, the Azure Storage emulator ([compose.yaml](../compose.yaml)), on <http://localhost:8080>. It restores the database from Azurite on every start, holds the writer lease and replicates with Litestream, as in Azure (HO-08). `docker compose down -v` removes Azurite's data too.

### Test on a phone

Installing the PWA, the service worker and push on iPhone all need HTTPS. In VS Code, open the **Ports** view, forward port 8080 (or 5173), and set its visibility to **Public**. Open the forwarded `https://` address on the phone. If you test sign-in, add the forwarded address as a redirect URI in the sign-in registrations.

### Run the checks

```sh
pnpm lint && pnpm build && pnpm test   # what every commit must pass
pnpm test:integration                  # the writer lease, restore and handover against Azurite; needs Docker
pnpm test:infra                        # the deploy and release scripts; needs jq
```

`pnpm test:integration` downloads Litestream to `apps/server/.bin/` the first time, and runs the built server, so run `pnpm build` first.
