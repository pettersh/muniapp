import { randomUUID } from "node:crypto";
import { createInvitationResponse } from "@muni/shared";
import { and, eq } from "drizzle-orm";
import * as schema from "../../src/db/schema.js";
import type { Browser, TestApp } from "./fake-microsoft.js";
import { admin, kari, ola, push, signedIn, userId } from "./sync.js";

export const per = { email: "per@example.com", name: "Per Hansen" };
export const siri = { email: "siri@example.com", name: "Siri Berg" };
/** Every person in the actors below who signs in through the allowlist. */
export const sharingAllowlist = "kari@example.com ola@example.com per@example.com siri@example.com";

/** Creates a list on the server as the browser's user, and returns its ID. */
export async function createList(browser: Browser, name = "Groceries"): Promise<string> {
  const listId = randomUUID();
  await push(browser, [{ type: "list.create", listId, name, color: "blue" }]);
  return listId;
}

/** Creates an invitation as the owner, and returns its token and ID. */
export async function invite(owner: Browser, listId: string) {
  const res = await owner.request(`/api/lists/${listId}/invitations`, { method: "POST", json: {} });
  if (res.status !== 201) throw new Error(`invite answered ${res.status}`);
  return createInvitationResponse.parse(await res.json());
}

export async function accept(browser: Browser, token: string) {
  return browser.request("/api/invitations/accept", { method: "POST", json: { token } });
}

/** Ends a membership in the database, as a removal by the owner does. */
export function endMembership(t: TestApp, listId: string, memberId: string, removedBy: string) {
  t.db
    .update(schema.membership)
    .set({ deletedAt: Date.now(), removedBy })
    .where(and(eq(schema.membership.listId, listId), eq(schema.membership.userId, memberId)))
    .run();
}

/**
 * The six actors of feature 4 contracts/access-layer.md "Tests": Kari owns a list; Ola joined it
 * through an invitation; Per is not a member; Siri joined and was removed; the administrator is not
 * a member; and a browser with no session.
 */
export async function sharingActors(t: TestApp) {
  const owner = await signedIn(t, kari);
  const editor = await signedIn(t, ola);
  const nonMember = await signedIn(t, per);
  const removed = await signedIn(t, siri);
  const administrator = await signedIn(t, admin);
  const anonymous = t.browser();
  const listId = await createList(owner);
  for (const member of [editor, removed]) {
    const { token } = await invite(owner, listId);
    const res = await accept(member, token);
    if (res.status !== 200) throw new Error(`accept answered ${res.status}`);
  }
  endMembership(t, listId, userId(t, siri.email), userId(t, kari.email));
  return {
    listId,
    owner,
    editor,
    nonMember,
    removed,
    administrator,
    anonymous,
    ids: {
      owner: userId(t, kari.email),
      editor: userId(t, ola.email),
      nonMember: userId(t, per.email),
      removed: userId(t, siri.email),
      administrator: userId(t, admin.email),
    },
  };
}

export type SharingActors = Awaited<ReturnType<typeof sharingActors>>;
export const actorNames = [
  "owner",
  "editor",
  "nonMember",
  "removed",
  "administrator",
  "anonymous",
] as const;
export type ActorName = (typeof actorNames)[number];

/**
 * The routes feature 4 added. `access.test.ts` leaves them to `sharing-access.test.ts`, which
 * makes each one's request with a fitting body for six actors, and checks that it covers them all.
 */
export function isFeature4Route(route: { method: string; path: string }): boolean {
  return (
    route.path.startsWith("/api/invitations/") ||
    route.path.startsWith("/api/lists/:listId/invitations") ||
    route.path.startsWith("/api/lists/:listId/members") ||
    route.path === "/api/lists/:listId/leave" ||
    route.path === "/api/lists/:listId/owner" ||
    route.path === "/api/live" ||
    route.path.startsWith("/api/admin/allowlist") ||
    (route.path === "/api/me" && route.method === "delete")
  );
}
