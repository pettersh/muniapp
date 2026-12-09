# Deployment

How to set up your own installation of Muni on Azure, and how to develop and test locally. The decisions behind this guide are in [ADR-002](adr/0002-hosting-on-azure-container-apps.md) and [ADR-018](adr/0018-infrastructure-as-code-with-bicep-and-github-actions.md).

> **Status:** Planned. The Bicep template in `infra/` and the GitHub Actions workflow do not exist yet. They are built in feature 1 of the [roadmap](roadmap.md), which also fills in the exact commands, parameter names and file paths in this guide.

## Overview

- All Azure resources are created by a Bicep template in `infra/`.
- A GitHub Actions workflow builds, tests and deploys the app on every push to `main`.
- Each installation is a GitHub environment that says which tenant, subscription and resource group to deploy to. Nothing in the code names them.
- Some steps are done by hand, once per installation. They are described below.

## What you need

- An Azure subscription, and rights to create a resource group and role assignments in it
- The Azure CLI (`az`) with Bicep
- Your own copy (fork) of the repo on GitHub
- A domain you control, with access to its DNS records
- A Microsoft Entra app registration for sign-in with Microsoft, and a Google Cloud OAuth client for sign-in with Google

## One-time setup of an installation

### 1. Choose where it goes

Sign in with `az login --tenant <tenant-id>` and pick the subscription with `az account set --subscription <subscription-id>`. Create the resource group in Norway East or another EU/EEA region (NF-12, HO-05):

```sh
az group create --name <resource-group> --location norwayeast
```

### 2. Create the deploy identity

GitHub Actions signs in to Azure with OpenID Connect, so no password or key is stored in GitHub.

1. Create an app registration (or a user-assigned managed identity) for deployment.
2. Add a federated credential for your repo and the GitHub environment, with the subject `repo:<owner>/<repo>:environment:production`.
3. Give it the roles **Contributor** and **Role Based Access Control Administrator** on the resource group only. The second role lets the template grant the app's managed identity access to Key Vault and Blob Storage.

### 3. Create the GitHub environment

In the repo, under **Settings → Environments**, create the environment `production` and add these variables:

| Variable | Value |
| --- | --- |
| `AZURE_TENANT_ID` | The tenant the installation belongs to |
| `AZURE_SUBSCRIPTION_ID` | The subscription |
| `AZURE_RESOURCE_GROUP` | The resource group from step 1 |
| `AZURE_CLIENT_ID` | The client ID of the deploy identity from step 2 |

None of these are secrets. If you want to approve each deployment, add yourself as a required reviewer on the environment.

### 4. Register sign-in

- **Microsoft:** in the app registration for sign-in, choose *Personal Microsoft accounts only* (AC-01), and add the redirect URI on your domain. Add a `http://localhost` redirect URI as well for local development.
- **Google:** create an OAuth client of type *Web application* with the same redirect URIs.

The exact redirect path is set when sign-in is built (feature 2 in the roadmap).

### 5. Generate the push keys

```sh
npx web-push generate-vapid-keys
```

### 6. First deployment and secrets

1. Run the workflow once. It creates all resources, including Key Vault.
2. Add the secrets to Key Vault: the Better Auth secret, the Microsoft and Google client IDs and secrets, the VAPID keys, the administrator's email address and the allowlist. The names follow [.env.example](../.env.example).
3. Run the workflow again. The app now starts with its secrets.

### 7. Connect the domain

Add the DNS records Container Apps asks for (a `CNAME` and a `TXT` record for verification). The template then binds the domain with a free managed certificate (HO-09).

## Everyday deployment

Push to `main`. The workflow builds and tests the code, pushes the image to GitHub Container Registry, and deploys the template with the new image.

- **Roll back the app:** activate an earlier revision of the Container App.
- **Restore data:** restore the database from Litestream, which keeps 30 days of history (NF-20).

## A temporary test environment

When something can only be tested in Azure (scaling to zero, cold starts, the reminder job, the domain):

1. Create a new resource group and a new GitHub environment, for example `test`, with its own federated credential (steps 1–3).
2. Run the workflow against that environment.
3. Delete the resource group and the GitHub environment when you are done.

## Local development

1. Copy `.env.example` to `.env` and fill in the values.
2. Run `pnpm install` and `pnpm dev`.
3. To test what you ship, build and run the container image with Docker. It is the same image that runs in Azure (HO-08).
4. To test on a real phone, open a tunnel to your local server, for example with port forwarding in VS Code. Installing the PWA, the service worker and push on iPhone all need HTTPS.
5. To test Litestream locally, use Azurite (the Azure Storage emulator) or a storage container used only for development.
