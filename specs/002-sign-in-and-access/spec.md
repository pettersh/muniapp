# Feature Specification: Sign-in and access

**Feature Branch**: None. Work happens on `main` (ADR-017).

**Created**: 2026-12-10

**Status**: Draft

**Input**: User description: "Sign-in and access" for the requirements AC-01, AC-04, AC-07 to AC-12, AD-01 and SV-01 to SV-06.

**Covers**: AC-01, AC-04, AC-07, AC-08, AC-09, AC-10, AC-11, AC-12, AD-01, SV-01, SV-02, SV-03, SV-04, SV-05, SV-06 (see [requirements](../../docs/requirements.md) and [roadmap](../../docs/roadmap.md))

**Relies on**: ADR-007, ADR-008, ADR-009, ADR-010, ADR-011, ADR-013, ADR-014, ADR-015, ADR-021, ADR-023

## Overview

Sign-in and access closes the app to everyone who has not signed in, and lets only a known circle of people create an account. People sign in with their personal Microsoft account. The app has no passwords or codes of its own. A new account is created only for the administrator and for people on the allowlist. Invitation links come with sharing in feature 4.

The feature also builds the one shared access layer on the server. Every later request and real-time message goes through it. It already knows the list roles owner and editor, and has automated tests for them, so that lists in feature 3 and sharing in feature 4 build on a tested layer.

What the user sees is small: a sign-in page, a home page that is still empty, a settings page with profile, language and sign-out, and an admin page that only the administrator can open.

## Clarifications

### Session 2026-12-10

- Q: Should a session last 90 days from the last time the user opened the app, or exactly 90 days from when they signed in? → A: 90 days from last use. Each use starts the 90 days over, and a session expires only after 90 days without use. The 90 days come from SV-01 and ADR-007.
- Q: Should the user's language choice be saved on their account, so all their devices and the server know it, or only on each device? → A: The device language is used until the user picks one; the choice is then saved on the account and used on all devices and by the server.
- Q: If someone signs in with a Microsoft account the app hasn't seen before, but its email address already belongs to an existing user, what should happen? → A: Link automatically: the new sign-in account is added to the existing user. Confirmation steps can be added later.
- Q: Should a user be able to sign out of all their devices at once from settings, or only out of the device they are using? → A: Both: sign out on this device, plus a "Sign out on all devices" button in settings.
- Q: Does the app need profile pictures? → A: No. Profile pictures are dropped from AC-04, SH-05 and the data model; the app shows the display name and initials.

## Roles in this feature

- **Visitor**: anyone who opens the app without being signed in.
- **User**: a person with an account in this installation.
- **Administrator**: the user whose email address the operator sets in the installation's configuration (AC-11). Has the admin page, but no access to other people's lists.
- **Operator**: the person who runs the installation and sets the administrator and the allowlist (AC-12).
- **List roles** (used by the access layer, not yet visible): **owner** and **editor** on a list membership, and **non-member** for everyone else (section 3 of the requirements, ADR-009).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Sign in with a Microsoft account (Priority: P1)

A person on the allowlist opens the app and sees only a sign-in page. They choose "Sign in with Microsoft", sign in at Microsoft in the same window, and come back to the app signed in. The first time, their account is created with the name and email address from Microsoft. Later sign-ins use the same account. The user stays signed in for 90 days and does not sign in again on each visit.

**Why this priority**: Every other feature needs to know who the user is (AC-09). Without sign-in, nothing else in the MVP can be used.

**Independent Test**: With an email address on the allowlist, open the app on a phone, sign in with Microsoft, close and reopen the app, and see that the user is still signed in and the name from Microsoft is shown.

**Acceptance Scenarios**:

