import { translations } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations, json, kari, mockApi, renderApp, type Call } from "./support";

const en = translations.en;
const addedAt = new Date(2026, 11, 10, 12).getTime();
const added = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  year: "numeric",
}).format(addedAt);

/** A server with an allowlist that answers like the real one. */
function allowlistServer(initial: string[] = []) {
  const entries = initial.map((email, i) => ({ id: `a${i}`, email, addedAt }));
  const calls = mockApi({
    "GET /api/me": json({ ...kari, isAdmin: true }),
    "GET /api/admin": json({ ok: true }),
    "GET /api/admin/allowlist": () =>
      Response.json({ entries: [...entries].sort((a, b) => a.email.localeCompare(b.email)) }),
    "POST /api/admin/allowlist": (call: Call) => {
      const email = (call.body as { email: string }).email.trim().toLowerCase();
      if (entries.some((e) => e.email === email)) {
        return Response.json({ error: "already_listed" }, { status: 409 });
      }
      const entry = { id: `a${entries.length + 10}`, email, addedAt };
      entries.push(entry);
      return Response.json(entry, { status: 201 });
    },
  });
  return { calls };
}

const field = () => screen.getByRole("textbox", { name: en["allowlist.email"] });

describe("the admin page (US6)", () => {
  it("shows the page when /api/admin answers 200", async () => {
    mockApi({
      "GET /api/me": json({ ...kari, isAdmin: true }),
      "GET /api/admin": json({ ok: true }),
    });
    await renderApp("/admin");
    expect(await screen.findByText(en["admin.moreToCome"])).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(en["admin.title"]);
    // The arrow goes home (feature 3b research R7).
    expect(screen.getByRole("link", { name: en["common.back"] }).getAttribute("href")).toBe("/");
  });

  it("shows not available on 403", async () => {
    mockApi({ "GET /api/me": json(kari), "GET /api/admin": json({ error: "forbidden" }, 403) });
    await renderApp("/admin");
    expect(await screen.findByText(en["admin.notAvailable"])).toBeTruthy();
    expect(screen.queryByText(en["admin.moreToCome"])).toBeNull();
  });

  it.each([["nb"], ["en"]])("has no axe violations in %s", async (language) => {
    mockApi({
      "GET /api/me": json({ ...kari, isAdmin: true }),
      "GET /api/admin": json({ ok: true }),
      "GET /api/admin/allowlist": json({
        entries: [{ id: "a1", email: "nina@example.com", addedAt }],
      }),
    });
    await renderApp("/admin", [language]);
    await screen.findByText(translations[language as "nb" | "en"]["admin.moreToCome"]);
    await screen.findByText("nina@example.com");
    expect(await expectNoAxeViolations()).toEqual([]);
  });

  describe("the allowlist (feature 4 US6, ADR-024)", () => {
    it("lists the addresses with the date each was added", async () => {
      allowlistServer(["ola@example.com", "kari@example.com"]);
      await renderApp("/admin");
      const list = await screen.findByRole("list", { name: en["allowlist.title"] });
      const rows = within(list).getAllByRole("listitem");
      expect(rows.map((row) => row.querySelector(".allowlist-email")!.textContent)).toEqual([
        "kari@example.com",
        "ola@example.com",
      ]);
      expect(within(rows[0]!).getByText(`Added ${added}`)).toBeTruthy();
    });

    it("adds an address with the field, and announces it", async () => {
      const { calls } = allowlistServer();
      await renderApp("/admin");
      expect(await screen.findByText(en["allowlist.none"])).toBeTruthy();
      await userEvent.type(field(), " Nina@Example.com{Enter}");
      expect(await screen.findByText("nina@example.com")).toBeTruthy();
      expect(calls.find((c) => c.method === "POST")?.body).toEqual({ email: "Nina@Example.com" });
      await waitFor(() =>
        expect(screen.getByTestId("announcer").textContent).toBe(
          "nina@example.com was added to the allowlist.",
        ),
      );
      expect((field() as HTMLInputElement).value).toBe("");
    });

    it.each([
      ["", "allowlist.error.empty"],
      ["not-an-address", "allowlist.error.invalid"],
      [`${"a".repeat(250)}@example.com`, "allowlist.error.tooLong"],
      ["kari@example.com", "allowlist.error.listed"],
    ] as const)("refuses %j and says why", async (email, key) => {
      const { calls } = allowlistServer(["kari@example.com"]);
      await renderApp("/admin");
      await screen.findByText("kari@example.com");
      if (email !== "") await userEvent.type(field(), email);
      await userEvent.click(screen.getByRole("button", { name: en["allowlist.add"] }));
      expect(await screen.findByText(en[key])).toBeTruthy();
      expect(field().getAttribute("aria-invalid")).toBe("true");
      if (key !== "allowlist.error.listed") {
        expect(calls.some((c) => c.method === "POST")).toBe(false);
      }
    });

    it("removes an address after a confirmation", async () => {
      let removed: string | null = null;
      const calls = mockApi({
        "GET /api/me": json({ ...kari, isAdmin: true }),
        "GET /api/admin": json({ ok: true }),
        "GET /api/admin/allowlist": () =>
          Response.json({
            entries: removed ? [] : [{ id: "a0", email: "kari@example.com", addedAt }],
          }),
        "DELETE /api/admin/allowlist/a0": () => {
          removed = "a0";
          return new Response(null, { status: 204 });
        },
      });
      await renderApp("/admin");
      await userEvent.click(await screen.findByRole("button", { name: "Remove kari@example.com" }));
      const dialog = await screen.findByRole("alertdialog", { name: "Remove kari@example.com?" });
      await userEvent.click(
        within(dialog).getByRole("button", { name: en["allowlist.remove.confirm"] }),
      );
      expect(await screen.findByText(en["allowlist.none"])).toBeTruthy();
      expect(calls.some((c) => c.method === "DELETE")).toBe(true);
      await waitFor(() =>
        expect(screen.getByTestId("announcer").textContent).toBe(
          "kari@example.com was removed from the allowlist.",
        ),
      );
    });
  });
});
