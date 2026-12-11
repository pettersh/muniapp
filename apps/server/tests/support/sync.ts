import { randomUUID } from "node:crypto";
import { pullResponse, pushResponse, type SyncChange } from "@muni/shared";
import { eq } from "drizzle-orm";
import * as schema from "../../src/db/schema.js";
import type { Browser, TestApp } from "./fake-microsoft.js";

/** A change without its ID; `push` gives each one a new ID unless it has one. */
export type NewChange = SyncChange extends infer C
  ? C extends SyncChange
    ? Omit<C, "id"> & { id?: string }
    : never
  : never;

export const kari = { email: "kari@example.com", name: "Kari Nordmann" };
export const ola = { email: "ola@example.com", name: "Ola Nordmann" };
export const admin = { email: "admin@example.com", name: "Ada Admin" };
export const allowedEmails = "kari@example.com ola@example.com";

export async function signedIn(t: TestApp, who: { email: string; name: string }) {
  const browser = t.browser();
  await browser.signIn(who);
  return browser;
}

export function userId(t: TestApp, email: string): string {
  return t.db.select().from(schema.user).where(eq(schema.user.email, email)).get()!.id;
}

export function withIds(changes: NewChange[]): SyncChange[] {
  return changes.map((change) => ({ id: randomUUID(), ...change }) as SyncChange);
}

export async function pushRaw(browser: Browser, changes: SyncChange[]) {
  return browser.request("/api/sync/push", { method: "POST", json: { changes } });
}

/** Pushes changes and returns the parsed results. Fails on any status other than 200. */
export async function push(browser: Browser, changes: NewChange[] | SyncChange[]) {
  const res = await pushRaw(browser, withIds(changes as NewChange[]));
  if (res.status !== 200) throw new Error(`push answered ${res.status}: ${await res.text()}`);
  return pushResponse.parse(await res.json()).results;
}

export async function pull(browser: Browser, since = 0) {
  const res = await browser.request(`/api/sync/pull?since=${since}`);
  if (res.status !== 200) throw new Error(`pull answered ${res.status}`);
  return pullResponse.parse(await res.json());
}

export function newTask(listId: string, title: string, sortKey = "a0") {
  return {
    type: "task.create" as const,
    taskId: randomUUID(),
    listId,
    title,
    sortKey,
    dueDate: null,
    important: false,
  };
}
