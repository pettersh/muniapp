# Shared

Shared types and validation schemas used by both the web app and the server. See [ADR-013](../../docs/adr/0013-shared-code-in-one-repo.md).

## Contents

| Path | What it is |
| --- | --- |
| [src/api/](src/api/) | Zod schemas for the responses of `/health` and `/api/version` |
| [src/i18n/](src/i18n/) | The translations, `nb.json` and `en.json`, and the list of languages |

Every text the user sees comes from the translation files, in both languages. A test fails if a key is missing in either.

```sh
pnpm --filter @muni/shared build
pnpm --filter @muni/shared test
```
