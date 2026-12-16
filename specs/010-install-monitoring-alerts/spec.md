# Feature Specification: Install, monitoring and alerts

**Feature Branch**: None. Work happens on `main` (ADR-017).

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "Install, monitoring and alerts". Roadmap feature 8, the last feature of the MVP.

**Covers**: PWA-01, PWA-05, PWA-10, PWA-11, PWA-12, NF-02, OB-03, OB-05, OB-07, OB-08, AD-12, and cost and health in AD-14's decision support (see [requirements](../../docs/requirements.md) and [roadmap](../../docs/roadmap.md)). Also settles the roadmap's open questions for feature 8: data in backups after an account is deleted (AC-05), and whether deleted rows are removed for good.

**Relies on**: ADR-001, ADR-004, ADR-009, ADR-010, ADR-011, ADR-013, ADR-014, ADR-021, ADR-022, ADR-023, ADR-026, ADR-027, and ADR-028, written with the plan. Builds on feature 7's Usage and health page ([specs/008-admin-page](../008-admin-page/spec.md)) and feature 7b's decision support ([specs/009-invite-only](../009-invite-only/spec.md)).

## Overview

Muni works, but it does not yet look or feel like an app on the phone, and the administrator only learns that something is wrong when a user tells them.

Kari opens muniapp.no in Safari on her iPhone. After she signs in, a short guide with pictures shows her how to tap Share and then Add to Home Screen. She follows it, and Muni sits on her home screen with its own icon, and opens full screen. Ola opens Muni in Chrome on his Android phone. Chrome offers to install it, and if he misses that, Muni has its own "Install app" button. Once Muni runs from the home screen, neither of them sees any install prompt again.

Petter, the administrator, gets an email one evening: copies of the database to Blob Storage have stopped. He opens Usage and health on his phone, and the health section shows that the last copy was 40 minutes ago, with a warning. When a request to join comes in the next day, its decision support shows the installation's health and the month's cost against the budget, so he can see whether one more user is wise.

Behind this, the app reports unexpected errors to the server, also those that happen offline, and the server measures response times, errors, connections, backups and reminders, without any personal data. No outside service checks Muni regularly, because that would keep it busy for nothing (OB-07).

## Clarifications

### Session 2026-12-16

- Q: Should the health section also show figures that only Azure has, read by the app itself? → A: Cost only: the month's cost against the budget, with a forecast for the month (HO-06). The app reads it from Azure with read access to cost data for its own resource group only, which needs a new ADR in the plan. Log ingestion against the daily cap and alerts that are firing are not shown; they stay in Azure and in the alert emails (FR-025, FR-029).
- Q: Should the usage counts from AD-07 also be sent as measurements, so that Azure Monitor keeps their history? → A: No. The Usage and health page shows the current state only (User Story 9, scenario 6).
- Q: How long may copies in Blob Storage keep data from a deleted account, and are deleted rows removed for good after a time? → A: Copies keep it for up to 30 days, the snapshot retention already set, and the text about deleting an account says so. Deleted rows stay with `deleted_at`, as in ADR-011 (User Story 10, FR-031).

## User Scenarios & Testing *(mandatory)*

### Roles in this feature

- **User**: anyone with an account, on an iPhone, an Android phone or a computer.
- **Visitor**: someone who opens Muni without being signed in.
- **Administrator**: set in configuration (AC-11). Sees the Usage and health page and the decision support.
- **Operator**: the person who installs and runs the installation in Azure, and whose email address gets the alerts. On the main installation, the same person as the administrator.

### User Story 1 - Muni looks and opens like an app (Priority: P1)

Muni has its own icon, which looks right on the home screen of an iPhone and an Android phone, in the list of apps on a computer, and in the browser tab. Opened from the home screen, it fills the screen with no address bar.

**Why this priority**: PWA-01 and PWA-12 are the base for every way of installing. Without a proper manifest and icons, Chrome offers no install, and an iPhone shows a screenshot as the icon.

