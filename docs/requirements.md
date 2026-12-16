# Requirements – Muni

Nov 29, 2026 · Petter Skodvin-Hvammen

## 1. Introduction

Muni is a progressive web app (PWA) for lists that several people can share and edit together. It is mainly used on mobile and is added to the home screen like a regular app. It is meant to be a simpler alternative to Microsoft To Do, with no ties to Microsoft 365. The app is built primarily for personal use and is published as open source on GitHub. The name comes from Munin ("memory"), one of Odin's two ravens, and works in both Norwegian and English.

**Goals:**

- A new user can create their first list within 1 minute of installing.
- Sharing a list takes fewer than 3 taps.
- Changes from other users appear in shared lists within 2 seconds on a normal network connection.

**Audience:** Personal use, together with the family and friends lists are shared with. The app is not a commercial service (SaaS), but others can install and run it themselves.

Requirements are prioritized as follows: **Must** = required in the first version (MVP), **Should** = wanted in the first version if possible, **Could** = later version.

Requirement IDs start with a prefix for their area: L (lists), TA (tasks), MD (My Day), SH (sharing), CO (collaboration), NO (notifications), AC (account), AD (administration), UX (user experience), NF (non-functional), PWA (PWA), OS (open source), HO (hosting), SV (server), OB (observability).

## 2. Scope and limitations

The first version covers lists, tasks, sharing and sync on Android and iPhone.

**In scope:**

- Creating, editing and deleting lists and tasks
- Sharing lists with other users and collaborating in real time
- Reminders and notifications on the phone
- Offline use, with sync when the connection returns
- User account with sign-in

**Out of scope:**

- Integration with Microsoft 365, Planner or Outlook
- Importing lists from Microsoft To Do (may be considered later)
- Advanced project management: timelines, dependencies, time tracking
- Calendar view and calendar integration
- Chat and comments between users
- Payment, subscriptions, user support and other commercial operations (SaaS)
- Native apps in the App Store and Google Play, and layouts adapted for tablet and PC in the first version (the app works in a browser, but is designed for mobile)

## 3. Users and roles

Each shared list has one owner and any number of members with the role Editor. A Viewer role with read-only access comes in a later version.

| Action | Owner | Editor |
| --- | --- | --- |
| View list and tasks | Yes | Yes |
| Add, edit and complete tasks | Yes | Yes |
| Delete tasks | Yes | Yes |
| Change the list's name, color and icon | Yes | Yes |
| Invite new members | Yes | No |
| Remove members | Yes | No |
| Delete the list | Yes | No |
| Transfer ownership | Yes | No |
| Leave the list | No | Yes |

The owner must transfer ownership before leaving a shared list. If the owner deletes their account, ownership passes to the member who has been on the list the longest.

Besides the list roles, there is one role for the whole installation: **Administrator**. The administrator decides who may sign in (AC-10 to AC-14) and has a separate admin page with an overview of users (section 6.3), but has no access to other people's lists.

## 4. Functional requirements – lists and tasks

The list is the main object in the app. A task always belongs to exactly one list.

### 4.1 Lists

| ID | Requirement | Priority |
| --- | --- | --- |
| L-01 | The user can create a list with a name. | Must |
| L-02 | The user can rename and delete a list. Deleting requires confirmation. | Must |
| L-03 | The home page shows all lists the user owns or is a member of, with the number of incomplete tasks. | Must |
| L-04 | Shared lists are marked with a sharing icon on the home page. | Must |
| L-05 | The user can reorder lists by dragging them. | Should |
| L-06 | The user can choose a color and an icon (emoji) for a list. | Should |
| L-07 | A deleted list stays in the trash for 30 days and can be restored. | Should |
| L-08 | The user can search for tasks across all lists. | Should |
| L-09 | The user can archive a list without deleting it. | Could |
| L-10 | The user can create a list from a template or copy an existing list. | Could |

### 4.2 Tasks

| ID | Requirement | Priority |
| --- | --- | --- |
| TA-01 | The user can add a task with a single line of text and press Enter to add the next one. New tasks are placed at the top of the list (changed 2026-12-14). | Must |
| TA-02 | The user can mark a task as completed with one tap. | Must |
| TA-03 | Completed tasks move to a collapsible section at the bottom of the list. | Must |
| TA-04 | The user can edit and delete a task. Deleting cannot be undone; the setting in UX-08 asks first (undo removed 2026-12-14). | Must |
| TA-05 | The user can reorder tasks by dragging them. | Must |
| TA-06 | A task can have a due date. | Must |
| TA-07 | A task can have a note (free text, max 2000 characters). | Should |
| TA-08 | A task can be marked as important (star). | Should |
| TA-09 | The user can remove all completed tasks from a list with one action. | Should |
| TA-10 | The user can add tasks by voice. | Could |

### 4.3 My Day

My Day is a personal daily list where the user gathers tasks from all lists for today.

