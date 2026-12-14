import { describe, expect, it } from "vitest";
import { accountIsGone } from "../src/store/account";
import { createList } from "../src/store/changes";
import { db } from "../src/store/db";
import { ownedBy } from "./store-support";
import { json, kari, mockApi } from "./support";

describe("the account is gone (feature 4 contracts/local-store.md, FR-036)", () => {
  it("asks the server about the device's own user", async () => {
    await ownedBy();
    const calls = mockApi({
      "GET /api/session-status": json({ signIn: "available", account: "deleted" }),
    });
    expect(await accountIsGone()).toBe(true);
    expect(calls[0]!.path).toBe(`/api/session-status?user=${kari.id}`);
  });

  it.each([
    ["an expired session", json({ signIn: "available" })],
    ["a server error", json({ error: "internal" }, 500)],
    ["no connection", () => "offline" as const],
  ])("is not gone after %s, and the outbox stays", async (_name, answer) => {
    await ownedBy();
    await createList("Groceries");
    mockApi({ "GET /api/session-status": answer });
    expect(await accountIsGone()).toBe(false);
    expect(await db.outbox.count()).toBe(1);
  });

  it("is not gone when no user owns the device's copy", async () => {
    const calls = mockApi({});
    expect(await accountIsGone()).toBe(false);
    expect(calls).toEqual([]);
  });
});
