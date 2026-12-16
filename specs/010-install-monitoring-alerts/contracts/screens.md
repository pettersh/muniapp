# Contract: screens

What the user and the administrator see in feature 8 (spec US1 to US4, US6, US7, US10). Decisions in [research R1 to R4](../research.md#r1-the-manifest-and-the-icons), [R9](../research.md#r9-limits-warnings-and-one-shared-judgement-assesshealth), [R14](../research.md#r14-cost-and-health-in-the-decision-support) and [R19](../research.md#r19-screens).

## Where the install prompts appear

One hook, `useInstallPrompt()` in `apps/web/src/install/use-install-prompt.ts`, decides what to show. Its answer is one of:

| `mode` | When | Shown |
| --- | --- | --- |
| `installed` | Muni runs from the home screen or as an installed app ([R4](../research.md#r4-knowing-that-muni-is-installed)) | Nothing, anywhere (FR-008) |
| `prompt` | The browser fired `beforeinstallprompt`, and Muni kept the event | The card on the home page, and "Install app" in Settings |
| `apple` | An iPhone or iPad, not installed ([R3](../research.md#r3-the-iphone-guide)) | The guide on the home page, and "Install on home screen" in Settings |
| `none` | Anything else, such as Firefox on a computer | Nothing |

`beforeinstallprompt` is caught in `main.tsx` before React renders, so an early event is not lost. The event is kept in a module, not in state, and `preventDefault()` is called on it, so the browser's own mini bar does not also show. Chrome's own install banner on Android, and the install icon in the address bar on a computer, still appear (FR-004).

Prompts appear only on pages behind the session guard: never on `/sign-in`, `/join` or `/welcome` (FR-009).

## The install card (home page, `mode = prompt`)

Placed under the profile menu and above the smart lists, on `home-page.tsx`. Shown when `mode = prompt` and the card was not closed in the last 14 days.

| Part | Content |
| --- | --- |
| Region | `section` with `aria-labelledby` its heading |
| Icon | Muni's icon, 40 px, decorative (`alt=""`) |
| Heading | "Install Muni" / "Installer Muni" |
| Text | "Get Muni on your home screen, open it full screen, and use it offline." |
| Button | "Install" (primary): calls `prompt()` on the kept event |
| Close | Icon button "Not now" (accessible name), 44 × 44 px: sets `cardClosedAt` |

After `prompt()`:

- `accepted`: the card is removed, and the announcer says "Muni was installed" (spec US2 scenario 4). Muni also listens for `appinstalled`, which some browsers fire without the card, such as from the address bar.
- `dismissed`: the card is removed and `cardClosedAt` is set; Settings keeps its button (spec edge case "The install dialog is dismissed").

The event can be used once. After it, `mode` becomes `none` until the browser fires a new one.

## The iPhone guide (home page, `mode = apple`)

A React Aria `Modal` with a `Dialog`, opened once on the home page when `mode = apple` and the guide was not closed in the last 14 days. Opened again from Settings at any time (FR-007).

| Part | Content |
| --- | --- |
| Heading | "Add Muni to your home screen" |
| Intro | "Muni works best from the home screen: it opens full screen, and reminders can reach you. On iPhone, reminders only work from the home screen." (FR-006, PWA-06) |
| Steps | An ordered list (`ol`) of three steps, each a picture and its text ([R3](../research.md#r3-the-iphone-guide)) |
| Button | "Got it" (primary): closes, sets `guideClosedAt` |

- The pictures are SVG drawings made for Muni, kept in `apps/web/src/install/`, with `alt=""` because the text of each step says the same (FR-033). They are drawn after Safari in iOS 26, in light and dark versions.
- In Chrome, Edge or Firefox on iPhone, the steps name the browser's own share button; the pictures stay Safari's (spec edge case).
- Escape and the close button also set `guideClosedAt`. Focus moves into the dialog on open and back on close, which React Aria does.

## Settings

A new card, `InstallCard`, placed after the notifications card. Shown only when `mode` is `prompt` or `apple`.

| `mode` | Row |
| --- | --- |
| `prompt` | Heading "Install app"; text "Put Muni on your home screen or in your apps."; button "Install app" |
| `apple` | Heading "Install app"; text "Add Muni to your home screen to get reminders on iPhone."; button "Install on home screen", which opens the guide |

## The Usage and health page: the health section

Below the usage figures, on `usage-page.tsx`, a `section` with the heading "Health" / "Helse". Its order:

1. **Summary**, a status block like the request verdict: "Everything looks normal" with the check icon, or "2 warnings" with the warning icon, followed by a list of each warning's text. Read first by the screen reader, and never color alone (FR-024, FR-033).
2. **Server**: release, and "Started 14 Dec at 09:12".
3. **Backup**: "Last copy to Blob Storage: 2 minutes ago", and if behind, "Waiting for 18 minutes" with a warning icon. With `state = off`: "Backups are turned off".
4. **Database**: size, such as "3.4 MB".
5. **Reminders**: "Last check: 30 seconds ago"; "Late in the last 24 hours: 0"; "Missed in the last 24 hours: 0".
6. **Errors**: server errors, app errors and failed notifications in the last 24 hours. With `countedSince`: "Since the server started at 09:12".
7. **Live connections**: a number.
8. **Cost**: "NOK 41 of NOK 100 this month", "Forecast: NOK 78", "Read 3 hours ago". With `unavailable`: "Cost is not available right now" and the time of the last reading if any. With `not_configured`: "Cost is not read on this installation." Without a forecast: "No forecast yet".

Each figure is a `dl` row like `usage-numbers`. A figure with a warning gets the warning icon, with the warning's text as its accessible name, beside the value. Times are shown relative ("2 minutes ago") with the exact time in a `title` and in the screen reader text. Amounts use `Intl.NumberFormat` with the currency from Azure, in the chosen language.

## The decision support (join request card)

- A new line in the numbers list: "Health: everything looks normal" or "Health: 2 warnings".
- A new line: "Cost this month: NOK 41 of NOK 100 (forecast NOK 78)", or the note "Cost is not available".
- The verdict lists the health warnings by the same texts as the health section, and the cost warnings: "Cost is at 85% of the budget" and "Cost is over the budget".

## The error page

The root error boundary shows, instead of the app:

| Part | Content |
| --- | --- |
| Heading | "Something went wrong" |
| Text | "Muni hit an unexpected error. Your changes are saved on this device." |
| Button | "Reload" |

The text comes from the translation files. The boundary does not depend on i18next, which may be what failed: it reads `errorPage.*` directly from the `translations` that `@muni/shared` bundles into the app, in the language from `pickLanguage(navigator.languages)`. The translations are part of the bundle, so they cannot fail to load, and the page has no text of its own (constitution VIII).

## Account deletion (changed)

`deleteAccount.final` gains a sentence: "Copies of the database are kept for up to 30 days, and your data is gone from them after that." (FR-031a).

## Startup screen and system bars

- The manifest's `background_color` is light; `index.html` gets `<meta name="theme-color">` for light and dark with `media`, so the system bars follow the mode (FR-003, [R1](../research.md#r1-the-manifest-and-the-icons)).
- iPhone: `<meta name="apple-mobile-web-app-title" content="Muni">` and `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">`.

## Keyboard and screen reader

- The card is a region with a heading; its buttons are reached by Tab, and "Not now" has a name.
- The guide is a modal dialog that keeps focus, closes with Escape, and reads its steps as an ordered list.
- The health summary is read first in the section, with each warning as text. Relative times have the exact time for the screen reader.
- The error page's heading gets focus when shown.
- axe runs on the home page with the card, the guide, Settings with the install card, the health section with warnings, the request card with cost and health warnings, and the error page, in both languages and both themes.

## New translation keys

All in `packages/shared/src/i18n/{nb,en}.json`:

- `install.card.*`, `install.guide.*` (with `install.guide.step.safari.*` and `install.guide.step.other.*`), `install.settings.*`, `install.done`;
- `health.*`: the heading, the summary, each figure, each warning (`health.warning.<warning>`), relative times, `health.cost.*`;
- `admin.requests.health`, `admin.requests.cost`, `admin.requests.warning.health`, `admin.requests.warning.cost_near_budget`, `admin.requests.warning.cost_over_budget`, `admin.requests.note.cost_unavailable`;
- `errorPage.*`;
- the changed `deleteAccount.final`.
