import { describe, expect, it } from "vitest";
import { AccessRules, normaliseEmail } from "../../../src/auth/access-rules.js";

describe("normaliseEmail", () => {
  it("trims and lower-cases", () => {
    expect(normaliseEmail("  Kari@Example.COM ")).toBe("kari@example.com");
  });
});

describe("AccessRules", () => {
  // The allowlist is in the database since feature 4 (ADR-024); here, a list of one.
  const rules = new AccessRules({
    adminEmail: " Admin@Example.com ",
    allowlist: { has: (email) => email.trim().toLowerCase() === "kari@example.com" },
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
    const none = new AccessRules({ adminEmail: "  " });
    expect(none.isAdmin("")).toBe(false);
    expect(none.isAdmin("admin@example.com")).toBe(false);
    expect(none.newAccountRoute("admin@example.com")).toBeNull();
  });
});
