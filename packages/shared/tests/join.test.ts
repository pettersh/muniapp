import { describe, expect, it } from "vitest";
import {
  aboutResponse,
  addAllowlistBody,
  adminRequestsResponse,
  adminUser,
  approveRequestBody,
  approveResponse,
  assessJoinRequest,
  createMuniInvitationResponse,
  decidedError,
  handoffStatusResponse,
  installationSettings,
  invitationEntry,
  joinAcceptResponse,
  joinMessage,
  joinRequestBody,
  joinState,
  meResponse,
  muniInvitationListResponse,
  overLimitError,
  pushPayloadKinds,
  signInErrorCodes,
  signInErrorMessageKey,
  updateSettingsBody,
  type JoinSignals,
} from "../src/index.js";

const id = "1b0c3a4e-5f60-4718-8a9b-0c1d2e3f4a5b";

const signals = (changes: Partial<JoinSignals> = {}): JoinSignals => ({
  users: 12,
  limit: 20,
  ifAllApproved: 14,
  active: 9,
  backer: {
    since: 1741000000000,
    broughtIn: 3,
    broughtInActive: 3,
    broughtInBlocked: 0,
    blocked: false,
  },
  listGone: false,
  ...changes,
});

const requestExample = {
  id,
  name: "Ola Nordmann",
  email: "ola@example.com",
  message: "Kari's friend",
  requestedAt: 1765800000000,
  expiresAt: 1767009600000,
  via: { kind: "list", backerName: "Kari" },
  signals: signals(),
  assessment: { warnings: [], notes: [] },
};

describe("assessJoinRequest (research R10)", () => {
  it("is within limits below the limit, with a backer in good standing", () => {
    expect(assessJoinRequest(signals())).toEqual({ warnings: [], notes: [] });
  });

  it("warns exactly at the limit, since approving takes Muni over it", () => {
    expect(assessJoinRequest(signals({ users: 20 })).warnings).toEqual(["over_limit"]);
  });

  it("warns one over the limit", () => {
    expect(assessJoinRequest(signals({ users: 21 })).warnings).toEqual(["over_limit"]);
  });

  it("does not warn one under the limit", () => {
    expect(assessJoinRequest(signals({ users: 19 })).warnings).toEqual([]);
  });

  it("warns when the backer is blocked", () => {
    const backer = { ...signals().backer!, blocked: true };
    expect(assessJoinRequest(signals({ backer })).warnings).toEqual(["backer_blocked"]);
  });

  it("warns when one person the backer brought in is blocked", () => {
    const backer = { ...signals().backer!, broughtInBlocked: 1 };
    expect(assessJoinRequest(signals({ backer })).warnings).toEqual(["brought_in_blocked"]);
  });

  it("notes a request without a backer, as a note and not a warning", () => {
    expect(assessJoinRequest(signals({ backer: null }))).toEqual({
      warnings: [],
      notes: ["no_backer"],
    });
  });

  it("notes a list that is gone", () => {
    expect(assessJoinRequest(signals({ listGone: true })).notes).toEqual(["list_gone"]);
  });

  it("lists every warning in order", () => {
    const backer = { ...signals().backer!, blocked: true, broughtInBlocked: 2 };
    expect(assessJoinRequest(signals({ users: 20, backer, listGone: true }))).toEqual({
      warnings: ["over_limit", "backer_blocked", "brought_in_blocked"],
      notes: ["list_gone"],
    });
  });
});

describe("joinMessage and joinRequestBody", () => {
  it("passes 280 emoji, counted as code points", () => {
    expect(joinMessage.safeParse("😀".repeat(280)).success).toBe(true);
  });

  it("refuses 281 emoji", () => {
    expect(joinMessage.safeParse("😀".repeat(281)).success).toBe(false);
  });

  it("trims, and stores an empty message as null", () => {
    expect(joinMessage.parse("  hi  ")).toBe("hi");
    expect(joinMessage.parse("   ")).toBeNull();
  });

  it("is strict, and the message is optional", () => {
    expect(joinRequestBody.safeParse({}).success).toBe(true);
    expect(joinRequestBody.safeParse({ message: "Hei" }).success).toBe(true);
    expect(joinRequestBody.safeParse({ message: "Hei", listId: "x" }).success).toBe(false);
  });
});

