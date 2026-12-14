import { describe, expect, it } from "vitest";
import { declaredRoutes } from "../../src/access/routes.js";
import { createTestApp, useFakeMicrosoft, type Browser } from "../support/fake-microsoft.js";
import {
  actorNames,
  createList,
  invite,
  isFeature4Route,
  sharingActors,
  sharingAllowlist,
  type ActorName,
  type SharingActors,
} from "../support/sharing.js";

const fake = useFakeMicrosoft();

/**
 * The expected status for each of the six actors on every route of feature 4 (contracts/access-
 * layer.md "Tests", FR-046, SC-010). Each route's request is made fresh for each actor.
 */
type Row = Record<ActorName, number>;

interface RouteCase {
  name: string;
  expected: Row;
  request: (s: SharingActors, as: Browser) => Promise<Response>;
}

const signedInOnly = (status: number): Row => ({
  owner: status,
  editor: status,
  nonMember: status,
  removed: status,
  administrator: status,
  anonymous: 401,
});

const ownerOnly = (status: number): Row => ({
  owner: status,
  editor: 403,
  nonMember: 403,
  removed: 403,
  administrator: 403,
  anonymous: 401,
});

const invitationRoutes: RouteCase[] = [
  {
    name: "POST /api/lists/:listId/invitations",
    expected: ownerOnly(201),
    request: (s, as) =>
      as.request(`/api/lists/${s.listId}/invitations`, { method: "POST", json: {} }),
  },
  {
    name: "POST /api/invitations/lookup",
    expected: signedInOnly(200),
    request: async (s, as) => {
      const { token } = await invite(s.owner, s.listId);
      return as.request("/api/invitations/lookup", { method: "POST", json: { token } });
    },
  },
  {
    name: "POST /api/invitations/accept",
    expected: signedInOnly(200),
    request: async (s, as) => {
      const { token } = await invite(s.owner, s.listId);
      return as.request("/api/invitations/accept", { method: "POST", json: { token } });
    },
  },
  {
    name: "POST /api/invitations/decline",
    expected: signedInOnly(200),
    request: async (s, as) => {
      const { token } = await invite(s.owner, s.listId);
      return as.request("/api/invitations/decline", { method: "POST", json: { token } });
    },
  },
];

const liveRoutes: RouteCase[] = [
  {
    name: "GET /api/live",
    expected: signedInOnly(200),
    request: async (_s, as) => {
      const res = await as.request("/api/live");
      await res.body?.cancel();
      return res;
    },
  },
];

/** Routes added by later stories go in this list too. */
const editorOnly = (status: number): Row => ({
  owner: 403,
  editor: status,
  nonMember: 403,
  removed: 403,
  administrator: 403,
  anonymous: 401,
});

const memberRoutes: RouteCase[] = [
  {
    name: "GET /api/lists/:listId/invitations",
    expected: ownerOnly(200),
    request: (s, as) => as.request(`/api/lists/${s.listId}/invitations`),
  },
  {
    name: "DELETE /api/lists/:listId/invitations/:invitationId",
    expected: ownerOnly(204),
    request: async (s, as) => {
      const { id } = await invite(s.owner, s.listId);
      return as.request(`/api/lists/${s.listId}/invitations/${id}`, { method: "DELETE" });
    },
  },
  {
    name: "DELETE /api/lists/:listId/members/:userId",
    expected: ownerOnly(204),
    request: (s, as) =>
      as.request(`/api/lists/${s.listId}/members/${s.ids.editor}`, { method: "DELETE" }),
  },
  {
    name: "POST /api/lists/:listId/leave",
    expected: editorOnly(204),
    request: (s, as) => as.request(`/api/lists/${s.listId}/leave`, { method: "POST", json: {} }),
  },
  {
    name: "PUT /api/lists/:listId/owner",
    expected: ownerOnly(204),
    request: (s, as) =>
      as.request(`/api/lists/${s.listId}/owner`, {
        method: "PUT",
        json: { userId: s.ids.editor },
      }),
  },
];