1. **Given** a visitor who is not signed in, **When** they open any page of the app, **Then** they see only the sign-in page, and no other content or data.
2. **Given** a visitor on the sign-in page, **When** they choose to sign in with Microsoft, **Then** the app moves to Microsoft's sign-in page in the same window, without a pop-up window, and returns to the app afterwards (SV-02).
3. **Given** a person whose email address is on the allowlist and who has no account, **When** they sign in with a personal Microsoft account, **Then** an account is created with their name and email address from Microsoft, and they land on the home page signed in.
4. **Given** a user with an account, **When** they sign in again with the same Microsoft account, **Then** they come to the same account, and no second account is created.
5. **Given** a signed-in user, **When** they close the app and open it again within 90 days of last using it, **Then** they are still signed in, and the 90 days start over.
6. **Given** a person signing in, **When** Microsoft asks for their consent, **Then** the app asks only for name and email address (AC-01).
7. **Given** a person who tries to sign in with a Microsoft work or school account, **When** they try, **Then** they are told that only personal Microsoft accounts can be used, by Microsoft's sign-in page or by the app, and no account is created.
8. **Given** a person who cancels at Microsoft or whose sign-in fails, **When** they come back to the app, **Then** they see the sign-in page with a short message, and can try again.
9. **Given** the app installed on the home screen of an iPhone, **When** the user signs in from the installed app, **Then** they end up signed in in the installed app, not in Safari. If iOS finishes the sign-in in a Safari window instead, that window shows a short one-time code, and typing it into the app completes the sign-in.

---

### User Story 2 - Only invited people get an account (Priority: P1)

The operator puts the administrator's email address and an allowlist of email addresses in the installation's configuration. Only these people can create an account. Anyone else who signs in with a valid Microsoft account is told that they need an invitation, and nothing about them is kept. The operator can change the allowlist without a change to the code.

**Why this priority**: Microsoft lets anyone with a personal account sign in. Without this check, strangers who find the app address could create accounts and use the installation (ADR-008).

**Independent Test**: Sign in with a Microsoft account that is not on the allowlist and see the "you need an invitation" message and no new account. Add the address to the allowlist, deploy the change of configuration, and sign in again successfully.

**Acceptance Scenarios**:

1. **Given** a person who has no account, is not the administrator and is not on the allowlist, **When** they sign in with a valid Microsoft account, **Then** they are told they need an invitation from someone who uses the app, no account is created, and they are not signed in (AC-10).
2. **Given** the administrator's email address in the configuration, **When** the administrator signs in for the first time, **Then** their account is created, whether or not the address is on the allowlist (AC-11).
3. **Given** a running installation, **When** the operator adds an email address to the allowlist and applies the configuration, **Then** that person can create an account, without any change to the code or a new build (AC-12).
4. **Given** a user who already has an account, **When** the operator removes their address from the allowlist, **Then** the user can still sign in, because the allowlist only decides who may create a new account.
5. **Given** an email address on the allowlist written with different upper and lower case than the address at Microsoft, **When** the person signs in, **Then** the addresses match.
6. **Given** a rejected sign-in, **When** the operator looks at the logs and the database, **Then** they find no name, email address or account for the rejected person.

---

### User Story 3 - The server checks access on every request (Priority: P1)

Every request to the server, and later every real-time message, goes through one shared access layer. It answers three questions: is the person signed in, are they the administrator, and what role do they have on a list. The layer follows the role table in section 3 of the requirements. It has automated tests for owner, editor and non-member, so the rules are proven before lists exist.

**Why this priority**: The server decides what a user may do (NF-11, SV-03, constitution principle II). Every later feature depends on this layer being correct and in one place.

**Independent Test**: Run the automated access tests: for each action in the role table, check that owner, editor and non-member get the expected answer. Then call a protected endpoint without a session, and with a session from another origin, and see both rejected.

**Acceptance Scenarios**:

1. **Given** a request to any protected endpoint without a valid session, **When** the server receives it, **Then** it is rejected, and no data is returned.
2. **Given** the role table in section 3 of the requirements, **When** the access tests run, **Then** each action is allowed or denied for owner, editor and non-member exactly as the table says (SV-05).
3. **Given** a request that changes data, **When** it comes from another site than the app, **Then** the server rejects it (SV-06).
4. **Given** data sent from the app, **When** it does not match the shared schema for that request, **Then** the server rejects it with a clear error and changes nothing (SV-04).
5. **Given** the administrator, **When** they make a request about a list they are not a member of, **Then** the access layer treats them as a non-member (ADR-009).
6. **Given** a blocked check or a rejected request, **When** the server logs it, **Then** the log contains only IDs and the reason, no personal data.

