# Contract: installation settings file

A JSON file with the installation-specific values for the [deploy command](deploy-command.md). It is never committed (FR-007c):

- `.gitignore` ignores `infra/settings*.json`, except `infra/settings.example.json`.
- Operators may keep the file anywhere outside the repository.
- For the main installation, the pipeline writes the file from the GitHub environment secret `INSTALLATION_SETTINGS` ([research R20](../research.md#r20-the-main-installations-settings-in-github)). Workflow logs in a public repo are public, so it is a secret, which GitHub never prints, and the pipeline also masks the value of `alertEmail` with `::add-mask::` before any other step runs.

## Format

```json
{
  "subscriptionId": "00000000-0000-0000-0000-000000000000",
  "resourceGroup": "rg-muni-prod",
  "location": "norwayeast",
  "environmentName": "prod",
  "customDomain": "",
  "alertEmail": "operator@example.com",
  "budgetAmount": 100,
  "image": "ghcr.io/pettersh/muniapp"
}
```

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `subscriptionId` | string (GUID) | yes | |
| `resourceGroup` | string | yes | Must exist before deploying |
| `location` | string | yes | An Azure region in the EU/EEA, for example `norwayeast`, `swedencentral`, `westeurope`, `northeurope` (HO-05, NF-12) |
| `environmentName` | string | yes | `^[a-z0-9]{3,12}$`, used in resource names |
| `customDomain` | string | no | A hostname such as `muniapp.no` or `app.example.com`. Empty or missing means none yet. |
| `alertEmail` | string (email) | yes | Gets the budget alert |
| `budgetAmount` | number > 0 | no | Default `100`, in the subscription's billing currency (HO-06) |
| `image` | string | no | Default `ghcr.io/pettersh/muniapp` |

The deploy command rejects unknown fields, so that typos are caught.

`infra/settings.example.json` holds the example above, with obviously fake values.
