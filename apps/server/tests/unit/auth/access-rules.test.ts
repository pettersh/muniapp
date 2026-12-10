import { describe, expect, it } from "vitest";
import { AccessRules, normaliseEmail, parseAllowlist } from "../../../src/auth/access-rules.js";

describe("normaliseEmail", () => {
  it("trims and lower-cases", () => {
    expect(normaliseEmail("  Kari@Example.COM ")).toBe("kari@example.com");
  });
});

describe("parseAllowlist (research R5)", () => {
  it("splits on commas, semicolons and whitespace, and normalises", () => {
    const list = parseAllowlist(
      " Kari@Example.com, ola@example.com;per@example.com\nanne@example.com  ",
    );
    expect([...list.emails].sort()).toEqual([
      "anne@example.com",
      "kari@example.com",
      "ola@example.com",
      "per@example.com",
    ]);
    expect(list.invalidCount).toBe(0);
  });

  it("drops empty entries and counts invalid ones", () => {
    const list = parseAllowlist(",,kari@example.com;; not-an-address a@b@c @example.com kari@");
    expect([...list.emails]).toEqual(["kari@example.com"]);
    expect(list.invalidCount).toBe(4);
  });

  it("is empty when unset", () => {
    expect(parseAllowlist(undefined)).toEqual({ emails: new Set(), invalidCount: 0 });
  });
});

describe("AccessRules", () => {
  const rules = new AccessRules({
    adminEmail: " Admin@Example.com ",
    allowedEmails: "kari@example.com",
  });

  it("recognises the administrator regardless of case and spaces", () => {
    expect(rules.isAdmin("admin@example.com")).toBe(true);
    expect(rules.isAdmin("ADMIN@example.com ")).toBe(true);
    expect(rules.isAdmin("kari@example.com")).toBe(false);
  });

  it("lets the administrator create an account without being on the allowlist", () => {
    expect(rules.newAccountRoute("admin@example.com")).toBe("admin");
  });

  it("lets allowlisted addresses in, in any case", () => {
    expect(rules.newAccountRoute("KARI@example.com")).toBe("allowlist");
  });

  it("turns everyone else away", () => {
    expect(rules.newAccountRoute("ola@example.com")).toBeNull();
  });

  it("has no administrator when ADMIN_EMAIL is empty", () => {
    const none = new AccessRules({ adminEmail: "  ", allowedEmails: undefined });
    expect(none.isAdmin("")).toBe(false);
    expect(none.isAdmin("admin@example.com")).toBe(false);
    expect(none.newAccountRoute("admin@example.com")).toBeNull();
  });
});