---

### User Story 4 - Manage display name, language and sign-out (Priority: P2)

On the settings page the user sees their profile. They can change their display name, which the app shows with their initials. The app has no profile pictures. They can choose the app's language, sign out of this device, or sign out on all their devices at once, for example after losing a phone.

**Why this priority**: Users must be able to set how others see them before lists are shared (AC-04), and must be able to sign out. It is P2 because sign-in and access work without it.

**Independent Test**: Sign in, change the display name, reload, and see the change kept. Sign in on a second device and see the same name. Sign out on one device and see that the other is still signed in.

**Acceptance Scenarios**:

1. **Given** a signed-in user, **When** they change their display name and save, **Then** the new name is shown in the app and kept on all their devices (AC-04).
2. **Given** a signed-in user, **When** the app shows their profile, **Then** it shows their display name and the initials made from it.
3. **Given** a display name that is empty or only spaces, or longer than the limit, **When** the user tries to save, **Then** the app and the server both reject it with a message that says what is wrong.
4. **Given** a signed-in user, **When** they choose another language in settings, **Then** the app changes language at once, and uses the chosen language on all their devices from the next time each device loads the profile (NF-18).
5. **Given** a signed-in user, **When** they sign out, **Then** they come back to the sign-in page, the session on this device no longer works, and their other devices stay signed in.
6. **Given** a user signed in on several devices, **When** they choose "Sign out on all devices", **Then** every session of theirs ends, including the one they used, and each device shows the sign-in page at its next request to the server.
7. **Given** a user who changes the display name at Microsoft later, **When** they sign in again, **Then** the display name they chose in the app is kept.

---

### User Story 5 - Use the same account on several devices (Priority: P2)

A user signs in on their phone and on a laptop with the same Microsoft account. Both devices use the same account and see the same profile. Each device has its own session.

**Why this priority**: Using several devices is a Must (AC-07), and later features (lists, sync, My Day) rely on one account per person. It is P2 because one device already gives value.

**Independent Test**: Sign in with the same Microsoft account on two devices and see the same account and profile on both.

**Acceptance Scenarios**:

1. **Given** a user signed in on one device, **When** they sign in with the same Microsoft account on another device, **Then** both devices use the same account (AC-07).
2. **Given** a user signed in on two devices, **When** one device's session ends, **Then** the other device stays signed in.
3. **Given** a user who installs the app on the home screen of an iPhone after signing in in Safari, **When** they open the installed app, **Then** they may need to sign in once more, and then come to the same account.

---

### User Story 6 - The administrator has a page of their own (Priority: P3)

The administrator sees a link to the admin page in the app. Other users see no such link, and the server refuses them if they try to open the page or its data directly. The page's content (users, sign-ups, blocking) comes in feature 7; in this feature it shows a title and a short text that more will come.

**Why this priority**: AD-01 is a Must, and the server-side check on the admin role belongs with the access layer. The page has little content until feature 7, so it is P3.

**Independent Test**: Sign in as the administrator and open the admin page. Sign in as another user, see no link, open the admin page's address directly and call its data directly, and see both refused.

**Acceptance Scenarios**:

1. **Given** the administrator is signed in, **When** they open settings, **Then** they see a link to the admin page, and can open it (AD-01).
2. **Given** a user who is not the administrator, **When** they use the app, **Then** they see no link to the admin page.
3. **Given** a user who is not the administrator, **When** they request the admin page's data from the server, **Then** the server refuses on every request, also if the request is made outside the app (AD-01).
4. **Given** the operator changes the administrator's email address in the configuration, **When** the configuration is applied, **Then** the new person is the administrator on their next request, and the former administrator is an ordinary user.

---

### Edge Cases

