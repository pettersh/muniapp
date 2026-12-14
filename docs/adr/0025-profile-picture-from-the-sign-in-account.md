# ADR-025: Profile picture from the sign-in account

- **Status:** Accepted
- **Date:** 2026-12-14

## Context

The requirements said that the app has no profile pictures (AC-04), and that it asks Microsoft only for name and email address (AC-01). Feature 2 built it that way: Better Auth's Microsoft provider has `disableProfilePhoto: true`, and the user-create and user-update hooks clear `image` ([research R7](../../specs/002-sign-in-and-access/research.md#r7-keeping-microsofts-data-out-of-the-database)).

On 2026-12-14 the project owner asked for the app to look more like Microsoft To Do, whose header shows the user's picture, name and email address (UX-16). A personal Microsoft account does not put the picture in the ID token. The only way to get it is Microsoft Graph's `/me/photos/{size}/$value`, which needs the permission `User.Read`. Better Auth's Microsoft provider fetches it at sign-in when the photo is not turned off, and returns it as a data URL.

## Decision

- **Muni asks Microsoft for `User.Read`** besides `openid`, `profile` and `email`. It uses that permission only to fetch the picture at sign-in. No access token is stored, as before.
- **The picture is fetched at 96 × 96 pixels.** That is sharp at the header's 48 pixels on a high-density screen, and a few kilobytes in size. It is stored in the user's `image` column as a data URL. It is fetched again at every sign-in, so a changed or removed picture follows the account. When Microsoft has no picture, `image` is null and the app shows initials.
- **Only the user sees their own picture.** It is sent in `GET /api/me`, and the device keeps it with the stored `me` for the offline start. It is never in the pull's `people`, on the members page, or anywhere another user can see it. Other members see initials (AC-04).
- **It is deleted with the account** (AC-05), together with the name and email address. It is never logged (OB-02).
- **Google and Apple**, when they come (AC-02, AC-03), give a picture URL in their ID token. The same rules apply: fetch a small copy at sign-in, store it, and show it only to the user.

## Consequences

- The header can look like Microsoft To Do, with the user's own picture, offline too.
- Microsoft's consent screen asks for one more permission ("read your profile"). Users who signed in before see the consent screen again at their next sign-in. The app registration at Microsoft must allow `User.Read`, which is a delegated Graph permission that needs no admin consent for personal accounts.
- AC-01 and AC-04 are changed in the requirements. Feature 2's research R7 still holds for tokens; it no longer holds for the picture.
- Each user row grows by a few kilobytes, which Litestream also copies to its backups. Data in backups after an account is deleted is the roadmap's question for feature 8.
- If Microsoft Graph cannot be reached at sign-in, Better Auth signs the user in without a picture. The previous picture is replaced by null, and comes back at the next sign-in.

## Alternatives considered

- **Initials only (as built)**: no extra permission and no stored image, but the header does not look like To Do, which was the point of the change.
- **Showing the picture to other members too**: closer to To Do, but every member's device would then hold other people's photos, which is more personal data to protect and to delete when someone leaves a list or deletes their account.
- **Gravatar**: would send a hash of the email address to a third party, and most users have no Gravatar picture.
- **Fetching the picture in the app from Microsoft**: the app would need an access token in JavaScript, which ADR-007 rules out.
