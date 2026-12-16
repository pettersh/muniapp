import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema.js";
import {
  createTestApp,
  useFakeMicrosoft,
  type Browser,
  type TestApp,
} from "../support/fake-microsoft.js";
import { accept, createList, invite, per, sharingAllowlist } from "../support/sharing.js";
import { admin, kari, ola, push, signedIn, userId, newTask } from "../support/sync.js";

const fake = useFakeMicrosoft();

const clientReport = {
  source: "error",
  kind: "TypeError",
  message: "x",
  frame: "",
  route: "/",
  platform: "other",
  installed: false,
  firstAt: 1,
  lastAt: 1,
  count: 1,
};

type Who = "administrator" | "user" | "blocked" | "none";

/** The four actors of feature 7 contracts/access-layer.md "Tests". */
async function actors(t: TestApp): Promise<Record<Who, Browser>> {
  const administrator = await signedIn(t, admin);
  const user = await signedIn(t, ola);
  const blocked = await signedIn(t, per);
  // The cookie from before the block must answer 401 after it.
  const res = await administrator.request(`/api/admin/users/${userId(t, per.email)}/block`, {
    method: "PUT",
    json: {},
  });
  expect(res.status).toBe(200);
  return { administrator, user, blocked, none: t.browser() };
}

describe("access to the admin routes, as each actor (feature 7 FR-019, SC-005)", () => {
  const table = [
    ["GET /api/admin", "GET", () => "/api/admin", undefined, [200, 403, 401, 401]],
    ["GET /api/admin/usage", "GET", () => "/api/admin/usage", undefined, [200, 403, 401, 401]],
    [
      "POST client errors",
      "POST",
      () => "/api/client-errors",
      { reports: [clientReport] },
      [202, 202, 202, 202],
    ],
    [
      "POST alert test",
      "POST",
      () => "/api/admin/alert-test",
      { alert: "late-reminder" },
      [204, 403, 401, 401],
    ],
    [
      "PUT block another user",
      "PUT",
      (id: string) => `/api/admin/users/${id}/block`,
      {},
      [200, 403, 401, 401],
    ],
    [
      "DELETE block",
      "DELETE",
      (id: string) => `/api/admin/users/${id}/block`,
      undefined,
      [200, 403, 401, 401],
    ],
  ] as const;

  it.each(table)("%s", async (_name, method, path, json, statuses) => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const who = await actors(t);
    // The target is a third user, so the administrator and the others never act on themselves.
    const third = (await signedIn(t, kari), userId(t, kari.email));
    for (const [name, expected] of [
      ["administrator", statuses[0]],
      ["user", statuses[1]],
      ["blocked", statuses[2]],
      ["none", statuses[3]],
    ] as const) {
      const res = await who[name].request(path(third), { method, json });
      expect(res.status, `${_name} as ${name}`).toBe(expected);
    }
  });

  it("answers 409 when the administrator blocks the administrator, 403 for a user and 401 otherwise", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const who = await actors(t);
    const adminId = userId(t, admin.email);
    const statuses: Record<Who, number> = {
      administrator: 409,
      user: 403,
      blocked: 401,
      none: 401,
    };
    for (const name of Object.keys(statuses) as Who[]) {
      const res = await who[name].request(`/api/admin/users/${adminId}/block`, {
        method: "PUT",
        json: {},
      });
      expect(res.status, name).toBe(statuses[name]);
    }
  });

  it("lets a blocked user sign in as `account_blocked`, an ordinary user as allowed, the administrator as allowed", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    await actors(t);
    const location = async (who: { email: string; name: string }) =>
      (await t.browser().signIn(who)).location;
    expect(await location(per)).toContain("error=account_blocked");
    expect(await location(ola)).toBe("/");
    expect(await location(admin)).toBe("/");
  });

  it("gives 403 for the administrator, and 401 for a blocked user, on another user's list after using the admin page", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const who = await actors(t);
    const owner = await signedIn(t, kari);
    const listId = await createList(owner, "Private");
    await who.administrator.request("/api/admin");
    for (const [name, expected] of [
      ["administrator", 403],
      ["user", 403],
      ["blocked", 401],
      ["none", 401],
    ] as const) {
      const res = await who[name].request(`/api/lists/${listId}/invitations`, {
        method: "POST",
        json: {},
      });
      expect(res.status, name).toBe(expected);
    }
  });

  it("makes an invitation of a blocked user unavailable to a user and to a person with no session", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const administrator = await signedIn(t, admin);
    const owner = await signedIn(t, kari);
    const listId = await createList(owner, "Mine");
    await push(owner, [newTask(listId, "x")]);
    const { token } = await invite(owner, listId);
    await administrator.request(`/api/admin/users/${userId(t, kari.email)}/block`, {
      method: "PUT",
      json: {},
    });
    const user = await signedIn(t, ola);
    const lookup = (b: Browser) =>
      b.request("/api/invitations/lookup", { method: "POST", json: { token } });
    expect(await (await lookup(user)).json()).toEqual({ status: "unavailable" });
    expect((await accept(user, token)).status).toBe(409);
    // Nobody with no session may look an invitation up.
    expect((await lookup(t.browser())).status).toBe(401);
    expect(
      t.db.select().from(schema.invitation).where(eq(schema.invitation.listId, listId)).get(),
    ).toMatchObject({ usedAt: null });
  });
});
