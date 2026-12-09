# Deployment

How to run your own installation of Muni on Azure, how the project's main installation is deployed, and how to develop and test locally. The decisions behind this guide are in [ADR-002](adr/0002-hosting-on-azure-container-apps.md) and [ADR-019](adr/0019-one-deploy-command-and-automatic-releases.md).

> **Status:** Planned. The Bicep template, the deploy command and the GitHub Actions workflow do not exist yet. They are built in feature 1 of the [roadmap](roadmap.md), which also fills in the exact commands, file names and settings in this guide.

## Overview

- All Azure resources are created by a Bicep template in `infra/`.
- One deploy command deploys the template and a given version of the app to a resource group. Everyone uses it: you by hand, and the project's own pipeline.
- Every successful deployment of the project's main installation is published as a **release**: a version number, a public container image and release notes.
- To run your own installation, you clone the repo, pick a release and run the deploy command with your own settings. You need no fork, no GitHub account and no code changes.

## What you need

- An Azure subscription, and rights to create a resource group and role assignments in it
- The Azure CLI (`az`) with Bicep, and git
- A clone of the repo
- A domain you control, with access to its DNS records
- A Microsoft Entra app registration for sign-in with Microsoft, and a Google Cloud OAuth client for sign-in with Google

## Set up your own installation

### 1. Choose where it goes

Sign in to the tenant you want, pick the subscription, and create the resource group in Norway East or another EU/EEA region (NF-12, HO-05):

```sh
az login --tenant <tenant-id>
az account set --subscription <subscription-id>
az group create --name <resource-group> --location norwayeast
```

### 2. Pick a release

Releases are listed on the repo's Releases page on GitHub. Check out the one you want, so that the infrastructure code matches the app version:

```sh
git checkout <release>
```

### 3. Write your settings file

Copy the example settings file and fill in your domain, region, environment name and the email address that gets alerts. Keep the file outside the tracked files: the repo ignores it, so it is never committed and updating the clone never overwrites it.

### 4. Register sign-in

- **Microsoft:** in the app registration for sign-in, choose *Personal Microsoft accounts only* (AC-01), and add the redirect URI on your domain.
- **Google:** create an OAuth client of type *Web application* with the same redirect URI.

The exact redirect path is set when sign-in is built (feature 2 in the roadmap).

### 5. Generate the push keys

```sh
npx web-push generate-vapid-keys
```

### 6. First deployment and secrets

1. Run the deploy command with your settings file and the release. It creates all resources, including Key Vault.
2. Add the secrets to Key Vault: the Better Auth secret, the Microsoft and Google client IDs and secrets, the VAPID keys, the administrator's email address and the allowlist. The names follow [.env.example](../.env.example).
3. Run the deploy command again. The app now starts with its secrets.

### 7. Connect the domain

Add the DNS records Container Apps asks for (a `CNAME` and a `TXT` record for verification), and run the deploy command again. It binds the domain with a free managed certificate (HO-09).

## Update your installation

1. Read the release notes for every release since the one you run. They say clearly when an update needs more than running the deploy command.
2. Check out the new release and run the deploy command with the same settings file.

You can skip releases and go straight to the newest one. Your data is kept.

## Roll back and restore

- **Roll back the app:** check out the earlier release and run the deploy command with it and `--allow-older`. No build is needed. Only do this if the release notes of the newer releases say it is safe: the newer version may already have changed the database, and older code may not work with it.
- **Restore data:** restore the database from Litestream, which keeps 30 days of history (NF-20).

## The project's main installation

This section is for the project owner. The main installation is deployed by GitHub Actions on every push to `main`, with the same deploy command as above.

### One-time setup

1. Create the resource group as in step 1 above.
2. Create a deploy identity (an app registration or a user-assigned managed identity) with a federated credential for the subject `repo:<owner>/<repo>:environment:production`. GitHub Actions then signs in to Azure with OpenID Connect, and no password or key is stored in GitHub.
3. Give the deploy identity the roles **Contributor** and **Role Based Access Control Administrator** on the resource group only. The second role lets the template grant the app's managed identity access to Key Vault and Blob Storage.
4. In the repo, under **Settings → Environments**, create the environment `production` with the variables `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_RESOURCE_GROUP`, `AZURE_CLIENT_ID` and the installation settings. None of them are secrets.
5. Do steps 4–7 above (sign-in, push keys, secrets, domain).
6. After the first image is published, make the package in GitHub Container Registry public, so that other operators can pull it without signing in.

### What happens on every push to main

1. The workflow builds and tests the code. If that fails, nothing is deployed.
2. It builds the container image and pushes it to GitHub Container Registry.
3. It deploys the image with the deploy command.
4. If the deployment succeeds and the app reports healthy, it publishes a release: a git tag, the image with the same version, and release notes with the changes since the previous release.

A copy of the repo without the `production` environment builds and tests, but does not deploy.

### Changes that need extra steps

If a change needs anything beyond running the deploy command when updating (for example a new secret in Key Vault), say so when you make it, so that the release notes show it clearly. The plan for feature 1 decides how this is marked.

## A temporary test installation

When something can only be tested in Azure (scaling to zero, cold starts, the reminder job, the domain), create a new resource group and run the deploy command against it with its own settings file. Delete the resource group when you are done.

## Local development

1. Copy `.env.example` to `.env` and fill in the values.
2. Run `pnpm install` and `pnpm dev`.
3. To test what you ship, build and run the container image with Docker. It is the same image that runs in Azure (HO-08).
4. To test on a real phone, open a tunnel to your local server, for example with port forwarding in VS Code. Installing the PWA, the service worker and push on iPhone all need HTTPS. Add the tunnel's address as a redirect URI in the sign-in registrations if you test sign-in.
5. To test Litestream locally, use Azurite (the Azure Storage emulator) or a storage container used only for development.
