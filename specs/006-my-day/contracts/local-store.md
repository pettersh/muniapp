# Contract: the local copy for My Day (feature 5)

This changes [feature 3's](../../003-lists-and-tasks-offline/contracts/local-store.md) and [feature 4's](../../004-sharing-and-real-time/contracts/local-store.md) local store contracts. Rules 1 to 11 stay. This feature adds a table and four rules.

## Database: Dexie version 3

See [data-model.md](../data-model.md#device-dexie-version-3). `myDay` is added to `allTables()`, so every change and every pull page writes it in the same transaction as its outbox entry and the rest of the page (rule 1).

## Store functions

In `apps/web/src/store/changes.ts`, written like every other change (rule 1):

| Function | Change | Local write |
| --- | --- | --- |
| `addToMyDay(taskId)` | `myDay.add { taskId, date: todayIso() }` | Put `{ taskId, date, addedAt: now, updatedAt: now, deletedAt: null }` |
| `removeFromMyDay(taskId)` | `myDay.remove { taskId }` | Set `deletedAt: now` |

`applyMyDayChange(row, change, ctx)` in `packages/shared/src/lists/merge.ts` makes the row for both the write and the merge.

## New rules

12. **Pulling My Day.** For each `myDay` row in a pull page, store the server's row, then apply every outbox entry with the row key `myDay:<taskId>` on top, as in rule 4. A deleted row stays on the device until rule 15 trims it.
13. **Rejections.** A rejected `myDay.add` removes the device's `myDay` row for the task. No message is shown when the reason is `forbidden`, `task_deleted` or `list_deleted`: the task has already gone, or is about to go, from the device, and rule 10's message says why. Other reasons get feature 3's rejection message with the task's title.
14. **Losing a list.** When a list goes from the device (deleted, left or removed: rules 4 and 10), the `myDay` rows of its tasks and their waiting `myDay.*` changes go in the same transaction.
15. **Old entries.** After each pull and at start, with rule 6, remove `myDay` rows whose `date` is before yesterday and that have no outbox entry. Yesterday is kept, for the suggestions' "From yesterday" and for a device that has not yet passed midnight.

## Queries

In `apps/web/src/store/queries.ts`. Each takes `today` from `useToday()`, which reads the one `TodayProvider` ([research R6](../research.md#r6-today-on-the-device-and-midnight)), so a new day re-runs it:

| Query | Gives |
| --- | --- |
| `useMyDay(today)` | `{ open: SmartTask[], completed: SmartTask[] }` |
| `useImportantTasks()` | `SmartTask[]` |
| `usePlannedTasks(today)` | `{ group: PlannedGroup, tasks: SmartTask[] }[]`, with empty groups left out |
| `useSmartListCounts(today)` | `{ myDay, important, planned }`: open tasks in each |
| `useMyDayTaskIds(today)` | `Set<string>` of the task IDs in today's My Day. Read once per page and passed to the rows, for the sun mark, the menu and the task page; never one query per row |
| `useSuggestions(today)` | `{ section: SuggestionSection, tasks: SmartTask[] }[]`, as in [data-model.md](../data-model.md#suggestions) |

`SmartTask` is `{ task: TaskRow, list: ListRow }`, so a row can show the list's name (MD-03). Tasks whose list is not on the device are left out.

## Sync status

`myDay.*` changes are outbox entries, so they count among the changes waiting (FR-026) without a change to the status.
