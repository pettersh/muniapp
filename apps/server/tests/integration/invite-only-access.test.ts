import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { passFor } from "../../src/access/join-pass.js";
import { declaredRoutes } from "../../src/access/routes.js";
import * as schema from "../../src/db/schema.js";
import {
  createTestApp,
  oidFor,
  useFakeMicrosoft,
  type Browser,
  type TestApp,
} from "../support/fake-microsoft.js";
import { askToJoin, isFeature7bRoute, passes, signInRefused } from "../support/join.js";
import { createList, invite } from "../support/sharing.js";
import { admin, kari, ola, signedIn, userId } from "../support/sync.js";

const fake = useFakeMicrosoft();

const nina = { email: "nina@example.com", name: "Nina Newcomer" };
const nils = { email: "nils@example.com", name: "Nils Newcomer" };

afterEach(() => {
  vi.useRealTimers();
});

/**
 * The seven roles of feature 7b FR-031 (contracts/access-layer.md "Tests"): the administrator, an
 * owner, an editor, a requester with an open request, a person with a pass and no request, a
 * blocked user, and a visitor with neither session nor pass.
 */
async function roles(t: TestApp) {
  const administrator = await signedIn(t, admin);
  const owner = await signedIn(t, kari);
  const editor = await signedIn(t, ola);
  const listId = await createList(owner);
  const link = await invite(owner, listId);
  await editor.request("/api/invitations/accept", { method: "POST", json: { token: link.token } });
  const requester = await signInRefused(t, nina);
  expect((await askToJoin(requester, "Hi")).status).toBe(201);
  const noRequest = await signInRefused(t, nils);
  const blocked = await signedIn(t, { email: "per@example.com", name: "Per" });
  t.db
    .update(schema.user)
    .set({ blockedAt: new Date() })
    .where(eq(schema.user.id, userId(t, "per@example.com")))
    .run();
  const visitor = t.browser();
  return { administrator, owner, editor, requester, noRequest, blocked, visitor, listId };
}
type Roles = Awaited<ReturnType<typeof roles>>;
type RoleName = keyof Omit<Roles, "listId">;
const roleNames: RoleName[] = [
  "administrator",
  "owner",
  "editor",
  "requester",
  "noRequest",
  "blocked",
  "visitor",
];

const allowlist = "kari@example.com ola@example.com per@example.com";
const newApp = () => createTestApp(fake(), { allowedEmails: allowlist });

interface Row {
  method: string;
  path: string;
  json?: unknown;
  /** The statuses each role may get. */
  expect: Partial<Record<RoleName, number[]>> & { default: number[] };
}

const randomId = randomUUID();
const users = (status: number[]) => ({
  administrator: status,
  owner: status,
  editor: status,
  requester: [401],
  noRequest: [401],
  blocked: [401],
  visitor: [401],
  default: [401],
});
const adminOnly = (ok: number[]) => ({
  administrator: ok,
  owner: [403],
  editor: [403],
  requester: [401],
  noRequest: [401],
  blocked: [401],
  visitor: [401],
  default: [401],
});

/** Every route of feature 7b, with a fitting request and what each role may get (contracts/access-layer.md). */
const table: Row[] = [
  {
    method: "GET",
    path: "/api/join",
    expect: {
      // Users with no pass are no requester: a session is not a pass.
      administrator: [401],
      owner: [401],
      editor: [401],
      requester: [200],
      noRequest: [200],
      blocked: [401],
      visitor: [401],
      default: [401],
    },
  },
  {
    method: "POST",
    path: "/api/join/request",
    json: {},
    expect: {
      administrator: [401],
      owner: [401],
      editor: [401],
      // Already waiting: 409. A person with no request asks and is created.
      requester: [409],
      noRequest: [201],
      blocked: [401],
      visitor: [401],
      default: [401],
    },
  },
  {
    method: "DELETE",
    path: "/api/join/request",
    expect: {
      administrator: [401],
      owner: [401],
      editor: [401],
      requester: [200],
      noRequest: [409],
      blocked: [401],
      visitor: [401],
      default: [401],
    },
  },
  {
    method: "DELETE",
    path: "/api/join",
    expect: { default: [204] },
  },
  { method: "GET", path: "/api/about", expect: { default: [200] } },
  {
    method: "POST",
    path: "/api/muni-invitations/lookup",
    json: { token: "a".repeat(43) },
    expect: users([200]),
  },
  { method: "GET", path: "/api/admin/requests", expect: adminOnly([200]) },
  {
    method: "POST",
    path: `/api/admin/requests/${randomId}/approve`,
    json: {},
    expect: adminOnly([404]),
  },
  {
    method: "POST",
    path: `/api/admin/requests/${randomId}/decline`,
    json: {},
    expect: adminOnly([404]),
  },
  { method: "GET", path: "/api/admin/invitations", expect: adminOnly([200]) },
  { method: "POST", path: "/api/admin/invitations", json: {}, expect: adminOnly([201, 409]) },
  { method: "DELETE", path: `/api/admin/invitations/${randomId}`, expect: adminOnly([404]) },
  { method: "GET", path: "/api/admin/settings", expect: adminOnly([200]) },
  {
    method: "PATCH",
    path: "/api/admin/settings",
    json: { userLimit: 50 },
    expect: adminOnly([200]),
  },
];