| ID | Requirement | Priority |
| --- | --- | --- |
| MD-01 | The user can add a task from any list to My Day with one tap or swipe. | Must |
| MD-02 | My Day is shown at the top of the home page, above the lists. | Must |
| MD-03 | The task stays in its original list. My Day shows which list the task belongs to. | Must |
| MD-04 | A task completed in My Day is also completed in its original list, and vice versa. | Must |
| MD-05 | My Day is cleared automatically at midnight (local time). Incomplete tasks stay in their list. | Must |
| MD-06 | My Day is personal. Other members of a shared list cannot see what the user has put in their My Day. | Must |
| MD-07 | My Day suggests tasks due today or earlier, tasks from yesterday's My Day that were not completed, tasks added in the last 7 days, and tasks assigned to the user. Moved to the MVP without tasks assigned to the user, which come with assignment (changed 2026-12-14). | Must |
| MD-08 | The user can reorder the tasks in My Day. | Should |
| MD-09 | My Day works offline in the same way as the lists. | Must |
| MD-10 | The user can add a new task directly on the My Day page, as in Microsoft To Do. Muni has no default list, so the user picks the list the task goes into, and the app remembers the last one chosen (added 2026-12-14). | Could |
| MD-11 | My Day has a menu, as a list has, with a sort choice: manually (MD-08), alphabetically, by due date, or with important tasks first (UX-05) (added 2026-12-14). | Could |

## 5. Functional requirements – sharing and collaboration

Sharing happens through an invitation link or an email address, and all changes sync to all members in real time.

### 5.1 Sharing

| ID | Requirement | Priority |
| --- | --- | --- |
| SH-01 | The owner can share a list by creating an invitation link and sending it through the phone's share menu (SMS, Messenger, email and so on). | Must |
| SH-02 | Whoever opens the link must sign in before getting access. A person who already has an account joins the list. A person without an account sends a request to join backed by the owner, and gets an account and joins the list only when the administrator approves it (AD-11) (changed 2026-12-15, ADR-027). | Must |
| SH-03 | An invitation link can be used once. It stops working when someone has used it to join the list, after 7 days, or when the owner revokes it. To invite several people, the owner creates one link per person. | Must |
| SH-04 | Everyone who is invited gets the role Editor. | Must |
| SH-05 | The list shows who the members are, with name and initials. | Must |
| SH-06 | The owner can remove members. The server denies a removed member access immediately, and the list is deleted from the member's device at the next sync. Changes the member made offline after being removed are rejected. | Must |
| SH-07 | A member can leave a shared list. | Must |
| SH-08 | The owner can add an existing user directly by email address. The user becomes a member at once, without accepting first, and gets a push notification (NO-02). No email is sent. A user who does not want to be on the list can leave it (SH-07). | Should |
| SH-09 | A list can have at most 50 members. | Should |
| SH-10 | The owner can invite with a QR code (useful when standing next to each other). | Could |

### 5.2 Collaboration

| ID | Requirement | Priority |
| --- | --- | --- |
| CO-01 | Changes from one member appear for the others within 2 seconds when everyone is online. | Must |
| CO-02 | If two users change the same task at the same time, the last change wins for each field: each field takes the change that reached the server last, and fields only one of them changed are kept. No task is lost. | Must |
| CO-03 | A task shows who added it and who completed it. | Must |
| CO-04 | A task can be assigned to one member of the list. | Should |
| CO-05 | The user can filter on "Assigned to me" across lists. | Should |
| CO-06 | The list has an activity log showing the last 100 changes. | Could |

## 6. Functional requirements – notifications and account

Notifications should be few and useful, and sign-in should not require a separate password.

### 6.1 Notifications and reminders

| ID | Requirement | Priority |
| --- | --- | --- |
| NO-01 | The user can set a reminder (date and time) on a task and gets a push notification. The notification is sent from the server as web push, so the phone must be online at the time. The reminder can arrive up to 5 minutes after the chosen time. | Must |
| NO-02 | The user gets a push notification when they are invited to or removed from a list, and when the owner deletes a list they are a member of. While users join only through an invitation link they open themselves (SH-01), joining sends nothing; the notification for being added comes with SH-08 (changed 2026-12-15, [feature 6 spec](../specs/007-reminders-and-push/spec.md)). | Must |
| NO-03 | The user gets a push notification when a task is assigned to them. | Should |
| NO-04 | The user can turn notifications about changes on and off per list. The default is off. | Should |
| NO-05 | Notifications about many changes in the same list are combined into one notification (at most one per 15 minutes per list). | Should |
| NO-06 | The user can complete a task directly from the reminder notification, where the platform supports buttons in notifications. | Could |

### 6.2 Account and sign-in

