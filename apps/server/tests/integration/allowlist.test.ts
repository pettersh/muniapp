import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema.js";
import { createTestApp, useFakeMicrosoft, type Browser } from "../support/fake-microsoft.js";
import { admin, kari, signedIn } from "../support/sync.js";

const fake = useFakeMicrosoft();
const nina = { email: "nina@example.com", name: "Nina Nordmann" };

/** The `error` code when the location is the sign-in page, otherwise null. */
function signInError(location: string | null): string | null {
  if (!location) return null;
  const url = new URL(location, "http://x");
  return url.pathname === "/sign-in" ? url.searchParams.get("error") : null;
}

const add = (browser: Browser, email: string) =>
  browser.request("/api/admin/allowlist", { method: "POST", json: { email } });

async function entries(browser: Browser) {
  const res = await browser.request("/api/admin/allowlist");
  return ((await res.json()) as { entries: Array<{ id: string; email: string }> }).entries;
}

describe("the allowlist on the admin page (feature 4 US6, ADR-024)", () => {
  it("adds, lists sorted by address, and removes", async () => {
    const t = createTestApp(fake(), { allowedEmails: "" });
    const administrator = await signedIn(t, admin);
    const added = await add(administrator, "  Siri@Example.com ");
    expect(added.status).toBe(201);
    const entry = (await added.json()) as { id: string; email: string; addedAt: number };
    expect(entry.email).toBe("siri@example.com");
    expect((await add(administrator, "anne@example.com")).status).toBe(201);
    expect((await entries(administrator)).map((e) => e.email)).toEqual([
      "anne@example.com",
      "siri@example.com",
    ]);
    const removed = await administrator.request(`/api/admin/allowlist/${entry.id}`, {
      method: "DELETE",
    });
    expect(removed.status).toBe(204);
    expect((await entries(administrator)).map((e) => e.email)).toEqual(["anne@example.com"]);
    const again = await administrator.request(`/api/admin/allowlist/${entry.id}`, {
      method: "DELETE",
    });
    expect(again.status).toBe(404);
  });

  it("refuses a duplicate in any case with 409, and an invalid address with 400", async () => {
    const t = createTestApp(fake(), { allowedEmails: "" });
    const administrator = await signedIn(t, admin);
    await add(administrator, "siri@example.com");
    const duplicate = await add(administrator, " SIRI@example.com");
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toEqual({ error: "already_listed" });
    for (const email of ["not-an-address", "", `${"a".repeat(250)}@example.com`]) {
      expect((await add(administrator, email)).status).toBe(400);
    }
  });

  it("keeps no address in a removed row, and the address can be added again", async () => {
    const t = createTestApp(fake(), { allowedEmails: "" });
    const administrator = await signedIn(t, admin);
    const first = (await (await add(administrator, "siri@example.com")).json()) as { id: string };
    await administrator.request(`/api/admin/allowlist/${first.id}`, { method: "DELETE" });
    const row = t.db
      .select()
      .from(schema.allowedEmail)
      .where(eq(schema.allowedEmail.id, first.id))
      .get()!;
    expect(row.email).toBeNull();
    expect(row.deletedAt).not.toBeNull();
    expect(row.removedBy).not.toBeNull();
    const second = await add(administrator, "siri@example.com");
    expect(second.status).toBe(201);
    expect(((await second.json()) as { id: string }).id).not.toBe(first.id);
  });

  it("is followed at the next sign-in, without a restart (SC-009)", async () => {
    const t = createTestApp(fake(), { allowedEmails: "" });
    const administrator = await signedIn(t, admin);
    expect(signInError((await t.browser().signIn(nina)).location)).toBe("join_needed");
    await add(administrator, nina.email);
    expect(signInError((await t.browser().signIn(nina)).location)).toBeNull();
  });

  it("stops new accounts when an address is removed, but not an existing one (FR-041)", async () => {
    const t = createTestApp(fake(), { allowedEmails: "" });
    const administrator = await signedIn(t, admin);
    const kariEntry = (await (await add(administrator, kari.email)).json()) as { id: string };
    const ninaEntry = (await (await add(administrator, nina.email)).json()) as { id: string };
    await signedIn(t, kari);
    for (const id of [kariEntry.id, ninaEntry.id]) {
      await administrator.request(`/api/admin/allowlist/${id}`, { method: "DELETE" });
    }
    expect(signInError((await t.browser().signIn(kari)).location)).toBeNull();
    expect(signInError((await t.browser().signIn(nina)).location)).toBe("join_needed");
  });

  it("logs the outcome and the count, never an address (FR-047)", async () => {
    const t = createTestApp(fake(), { allowedEmails: "" });
    const administrator = await signedIn(t, admin);
    await add(administrator, "siri@example.com");
    await add(administrator, "siri@example.com");
    const lines = t.logLines.filter((line) => line.includes('"allowlist"'));
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(t.logLines.join("\n")).not.toContain("siri@example.com");
  });

  it("warns at the user limit with the numbers, and adds nothing until confirmed (feature 7b FR-024)", async () => {
    const t = createTestApp(fake(), { allowedEmails: "" });
    const administrator = await signedIn(t, admin);
    await administrator.request("/api/admin/settings", { method: "PATCH", json: { userLimit: 1 } });
    const refused = await add(administrator, "siri@example.com");
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "over_limit", users: 1, limit: 1 });
    expect(await entries(administrator)).toEqual([]);
    const confirmed = await administrator.request("/api/admin/allowlist", {
      method: "POST",
      json: { email: "siri@example.com", confirmOverLimit: true },
    });
    expect(confirmed.status).toBe(201);
    expect(await entries(administrator)).toHaveLength(1);
  });

  it("adds below the limit with no flag, as before feature 7b", async () => {
    const t = createTestApp(fake(), { allowedEmails: "" });
    const administrator = await signedIn(t, admin);
    expect((await add(administrator, "siri@example.com")).status).toBe(201);
  });
});
