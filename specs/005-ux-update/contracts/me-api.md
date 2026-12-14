# Contract: `GET /api/me` (changed in feature 3b)

This changes `GET /api/me` from [feature 2's HTTP contract](../../002-sign-in-and-access/contracts/http-api.md) and [feature 3's sync contract](../../003-lists-and-tasks-offline/contracts/sync-api.md#get-apime-and-patch-apime-changed). Everything else about the endpoint is unchanged.

## Answer

```json
{
  "id": "u1…",
  "displayName": "Kari Nordmann",
  "initials": "KN",
  "email": "kari@example.com",
  "language": "nb",
  "isAdmin": false,
  "confirmDelete": true,
  "picture": "data:image/jpeg;base64,/9j/4AAQ…"
}
```

`picture` is the user's own picture from the sign-in provider ([research R3](../research.md#r3-the-profile-picture-adr-025)), or `null`.

- The shared schema in `packages/shared/src/api/me.ts` accepts only `null` or a `data:image/jpeg;base64,` or `data:image/png;base64,` URL of at most 64 KB.
- `PATCH /api/me` cannot set it. The picture changes only at sign-in.
- No other endpoint returns any user's picture.

## Sign-in (changed)

Microsoft is asked for the scopes `openid profile email User.Read`. `User.Read` is used only to fetch the picture during the callback. No Microsoft token is stored, as before (feature 2 research R7).
