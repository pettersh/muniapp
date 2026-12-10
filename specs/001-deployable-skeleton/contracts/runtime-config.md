# Contract: container environment variables

The server reads its configuration only from environment variables (ADR-015). `apps/server/src/config.ts` validates them at start and stops with a clear message if a required one is missing.

In Azure, the Bicep template sets all of them. Locally, they come from `.env` (see [.env.example](../../../.env.example), which is updated in this feature). None of them is a secret in this feature.

| Variable | Required | Example | Meaning |
| --- | --- | --- | --- |
| `PORT` | no | `8080` | Port to listen on (default 8080) |
| `APP_VERSION` | no | `muniapp-2026-12-09_1432` | Version shown on the page and in `/health`. Default `dev`. |
| `DATABASE_PATH` | no | `/data/muni.db` | SQLite file (default `./data/muni.db`) |
| `BACKUP_MODE` | no | `azure` | `azure` restores and replicates with Litestream and needs the writer lease. `none` runs without backup, for local development only. Default `none`. |
| `AZURE_STORAGE_ACCOUNT` | if `BACKUP_MODE=azure` | `stprodx7k2m9qa` | Storage account for the backup and the writer lease |
| `AZURE_STORAGE_CONTAINER` | no | `litestream` | Blob container (default `litestream`) |
| `AZURE_STORAGE_ENDPOINT` | no | `http://127.0.0.1:10000/devstoreaccount1` | Overrides the endpoint, for Azurite |
| `AZURE_STORAGE_ACCOUNT_KEY` | only with Azurite | Azurite's published development key | Uses a shared key instead of the managed identity. Only for Azurite in local development and tests; never set in Azure, where shared key access is disabled. Azurite's key is public and not a secret. |
| `AZURE_CLIENT_ID` | in Azure | GUID | Client ID of the user-assigned managed identity, used by both Litestream and the server |
| `APPLICATIONINSIGHTS_CONNECTION_STRING` | no | | When set, telemetry goes to Application Insights |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | no | | When set, and the variable above is not, telemetry goes to this OTLP endpoint |
| `OTEL_SERVICE_NAME` | no | `muni` | Service name in telemetry (default `muni`) |
| `LOG_LEVEL` | no | `info` | pino log level |
| `CONTAINER_APP_REVISION` | set by Container Apps | | Stored in the start record, and orders the instances for the writer lease (ADR-022) |
| `WEB_DIST_PATH` | no | `/app/web` | The web app's build output (default `apps/web/dist`). Set in the image. |
| `LITESTREAM_PATH` | no | `/usr/local/bin/litestream` | The Litestream binary (default `apps/server/.bin/litestream`). Set in the image. |

**Removed from `.env.example`**: `LITESTREAM_AZURE_ACCOUNT_NAME`, `LITESTREAM_AZURE_ACCOUNT_KEY` and `LITESTREAM_AZURE_CONTAINER`, which are replaced by the `AZURE_STORAGE_*` variables. With a managed identity there is no key.