describe("every route of feature 7b, for seven roles (FR-029 to FR-031, SC-001)", () => {
  it("covers every declared route", () => {
    const t = newApp();
    const declared = declaredRoutes(t.app)
      .filter(isFeature7bRoute)
      .map((route) => `${route.method} ${route.path.replace(/:\w+/g, ":id")}`)
      .sort();
    const covered = table
      .map((row) => `${row.method.toLowerCase()} ${row.path.replace(randomId, ":id")}`)
      .sort();
    expect(covered).toEqual(declared);
  });

  // One app per row keeps the rows from changing what the next one sees. The roles are separate
  // browsers, so they do not change each other's answers.
  it.each(table.map((row) => [`${row.method} ${row.path.replace(randomId, ":id")}`, row] as const))(
    "%s",
    async (_name, row) => {
      const t = newApp();
      const who = await roles(t);
      for (const role of roleNames) {
        const res = await who[role].request(row.path, { method: row.method, json: row.json });
        const allowed = row.expect[role] ?? row.expect.default;
        expect(allowed, `${row.method} ${row.path} as ${role}: got ${res.status}`).toContain(
          res.status,
        );
      }
    },
    120_000,
  );

  it("refuses POST /api/auth/join/accept to everyone but an own pass with an invitation to Muni", async () => {
    const t = newApp();
    const who = await roles(t);
    const before = t.db.select().from(schema.user).all().length;
    const accept = (b: Browser) => b.request("/api/auth/join/accept", { method: "POST", json: {} });
    // No valid pass: a session is not a pass.
    for (const role of ["administrator", "owner", "editor", "blocked", "visitor"] as const) {
      expect((await accept(who[role])).status, role).toBe(401);
    }
    // A pass without an invitation to Muni names nothing to join through.
    expect((await accept(who.requester)).status).toBe(409);
    expect((await accept(who.noRequest)).status).toBe(409);
    expect(t.db.select().from(schema.user).all()).toHaveLength(before);
  });
});

describe("no one but the administrator can create an account without approval (SC-001)", () => {
  const count = (t: TestApp) => t.db.select().from(schema.user).all().length;

  it("refuses a forged pass, a changed pass and a pass past its time", async () => {
    const t = newApp();
    const visitor = t.browser();
    const base = {
      subject: "s-forged",
      name: "Forged",
      email: "forged@example.com",
      invitationId: null,
      muniInvitationId: null,
      own: true,
    };
    const good = passes.sign(passFor(base, Date.now()));
    const [body, mac] = good.split(".");
    const changed = JSON.parse(Buffer.from(body!, "base64url").toString());
    changed.e = "someone-else@example.com";
    const tampered = `${Buffer.from(JSON.stringify(changed)).toString("base64url")}.${mac}`;
    const wrongKey = new (await import("../../src/access/join-pass.js")).JoinPasses(
      "other".repeat(10),
    ).sign(passFor(base, Date.now()));
    for (const value of [tampered, wrongKey, "junk", ""]) {
      for (const path of ["/api/join", "/api/auth/join/accept"]) {
        const res = await visitor.request(path, {
          method: path.endsWith("accept") ? "POST" : "GET",
          json: path.endsWith("accept") ? {} : undefined,
          headers: { cookie: `muni.join=${value}` },
        });
        expect(res.status, `${path} with ${value.slice(0, 12)}`).toBe(401);
      }
    }
    // A pass that was good but has run out.
    vi.useFakeTimers({ now: Date.now() + 31 * 60 * 1000, toFake: ["Date"] });
    const expired = await visitor.request("/api/join", {
      headers: { cookie: `muni.join=${good}` },
    });
    expect(expired.status).toBe(401);
    expect(count(t)).toBe(0);
  });

  it("makes no account from a list invitation alone", async () => {
    const t = newApp();
    const owner = await signedIn(t, kari);
    const link = await invite(owner, await createList(owner));
    const before = count(t);
    const newcomer = await signInRefused(t, nina, { invitation: link.token });
    expect(await (await newcomer.request("/api/join")).json()).toMatchObject({ state: "ask" });
    expect(
      (await newcomer.request("/api/auth/join/accept", { method: "POST", json: {} })).status,
    ).toBe(409);
    expect((await newcomer.request("/api/me")).status).toBe(401);
    expect(count(t)).toBe(before);
  });

  it("refuses accept with a pass that is not the browser's own", async () => {
    const t = newApp();
    const administrator = await signedIn(t, admin);
    const created = await administrator.request("/api/admin/invitations", {
      method: "POST",
      json: {},
    });
    const { token } = (await created.json()) as { token: string };
    // The callback lands in a browser that did not start the sign-in (the iPhone Safari sheet).
    const app = t.browser();
    const sheet = t.browser();
    await app.signIn(nina, { callbackIn: sheet, muniInvitation: token });
    expect(
      (await sheet.request("/api/auth/join/accept", { method: "POST", json: {} })).status,
    ).toBe(403);
    expect(count(t)).toBe(1);
  });

  it("refuses approving, and making an invitation to Muni, to every non-administrator", async () => {
    const t = newApp();
    const who = await roles(t);
    const [open] = t.db.select().from(schema.joinRequest).all();
    for (const role of [
      "owner",
      "editor",
      "requester",
      "noRequest",
      "blocked",
      "visitor",
    ] as const) {
      const approve = await who[role].request(`/api/admin/requests/${open!.id}/approve`, {
        method: "POST",
        json: {},
      });
      expect([401, 403], `approve as ${role}`).toContain(approve.status);
      const create = await who[role].request("/api/admin/invitations", {
        method: "POST",
        json: {},
      });
      expect([401, 403], `invite as ${role}`).toContain(create.status);
    }
    expect(
      t.db.select().from(schema.joinRequest).where(eq(schema.joinRequest.id, open!.id)).get(),
    ).toMatchObject({
      status: "open",
    });
    expect(t.db.select().from(schema.muniInvitation).all()).toEqual([]);
  });

  it("makes an account for no one by signing in as a person who is not the administrator", async () => {
    const t = createTestApp(fake(), { allowedEmails: "" });
    for (const identity of [nina, nils, kari]) {
      const result = await t.browser().signIn(identity);
      expect(new URL(result.location ?? "/", "http://x").searchParams.get("error")).toBe(
        "join_needed",
      );
    }
    expect(count(t)).toBe(0);
  });
});

