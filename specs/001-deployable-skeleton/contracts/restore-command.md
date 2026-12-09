# Contract: restore command

`infra/restore.sh` restores an installation's database to a point in time within the last 30 days (FR-016, SC-007). How it works is decided in [research R19](../research.md#r19-point-in-time-restore-with-litestream-v0520-spike-task-t039).

## Usage

```sh
infra/restore.sh --settings <file> --timestamp <time> [--yes]
```

| Argument | Required | Meaning |
| --- | --- | --- |
| `--settings <file>` | yes | The installation's settings file ([settings-file.md](settings-file.md)) |
| `--timestamp <time>` | yes | The time to restore to, in RFC 3339 with a time zone, for example `2026-12-09T14:30:00Z` or `2026-12-09T15:30:00+01:00`. The restore gives the database as it was at the last change before this time. |
| `--yes` | no | Does not ask for confirmation. Without it, the command asks before it stops the app. |

**Needs**: `bash`, `az`, `jq`, `curl`, `sha256sum`, Linux on `amd64` or `arm64`, and a sign-in to Azure (`az login`) with *Storage Blob Data Contributor* on the installation's storage account. Azure Cloud Shell has all of these except the role. The command downloads the same pinned Litestream as the image.

## Checks before changing anything

The command checks the following, and on any failure stops with a clear message and changes nothing:

1. The settings file is valid ([settings-file.md](settings-file.md)).
2. The signed-in account can use `subscriptionId`, and `resourceGroup` exists.
3. The installation exists: the deployment `muni` in the resource group has the outputs `storageAccountName`, `storageContainerName` and `containerAppName`.
4. `--timestamp` is a valid RFC 3339 time, not in the future, and at most 30 days old.
5. The signed-in account can list the blobs in the backup container. If not, the message names the role *Storage Blob Data Contributor*.
6. Litestream can be downloaded and its checksum matches.

## What it does

1. Asks for confirmation, unless `--yes` is given. The app is unavailable until step 7.
2. Deactivates the app's active revision. Its instance gets SIGTERM, makes a final sync and releases the writer lease.
3. Waits up to 90 seconds for the writer lease to be free. If an instance still holds it after that, it is gone, and the command breaks the lease.
4. Takes the writer lease (`state=active`, `holder=restore-<UUID>`).
5. Restores the backup to `--timestamp` into a temporary file, then replicates that file to the backup as its newest state with a full snapshot. The history before the restore is kept.
6. Releases the writer lease (`state=released`).
7. Activates the revision again. The next request starts the app, which restores the newest state, the one from step 5.
8. Prints the time restored to, and the revision that was restarted.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Restored, and the revision is active again |
| `1` | A check failed, or the operator declined; nothing was changed |
| `2` | The restore failed after the revision was deactivated. The message says what was done, and how to activate the revision again with `az containerapp revision activate`. |

## Output

Human-readable lines on stderr. No secrets or settings values are printed, other than the resource names.