| ID | Requirement | Priority |
| --- | --- | --- |
| AC-01 | The user can sign in with a personal Microsoft account (for example Outlook.com, Hotmail or Live). Work and school accounts are not supported. The app asks only for name, email address and profile picture, and reads no other data from the account (changed 2026-12-14, ADR-025). | Must |
| AC-02 | The user can sign in with a Google account. | Should |
| AC-03 | The user can sign in with an Apple ID. Comes in a later version. Requires an Apple Developer account (USD 99 per year), and the app must handle Apple hiding the real email address. | Could |
| AC-04 | The user can change their display name. The profile picture comes from the sign-in account, and only the user sees it; other members see initials (changed 2026-12-14, ADR-025). | Must |
| AC-05 | The user can delete their account and all their own data from the app. Copies of the database in Blob Storage keep the data for up to 30 days after deletion, and the user is told so before deleting (changed 2026-12-16, [feature 8 spec](../specs/010-install-monitoring-alerts/spec.md)). | Must |
| AC-06 | The user can export their lists as text or CSV. | Should |
| AC-07 | The user can use the app on several devices with the same account. | Must |
| AC-08 | The app has no usernames, passwords or one-time codes of its own. All sign-in goes through Microsoft, Google or Apple. | Must |
| AC-09 | The user must sign in before the app can be used. There is no guest mode. | Must |
| AC-10 | A new account is created only for the administrator (AC-11), for an email address on the allowlist (AC-12), through the administrator's invitation link to Muni (AD-10), or when the administrator approves a request to join (AD-11). Others are told that Muni is by invitation only, and can ask to join (changed 2026-12-15, ADR-027). | Must |
| AC-11 | The administrator is set by email address in an environment variable when the server is installed, and can always sign in. | Must |
| AC-12 | The administrator manages the allowlist of email addresses on the admin page. A change applies at the next sign-in, without a code change or a deployment (ADR-024). | Must |
| AC-13 | Replaced by ADR-027: only the administrator lets new people in, always, through the allowlist, the invitation to Muni (AD-10) and approved requests to join (AD-11). Not a setting (changed 2026-12-15). | – |
| AC-14 | The administrator can block a user, so that the user can no longer sign in. The user's lists and data are not deleted, and their shared lists keep them as owner. Moved to the MVP, to match AD-04 (changed 2026-12-15, [feature 7 spec](../specs/008-admin-page/spec.md)). | Must |

### 6.3 Administration

The administrator has a separate admin page in the app with an overview of users and sign-ups. The page never shows the content of other people's lists or tasks.

| ID | Requirement | Priority |
| --- | --- | --- |
| AD-01 | The app has an admin page, and a page called Usage and health, that are shown only to the administrator. The server checks the administrator role on every request to the admin API (changed 2026-12-15, [feature 7 spec](../specs/008-admin-page/spec.md)). | Must |
| AD-02 | The admin page shows all users with name, email, sign-in method, sign-up date, last active, the number of lists the user belongs to, and status (active or blocked). | Must |
| AD-03 | The admin page shows new sign-ups in the last 30 days, and how each user got in: by invitation (and from whom) or through the allowlist. | Must |
| AD-04 | The administrator can block and unblock a user from the admin page (see AC-14). | Must |
| AD-05 | The admin page and the Usage and health page never show names or content of other people's lists and tasks, only counts (changed 2026-12-15). | Must |
| AD-06 | The administrator gets a push notification when a new request to join arrives (changed 2026-12-15, ADR-027). | Must |
| AD-07 | The Usage and health page, reached from the profile menu below the admin page, shows usage statistics: the number of users (active and blocked); active users in the last day, 7 days and 30 days, also as a share of all users; the total number of lists, and of open and completed tasks; tasks completed on each of the last 7 days; the share of users who have a shared list, have used My Day in the last 7 days, and have set a reminder in the last 30 days; and signed-in devices by platform (iPhone or iPad, Android, desktop). Users, tasks completed, features and devices are also shown as simple charts. Only totals are shown, never per list (AD-05). Moved to the MVP, and moved from the admin page to its own page; the database size and the time of the last copy to Blob Storage moved to AD-12 (changed 2026-12-15, [feature 7 spec](../specs/008-admin-page/spec.md)). | Must |
| AD-08 | Rejected sign-in attempts (people without an invitation or a place on the allowlist) are logged with time and sign-in method, so that the administrator can see them in Application Insights. | Could |
| AD-09 | Merged into AC-12 (ADR-024). | – |
| AD-10 | The administrator can invite a person to Muni without sharing a list, with a one-time invitation link created on the admin page and sent through the phone's share menu. The link can be used once, stops working after 7 days or when the administrator revokes it, and creates an account for a person who has none, with no request. Only the administrator can create such links (added 2026-12-15, ADR-027). | Must |
| AD-11 | A person without an account can ask to join: from a list invitation, backed by the owner who created it (SH-02), or, when sign-in is refused, without a backer and with an optional short message. The administrator approves or declines each request on the admin page, with no automatic approval. The person sees the outcome when they next open the link or sign in, and the backer gets a push notification. Requests not decided in 14 days expire. The administrator can turn off requests without a backer, and their number is limited. A request's personal data is cleared once it is decided or has expired (changed 2026-12-15, ADR-027). | Must |
| AD-12 | The Usage and health page (AD-07) shows the installation's health, so that the administrator can see whether something is wrong without Azure: the release running and when the server last started, the database size, the time of the last copy to Blob Storage, the last check for reminders, reminders sent late and failed in the last 24 hours, errors in the last 24 hours, live connections, and the month's cost against the budget with a forecast, read from Azure by the app. Figures outside their limits are marked with a warning. Split from AD-07 (added 2026-12-15; moved from the admin page to the Usage and health page 2026-12-15; figures settled 2026-12-16, [feature 8 spec](../specs/010-install-monitoring-alerts/spec.md)). | Must |
| AD-13 | The administrator sets a user limit on the admin page, 20 by default. The limit is soft: approving a request or using an invitation above it is possible, after a warning (added 2026-12-15, ADR-027). | Must |
| AD-14 | Each request to join shows decision support: users against the user limit, including open requests; active users in the last 30 days; the backer's record (how long they have used Muni, how many people they have brought in, and how many of those are active or blocked); and a short verdict with any warnings. Cost against the budget and the installation's health are added with AD-12. The system advises, and the administrator decides (added 2026-12-15, ADR-027). | Must |
| AD-15 | Muni says clearly that it is by invitation only: on the sign-in page, when sign-in is refused, when an owner shares a list, on an invitation, and in settings. Pages for people without an account say who runs Muni only with a short text the administrator writes, never the administrator's name or email address (added 2026-12-15, ADR-027). | Must |

