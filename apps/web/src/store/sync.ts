import {
  pullResponse,
  pushResponse,
  type CurrentRow,
  type RejectionReason,
  type SyncChange,
} from "@muni/shared";
import { api, ApiError, OfflineError } from "../api";
import { db, getMeta, setMeta, type OutboxEntry } from "./db";
import { channel, localChanges, storeMessages } from "./events";
import {
  dropOldCompleted,
  dropOldMyDay,
  dropOldReminders,
  listOf,
  storePullPage,
  storeRejected,
  type LostList,
} from "./pull";

/**
 * The sync engine (research R11, R12, contracts/sync-api.md). It pushes the outbox in order, in
 * batches of 100, then pulls until the server has nothing more, holding the Web Lock `muni-sync`
 * so only one tab syncs at a time (rule 8). It runs at start, when the app comes to the
 * foreground, when the connection returns, and 500 ms after the last local change. Never in the
 * background (NF-05).
 */

export const batchSize = 100;
export const changeDelayMs = 500;
const maxRetryMs = 60_000;

export interface SyncState {
  /** A push or pull is running. */
  syncing: boolean;
  /** The last attempt failed for lack of a connection or a server; a retry is scheduled. */
  failing: boolean;
}

let state: SyncState = { syncing: false, failing: false };
const stateChanges = channel<void>();

function setState(next: Partial<SyncState>) {
  const merged = { ...state, ...next };
  if (merged.syncing === state.syncing && merged.failing === state.failing) return;
  state = merged;
  stateChanges.emit();
}

export function getSyncState(): SyncState {
  return state;
}

export const subscribeSyncState = (listener: () => void) => stateChanges.subscribe(listener);

let started = false;
let currentRun: Promise<void> | null = null;
let again = false;
let failures = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let changeTimer: ReturnType<typeof setTimeout> | undefined;

/** The wait before the next try after `failures` failures in a row: 2, 4, 8 … at most 60 s. */
export function retryDelay(count: number): number {
  return Math.min(2 ** count * 1000, maxRetryMs);
}

/** Runs `work` while holding the Web Lock, where the browser has the Web Locks API. */
async function withLock(work: () => Promise<void>): Promise<void> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (locks?.request) await locks.request("muni-sync", work);
  else await work();
}

/** The list's name or the task's title as the device has it, for the message (rule 5). */
async function nameFor(change: SyncChange): Promise<string | null> {
  switch (change.type) {
    case "list.create":
      return change.name;
    case "task.create":
      return change.title;
    case "settings.update":
      return null;
    default:
      if ("taskId" in change) return (await db.tasks.get(change.taskId))?.title ?? null;
      return (await db.lists.get(change.listId))?.name ?? null;
  }
}

/**
 * `forbidden` rejections in this sync, held until its pull has run: when the pull says the user
 * lost the list, they fold into the one "no longer have access" message (feature 4 rule 10).
 */
interface HeldRejection {
  listId: string | null;
  name: string | null;
}
let held: HeldRejection[] = [];
let lost: LostList[] = [];

async function reject(
  entry: OutboxEntry,
  reason: RejectionReason,
  current: CurrentRow | undefined,
): Promise<void> {
  const name = await nameFor(entry.change);
  const listId = await listOf(entry);
  await storeRejected(entry, current);
  // A My Day entry or a reminder for a task that has gone, or is about to go, from the device: rule
  // 10's message, if any, says why (feature 5 rule 13, feature 6 rule 17).
  const silent: readonly RejectionReason[] = ["forbidden", "task_deleted", "list_deleted"];
  const personal = entry.change.type === "myDay.add" || entry.change.type.startsWith("reminder.");
  if (personal && silent.includes(reason)) return;
  if (reason === "forbidden") held.push({ listId, name });
  else storeMessages.emit({ kind: "rejected", reason, name });
}

/** Says what this sync learned: lists the user was removed from, and the remaining rejections. */
async function reportAccess(): Promise<void> {
  const userId = await getMeta("userId");
  const gone = new Set(lost.map((list) => list.listId));
  for (const list of lost) {
    // No message when the user left, or for a list the device never had.
    if (list.removedBy === null || list.removedBy === userId || list.name === null) continue;
    storeMessages.emit({ kind: "noAccess", name: list.name });
  }
  for (const rejection of held) {
    if (rejection.listId !== null && gone.has(rejection.listId)) continue;
    storeMessages.emit({ kind: "rejected", reason: "forbidden", name: rejection.name });
  }
  held = [];
  lost = [];
}