**Independent Test**: Install Muni on an Android phone, an iPhone and a computer. Check that the icon is sharp, not cropped and has no white frame on each, that the name below it is "Muni", and that Muni opens full screen. Run the browser's installability check and find no problems.

**Acceptance Scenarios**:

1. **Given** Muni added to the home screen on any platform, **When** it is opened, **Then** it opens full screen, without an address bar (PWA-01).
2. **Given** an Android phone whose launcher crops icons into circles or other shapes, **When** Muni is on its home screen, **Then** the whole symbol is visible and the icon has no white edge (PWA-12).
3. **Given** an iPhone, **When** Muni is added to the home screen, **Then** it shows Muni's icon, not a picture of the page (PWA-12).
4. **Given** a browser tab or a bookmark, **When** Muni is open, **Then** it shows Muni's icon.
5. **Given** light or dark mode, **When** Muni starts from the home screen, **Then** the screen shown while it starts and the system bars match the mode, with no white flash in dark mode.

---

### User Story 2 - Installing on Android and computers (Priority: P1)

Ola opens Muni in Chrome on Android. Chrome offers its own install banner. Muni also shows an "Install app" button, so he can install it later, after he has dismissed Chrome's offer.

**Why this priority**: PWA-05 and NF-02. Android is half of the circle's phones, and installing is the only way to get Muni on the home screen.

**Independent Test**: Open Muni in Chrome on an Android phone and on a computer, signed in and signed out. Check that Chrome offers to install, that Muni's own button installs it, and that the button is gone once Muni is installed and when it runs from the home screen.

**Acceptance Scenarios**:

1. **Given** Chrome on Android, **When** Muni is opened, **Then** Muni meets Chrome's conditions for its own install banner (PWA-05).
2. **Given** a browser that offers installing, **When** a user opens Settings, **Then** Settings has an "Install app" button that opens the browser's install dialog.
3. **Given** a browser that offers installing, **When** a signed-in user opens the home page and has not dismissed it, **Then** a small install card offers "Install app", and can be closed; once closed, it is not shown again on that device for 14 days.
4. **Given** the user installs Muni, **When** the install is done, **Then** the button and the card are gone, and Muni says that it was installed.
5. **Given** a browser that does not offer installing, **When** Muni is opened, **Then** no install button or card is shown, except the iPhone guide (User Story 3).

---

### User Story 3 - The install guide on iPhone (Priority: P1)

Kari opens Muni in Safari on her iPhone. Safari has no install button, so Muni shows a short guide with pictures: tap the Share button, then "Add to Home Screen", then "Add". She can close the guide, and then it does not come back for 14 days. She can open it again from Settings.

**Why this priority**: PWA-10 and NF-02. On iPhone, push notifications only work from the home screen (PWA-06), so reminders depend on installing.

