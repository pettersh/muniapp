# Architecture decision records (ADR)

This folder holds the technical decisions for Muni. Each ADR describes the context, the decision, the consequences and the alternatives that were considered.

When a decision changes, a new ADR is written to replace the old one, and the old one gets the status **Superseded by ADR-xxx**. Old ADRs are never deleted.

New ADR: copy [template.md](template.md), give it the next free number and add it to the table below.

| No. | Decision | Status |
| --- | --- | --- |
| [ADR-001](0001-pwa-instead-of-native-apps.md) | Progressive web app (PWA) instead of native apps | Accepted |
| [ADR-002](0002-hosting-on-azure-container-apps.md) | Hosting on Azure Container Apps | Superseded by ADR-023 |
| [ADR-003](0003-sqlite-as-database.md) | SQLite as the database | Accepted |
| [ADR-004](0004-backup-with-litestream.md) | Backup with Litestream to Azure Blob Storage | Accepted |
| [ADR-005](0005-reminders-with-scheduled-job-and-web-push.md) | Reminders with a scheduled job and web push | Superseded by ADR-026 |
| [ADR-006](0006-server-in-typescript-on-nodejs.md) | Server in TypeScript on Node.js | Accepted |
| [ADR-007](0007-sign-in-with-microsoft-and-google.md) | Sign-in with Microsoft and Google, without our own passwords | Accepted |
| [ADR-008](0008-access-via-invitation-and-allowlist.md) | Access to the app via invitation and allowlist | Superseded by ADR-024 |
| [ADR-009](0009-access-control-with-membership-roles.md) | Access control with roles on memberships | Accepted |
| [ADR-010](0010-web-app-in-react-with-vite.md) | Web app in React with Vite | Accepted |
| [ADR-011](0011-offline-first-with-local-database-and-change-queue.md) | Offline first with a local database and change queue | Accepted |
| [ADR-012](0012-real-time-from-the-same-server.md) | Real-time updates from the same server | Accepted |
| [ADR-013](0013-shared-code-in-one-repo.md) | Shared code in one repo | Accepted |
| [ADR-014](0014-monitoring-with-opentelemetry.md) | Monitoring with OpenTelemetry and Application Insights | Accepted |
| [ADR-015](0015-open-source-under-mit-license.md) | Open source under the MIT license | Accepted |
| [ADR-016](0016-own-domain-muniapp-no.md) | Own domain: muniapp.no | Accepted |
| [ADR-017](0017-spec-driven-development-with-spec-kit.md) | Spec-driven development with GitHub Spec Kit | Accepted |
| [ADR-018](0018-infrastructure-as-code-with-bicep-and-github-actions.md) | Infrastructure as code with Bicep, deployed by GitHub Actions | Superseded by ADR-019 |
| [ADR-019](0019-one-deploy-command-and-automatic-releases.md) | Infrastructure as code with Bicep, one deploy command and automatic releases | Superseded by ADR-021 |
| [ADR-020](0020-single-writer-with-a-blob-lease.md) | Single writer with a blob lease | Superseded by ADR-022 |
| [ADR-021](0021-one-deploy-command-and-releases-of-deployed-changes.md) | Infrastructure as code with Bicep, one deploy command, and releases of deployed changes | Accepted |
| [ADR-022](0022-single-writer-with-a-blob-lease-and-revision-order.md) | Single writer with a blob lease, in revision order | Accepted |
| [ADR-023](0023-hosting-on-azure-container-apps-with-one-replica-always-running.md) | Hosting on Azure Container Apps with one replica always running | Accepted |
| [ADR-024](0024-allowlist-in-the-database.md) | Allowlist in the database, managed on the admin page | Superseded by ADR-027 |
| [ADR-025](0025-profile-picture-from-the-sign-in-account.md) | Profile picture from the sign-in account | Accepted |
| [ADR-026](0026-reminders-checked-by-the-always-running-server.md) | Reminders checked by the always-running server | Accepted |
| [ADR-027](0027-invite-only-with-requests-approved-by-the-administrator.md) | Invite only, with requests approved by the administrator | Accepted |
| [ADR-028](0028-reading-cost-from-azure-with-the-apps-identity.md) | Reading cost from Azure with the app's identity | Accepted |