/** Takes the oldest waiting changes and marks them sent, in one transaction (rule 3). */
async function takeBatch(): Promise<OutboxEntry[]> {
  return db.transaction("rw", db.outbox, async () => {
    const entries = await db.outbox.orderBy("seq").limit(batchSize).toArray();
    const now = Date.now();
    await db.outbox.bulkUpdate(
      entries.map((entry) => ({ key: entry.seq!, changes: { sentAt: entry.sentAt ?? now } })),
    );
    return entries;
  });
}

async function send(entries: OutboxEntry[]): Promise<void> {
  let body;
  try {
    body = pushResponse.parse(
      await api("/api/sync/push", {
        method: "POST",
        json: { changes: entries.map((entry) => entry.change) },
      }),
    );
  } catch (error) {
    // The batch as a whole was refused, which a change the app checked should never cause. Send
    // the changes one at a time, so one bad change cannot hold up the others for ever.
    if (error instanceof ApiError && error.status === 400) {
      if (entries.length > 1) {
        for (const entry of entries) await send([entry]);
        return;
      }
      const name = await nameFor(entries[0]!.change);
      await db.outbox.delete(entries[0]!.seq!);
      storeMessages.emit({ kind: "rejected", reason: "invalid", name });
      return;
    }
    throw error;
  }
  for (const result of body.results) {
    const entry = entries.find((candidate) => candidate.change.id === result.id);
    if (!entry) continue;
    if (result.outcome === "applied") await db.outbox.delete(entry.seq!);
    else await reject(entry, result.reason, result.current);
  }
}

async function pushAll(): Promise<void> {
  for (;;) {
    const entries = await takeBatch();
    if (entries.length === 0) return;
    await send(entries);
  }
}

async function pullAll(): Promise<void> {
  for (;;) {
    const since = (await getMeta("version")) ?? 0;
    const page = pullResponse.parse(await api(`/api/sync/pull?since=${since}`));
    lost.push(...(await storePullPage(page)));
    if (!page.hasMore) break;
  }
  await dropOldCompleted();
  await dropOldMyDay();
  await dropOldReminders();
  await setMeta("lastSyncedAt", Date.now());
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  failures++;
  retryTimer = setTimeout(() => void syncNow(), retryDelay(failures));
}

async function run(): Promise<void> {
  setState({ syncing: true });
  try {
    do {
      again = false;
      await withLock(async () => {
        try {
          await pushAll();
          await pullAll();
        } finally {
          await reportAccess();
        }
      });
    } while (again && started);
    failures = 0;
    clearTimeout(retryTimer);
    setState({ failing: false });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      // The session ended: keep the outbox, and let the app send the user to sign in (R12).
      clearTimeout(retryTimer);
      setState({ failing: false });
    } else {
      if (!(error instanceof OfflineError) && !(error instanceof ApiError)) {
        // A local failure, such as storage; it is retried like a network failure.
        console.error("sync failed", error);
      }
      setState({ failing: true });
      if (started) scheduleRetry();
    }
  } finally {
    setState({ syncing: false });
  }
}

/** Pushes and pulls now. A call during a sync runs one more round when the current one ends. */
export function syncNow(): Promise<void> {
  if (!started) return Promise.resolve();
  if (currentRun) {
    again = true;
    return currentRun;
  }
  currentRun = run().finally(() => {
    currentRun = null;
  });
  return currentRun;
}

/** Starts syncing for the signed-in user whose copy is on the device. Returns a stop function. */
export function startSync(): () => void {
  if (started) return stopSync;
  started = true;
  failures = 0;
  void dropOldCompleted().catch(() => undefined);
  void dropOldMyDay().catch(() => undefined);
  void dropOldReminders().catch(() => undefined);
  void syncNow();
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", onOnline);
  const unsubscribe = localChanges.subscribe(onLocalChange);
  stopHandlers = () => {
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("online", onOnline);
    unsubscribe();
  };
  return stopSync;
}

let stopHandlers: () => void = () => undefined;

export function stopSync(): void {
  started = false;
  clearTimeout(retryTimer);
  clearTimeout(changeTimer);
  stopHandlers();
  stopHandlers = () => undefined;
  again = false;
}

/** Waits for a running sync, for sign-out and tests. */
export async function idle(): Promise<void> {
  while (currentRun) await currentRun;
}

function onVisible() {
  if (document.visibilityState === "visible") void syncNow();
}

function onOnline() {
  failures = 0;
  void syncNow();
}

function onLocalChange() {
  clearTimeout(changeTimer);
  changeTimer = setTimeout(() => void syncNow(), changeDelayMs);
}