describe("joinState (contracts/join-api.md)", () => {
  const common = { runBy: "Run by the Hvammen family", email: "ola@example.com" };
  it.each([
    { state: "member", ...common },
    { state: "welcome", ...common, inviterName: "Petter", own: true },
    { state: "waiting", ...common, requestedAt: 1, expiresAt: 2, backed: true },
    { state: "declined", ...common, canAskAgainAt: 3 },
    { state: "expired", ...common, runBy: null, canAskAgainAt: 3 },
    {
      state: "ask",
      ...common,
      via: { kind: "list", inviterName: "Kari", listName: "Holiday packing" },
      invitationGone: false,
    },
    { state: "ask", ...common, via: { kind: "none" }, invitationGone: true },
    { state: "closed", ...common, reason: "full", invitationGone: false },
    { state: "closed", ...common, reason: "off", invitationGone: true },
  ])("accepts $state", (value) => {
    expect(joinState.safeParse(value).success).toBe(true);
  });

  it("needs runBy and email in every state", () => {
    expect(joinState.safeParse({ state: "member", email: "a@b.c" }).success).toBe(false);
    expect(joinState.safeParse({ state: "member", runBy: null }).success).toBe(false);
  });

  it("refuses an unknown state", () => {
    expect(joinState.safeParse({ state: "approved", ...common }).success).toBe(false);
  });

  it("accepts both answers of accept", () => {
    expect(joinAcceptResponse.safeParse({ ok: true }).success).toBe(true);
    expect(joinAcceptResponse.safeParse({ status: "member" }).success).toBe(true);
    expect(joinAcceptResponse.safeParse({ ok: false }).success).toBe(false);
  });
});

describe("aboutResponse", () => {
  it("accepts the example, and is strict", () => {
    expect(
      aboutResponse.safeParse({ runBy: "Run by the Hvammen family", adminName: "Petter" }).success,
    ).toBe(true);
    expect(aboutResponse.safeParse({ runBy: null, adminName: null }).success).toBe(true);
    expect(
      aboutResponse.safeParse({ runBy: null, adminName: null, adminEmail: "a@b.c" }).success,
    ).toBe(false);
  });
});

