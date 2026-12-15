# ADR-024: Allowlist in the database, managed on the admin page

- **Status:** Superseded by ADR-027
- **Date:** 2026-12-11

## Context

ADR-008 lets a person create an account only through an invitation link or with an email address on the allowlist, and sets the administrator and the allowlist as environment variables. Feature 2 built it that way ([research R10](../../specs/002-sign-in-and-access/research.md#r10-configuration-secrets-and-the-deploy-command)). Email addresses are personal data, so both are Key Vault secrets, which the Container App reads when a revision starts.

On the main installation, adding one person to the allowlist takes these steps:

1. Get the role *Key Vault Secrets Officer* on the vault.
2. Read the current value, and write the whole list back with `az keyvault secret set`.
3. Run the deploy command or the pipeline again, so that a new revision reads the new value.

That suits an operator at a terminal, not an administrator who wants to let a family member in. The administrator already has an admin page (AD-01), and invitations in feature 4 will be created in the app. The allowlist is the one part of access that needs Azure.

## Decision

- **The allowlist is a table in the database.** Each row holds:
  - an ID (a UUID made in the app);
  - the email address, normalised as today: trimmed and in lower case;
  - the user who added it;
  - when it was added;
  - `deleted_at`, set when the address is removed.

  An address is on the allowlist when it has a row without `deleted_at`. Rows are kept after removal (ADR-011).
- **The administrator manages it on the admin page.** The page lists the addresses, and has controls to add and remove them. A change applies to the next sign-in, with no deployment. Each address is checked with the same schema in `packages/shared` on the web app and the server (ADR-013).
- **The API routes** are declared with the `admin` access in the access layer (ADR-009). They require a confirmed session, pass the origin check, and write through the write gate.
- **The sign-in hook checks the table** in place of `ALLOWED_EMAILS`. It still decides only who may *create* an account. Removing an address does not remove or block an account that exists already.
- **The administrator stays in configuration.** `ADMIN_EMAIL` remains a Key Vault secret and an environment variable. It is how the first person gets in on an empty database. It also means that no one can make themselves administrator through the app, not even through a bug in it.
- **`ALLOWED_EMAILS` and the `ALLOWED-EMAILS` secret are removed.** The release that adds the table brings no import from the old variable. Its `Upgrade-Note:` tells operators to add the addresses on the admin page. The main installation has never set `ALLOWED-EMAILS`, so it has nothing to move.
- **Logs** record that an address was added or removed, and the count of addresses. They never record an address (ADR-014).

The rest of ADR-008 is unchanged: invitation links, the administrator's admin page, and no access to other people's lists.

## Consequences

- The administrator adds a person in a few seconds from a phone, without Azure, Key Vault roles or a deployment.
- The deploy command gets simpler: check 7 has no optional secret left, and a change of who may join never needs a new revision.
- The allowlist is data, so it is backed up by Litestream and restored with the rest of the database (ADR-004). A restore to an earlier point in time also restores the allowlist of that time.
- Requirement AC-12 is rewritten to say that the administrator changes the allowlist in the app, and AD-09, which asked for the same as a Could, is merged into it. AC-12 moves from feature 2 to feature 4, which builds this together with invitations. Until then, the allowlist stays in Key Vault as feature 2 built it. Feature 4 updates the deployment guide and the runtime configuration contract.
- The administrator's account becomes more valuable: whoever takes it over can let others in. This was already true of the admin page, and the administrator is still set only by the operator.
- Addresses of people who never sign in are now stored in the database. They are kept only as long as the administrator lists them. After removal, the row remains with `deleted_at`. The plan for this feature must decide whether removal also clears the address, as personal data no longer needed.
- Check 7 must stop treating a missing `ALLOWED-EMAILS` as a stale secret once the template no longer references it. Otherwise the first deployment after the change, on an installation that had the secret, could be stopped.
- Keep an eye on the size of the admin page. With invitations (feature 4) and AC-13 it will hold users, invitations and the allowlist; the three should read as one place to manage who may join.

## Alternatives considered

- **Keep the allowlist in Key Vault (ADR-008 as built).** Nothing to build, and the addresses never reach the database. But every change needs Azure access and a deployment, which does not suit the administrator's role.
- **Read Key Vault from the app at runtime.** A change applies without a new revision, but it still needs Azure access to edit, and the app gains a dependency on Key Vault at sign-in time (research R10).
- **Import `ALLOWED_EMAILS` into the table at start, and keep the variable.** No step for operators when they update, but two sources that can disagree: an address removed in the app would come back from the variable on the next start.
- **Rely on invitations only (feature 4).** One mechanism fewer, but the administrator would have to create and send a link for each person, and the person must use it within its lifetime. The allowlist lets the administrator add an address and simply tell the person to sign in.
- **Move the administrator into the database too.** Changing the administrator would need no deployment either, but the first administrator would still have to come from configuration, and an administrator who could appoint others widens what one stolen account can do.