## 7. User experience

The user experience is inspired by Microsoft To Do, but simpler. It is designed for shopping lists and other lists where the same items are used again and again.

### 7.1 Main screens

| Screen | Content |
| --- | --- |
| Home | A profile header at the top with the user's picture, display name and email address, and search. Tapping the header opens a menu with Settings, and the admin page for the administrator. Then My Day, Important and Planned, and the user's lists, one line each, with icon, name, sharing icon and the number of incomplete tasks. "New list" at the bottom. |
| List | Large title in the list's color, sharing icon and menu at the top. Tasks as cards with a check circle and a star. Completed tasks in a collapsible section at the bottom. Input field or plus button at the bottom. |
| Task | Title, note, due date, reminder, important, assignment and "Add to My Day". |
| New list | Name, icon (emoji) and color. |
| Settings | Reached from the profile header's menu. Profile, language, notifications, "Confirm before deleting", sync status, export, privacy, version and sign out. |

### 7.2 User experience requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| UX-01 | Removed (2026-12-11): the app does not suggest completed tasks while the user types. The phone's keyboard suggests words, and a completed task is brought back with one tap in the completed tasks section (TA-02, TA-03). | – |
| UX-02 | The input field sits at the bottom, right above the keyboard, with shortcuts for due date and reminder. | Must |
| UX-03 | The list's color is used for the title, buttons and plus button, so it is easy to see which list you are in. | Must |
| UX-04 | The list's header shows a sharing icon: the number of members when the list is shared, and "add person" when it is not. | Must |
| UX-05 | The user can sort a list manually, alphabetically, by due date or with important tasks first. The choice is saved per user and list. | Must |
| UX-06 | The user can send a copy of the list as text through the phone's share menu. | Must |
| UX-07 | Settings show the sync status: everything synced, the number of changes waiting, or offline. | Must |
| UX-08 | The setting "Confirm before deleting" is on by default. | Must |
| UX-09 | The completed tasks section is collapsed by default. Its tasks are loaded only when the section is opened, and in batches, so that lists with many thousands of completed tasks open quickly. | Must |
| UX-10 | The home page has the smart lists Important and Planned, which gather tasks across lists. Moved to the MVP (changed 2026-12-14). | Must |
| UX-11 | The app recognizes date and time in the task text, for example "Call the doctor tomorrow at 10", and suggests a due date and reminder. | Should |
| UX-12 | The user can get a daily notification about tasks due today, at a chosen time (default 08:00). | Should |
| UX-13 | The app icon has shortcuts to My Day and New task where the platform supports it (Android). | Could |
| UX-14 | Actions are shown as icons rather than text buttons wherever an icon is clear. Each icon has a name that screen readers read and a touch target that meets NF-16. | Must |
| UX-15 | Icons follow the style of Microsoft To Do, using Microsoft's open Fluent UI System Icons (MIT license) or icons drawn in the same style. | Must |
| UX-16 | The home page has no large app title. Its header shows the user's profile picture (initials when there is none), display name and email address. Tapping the header opens a menu with Settings, and the admin page for the administrator. | Must |
| UX-17 | Going back is a left-pointing arrow icon at the top left of the screen, without text. | Must |
| UX-18 | Text sizes on phones are compact, close to Microsoft To Do, and still follow the system text size (NF-15). | Must |
| UX-19 | Each list on the home page takes one line: icon, name, sharing icon, and the number of incomplete tasks right-aligned on the same line. No number is shown when there are none. | Must |
| UX-20 | My Day can have a photo background, as in Microsoft To Do, chosen in My Day's menu (MD-11). The photos ship with the app under an open license, and the text on them meets NF-16 (added 2026-12-14). | Could |

Deliberately left out: multiple accounts in the same app, image backgrounds and themes beyond color (except a photo background for My Day, UX-20), printing, sound effects, list groups (folders), connected apps and links to social media.

