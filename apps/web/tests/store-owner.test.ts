import { describe, expect, it } from "vitest";
import { createList } from "../src/store/changes";
import { db, getMeta } from "../src/store/db";
import { claimLocalCopy, signOutLocal, storedMe } from "../src/store/owner";
import { ownedBy } from "./store-support";
import { kari } from "./support";

const ola = { ...kari, id: "6f1c0000-0000-4000-8000-000000000002", displayName: "Ola" };

describe("the owner of the device's copy (contracts/local-store.md rule 7, FR-035)", () => {
  it("keeps the copy and the waiting changes for the same user", async () => {
    await ownedBy();
    await createList("Groceries");
    await claimLocalCopy(kari);
    expect(await db.lists.count()).toBe(1);
    expect(await db.outbox.count()).toBe(1);
  });

  it("deletes everything of another user before the new user's copy is used", async () => {
    await ownedBy();
    await createList("Groceries");
    await claimLocalCopy(ola);
    expect(await db.lists.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
    expect(await getMeta("userId")).toBe(ola.id);
    expect(await getMeta("me")).toEqual(ola);
  });

  it("stores the user, so the app can start offline", async () => {
    expect(await storedMe()).toBeNull();
    await ownedBy();
    expect(await storedMe()).toEqual(kari);
  });

  it("deletes the copy on sign-out", async () => {
    await ownedBy();
    await createList("Groceries");
    await signOutLocal();
    expect(await db.lists.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
    expect(await storedMe()).toBeNull();
  });
});
