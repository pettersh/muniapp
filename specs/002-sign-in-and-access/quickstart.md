# Quickstart: validate sign-in and access

How to prove feature 2 works, from automated tests to the main installation and real phones. Each step names the spec items it proves.

## Prerequisites

- **For local runs**: a clone with `pnpm install` done, and Node.js 22 or newer.
- **For the main installation**:
  - an app registration in Microsoft Entra for **personal Microsoft accounts only**, with the redirect URI `https://muniapp.no/api/auth/callback/microsoft`, the delegated permissions `openid`, `profile` and `email`, and a client secret;
  - the role **Key Vault Secrets Officer** on the installation's Key Vault, for whoever sets the secrets.
- **For phones**: an iPhone with iOS 18 or newer, and an Android phone with Chrome.

## 1. Automated checks

```sh
pnpm lint && pnpm build && pnpm test
pnpm test:integration
pnpm test:infra
```

**Expected**:

- **The access layer**: `policy.test.ts` passes for every action and role, and `routes.test.ts` finds no `/api` route without an access declaration (SV-03, SV-05, SC-004).
- **Sign-in against the fake Microsoft** (integration tests):
  - an allowlisted address and the administrator get accounts, and an unknown address gets `not_invited` with no user row (FR-011 to FR-013, SC-002);
  - a second sign-in reuses the same user (FR-007);
  - a new sign-in account with an existing user's email address is linked to that user (clarification 3);
  - an unconfirmed session gets `401`, and so does a confirmed session after `revoke-sessions` (FR-009);
  - the handoff works: the same cookie store confirms the session; another cookie store gets a code, and redeeming it signs in; 5 wrong codes delete the handoff;
  - a change from another origin gets `403`, and a body that does not match its schema gets `400` (SV-04, SV-06);
  - the `account` token columns and `user.image` are null after sign-in (AC-01, R7);
  - after sign-ins, rejected sign-ins and a profile change, the captured log lines contain no email address, name, session token or code (FR-033, SC-008).
- **The web app**:
  - axe finds no violations on the sign-in, home, settings and admin pages, in both languages and in light and dark mode (FR-035, SC-009);
  - the translation test finds every key in both `nb` and `en` (FR-034, SC-010).
- **The deploy command**: the bats tests cover check 7, including a new installation, some secrets missing, and a changed stamp.

## 2. Local, with the fake Microsoft

```sh
cp .env.example .env    # set ADMIN_EMAIL=admin@example.com and ALLOWED_EMAILS=kari@example.com
pnpm --filter @muni/server dev:fake-microsoft &
pnpm dev
```

Then open `http://localhost:5173`.

| Step | Expected |
| --- | --- |
| Open `/` | You are sent to `/sign-in`. No other content is shown (AC-09). |
| Sign in as `ola@example.com` | Back on `/sign-in` with "You need an invitation" (AC-10). |
| Sign in as `kari@example.com` | The home page greets Kari (AC-01). |
| Open `/settings`, change the name to an empty string, then to 51 characters | Both are refused with a message that is read aloud (FR-019). |
| Change the name to "Kari N", then reload | The name and the initials "KN" are kept (AC-04). |
| Switch the language to English | The app changes at once. A second browser shows English after it reloads (clarification 2). |
| Open `/admin` as Kari | "Not available". `GET /api/admin` answers `403` (AD-01). |
| Sign in as `admin@example.com` in another browser | Settings show a link to the admin page, and it opens (AD-01, AC-11). |
| As Kari, choose "Sign out on all devices" in one browser | Both of Kari's browsers show the sign-in page at their next request (FR-009). |

Repeat a few steps with only the keyboard, and with the screen reader of your OS (FR-035).

## 3. Main installation

1. Set the secrets. `ALLOWED-EMAILS` is optional:

   ```sh
   vault=<from the deploy output>
   az keyvault secret set --vault-name $vault --name BETTER-AUTH-SECRET --value "$(openssl rand -base64 48)"
   az keyvault secret set --vault-name $vault --name MICROSOFT-CLIENT-ID --value <client id>
   az keyvault secret set --vault-name $vault --name MICROSOFT-CLIENT-SECRET --value <client secret>
   az keyvault secret set --vault-name $vault --name ADMIN-EMAIL --value <your address>
   az keyvault secret set --vault-name $vault --name ALLOWED-EMAILS --value "<addresses>"
   ```

2. Push the feature to `main`. The pipeline's deploy command passes check 7, and the app reports healthy.
3. Remove one secret in a test installation and deploy. The command stops with exit code 1, names the missing secret, and changes nothing.
4. Add an address to `ALLOWED-EMAILS`, and run the deploy command with the running version. A new revision starts, and that person can sign in within 10 minutes (AC-12, SC-006).
5. In Application Insights, search the last hour's logs for your email address and your name. Nothing is found (SC-008).

## 4. Real phones

| Device | Steps | Expected |
| --- | --- | --- |
| Android, Chrome | Sign in. Close and reopen. Install the app, open it from the home screen. | Signed in at each step. Sign-in takes under 1 minute (SC-001, SC-005). |
| iPhone, Safari | Sign in. Close and reopen. | Signed in (SC-005) |
| iPhone, installed app | Add to Home Screen *after* signing in, and open it | Signed in, through the iOS 17.2 cookie copy. Otherwise, sign in once (spec scenario 5.3). |
| iPhone, installed app | Sign out, then sign in from the installed app | Either you come straight back signed in, or the Safari sheet shows a 6-digit code. Typing the code into the app signs you in. Either way, under 1 minute (FR-004, SC-001). **Record which of the two happens.** It answers the roadmap's open question ([R3](research.md#r3-sign-in-in-the-app-installed-on-the-home-screen-of-an-iphone)). |
| iPhone, VoiceOver; Android, TalkBack | Sign in, change the name, sign out | Every control and message is read, and the code is read digit by digit (FR-035, SC-009) |
