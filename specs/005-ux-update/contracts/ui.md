# Contract: screens (feature 3b)

How the screens of features 2 and 3 look and behave after this feature. Feature 4's new screens follow the same rules. Details and reasons are in [research.md](../research.md).

## Shared rules

| Rule | Detail |
| --- | --- |
| Icons | `Icon` with a name from `fluent-icons.ts` (research R1). Decorative, `aria-hidden` |
| Icon controls | Class `.icon-button`: at least 44 × 44 px, a name for screen readers from the translation files, contrast at least 3:1 (FR-012) |
| Text | Only the tokens `--text-body`, `--text-list`, `--text-name`, `--text-title` and `--text-small` (research R2, FR-010) |
| Back | `Page`'s `back` prop: an `arrow_left` icon link named "Back", at the top left, to the parent route (research R7) |
| Dialogs | Confirm and cancel buttons keep their text |

## Home (`/`)

```text
┌──────────────────────────────────────────┐
│ (pic)  Kari Nordmann  ˅                  │  ← profile header: one button
│        kari@example.com                  │
├──────────────────────────────────────────┤
│ ≡  Groceries                         42  │  ← list row: one line, count only if > 0
│ ≡  Pharmacy                           1  │
│ ≡  Kiwi                                  │
│ ...                                      │
│ +  New list                              │
└──────────────────────────────────────────┘
```

- **The `h1`** is visually hidden ("Muni").
- **The header** opens the profile menu.
- **List rows** are links, named "{name}, {n} open tasks" or "{name}, no open tasks". The list icon has the list's color.

## Profile menu (modal, full screen on phones)

```text
┌──────────────────────────────────────────┐
│ (pic)                                 ✕  │
│ Kari Nordmann  ˄                         │
│ kari@example.com                         │
├──────────────────────────────────────────┤
│ ⚙  Settings                              │
│ 🛡  Admin            (administrator only) │
└──────────────────────────────────────────┘
```

- **Closing.** It closes with ✕, Escape, the Android back button, or by choosing an item.
- **Focus** returns to the header when it closes without a choice.

## List (`/lists/:listId`)

- **The header**: the back arrow, the list title in `--text-title` and the list's color, and the list menu as a `more_horizontal` icon.
- **New tasks** appear at the top in manual sorting. The page scrolls them into view, and the input field at the bottom keeps the focus.
- **Deleting** asks first when "Confirm before deleting" is on. No undo message. The screen reader hears "Task deleted".

## Task (`/lists/:listId/tasks/:taskId`)

- **The header**: the back arrow (to the list), and delete as a `delete` icon.
- **The title** saves by itself on blur, on Enter and when going back. It has no "Save" button. An empty title is not saved, and the old title comes back with a spoken message (FR-026).
- **The due date and the star** save at once.

## Settings (`/settings`) and Admin (`/admin`)

- **Navigation.** Both have the back arrow (to home), and are reached only from the profile menu.
- **Settings.** Content is unchanged. Rows get icons, and sign out stays an icon with its text.