**Independent Test**: Open Muni in Safari on an iPhone, not installed. Check that the guide is shown, that its pictures match the current Safari, that it is read well by VoiceOver, that closing it hides it for 14 days (move the device's clock), and that Settings opens it again. Then install Muni, and check that the guide is never shown in the installed app.

**Acceptance Scenarios**:

1. **Given** Safari on an iPhone or iPad, with Muni not running from the home screen, **When** a signed-in user opens the home page, **Then** the guide is shown, with a picture for each step (PWA-10).
2. **Given** the guide, **When** the user closes it, **Then** it is not shown again on that device for 14 days (PWA-10).
3. **Given** Safari on an iPhone, **When** the user opens Settings, **Then** "Install on home screen" opens the guide at any time.
4. **Given** the guide, **When** it is read by VoiceOver, **Then** each step is read as text, and the pictures are not needed to follow it.
5. **Given** the guide, **When** it is shown, **Then** it says that reminders on iPhone need Muni on the home screen (PWA-06).

---

### User Story 4 - No install prompts in the installed app (Priority: P1)

Once Muni runs from the home screen, it never asks to be installed.

**Why this priority**: PWA-11. An install prompt in the installed app is confusing and looks broken.

**Independent Test**: Open the installed Muni on an iPhone, an Android phone and a computer. Visit every page, and find no install guide, card or button.

**Acceptance Scenarios**:

1. **Given** Muni running from the home screen or as an installed app on a computer, **When** any page is shown, **Then** no install guide, card or button is shown, and Settings has no install entry (PWA-11).
2. **Given** Muni installed on a phone but opened in the browser, **When** the browser cannot tell that it is installed, **Then** the card or guide may be shown, and can be closed as usual.

---

### User Story 5 - The administrator gets an email when something is wrong (Priority: P1)

When copies to Blob Storage fail, when reminders are sent late or the server stops checking for them, or when errors suddenly rise, the operator gets an email. They do not need to look at Azure every day to know that Muni is well.

**Why this priority**: OB-08. Muni has no one watching it. A backup that has stopped silently can lose a family's lists, and late reminders break trust.

**Independent Test**: On a test installation, stop copies to Blob Storage, stop the reminder check, send a reminder late, and cause a burst of server errors, one at a time. Check that the operator's email address gets one email for each within the time in SC-004, that the email says what is wrong and where to look, and that it contains no personal data. Check that the alert clears once the cause is fixed, and that no email is sent again and again for the same problem.

**Acceptance Scenarios**:

1. **Given** copies of the database to Blob Storage that fail or fall behind for more than 15 minutes, **When** that happens, **Then** the operator gets an email (OB-08).
2. **Given** a reminder sent more than 5 minutes after its time (NO-01), **When** that happens, **Then** the operator gets an email (OB-08).
3. **Given** the server that has not checked for reminders for 10 minutes while running, **When** that happens, **Then** the operator gets an email (OB-08, ADR-026).
4. **Given** server errors that rise sharply, at least 10 failed requests and at least 5% of all requests in 15 minutes, **When** that happens, **Then** the operator gets an email (OB-08).
5. **Given** an alert that has fired, **When** the problem goes on, **Then** no new email is sent for the same alert while it lasts, and one email says when it has cleared.
6. **Given** a new installation, **When** it is deployed, **Then** the alerts go to the email address the operator gave for alerts, which the budget alert already uses (HO-06), with no extra step.
7. **Given** an alert email, **When** it is read, **Then** it names the installation, what is wrong and when it started, and contains no names, email addresses of users, list names or task text (OB-02).

---

### User Story 6 - The health section on the Usage and health page (Priority: P2)

Petter opens Usage and health. Below the usage statistics, a health section shows whether Muni is well: the release running and when the server last started, the database size, the time of the last copy to Blob Storage, when the server last checked for reminders and how many reminders were late or failed in the last 24 hours, the number of errors in the last 24 hours, how many devices are connected for live updates right now, and the month's cost so far against the budget, with a forecast. Anything outside normal limits is marked with a warning in words.

**Why this priority**: AD-12. The administrator can see whether something is wrong without Azure, also when an alert email arrives. It comes after the alerts, which reach the operator without them looking.

**Independent Test**: Set up a test installation with known figures: a release, a start time, a database of known size, a copy to Blob Storage at a known time, a reminder check at a known time, late and failed reminders, error reports, and live connections. Open Usage and health and check each figure. Stop the copies and the reminder check, and check that each is marked with a warning. Check the page as an ordinary user, and find that the server refuses its data.

**Acceptance Scenarios**:

1. **Given** the administrator, **When** they open Usage and health, **Then** it shows a health section with: the release running and when the server last started; the database size; the time of the last copy to Blob Storage; the time of the last check for reminders; reminders sent late and reminders that failed in the last 24 hours; errors on the server and errors reported by the app in the last 24 hours; and live connections now (AD-12).
2. **Given** a figure outside its normal limit, such as changes waiting more than 15 minutes to be copied to Blob Storage, a recent replication error, or the last reminder check older than 10 minutes, **When** the section is shown, **Then** that figure has a warning in words, not only in color, and the section starts with a short summary: "Everything looks normal" or the number of warnings.
3. **Given** the health section, **When** it is shown, **Then** it shows the month's cost so far against the budget, and a forecast for the whole month, as read from Azure; a cost or forecast at 80% of the budget or more has a warning (HO-06).
4. **Given** the cost cannot be read from Azure, for example while Azure has not yet reported it or on an installation without access, **When** the section is shown, **Then** it says that the cost is not available, with the time it was last read if any, and no warning.
5. **Given** an ordinary user, **When** they ask the server for the health figures, **Then** the server refuses (AD-01).
6. **Given** the health section, **When** it is shown, **Then** it contains no names, email addresses, list names or task text (AD-05).

---

### User Story 7 - Cost and health in the decision support (Priority: P2)

When a request to join comes in, its decision support (AD-14) shows the installation's health and the month's cost against the budget. A health warning, or a cost near the budget, becomes a warning in the verdict.

**Why this priority**: AD-14 and feature 7b's FR-022. One more user is unwise if backups have stopped or the budget is nearly used.

**Independent Test**: Open a request with Muni healthy, then with copies to Blob Storage stopped, then with the cost at 90% of the budget, then with the cost not available. Check that the verdict changes and names the warning, in both languages.

**Acceptance Scenarios**:

1. **Given** a request to join, **When** the decision support is shown, **Then** it shows a one-line summary of the installation's health, the same as the health section's summary (AD-14).
2. **Given** a health warning, **When** the verdict is made, **Then** it includes the warning, for example "Backups have stopped", and does not say "Within limits".
3. **Given** the cost read from Azure, **When** the month's cost or its forecast is at 80% of the budget or more, **Then** the verdict includes a warning about cost.
4. **Given** a figure that cannot be read, **When** the decision support is shown, **Then** it says that the figure is not available, and never shows an empty or made-up figure.

---

### User Story 8 - Errors in the app reach the server (Priority: P2)

When something unexpected goes wrong in the app, the app sends a short error report to the server, also when it happens offline, where the report waits until the device is online. The operator can then see the errors in the logs, and the count on the health section.

**Why this priority**: OB-03. Errors on phones are otherwise invisible. It comes after the alerts and health, which cover the server.

**Independent Test**: Cause an unexpected error in the app online, and another in airplane mode. Check that both reach the server's logs, the second after going online, and that neither holds task text, list names, email addresses or tokens. Send many reports quickly, and check that the server limits them.

**Acceptance Scenarios**:

1. **Given** an unexpected error or a failed promise that nothing handled, **When** it happens in the app, **Then** the app sends a report to the server's error endpoint (OB-03).
2. **Given** the device is offline, **When** an error happens, **Then** the report is kept on the device and sent when it is online again; at most 50 reports are kept, and reports older than 7 days are dropped (OB-03).
3. **Given** an error report, **When** it is made, **Then** it holds the kind of error, where in the code it happened, the page without IDs or query, the platform and the time, and the server adds the release it runs when it logs the report; it holds and never task text, list names, email addresses, tokens or the full address (OB-02).
4. **Given** one device sending many reports, **When** it sends more than the limit, **Then** the server accepts no more from it for a while, and the app does not retry them.
5. **Given** the same error many times in a row, **When** the app reports it, **Then** it sends it once with a count, not once for each time.
6. **Given** a visitor who is not signed in, **When** an error happens on the sign-in page, **Then** it can still be reported, within a stricter limit.

---

### User Story 9 - The server measures what matters (Priority: P2)

The server measures response time and error rate for each endpoint, how long it takes to start, the number of live connections, how far copies to Blob Storage lag behind, failed push notifications, and reminders sent late. The figures go to Azure Monitor, where the alerts use them, and can go to another tool by configuration alone (OB-04).

**Why this priority**: OB-05. The alerts and the health section are built on these measurements.

**Independent Test**: On a test installation, make requests to several endpoints, open live connections, send push notifications to a subscription that fails, send a reminder late, and restart the server. Check in Azure Monitor that each measurement shows the right values, and that none carries a user ID, email address, list ID or other personal data.

**Acceptance Scenarios**:

1. **Given** requests to the server, **When** they are measured, **Then** response time and errors are recorded for each endpoint by its route pattern, never by its full address with IDs (OB-05).
2. **Given** the server starts, **When** it is ready, **Then** the time from start to ready is recorded (OB-05).
3. **Given** live connections, copies to Blob Storage, push notifications and reminders, **When** they happen, **Then** the number of connections, the replication lag, failed push notifications and reminders sent late are recorded (OB-05).
4. **Given** any measurement, **When** it is recorded, **Then** it carries no user, list, task or device identity (OB-02).
5. **Given** the installation, **When** it is set up, **Then** no outside test checks the app regularly, and nothing in the installation calls the app just to keep it awake (OB-07).
6. **Given** the usage counts from AD-07, **When** they are counted for the Usage and health page, **Then** they are not sent as measurements, and the page shows only the current state.

---

### User Story 10 - Deleted data does not live on for ever (Priority: P3)

When a user deletes their account (AC-05), their data is gone from the database at once, including the names and task titles of lists that were deleted with the account because no one else was a member. Copies in Blob Storage keep it for up to 30 days, until the snapshots that hold it expire, and the user is told so before they delete.

**Why this priority**: GDPR and section 12 of the requirements. The data is small and the circle is closed, so this comes last, but users must be told the truth.

**Independent Test**: Delete an account on a test installation. Check the database at once and find none of the account's data. Check that the snapshot retention of the copies is 30 days, and that no setting keeps copies longer. Read the text before deleting an account, in both languages, and check that it says copies keep the data for up to 30 days.

**Acceptance Scenarios**:

1. **Given** a deleted account, **When** 30 days have passed, **Then** no copy in Blob Storage holds the account's data, because the snapshots that held it have expired (AC-05).
2. **Given** the confirmation before deleting an account, **When** a user reads it, **Then** it says that copies of the database keep their data for up to 30 days after deletion.
3. **Given** deleted lists and tasks, **When** they are deleted, **Then** their rows are kept with `deleted_at` as before, so that devices learn of the deletion (ADR-011).
4. **Given** a list the user owned alone, **When** their account is deleted, **Then** the list's name and its tasks' titles are removed from the database at once, and the rows stay with `deleted_at`.
5. **Given** text that was deleted or overwritten, **When** a later copy is made, **Then** the copy does not hold the old text.

---

### Edge Cases

- **iPhone browsers other than Safari**: Chrome, Edge and Firefox on iPhone can also add to the home screen through their share menu. The guide is shown there too, with the steps worded so that they fit, and the pictures from Safari.
- **iPad**: treated like an iPhone. An iPad that asks for desktop pages is recognized as an iPad, not as a Mac.
- **Private browsing**: the guide and the card can be shown each time, since the device forgets that they were closed. That is acceptable.
- **The install dialog is dismissed**: the button stays in Settings, and the card follows its 14-day rule.
- **Muni installed, then removed from the home screen**: the browser offers to install again, and the button and card come back.
- **Desktop browsers without installing** (Safari on a Mac before it offered "Add to Dock", Firefox): no install button, no guide.
- **Sign-in from the installed app on iPhone**: unchanged from feature 2; the guide is shown after sign-in, so that the session is copied when Muni is added (feature 2 research R3).
- **Error reports that fail to send**: they stay on the device, within the limits, and are never sent twice once the server has accepted them.
- **An error inside error reporting**: it is ignored, so reporting never causes a loop.
- **Cost early in the month, or not yet reported**: Azure reports cost late, and a forecast needs a few days of data. The section shows the cost so far, and says that the forecast is not available yet rather than guessing.
- **A currency other than NOK**: the budget and cost are shown in the subscription's billing currency, as the budget alert uses it.
- **The health section while Blob Storage is turned off** (`BACKUP_MODE=none`, local and test installations): the backup figures say "Backups are turned off", with no warning.
- **A restart**: counts of errors and late reminders in the last 24 hours survive a restart of the server, or the section says that they start from the last start.
- **Alerts during a deployment**: a short gap in copies or reminder checks while one revision takes over from the other (ADR-022) does not send an email.
- **Alert email to a mistyped address**: the deploy command says that alerts are on and go to the alert email address in the installation's settings file, without printing the address, since the pipeline's logs are public (OB-02). The operator checks the address in the settings file.
- **The Usage and health page offline**: needs a connection, like the rest of the page (feature 7 FR-022).

## Requirements *(mandatory)*

### Functional Requirements

**The manifest and icons**

- **FR-001**: Muni MUST have a web manifest with its name "Muni", a short description, a start page, display mode standalone, theme and background colors, and icons, so that it opens full screen from the home screen (PWA-01).
- **FR-002**: Muni MUST have an icon of its own, made for this feature, in 192 and 512 pixels, a maskable version for Android with the symbol inside the safe zone, an icon for iPhone's home screen, and an icon for the browser tab (PWA-12).
- **FR-003**: The screen shown while Muni starts from the home screen, and the system bars, MUST match light and dark mode (NF-17).

**Installing**

- **FR-004**: Muni MUST meet Chrome's conditions for its own install banner on Android (PWA-05).
- **FR-005**: Where the browser offers installing, Muni MUST show an "Install app" button in Settings, and a card on the home page that can be closed and then stays hidden on that device for 14 days. Both MUST open the browser's install dialog (PWA-05).
- **FR-006**: On an iPhone or iPad, in a browser where Muni is not running from the home screen, Muni MUST show a short illustrated guide on the home page after sign-in: tap Share, then "Add to Home Screen", then "Add". The guide MUST say that reminders on iPhone need Muni on the home screen (PWA-06, PWA-10).
- **FR-007**: The guide MUST be closable, and then MUST NOT be shown again on that device for 14 days. Settings MUST have "Install on home screen", which opens it at any time (PWA-10).
- **FR-008**: When Muni runs from the home screen or as an installed app, it MUST NOT show the install guide, card or button anywhere (PWA-11).
- **FR-009**: The install guide, card and button MUST NOT be shown to visitors on the sign-in page, so that a person signs in first (feature 2 research R3).

**Error reports from the app**

- **FR-010**: The app MUST catch unexpected errors and unhandled failed promises, and send a report to a dedicated endpoint on the server (OB-03).
- **FR-011**: A report MUST hold only: the kind of error, its message with anything that may be user text removed, where in the code it happened, the page's route without IDs or query, the platform (iPhone or iPad, Android, desktop, other), whether the app runs installed, the time, and a count of repeats. The server MUST add the release it runs to the log entry, since the app cannot know its release. A report MUST NOT hold task text, list names, email addresses, tokens or full addresses (OB-02).
- **FR-012**: Reports made offline MUST be kept on the device and sent when it is online again. At most 50 MUST be kept; older ones beyond that, and any older than 7 days, MUST be dropped (OB-03).
- **FR-013**: The server MUST validate every report against the shared schema, limit its size, limit how many reports it accepts from one device and in total in a period, and write accepted reports to the log as structured entries. It MUST accept reports from visitors who are not signed in, with a stricter limit.
- **FR-014**: Errors in error reporting itself MUST NOT be reported, so that reporting never loops.

**Measurements**

- **FR-015**: The server MUST measure response time and errors for each endpoint by its route pattern, the time from start to ready, the number of live connections, the replication lag of copies to Blob Storage, failed push notifications, reminders sent late, and the time of the last reminder check (OB-05).
- **FR-016**: Measurements MUST be sent through OpenTelemetry, so that another tool can receive them by configuration alone (OB-04), and MUST NOT carry user, list, task or device identities (OB-02).
- **FR-017**: The installation MUST NOT set up outside tests that check the app regularly (OB-07).

**Alerts**

- **FR-018**: The operator MUST get an email when copies of the database to Blob Storage fail or lag behind for more than 15 minutes, when a reminder is sent more than 5 minutes late, when the server has not checked for reminders for 10 minutes while running, and when server errors are at least 10 and at least 5% of requests in 15 minutes (OB-08). The plan may adjust these limits, and MUST record them in the operations documentation.
- **FR-019**: The alerts MUST go to the alert email address already given for the budget (HO-06), and MUST be created and changed by the deploy command, with no manual step in Azure (ADR-021).
- **FR-020**: An alert MUST NOT send a new email for the same ongoing problem while it lasts, MUST send one email when it clears, and MUST NOT fire on the short gap while one revision takes over from the other during a deployment (ADR-022).
- **FR-021**: An alert email MUST name the installation, what is wrong and when it started, and MUST NOT contain personal data (OB-02).
- **FR-022**: The alerts MUST together cost little enough that the installation stays within its budget of NOK 100 per month (HO-06).

**The health section**

- **FR-023**: The Usage and health page MUST show a health section with: the release running and when the server last started; the database size; the time of the last copy to Blob Storage; the time of the last check for reminders; reminders sent late and reminders that failed in the last 24 hours; errors on the server and errors reported by the app in the last 24 hours; and live connections now (AD-12).
- **FR-024**: Each figure outside its normal limit MUST be marked with a warning in words, and the section MUST start with a short summary: "Everything looks normal" or the number of warnings. Where an alert watches the same figure (FR-018), the warning MUST use the alert's limit. Figures without an alert, such as errors reported by the app, MAY have a warning of their own; the plan lists each limit.
- **FR-025**: The health section MUST show the month's cost so far against the budget and a forecast for the whole month, read from Azure with read access to cost data for the installation's own resource group only, and with a warning at 80% of the budget or more. When the cost cannot be read, the section MUST say so, with the time it was last read if any (HO-06). Log ingestion and firing alerts are not shown.
- **FR-025a**: The cost MUST be read from Azure at most a few times a day and kept in the server between reads, so that opening the page or a request does not call Azure each time. The read access MUST be given by the deploy command, with no manual step (ADR-021). A local or test installation without access MUST work, with the cost shown as not available.
- **FR-026**: Only the administrator MUST be able to read the health figures. The server MUST check this on every request through the shared access layer (AD-01, ADR-009).
- **FR-027**: The health section and its data MUST NOT contain names, email addresses, list names or task text (AD-05).

**Decision support**

- **FR-028**: Each request to join MUST show the health summary from FR-024, and the verdict MUST include each health warning (AD-14).
- **FR-029**: The decision support MUST show the month's cost against the budget, with the forecast, from FR-025, and the verdict MUST warn when the month's cost or its forecast is at 80% of the budget or more (AD-14).
- **FR-030**: A figure that cannot be read MUST be shown as not available, never as empty or made up (feature 7b FR-022).

**Deleted data**

- **FR-031**: Copies of the database in Blob Storage MUST NOT keep snapshots for longer than 30 days, so that data from a deleted account is gone from them within 30 days (AC-05).
- **FR-031a**: The confirmation before deleting an account MUST say that copies of the database keep the data for up to 30 days after deletion.
- **FR-031b**: Deleted rows MUST still be kept with `deleted_at`, without a time limit (ADR-011).
- **FR-031c**: When an account deletion deletes a list because no one else is a member, the list's name and its tasks' titles MUST be removed in the same step, and deleted text MUST NOT remain in the database file where a later copy could hold it (AC-05).

**Language, accessibility and privacy**

- **FR-032**: Every text in this feature, including the guide, the card, the health section, the warnings and the verdict, MUST exist in Norwegian (Bokmål) and English (NF-18). Alert emails, which go to the operator, MAY be in English only.
- **FR-033**: The guide, the card, the button and the health section MUST meet WCAG 2.1 AA (NF-15, NF-16), work in light and dark mode (NF-17), follow the system text size, and be usable with VoiceOver, TalkBack and a keyboard. The guide MUST be a dialog that keeps focus and closes with Escape, and each of its pictures MUST have its step as text. Warnings MUST NOT rely on color alone. Each control MUST have a name and a touch target of at least 44 by 44 pixels (UX-14).
- **FR-034**: Logs, traces, measurements, error reports and alert emails MUST NOT contain personal data (ADR-014, OB-02).

**Unchanged**

- **FR-035**: Every function from features 1 to 7b MUST keep working as before. The service worker, starting offline and push from feature 3 and 6 MUST keep working with the new manifest.

### Key Entities

- **Web manifest and icons**: what the phone and browser read to install Muni and show it on the home screen.
- **Install prompt state**: on each device only, when the install card or guide was last closed. Not synced, not sent to the server.
- **Error report**: a short, scrubbed description of an error in the app (FR-011). Queued on the device while offline, written to the log by the server. Not stored in the database.
- **Measurement**: a number the server records over time, such as response time or replication lag, with no identities (FR-015).
- **Alert**: a rule in Azure Monitor that watches a measurement or the logs and emails the operator (FR-018).
- **Health figures**: the figures of the health section (FR-023), counted when the page is opened. Some come from the server's own state since it started, some from the logs or measurements.
- **Cost reading**: the month's cost so far, the forecast, the budget and when they were read from Azure (FR-025). Kept in the server between reads; not personal data.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The browser's installability check finds 0 problems, and Muni's icon looks right, with no cropping or white edge, on an iPhone, an Android phone and a computer.
- **SC-002**: A person new to Muni installs it on the home screen, following only what Muni shows, in under 1 minute on an iPhone and on an Android phone.
- **SC-003**: Opened from the home screen, Muni shows 0 install prompts on any page, on all three platforms.
- **SC-004**: For each of the four problems in FR-018, the operator gets an email within 20 minutes of its limit being crossed, and 0 emails during a normal deployment.
- **SC-005**: An error made in the app while offline reaches the server's log within 1 minute of the device being online again.
- **SC-006**: A scan of the logs, measurements, error reports and alert emails after a test run of this feature finds 0 names, email addresses, list names, task texts or tokens.
- **SC-007**: Every figure in the health section matches the state set up in a test installation, and each figure outside its limit has a warning.
- **SC-008**: The administrator can tell whether Muni is well from the health section in under 10 seconds, without opening Azure.
- **SC-009**: The installation's cost, with the alerts and measurements, stays within NOK 100 per month, and log ingestion stays within the daily cap of 100 MB (HO-06, OB-09).
- **SC-010**: The pages and dialogs in this feature have no WCAG 2.1 AA failures in an automated check, in both languages and both themes.
- **SC-011**: 100% of the texts the user sees in this feature exist in both Norwegian (Bokmål) and English.

## Assumptions

- **Muni has no icon yet.** The manifest from feature 2 has no icons and the page has no favicon. A simple icon is made for this feature and kept in the repo under the MIT license (ADR-015).
- **The alert email address is the one already set for the budget alert** (`alertEmail` in the installation's settings). On the main installation, the operator and the administrator are the same person. Alerts go by email only; a push notification to the administrator is not in this feature.
- **Alerts are watched by Azure Monitor, not by Muni.** An alert must also fire when Muni itself has stopped, so it cannot depend on the server sending it. This follows ADR-014 and adds no new service to run.
- **The limits in FR-018 and FR-024 are a starting point.** They follow NO-01's 5 minutes for reminders and ADR-026's timer. The plan may adjust them after looking at normal values.
- **The health figures are counted from what the server knows and what it already measures**, when the page is opened, like the usage statistics (feature 7). No history beyond 24 hours is shown on the page.
- **Litestream already keeps daily snapshots for 30 days** (`retention: 720h`), so data from a deleted account stays at most about 30 days in copies. This is kept, and stated to the user (User Story 10).
- **Reading the cost needs a new ADR.** The app has called no Azure management API so far. The plan writes an ADR for reading the resource group's cost with the app's managed identity, limited to read access to cost data. Azure reports cost with a delay of up to a day, so the figure is "so far", not live.
- **Usage counts are not sent as measurements.** Trends over time are not in this feature.
- **Detecting "installed"** relies on what each browser reports; where it cannot tell (User Story 4, scenario 2), a closable prompt is acceptable.
- **No update banner.** Using a new version automatically with a message (PWA-09) is Should, and not in this feature.
- **Not in this feature**: the badge on the icon (PWA-08), push notifications for alerts, outside uptime tests (OB-07 forbids them), dashboards in Azure beyond the alerts, and alerts for anything other than the four problems in OB-08 and the existing budget alert.