- **Sign-in finishes in another window**: on iPhone, iOS may finish the sign-in at Microsoft in a Safari window that does not share the installed app's sign-in. That window is then not left signed in. It shows a 6-digit code that works for 10 minutes and only in the app that started the sign-in, and the user types it into the app. After 5 wrong codes the user must start again.
- **Sign-in interrupted**: the user closes the app or loses the connection during sign-in at Microsoft. Next time they open the app, they see the sign-in page and can start again, with no half-made account.
- **Offline**: sign-in needs a connection. A visitor who is offline sees the sign-in page with a message that sign-in needs a connection. A user who is already signed in is not signed out because the device is offline. Using the app offline comes in feature 3.
- **Session expired**: when a session has expired, the next request is refused and the app returns the user to the sign-in page, then back to where they were after sign-in.
- **Stale or forged sign-in return**: a return from Microsoft that the app did not start, or that has already been used, is rejected and creates no session.
- **Email address changed at Microsoft**: the user is recognised by their Microsoft account, not by the email address. The account is kept, and the stored email address is updated.
- **Email address already used by another account**: if a sign-in account the app has not seen before reports an email address that an existing user already has, it is linked to that user, and the person comes to that user's account. No second user is created, and the allowlist is not checked again, since the user already exists.
- **Administrator not on the allowlist**: the administrator can always create an account and sign in (AC-11).
- **Administrator or allowlist not set**: if no administrator is configured, the installation still starts, but nobody is administrator. If the allowlist is empty, only the administrator can create an account.
- **Invalid entries in the allowlist**: spaces around addresses and empty entries are ignored. An entry that is not an email address is ignored and noted in the log without the entry's content.
- **Missing sign-in secrets**: if the installation lacks the sign-in secrets, the app does not offer a sign-in that cannot work. It reports the problem in the log, without the secrets' values, and the deployment guide says which secrets to add.
- **Two tabs or devices signing in at the same time for a new account**: only one account is created.
- **Request from another site**: a change sent from another site with the user's cookie is rejected (SV-06). Reading the sign-in page from another site is harmless.

## Requirements *(mandatory)*

### Functional Requirements

**Sign-in**

- **FR-001**: Users MUST be able to sign in with a personal Microsoft account. Work and school accounts MUST be rejected with a message (AC-01).
- **FR-002**: The app MUST ask Microsoft only for the user's name and email address, and MUST NOT read or store other data from the account (AC-01, NF-13).
- **FR-003**: The app MUST NOT have usernames, passwords or one-time codes of its own (AC-08).
- **FR-004**: Sign-in MUST use redirects in the same window, not pop-up windows, and MUST work in the app installed on the home screen of iPhone and Android (SV-02). When the sign-in finishes in a different window than the app that started it, the user MUST be able to complete it in the app with a one-time code shown in that window. The code MUST work only for the app that started the sign-in, for at most 10 minutes and 5 attempts.
- **FR-005**: The server MUST handle the whole sign-in, and MUST give the app a session cookie that cannot be read by the app's scripts, is sent only over HTTPS and only with requests from the app's own site and links to it, and lasts 90 days from the last time it was used (SV-01, ADR-007). Each use of the session MUST start the 90 days over. The app MUST NOT hold access tokens from Microsoft or the server in its scripts.
- **FR-006**: Every page and every server request except the sign-in page, the sign-in flow, static app files and the health check MUST require a valid session. There MUST be no guest mode (AC-09).
- **FR-007**: A user MUST be recognised by the Microsoft account they signed in with. The same Microsoft account MUST always lead to the same user. A sign-in account the app has not seen before, whose email address matches an existing user, MUST be linked to that user instead of creating a new one. One user MUST be able to have several linked sign-in accounts, so that Google and Apple can be added later (AC-02, AC-03).
- **FR-008**: The user MUST be able to sign in on several devices with the same account, each device with its own session (AC-07).
- **FR-009**: The user MUST be able to sign out on the device they use, which MUST end the session on that device only. The user MUST also be able to sign out on all their devices at once, which MUST end every session they have.
- **FR-010**: After sign-in, the user MUST come back to the page they tried to open, or to the home page.

**Who may create an account**

