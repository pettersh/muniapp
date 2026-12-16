import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  hashToken,
  invitationState,
  newToken,
  usableBy,
} from "../../../src/sharing/invitations.js";

describe("invitation tokens (feature 4 research R4)", () => {
  it("are 32 random bytes in base64url, stored as a SHA-256 hex hash", () => {
    const { token, hash } = newToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    expect(hash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(hashToken(token)).toBe(hash);
    expect(newToken().token).not.toBe(token);
  });
});

describe("invitation states (feature 4 data-model.md)", () => {
  const now = 1_000_000;
  const active = { usedAt: null, revokedAt: null, expiresAt: now + 1 };

  it.each([
    [active, null, "active"],
    [{ ...active, usedAt: 5 }, null, "used"],
    [{ ...active, revokedAt: 5 }, null, "revoked"],
    [{ ...active, expiresAt: now }, null, "expired"],
    [active, 5, "unavailable"],
    [{ ...active, usedAt: 5 }, 5, "unavailable"],
  ] as const)("%j with the list deleted at %s is %s", (row, listDeletedAt, state) => {
    expect(invitationState(row, listDeletedAt, now)).toBe(state);
  });

  it("is unavailable while the creator is blocked, before used, revoked and expired (feature 7)", () => {
    expect(invitationState(active, null, now, 5)).toBe("unavailable");
    expect(invitationState({ ...active, usedAt: 5 }, null, now, 5)).toBe("unavailable");
    expect(invitationState({ ...active, revokedAt: 5 }, null, now, 5)).toBe("unavailable");
    expect(invitationState({ ...active, expiresAt: now }, null, now, 5)).toBe("unavailable");
    expect(invitationState(active, null, now, null)).toBe("active");
  });

  it("can be used only while active, and only by the account that claimed it", () => {
    const base = {
      id: "i",
      listId: "l",
      tokenHash: "h",
      createdBy: "a",
      createdAt: 0,
      expiresAt: now + 1,
      revokedAt: null,
      usedAt: null,
      usedBy: null,
    };
    expect(usableBy({ row: { ...base, claimedBy: null }, state: "active" }, "x")).toBe(true);
    expect(usableBy({ row: { ...base, claimedBy: "x" }, state: "active" }, "x")).toBe(true);
    expect(usableBy({ row: { ...base, claimedBy: "x" }, state: "active" }, "y")).toBe(false);
    expect(usableBy({ row: { ...base, claimedBy: "x" }, state: "active" }, null)).toBe(false);
    expect(usableBy({ row: { ...base, claimedBy: null }, state: "expired" }, "x")).toBe(false);
    expect(usableBy(undefined, "x")).toBe(false);
  });
});