describe("a requester reaches nothing but their own request (FR-030)", () => {
  it("answers 401 on every list, task, member, My Day, reminder, push and admin route", async () => {
    const t = newApp();
    const who = await roles(t);
    const paths: [string, string][] = [
      ["GET", "/api/me"],
      ["GET", "/api/admin"],
      ["GET", "/api/admin/usage"],
      ["GET", "/api/admin/allowlist"],
      ["GET", "/api/sync/pull?since=0"],
      ["GET", `/api/lists/${who.listId}/completed`],
      ["POST", "/api/sync/push"],
      ["GET", `/api/lists/${who.listId}/invitations`],
      ["POST", `/api/lists/${who.listId}/invitations`],
      ["POST", `/api/lists/${who.listId}/leave`],
      ["GET", "/api/push"],
      ["GET", "/api/live"],
      ["POST", "/api/invitations/lookup"],
      ["DELETE", "/api/me"],
    ];
    for (const role of ["requester", "noRequest"] as const) {
      for (const [method, path] of paths) {
        const res = await who[role].request(path, {
          method,
          json: method === "GET" ? undefined : {},
        });
        expect(res.status, `${method} ${path} as ${role}`).toBe(401);
      }
    }
  });

  it("never reads or withdraws another person's request, even with its ID in the path or body", async () => {
    const t = newApp();
    const who = await roles(t);
    const [theirs] = t.db.select().from(schema.joinRequest).all();
    // The routes take no ID: another route shape is simply not found.
    for (const [method, path] of [
      ["DELETE", `/api/join/request/${theirs!.id}`],
      ["GET", `/api/join/${theirs!.id}`],
    ] as const) {
      const res = await who.noRequest.request(path, { method });
      expect(res.status, `${method} ${path}`).toBe(404);
    }
    const withBody = await who.noRequest.request("/api/join/request", {
      method: "DELETE",
      json: { id: theirs!.id },
    });
    expect(withBody.status).toBe(409);
    expect(
      t.db.select().from(schema.joinRequest).where(eq(schema.joinRequest.id, theirs!.id)).get(),
    ).toMatchObject({ status: "open" });
  });

  it("is a user on user routes, and a requester on join routes, with both a session and a pass", async () => {
    const t = newApp();
    const who = await roles(t);
    const both = who.owner;
    // The owner's browser also carries a pass, as someone signed in as another person would.
    const pass = passes.sign(
      passFor(
        {
          subject: oidFor("someone@example.com"),
          name: "Someone",
          email: "someone@example.com",
          invitationId: null,
          muniInvitationId: null,
          own: true,
        },
        Date.now(),
      ),
    );
    both.cookies.set("muni.join", { value: pass, path: "/api" });
    expect((await both.request("/api/me")).status).toBe(200);
    const state = await both.request("/api/join");
    expect(state.status).toBe(200);
    expect(await state.json()).toMatchObject({ state: "ask", email: "someone@example.com" });
    // The pass gives no admin rights, and the session no request.
    expect((await both.request("/api/admin/requests")).status).toBe(403);
  });
});