## 8. Non-functional requirements

The app must work the same on Android and iPhone, work offline and comply with the GDPR.

| ID | Area | Requirement | Priority |
| --- | --- | --- | --- |
| NF-01 | Platform | The app works in Safari on iOS 17 and newer and in Chrome on Android 10 and newer. | Must |
| NF-02 | Platform | The app is installed by adding it to the home screen: Share → Add to Home Screen in Safari, and Install app in Chrome. | Must |
| NF-03 | Platform | Functionality and design are the same on both platforms, but follow each platform's conventions (for example the back button on Android). | Must |
| NF-04 | Offline | The user can read, add, edit and complete tasks offline. | Must |
| NF-05 | Offline | Changes made offline sync automatically when the connection returns and the app is open. On iPhone there is no background sync. | Must |
| NF-06 | Offline | The app clearly shows when it is offline and when changes are waiting to sync. | Must |
| NF-07 | Performance | The app starts and shows the lists in under 2 seconds on a mid-range phone. | Must |
| NF-08 | Performance | A list with 1000 tasks can be scrolled without noticeable stutter. | Should |
| NF-09 | Security | All traffic between app and server is encrypted (TLS 1.2 or newer). | Must |
| NF-10 | Security | Data is stored encrypted on the server. | Must |
| NF-11 | Security | The server checks access on every request, not only in the app. | Must |
| NF-12 | Privacy | When the server is hosted in the cloud, data is stored in the EU/EEA (for example Azure Norway East). | Must |
| NF-13 | Privacy | The app collects only the data its features need. | Must |
| NF-14 | Privacy | No tracking for advertising. Any usage statistics are anonymous and can be turned off. | Must |
| NF-15 | Accessibility | The app supports screen readers (VoiceOver and TalkBack) and the system text size. | Must |
| NF-16 | Accessibility | Contrast and touch targets follow WCAG 2.1 level AA. | Must |
| NF-17 | Appearance | The app supports light and dark mode according to the system setting. | Must |
| NF-18 | Language | The app is available in Norwegian (Bokmål) and English from the first version. The language follows the phone's setting, and the user can switch in the app's settings. | Must |
| NF-19 | Operations | One person can run the server with under 1 hour of maintenance per month. There are no formal uptime requirements. | Should |
| NF-20 | Operations | The database is continuously replicated to Azure Blob Storage with Litestream, and older versions are kept for 30 days. | Must |

### 8.1 PWA requirements

These requirements make the web app behave like a regular app on the phone.

| ID | Requirement | Priority |
| --- | --- | --- |
| PWA-01 | The app has a web manifest with name, icon and display mode standalone, so that it opens full screen without an address bar. | Must |
| PWA-02 | A service worker stores the app's files locally, so that the app starts offline. | Must |
| PWA-03 | Lists and tasks are stored locally in the browser's database (IndexedDB). Changes made offline are queued and sent to the server when possible. | Must |
| PWA-04 | The app is served over HTTPS, which service workers and push require. | Must |
| PWA-05 | On Android the app meets the requirements for Chrome's own install banner (manifest and service worker). In addition, the app has its own Install button that uses the beforeinstallprompt event. | Must |
| PWA-06 | The app asks for permission to send push notifications only when the user taps a button for it. On iPhone, push only works when the app has been added to the home screen. | Must |
| PWA-07 | The app fetches the latest data every time it is opened or comes to the foreground. | Must |
| PWA-08 | The app shows the number of incomplete tasks in My Day as a badge on the icon (Badging API), where supported. | Could |
| PWA-09 | A new version of the app is used automatically the next time it is opened, with a message saying it has been updated. | Should |
| PWA-10 | On iPhone the app shows a short, illustrated guide (Share → Add to Home Screen) when it is opened in Safari and not installed. The guide can be closed, and is then not shown again for 14 days. | Must |
| PWA-11 | The app shows no install prompt when it is already running from the home screen. | Must |
| PWA-12 | The manifest and page have icons that look right on both platforms: 192 and 512 pixels, a maskable icon for Android and an apple-touch-icon for iPhone. | Must |
| PWA-13 | The install prompt is also shown after the user has opened an invitation link and signed in. | Should |
| PWA-14 | A new user can install the app, sign in and see a shared list in under 2 minutes, on both Android and iPhone. | Should |

## 9. Open source, hosting and operations

All source code is public on GitHub, and the server must be able to run anywhere. The solution is hosted on Azure, but can also run elsewhere.

| ID | Requirement | Priority |
| --- | --- | --- |
| OS-01 | All source code (app and server) lives in a public GitHub repo under the MIT license. | Must |
| OS-02 | The repo has a README that explains how to build the app, set up the server and install the app on the phone. | Must |
| OS-03 | No passwords, keys or other secrets live in the code. All such values are set as environment variables. | Must |
| OS-04 | The server can run as a Docker container, so that it can be hosted on Azure, another cloud service or your own machine. | Must |
| OS-05 | The web app and the server are delivered together, so that one installation gives both app and server. | Must |
| OS-06 | The solution uses only services and libraries that are open source or free for personal use. | Should |
| OS-07 | The running cost for personal use is under NOK 100 per month. | Should |
| OS-08 | GitHub Actions builds and tests the code automatically on every change, deploys every push to `main` that changes what runs, and publishes every successful deployment as a release (ADR-021). | Must |
| OS-09 | The repo has contribution guidelines (CONTRIBUTING) and a bug report template. | Could |