- **FR-011**: A new account MUST be created only when the person is the administrator, or has an email address on the allowlist, or arrives through a valid invitation (AC-10). Invitations are created in feature 4; until then, only the first two apply.
- **FR-012**: A person who may not create an account MUST be told, in their language, that they need an invitation from someone who uses the app. No account and no session MUST be created, and no name or email address of theirs MUST be stored or logged.
- **FR-013**: The administrator MUST be set by one email address in the installation's configuration, and MUST always be able to create an account and sign in (AC-11).
- **FR-014**: The allowlist MUST be a list of email addresses in the installation's configuration, which the operator can change without a change to the code or a new build (AC-12).
- **FR-015**: Email addresses MUST be compared without regard to upper and lower case and surrounding spaces.
- **FR-016**: The allowlist MUST decide only who may create a new account. Removing an address MUST NOT stop an existing user from signing in. (Blocking a user is AC-14, a later feature.)
- **FR-017**: Each user MUST have a record of how they got in (administrator, allowlist, and later invitation) and when, so that the admin page in feature 7 can show it (AD-03).

**Profile and settings**

- **FR-018**: A new account MUST get its display name from the name at Microsoft. The user MUST be able to change the display name, and the change MUST NOT be overwritten by later sign-ins (AC-04).
- **FR-019**: A display name MUST have between 1 and 50 characters after spaces at the start and end are removed.
- **FR-020**: The app MUST show the user with their display name and initials made from it. The app MUST NOT have profile pictures, and MUST NOT fetch pictures from Microsoft (AC-04, AC-01).
- **FR-021**: Profile changes MUST be shown on all of the user's devices the next time they load the profile.
- **FR-022**: The settings page MUST show the user's profile, a language choice, a sign-out button and a "Sign out on all devices" button. The language choice MUST offer Norwegian (Bokmål) and English, MUST follow the device's language until the user picks one. A language the user picks MUST be saved on the account and used on all their devices, and MUST be available to the server for texts it sends, such as push notifications in feature 6 (NF-18).

**Admin page**

- **FR-023**: The app MUST have an admin page that is shown and linked only for the administrator (AD-01). In this feature it holds a title and a short text; its content comes in feature 7.
- **FR-024**: The server MUST check the administrator role on every request to the admin data, and MUST refuse everyone else, whatever the app shows (AD-01).
- **FR-025**: Who is the administrator MUST follow the configuration as it is now, so that a change of administrator takes effect without anything else being changed.
- **FR-026**: Being administrator MUST NOT give any access to other people's lists (ADR-008, ADR-009).

**Access layer**

- **FR-027**: All access checks MUST go through one shared access layer on the server, for every request and every real-time message (SV-03, NF-11).
- **FR-028**: The access layer MUST know the list roles owner and editor, and treat everyone else as a non-member. It MUST allow and deny each action in the role table in section 3 of the requirements exactly as the table says.
- **FR-029**: The access layer MUST have automated tests for each role (owner, editor, non-member) and for each action in the role table, and for the administrator and a visitor without a session (SV-05). The tests MUST run on every change.
- **FR-030**: The server MUST validate all data from the app with the same schemas the app uses, and MUST reject data that does not match, without changing anything (SV-04).
- **FR-031**: Every request that changes data MUST be protected against cross-site request forgery: the server MUST reject a change that does not come from the app's own site (SV-06).
- **FR-032**: A refused request MUST give the app an answer that tells "not signed in" apart from "not allowed", so the app can send the user to sign-in or show a message.

**Privacy and language**

- **FR-033**: Logs, traces and metrics MUST NOT contain names, email addresses, session values or tokens, only IDs (OB-02).
- **FR-034**: Every text in this feature that the user sees, including the sign-in page, error messages, settings and the admin page, MUST exist in Norwegian (Bokmål) and English (NF-18).
- **FR-035**: The sign-in page, settings page and admin page MUST meet WCAG 2.1 AA (NF-15, NF-16). All controls MUST be usable with a keyboard and with VoiceOver and TalkBack, have names that screen readers read, and follow the system text size. Messages about failed sign-in, rejected access and invalid input MUST be read by the screen reader when they appear. Initials shown for a user MUST be read as the user's display name, not as letters.