const accountRoutes: RouteCase[] = [
  {
    name: "DELETE /api/me",
    expected: signedInOnly(204),
    request: (_s, as) => as.request("/api/me", { method: "DELETE", json: { confirm: true } }),
  },
];

const adminOnly = (status: number): Row => ({
  owner: 403,
  editor: 403,
  nonMember: 403,
  removed: 403,
  administrator: status,
  anonymous: 401,
});

/** Adds an address as the administrator, and returns its entry's ID. */
async function listed(s: SharingActors, email = "nina@example.com"): Promise<string> {
  const res = await s.administrator.request("/api/admin/allowlist", {
    method: "POST",
    json: { email },
  });
  return ((await res.json()) as { id: string }).id;
}

const allowlistRoutes: RouteCase[] = [
  {
    name: "GET /api/admin/allowlist",
    expected: adminOnly(200),
    request: (_s, as) => as.request("/api/admin/allowlist"),
  },
  {
    name: "POST /api/admin/allowlist",
    expected: adminOnly(201),
    request: (_s, as) =>
      as.request("/api/admin/allowlist", { method: "POST", json: { email: "nina@example.com" } }),
  },
  {
    name: "DELETE /api/admin/allowlist/:id",
    expected: adminOnly(204),
    request: async (s, as) =>
      as.request(`/api/admin/allowlist/${await listed(s)}`, { method: "DELETE" }),
  },
];

const routeCases: RouteCase[] = [
  ...invitationRoutes,
  ...liveRoutes,
  ...memberRoutes,
  ...accountRoutes,
  ...allowlistRoutes,
];

describe("the table covers every route of feature 4 (FR-044)", () => {
  it("names each one", () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const declared = declaredRoutes(t.app)
      .filter(isFeature4Route)
      .map((route) => `${route.method.toUpperCase()} ${route.path}`)
      .sort();
    expect(routeCases.map((route) => route.name).sort()).toEqual(declared);
  });
});

describe("every feature 4 route, for each actor (FR-046, SC-010)", () => {
  describe.each(routeCases.map((route) => [route.name, route] as const))("%s", (_name, route) => {
    it.each(actorNames.map((actor) => [actor, route.expected[actor]] as const))(
      "%s: %i",
      async (actor, status) => {
        const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
        const s = await sharingActors(t);
        const res = await route.request(s, s[actor]);
        expect(res.status).toBe(status);
      },
    );
  });
});

describe("the rules about the target member (contracts/access-layer.md)", () => {
  const targets: Array<[string, keyof SharingActors["ids"] | "unknown", number]> = [
    ["remove the owner", "owner", 400],
    ["remove a non-member", "nonMember", 404],
    ["remove a removed member", "removed", 404],
    ["remove someone unknown", "unknown", 404],
  ];
  it.each(targets)("%s: %i", async (_name, target, status) => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const s = await sharingActors(t);
    const id = target === "unknown" ? "6f1c0000-0000-4000-8000-00000000ffff" : s.ids[target];
    const res = await s.owner.request(`/api/lists/${s.listId}/members/${id}`, {
      method: "DELETE",
    });
    expect(res.status).toBe(status);
  });

  const owners: Array<[string, keyof SharingActors["ids"], number]> = [
    ["hand over to themselves", "owner", 400],
    ["hand over to a non-member", "nonMember", 400],
    ["hand over to a removed member", "removed", 400],
    ["hand over to the administrator", "administrator", 400],
  ];
  it.each(owners)("%s: %i", async (_name, target, status) => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const s = await sharingActors(t);
    const res = await s.owner.request(`/api/lists/${s.listId}/owner`, {
      method: "PUT",
      json: { userId: s.ids[target] },
    });
    expect(res.status).toBe(status);
  });

  it("refuses an invitation of another list: 404", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const s = await sharingActors(t);
    const other = await createList(s.owner, "Other");
    const { id } = await invite(s.owner, other);
    const res = await s.owner.request(`/api/lists/${s.listId}/invitations/${id}`, {
      method: "DELETE",
    });
    expect(res.status).toBe(404);
  });
});