Push notifications are sent with standard web push (VAPID keys), so neither an Apple Developer account nor Firebase is needed.

### 9.1 Chosen hosting: Azure Container Apps with SQLite

The whole server runs in one container on Azure Container Apps: the web app, the API, the real-time updates and the database. The database is an SQLite file that Litestream continuously replicates to Azure Blob Storage. One copy of the container always runs, so the app answers at once also after a pause (ADR-023). It restores the database from Blob Storage each time it starts.

| Component | Service | Purpose |
| --- | --- | --- |
| Server and web app | Azure Container Apps (consumption-based) | Runs the container, with HTTPS and a custom domain |
| Database | SQLite in the container | All data, see section 10 |
| Backup | Litestream to Azure Blob Storage | Continuous copy of the database and restore on startup |
| Reminders | A timer in the server (ADR-026) | Checks every minute for reminders that are due, and sends them as web push |
| Container registry | GitHub Container Registry | Stores the container image, free for public repos |
| Secrets | Azure Key Vault | Secrets and the administrator's email address, read by the container through a managed identity. The allowlist is in the database (ADR-024). |
| Deployment | GitHub Actions, Bicep and one deploy command | Builds, tests and deploys on every push to `main`, and publishes releases that others deploy with the same command, see [deployment.md](deployment.md) |

| ID | Requirement | Priority |
| --- | --- | --- |
| HO-01 | Container Apps is set to a minimum of 1 and a maximum of 1 replica, so the app never waits for a cold start (ADR-023). Only one process may write to SQLite. | Must |
| HO-02 | On startup, Litestream restores the database from Blob Storage before the server accepts requests. | Must |
| HO-03 | Changes are copied to Blob Storage within a few seconds. After a crash, only the last few seconds of changes can be lost. | Must |
| HO-04 | The server, which always runs (HO-01), checks for due reminders at least once a minute and sends them, without a scheduled job or another Azure resource. Only the instance that writes the database sends reminders. A reminder that falls due while the server is down is sent when it is back, if it is at most 1 hour late (changed 2026-12-15, ADR-026). | Must |
| HO-05 | All resources are in Norway East or another region in the EU/EEA. | Must |
| HO-06 | The installation's resource group has a budget alert at NOK 100 per month. | Must |
| HO-07 | The Azure resources are described as code in Bicep in the repo, so that others can set up their own installation from a clone of the repo, without code changes (ADR-021). | Must |
| HO-08 | The same container can run on a VM, at another cloud provider or locally with Docker, without code changes. | Must |
| HO-09 | The app uses its own domain (muniapp.no) with a free HTTPS certificate from Container Apps. All sign-in redirect URLs at Microsoft and Google use this domain. | Must |
| HO-10 | Whoever sets up an installation chooses the Azure tenant, subscription and resource group. They are set per installation, outside the code. The project's own deploy identity has rights only on its resource group (ADR-021). | Must |

With 4–20 users, the replica that always runs is idle almost all the time, and is expected to cost NOK 40–60 per month after the free grant, plus a few kroner for Blob Storage (ADR-023). The setup can handle several hundred users, but the cost then rises because the container is busy more of the time. The drawback is the server being gone for a few seconds when a new version is deployed.

### 9.2 Technology choices for the server

The server is written in TypeScript, so that app and server use the same language and can share types, validation and sync logic.

| Area | Choice | Comment |
| --- | --- | --- |
| Language and runtime | TypeScript on Node.js (LTS version) | Fast startup, which shortens restarts and deployments |
| Web framework | Hono or Fastify | Chosen when development starts |
| Sign-in | Better Auth | Microsoft, Google and Apple. Sessions in SQLite |
| Database | SQLite with Drizzle ORM | Schema and migrations as code in the repo |
| Real-time | WebSockets or Server-Sent Events | Only to members of the list that changed |
| Push notifications | web-push (VAPID) | Sent from the server, see NO-01 and HO-04 |
| Shared code | Types and validation schemas (for example Zod) in a shared package | Used by both app and server in the same repo |

| ID | Requirement | Priority |
| --- | --- | --- |
| SV-01 | The server handles the whole sign-in and gives the app a session cookie (HttpOnly, Secure, SameSite=Lax) that lasts 90 days. The app has no access tokens in JavaScript. | Must |
| SV-02 | Sign-in with Microsoft, Google and Apple uses redirects, not pop-up windows, so that it works in an installed PWA on iPhone. | Must |
| SV-03 | Access control lives in one shared layer on the server that checks membership and role for every request and every real-time message. | Must |
| SV-04 | All data from the app is validated on the server with the same schemas the app uses. | Must |
| SV-05 | Access control has automated tests for each role (owner, editor, non-member). | Must |
| SV-06 | Endpoints that change data are protected against CSRF. | Must |

