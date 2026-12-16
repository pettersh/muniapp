# Backlog

Improvement wishes and questions that are not yet requirements or planned features. Discuss each one, then turn it into a requirement change or a spec (see [roadmap.md](roadmap.md)). Remove an item once it is handled.

Added 2026-12-16, from use of the main installation.

| No. | Area | Wish or question |
| --- | --- | --- |
| 1 | Profile menu | Add "Sign out" to the menu under the profile card (Settings, admin page, Usage and health), so that it is not only inside Settings. |
| 2 | Admin page, invitations | The Save buttons in the invitation settings break the layout. |
| 3 | Admin page, users | "New in the last 30 days" and "Users" show the same people. Show both more compactly, with the details only after clicking the card or the person. |
| 4 | Admin page, users | "New in the last 30 days" is redundant if the users list can be sorted newest first. |
| 5 | Usage and health, chart | The chart "Tasks completed in the last 7 days" is misleading: 0 and 5 show as equally tall bars, the dates wrap onto several lines, and the bars are not aligned vertically. |
| 6 | Usage and health, devices | "Signed-in devices" does not match the devices known to have signed in (iPhone, Windows, Android/Samsung). Also show more detail, for example the operating system (Windows, macOS or Linux). |
| 7 | Version | The version is shown as a SHA or a long string. Use semantic versioning (major.minor.patch) instead. Releases are now named like `muniapp-2026-12-16_1116`. |

Added 2026-12-16, later the same day.

| No. | Area | Wish or question |
| --- | --- | --- |
| 8 | Front page | Design the page people see before signing in. Decide what other information belongs there (for example what Muni is, how to get access, privacy, and the open source link). |
| 9 | GitHub repo | Review what the repo shows on GitHub (description, topics, README front, social preview, and so on), and update what is out of date. |
| 10 | Security, analysis | Analyze vulnerabilities first, before choosing measures. Cover a threat analysis of the app and the Azure setup. |
| 11 | Security, protection | Decide whether Muni needs a firewall and protection against DDoS and automated or AI-driven attacks (for example a web application firewall, rate limiting and bot protection), and what each would cost. |
| 12 | Security, testing | Do a penetration test or other security hardening, based on the analysis in item 10. |
| 13 | Privacy | Write documentation on privacy and GDPR (for example a privacy statement, what personal data is stored and why, retention, and the rights of users), and any other legal documents that are needed. |
| 14 | AI support | Look at AI support in the app: what it could do for users, what it would cost, and what it means for privacy and for the open source and free-to-run goals (OS-06, OS-07). |
