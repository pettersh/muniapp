# Contract: live updates (feature 4)

The real-time channel for CO-01 ([research R1–R3](../research.md#r1-live-updates-server-sent-events-that-say-pull-now)). It tells an open app that something it can see has changed. It never carries list or task content, and the app always fetches the rows with the pull.

## `GET /api/live` (signedIn)

Answers `200` with `Content-Type: text/event-stream` and `Cache-Control: no-store`. A request without a confirmed session gets `401`, as any `signedIn` route does.

The request log records the route and the status when the stream ends, with its duration. It never records the events.

### Events

| Event | Data | When |
| --- | --- | --- |
| `hello` | `{ "version": 1042 }` | First on every connection. The app pulls if `version` is ahead of its own |
| `changed` | `{ "version": 1043 }` | After a write that the user may see, or that is about the user themselves (below). Several writes within 50 ms make one event, with the highest version |

The server also sends:

- a comment line, `: ping`, every 25 seconds;
- `retry: 3000` once, at the start.

### Recipients

After a write transaction commits, its code calls:

```ts
liveHub.notify({ version, listIds });
```

| Write | `listIds` |
| --- | --- |
| A push with applied changes | The lists those changes touched, deleted lists included |
| Accepting an invitation | The list |
| Removing a member, leaving | The list |
| Transferring ownership | The list |
| Deleting an account | Every list touched. The user's own streams are closed |

For each open stream, with that stream's actor, send if `decide(actor, "list.view", { listId, lookup: liveLookup(db) })` allows any list in `listIds`; otherwise send nothing. No message goes to a user outside this check. `liveLookup` treats a deleted list as `visibleListIds` does, so the members of a list that was just deleted still get the event ([access-layer.md](access-layer.md#membership-lookup-and-visible-lists)).

A member who is removed or leaves gets no event from that moment. Their device learns of it at its next sync, from their own ended membership in the pull ([research R6](../research.md#r6-members-leaving-removal-and-how-a-device-learns-of-it), FR-013).

The access layer is called for every stream and every event (SV-03, ADR-009). The streams of the user who made the write also receive the event, so their other devices update.

### Lifetime

- The server checks each stream's session every 5 minutes, and closes the stream when the session is no longer valid and confirmed.
- When an account is deleted, the hub closes that user's streams without an event.
- When the instance loses the writer lease, it closes every stream (ADR-022).
- On shutdown, the server closes every stream before it closes the HTTP server.
- The hub keeps the number of open streams for the metric that OB-05 adds in feature 8. It is not logged per event.

## The app's side

`apps/web/src/store/live.ts`:

- **When it is open.** The stream is open only while all of these hold:
  - a user is signed in;
  - `navigator.onLine`;
  - `document.visibilityState === "visible"`;
  - this tab holds the Web Lock `muni-live`.
- **Events.** On `hello` or `changed` with a version above `meta.version`, it starts a sync at once, without feature 3's 500 ms delay. The sync is the usual push then pull. When the stream ends with an error, the app also starts a sync. A `401` there leads to the account-gone path in [local-store.md](local-store.md#the-account-is-gone).
- **Errors.** When the `EventSource` reports an error and its `readyState` is `CLOSED`, the app reconnects after feature 3's `retryDelay(failures)`.
- **When it closes.** When the page becomes hidden, the app closes the stream. When the page becomes visible, it opens the stream again, and the foreground sync (PWA-07) runs as before.
- **Focus and the screen reader.** Changes stored by a pull follow [research R10](../research.md#r10-live-changes-on-screen).