### 9.3 Technology choices for the web app

The web app is built in React with Vite as a pure single-page app (SPA), without server-side rendering.

| Area | Choice | Comment |
| --- | --- | --- |
| Framework | React with Vite, in TypeScript | Pure SPA, served as static files from the server |
| Components and accessibility | React Aria | Supports screen readers and keyboard (NF-15, NF-16) |
| Drag and drop | dnd-kit | Reordering lists and tasks (L-05, TA-05, MD-08), also by touch |
| Local database | Dexie (IndexedDB) with dexie-react-hooks | Local copy and change queue (PWA-03) |
| PWA | vite-plugin-pwa | Generates the service worker and web manifest (PWA-01, PWA-02) |
| Shared code | Shared package with types and validation schemas | The same one the server uses (SV-04) |

### 9.4 Monitoring and logging

The server uses OpenTelemetry and sends logs, traces and metrics to Application Insights in Azure. With few users, the data volume stays well within the free 5 GB per month in Log Analytics.

| ID | Requirement | Priority |
| --- | --- | --- |
| OB-01 | The server writes structured logs in JSON, with a correlation ID per request. | Must |
| OB-02 | Logs and traces contain no personal data: no task text, list names, email addresses or tokens, only IDs. | Must |
| OB-03 | The app catches unexpected errors and sends them to a dedicated endpoint on the server. Errors that occur offline are queued and sent later. | Must |
| OB-04 | The server uses OpenTelemetry, so that the data can be sent to a tool other than Azure without code changes. | Must |
| OB-05 | The server measures response time and error rate per endpoint, cold start time, the number of real-time connections, Litestream replication lag, failed push notifications, and reminders sent late. | Must |
| OB-06 | The server has a health endpoint (/health) that checks that the database has been restored and can be written to. Container Apps uses it to decide when the container is ready. | Must |
| OB-07 | No external uptime tests that check the app regularly are set up, because they keep the container awake. | Must |
| OB-08 | The administrator gets an email alert when Litestream replication fails, when reminders are sent late or the server stops checking for them, and when the error rate rises sharply (changed 2026-12-15, ADR-026). | Must |
| OB-09 | Log Analytics has a daily cap of 100 MB, and data is retained for 30 days. | Must |

## 10. Data model

The data model has twelve entities. The core is User, List and Task, and Membership links users to lists with a role. All IDs are UUIDs generated in the app, so that new lists and tasks can be created offline.