### Key Entities

- **User**: one person with an account in this installation. Holds email address, display name, chosen language (empty until the user picks one), when the account was created, when it was last active, and how the person got in (administrator, allowlist or invitation). One user per person, whatever sign-in methods they use.
- **Sign-in identity**: links a user to an account at a sign-in provider (here: one Microsoft account). One user can have several; one provider account belongs to exactly one user.
- **Session**: one signed-in device for a user. Expires after 90 days without use, when the user signs out on that device, or when the user signs out on all devices.
- **Administrator**: the user whose email address matches the installation's configuration. Not stored as a role on the user; it follows the configuration.
- **Allowlist**: the email addresses in the installation's configuration that may create an account.
- **Membership role**: owner or editor on a list (ADR-009). Lists come in feature 3; the access layer and its tests use the roles from this feature on.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A person on the allowlist goes from opening the app to the signed-in home page in under 1 minute, on Android and iPhone, both in the browser and in the app installed on the home screen.
- **SC-002**: 100% of sign-in attempts by people who are neither the administrator nor on the allowlist end without an account, a session or stored personal data.
- **SC-003**: 100% of requests to protected endpoints without a valid session, and of admin requests from other users, are refused.
- **SC-004**: The automated access tests cover 100% of the actions in the role table for owner, editor and non-member, and pass on every change.
- **SC-005**: A signed-in user who opens the app again within 90 days of last using it is still signed in, without seeing the sign-in page. A session not used for 90 days is expired.
- **SC-006**: The operator can add a person to the allowlist and have it take effect in under 10 minutes, without a code change or a new build.
- **SC-007**: A user can change their display name in under 1 minute.
- **SC-008**: A scan of the logs after sign-ins, rejected sign-ins and profile changes finds zero names, email addresses or session values.
- **SC-009**: The sign-in page, settings page and admin page have no WCAG 2.1 AA failures in an automated check, and can be used from start to end with VoiceOver. TalkBack is not checked by hand (decided 2026-12-11): it is covered by NF-15, React Aria and the automated check.
- **SC-010**: 100% of the texts the user sees in this feature exist in both Norwegian (Bokmål) and English.

## Assumptions

- Sign-in with Google (AC-02) is a Should and Apple (AC-03) a Could. This feature builds only Microsoft, but the data model allows more sign-in methods per user (FR-007).
- Invitation links (SH-01 to SH-03) and AC-13 come in feature 4 and later. In this feature, accounts are created only through the administrator and the allowlist.
- Blocking users (AC-14, AD-04) and the admin page's content (AD-02 to AD-05) come in feature 7. Deleting an account (AC-05) comes in feature 4.
- Signing in again once after installing the app on the home screen of iPhone is accepted (ADR-007). Whether the installed app shares the session with Safari is checked on a real device during this feature, as the roadmap asks.
- This is the first feature with a settings page, so the language choice (NF-18) is built here.
- A display name of 1 to 50 characters is enough for names in a family and circle of friends.
- The app has no profile pictures (AC-04, changed 2026-12-10). Initials made from the display name are enough to tell members of a list apart.
- The home page is still empty in this feature, apart from a greeting and a link to settings. Lists come in feature 3.
- The sign-in page and sign-in itself do not work offline (constitution principle III). Offline use with a signed-in user comes in feature 3.
- The administrator and the allowlist are set as configuration of the installation, kept in its secret store because they contain email addresses, and applied with the deploy command (ADR-008, ADR-021). How the deploy command checks that the sign-in secrets exist first (the roadmap's open question, feature 1 research R8) is settled in the plan.
- Linking a new sign-in account to an existing user by email address (FR-007) trusts the sign-in provider to have checked that the person owns the address. Microsoft checks this for personal accounts. A confirmation step before linking can be added later, for example when Google sign-in comes.
- Sign-in is built with the library and providers chosen in ADR-007. This spec does not reopen that choice.