describe("admin schemas (feature 7b contracts/admin-api.md)", () => {
  it("accepts the requests example", () => {
    expect(
      adminRequestsResponse.safeParse({ requests: [requestExample], unbackedOpen: 0 }).success,
    ).toBe(true);
  });

  it("refuses a list name, or any field added to a request, its signals or its backer", () => {
    expect(
      adminRequestsResponse.safeParse({
        requests: [{ ...requestExample, listName: "Holiday packing" }],
        unbackedOpen: 0,
      }).success,
    ).toBe(false);
    expect(
      adminRequestsResponse.safeParse({
        requests: [
          { ...requestExample, via: { kind: "list", backerName: "Kari", listName: "Holiday" } },
        ],
        unbackedOpen: 0,
      }).success,
    ).toBe(false);
    expect(
      adminRequestsResponse.safeParse({
        requests: [{ ...requestExample, signals: { ...signals(), cost: 3 } }],
        unbackedOpen: 0,
      }).success,
    ).toBe(false);
    expect(
      adminRequestsResponse.safeParse({
        requests: [
          {
            ...requestExample,
            signals: signals({ backer: { ...signals().backer!, extra: 1 } as never }),
          },
        ],
        unbackedOpen: 0,
      }).success,
    ).toBe(false);
  });

  it("accepts a request without a backer", () => {
    expect(
      adminRequestsResponse.safeParse({
        requests: [
          {
            ...requestExample,
            message: null,
            via: { kind: "none" },
            signals: signals({ backer: null }),
            assessment: { warnings: [], notes: ["no_backer"] },
          },
        ],
        unbackedOpen: 1,
      }).success,
    ).toBe(true);
  });

  it("accepts the approve body and answers", () => {
    expect(approveRequestBody.safeParse({}).success).toBe(true);
    expect(approveRequestBody.safeParse({ confirmOverLimit: true }).success).toBe(true);
    expect(approveRequestBody.safeParse({ confirm: true }).success).toBe(false);
    expect(approveResponse.safeParse({ outcome: "approved", joinedList: true }).success).toBe(true);
    expect(
      approveResponse.safeParse({ outcome: "existing_account", joinedList: false }).success,
    ).toBe(true);
    expect(
      approveResponse.safeParse({ outcome: "approved", joinedList: true, userId: id }).success,
    ).toBe(false);
  });

  it("accepts the refusals", () => {
    expect(overLimitError.safeParse({ error: "over_limit", users: 20, limit: 20 }).success).toBe(
      true,
    );
    expect(decidedError.safeParse({ error: "decided", status: "declined" }).success).toBe(true);
  });

  it("accepts the invitations to Muni", () => {
    expect(
      muniInvitationListResponse.safeParse({
        invitations: [{ id, createdAt: 1765800000000, expiresAt: 1766404800000 }],
      }).success,
    ).toBe(true);
    expect(
      createMuniInvitationResponse.safeParse({ id, token: "a".repeat(43), expiresAt: 1 }).success,
    ).toBe(true);
    expect(
      createMuniInvitationResponse.safeParse({ id, token: "short", expiresAt: 1 }).success,
    ).toBe(false);
  });

  it("accepts the settings example", () => {
    expect(
      installationSettings.safeParse({
        userLimit: 20,
        unbackedRequests: true,
        runBy: null,
        users: 12,
      }).success,
    ).toBe(true);
  });

  it("checks the settings body", () => {
    expect(updateSettingsBody.safeParse({ userLimit: 1 }).success).toBe(true);
    expect(updateSettingsBody.safeParse({ userLimit: 1000 }).success).toBe(true);
    expect(updateSettingsBody.safeParse({ userLimit: 0 }).success).toBe(false);
    expect(updateSettingsBody.safeParse({ userLimit: 1001 }).success).toBe(false);
    expect(updateSettingsBody.safeParse({ userLimit: 2.5 }).success).toBe(false);
    expect(updateSettingsBody.safeParse({ runBy: "a".repeat(80) }).success).toBe(true);
    expect(updateSettingsBody.safeParse({ runBy: "a".repeat(81) }).success).toBe(false);
    expect(updateSettingsBody.parse({ runBy: "  " })).toEqual({ runBy: null });
    expect(updateSettingsBody.parse({ runBy: null })).toEqual({ runBy: null });
    expect(updateSettingsBody.safeParse({}).success).toBe(false);
    expect(updateSettingsBody.safeParse({ unbackedRequests: false, extra: 1 }).success).toBe(false);
  });

  it("accepts the new ways in on the admin page", () => {
    const user = {
      id,
      name: "Ola",
      email: "ola@example.com",
      methods: ["microsoft"],
      signedUpAt: 1,
      lastActiveAt: null,
      listCount: 1,
      isAdmin: false,
      blockedAt: null,
    };
    expect(
      adminUser.safeParse({ ...user, via: { kind: "request", backerName: "Kari" } }).success,
    ).toBe(true);
    expect(
      adminUser.safeParse({ ...user, via: { kind: "request", backerName: null } }).success,
    ).toBe(true);
    expect(adminUser.safeParse({ ...user, via: { kind: "muniInvitation" } }).success).toBe(true);
  });

  it("lets the allowlist body confirm the limit", () => {
    expect(addAllowlistBody.safeParse({ email: "a@b.no", confirmOverLimit: true }).success).toBe(
      true,
    );
    expect(addAllowlistBody.safeParse({ email: "a@b.no" }).success).toBe(true);
  });
});

describe("what changes in feature 4 to 6's schemas", () => {
  it("reads an old invitation entry without a state as active", () => {
    expect(invitationEntry.parse({ id: "i", createdAt: 1, expiresAt: 2 })).toEqual({
      id: "i",
      createdAt: 1,
      expiresAt: 2,
      state: "active",
    });
    expect(
      invitationEntry.parse({
        id: "i",
        createdAt: 1,
        expiresAt: 2,
        state: "waiting",
        requesterName: "Ola",
      }).requesterName,
    ).toBe("Ola");
  });

  it("reads an old me without openJoinRequests as null", () => {
    const me = meResponse.parse({
      id: "u",
      displayName: "Kari",
      initials: "K",
      email: "k@example.com",
      language: null,
      isAdmin: false,
      confirmDelete: true,
    });
    expect(me.openJoinRequests).toBeNull();
    expect(meResponse.safeParse({ ...me, openJoinRequests: 3 }).success).toBe(true);
    expect(meResponse.safeParse({ ...me, openJoinRequests: -1 }).success).toBe(false);
  });

  it("has the new push kinds, the handoff's join state and join_needed", () => {
    expect(pushPayloadKinds).toContain("joinRequest");
    expect(pushPayloadKinds).toContain("joinDecided");
    expect(handoffStatusResponse.safeParse({ state: "join" }).success).toBe(true);
    expect(signInErrorCodes).toContain("join_needed");
    expect(signInErrorMessageKey("join_needed")).toBe("signIn.error.notInvited");
  });
});