| Entity | Main fields | Comment |
| --- | --- | --- |
| User | id, email (unique), display\_name, picture, language, created\_at, last\_active\_at, registered\_via, invited\_by, blocked\_at | One per person, regardless of how many sign-in methods the person uses. registered\_via says how the user got in: admin, allowlist, invitation (before ADR-027), request or muni\_invitation; invited\_by is the owner who backed the request, or the administrator who sent the invitation to Muni (AD-03). language is empty until the user picks a language; until then the app follows the device's language (NF-18). picture is a small image from the sign-in account, shown only to the user (ADR-025). |
| AuthIdentity | id, user\_id, provider (microsoft, google, apple), external\_id, created\_at | Makes it possible to link several sign-in methods to the same user (AC-01 to AC-03). provider + external\_id is unique. |
| List | id, name, color, icon, created\_at, updated\_at, deleted\_at | deleted\_at is used for the trash (L-07). |
| Membership | list\_id, user\_id, role (owner, editor), sort\_order, task\_sort, notify\_changes, added\_at | Links users to lists. Exactly one row per list has the role owner. sort\_order is the user's own order on the home page (L-05), task\_sort is the user's sort choice for the list (UX-05), and notify\_changes controls NO-04. |
| Invitation | id, list\_id, token\_hash, created\_by, email (optional), expires\_at, revoked\_at | Invitation links to a list (SH-01 to SH-03). Only a hash of the token is stored. |
| MuniInvitation | id, token\_hash, created\_by, created\_at, expires\_at, revoked\_at, used\_at, used\_by | The administrator's invitation link to Muni itself, not tied to a list (AD-10). Only a hash of the token is stored. Kept apart from list invitations (changed 2026-12-16, [feature 7b research R11](../specs/009-invite-only/research.md#r11-the-invitation-to-muni-its-own-table-joined-through-the-pass)). |
| JoinRequest | id, name, email, provider, external\_id, identity\_fingerprint, invitation\_id (optional), message, status (open, approved, declined, withdrawn, expired), created\_at, expires\_at, decided\_at, decided\_by, user\_id | A request to join (AD-11, ADR-027). user\_id is the account an approved request led to. invitation\_id links a request backed by a list invitation to its owner and list. name, email, external\_id and message are cleared when the request is decided or expires; the row is kept for counts. After a decline or expiry, identity\_fingerprint, a one-way hash of the sign-in identity, is kept for 30 days and then cleared. |
| InstallationSettings | user\_limit, unbacked\_requests, run\_by, updated\_at, updated\_by | One row for the installation, set by the administrator: the user limit (AD-13), whether people can ask to join without an invitation (AD-11), and the "Run by" text (AD-15) (added 2026-12-16, [feature 7b research R12](../specs/009-invite-only/research.md#r12-installation-settings-and-the-public-run-by-text)). |
| Task | id, list\_id, title, note, due\_date, important, completed\_at, completed\_by, created\_by, assigned\_to, sort\_order, created\_at, updated\_at, deleted\_at | completed\_at is empty when the task is not completed. sort\_order is a text key that makes it possible to move one task without changing the others. |
| MyDayItem | user\_id, task\_id, date, added\_at, updated\_at, deleted\_at | Personal (MD-06). One row per user and task, reused when the task is added again. Only items with today's date on the device are shown, so My Day is "cleared" at midnight without a job on the server (MD-05). sort\_order comes with MD-08 (changed 2026-12-14, [feature 5 research R1](../specs/006-my-day/research.md#r1-a-my-day-entry-one-row-per-user-and-task-reused-across-days)). |
| Reminder | user\_id, task\_id, remind\_at, outcome, outcome\_at, updated\_at, deleted\_at | Personal. One row per user and task, reused when a reminder is set again. The server finds reminders that are due and sends web push (NO-01). outcome says what happened when the time came: sent, missed (more than 1 hour late) or skipped (the task was done or gone) (changed 2026-12-15, [feature 6 research R1](../specs/007-reminders-and-push/research.md#r1-a-reminder-one-row-per-user-and-task-like-a-my-day-entry)). |
| PushSubscription | id, user\_id, session\_id, endpoint, keys (p256dh, auth), language, created\_at | One row per device that has accepted push (PWA-06). Tied to the session that turned notifications on, and deleted with it, so signing out ends the device's notifications. Not synced (changed 2026-12-15, [feature 6 research R9](../specs/007-reminders-and-push/research.md#r9-push-subscriptions-tied-to-the-session)). |

**Sync:** List, Membership, Task, MyDayItem and Reminder have the field updated\_at, set by the server. The app fetches everything changed since the last sync. Deleted rows are kept with deleted\_at, so that other devices learn about the deletion. With concurrent changes, the last write wins (CO-02).

**Locally in the app:** IndexedDB holds a copy of the user's lists, memberships, tasks, My Day and reminders, plus a change queue with changes not yet sent to the server (PWA-03). The change queue exists only on the device.

The activity log (CO-06) and the Viewer role come in later versions. The Viewer role only needs a new value in Membership.role.

User, List and Task are the core. My Day items, reminders and push subscriptions are personal and belong to one user.

## 11. Prioritization

The first version (MVP) contains all Must requirements. Should and Could requirements come in later versions, guided by feedback from users.

1. **Version 1.0 (MVP):** Lists, tasks with due dates, My Day with suggestions, the smart lists Important and Planned, sharing by link, real-time sync, offline use, reminders and sign-in.
2. **Version 1.1:** Notes, stars, task assignment, "Assigned to me", invitation by email, trash, search and notification settings per list.
3. **Version 2.0:** Viewer role, Sign in with Apple, activity log, templates, QR invitations and voice.

If the PWA falls short, for example for reliable offline reminders or widgets, the same code can be wrapped as a native app with Capacitor.

## 12. Assumptions and open questions

**Assumptions in this specification:**

- The app is for personal use and a small circle (family and friends), estimated at under 20 users. Each installation has its own server, with no shared central service.
- Everyone who uses a shared list must have their own account on the same server.
- There is no limit on the number of lists per user.

**Open questions:**

- [x] When only the administrator can invite (AC-13): does that happen only through the allowlist, or with a separate invitation link to the app? Answered (2026-12-15): also with a one-time invitation link to Muni, not tied to a list, which only the administrator can create (AD-10). Later the same day, ADR-027 replaced AC-13: only the administrator lets new people in, always, and people can request to join (AD-11).
- [x] When a user is blocked (AC-14): should ownership of the user's lists be transferred, as when an account is deleted, or should the lists stay as they are? Answered in [feature 7's spec](../specs/008-admin-page/spec.md) (2026-12-15): the lists stay as they are, so that unblocking undoes the block completely.
- [x] Per-field conflicts (CO-02), how rejected changes are shown, and text length limits: answered in [feature 3's spec](../specs/003-lists-and-tasks-offline/spec.md) (2026-12-11). The last change wins for each field; a rejected change gives a short message and the server's version is shown; list names have 1–100 characters and task titles 1–255.
- [x] Data in backups after an account is deleted: answered in [feature 8's spec](../specs/010-install-monitoring-alerts/spec.md) (2026-12-16). Copies keep it for up to 30 days, the snapshot retention, and the user is told so before deleting (AC-05). Deleted rows stay with `deleted_at` (ADR-011).
- [ ] Remaining details: time zones and signing in again after installing on iPhone.
- [ ] Sketches of screens and the main user journeys.
- [ ] Acceptance criteria for all Must requirements.
