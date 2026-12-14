import type { Allowlist } from "./allowlist-store.js";

/**
 * Who is the administrator and who may create an account (research R5). The administrator's
 * address comes from `ADMIN_EMAIL`; the allowlist is in the database since feature 4 (ADR-024).
 * Addresses are personal data and are never logged.
 */

/** How an account was created. `invitation` comes in feature 4 (research R5). */
export type NewAccountRoute = "admin" | "allowlist" | "invitation";

/** Trims and lower-cases an email address, so that comparisons ignore case and spaces. */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export class AccessRules {
  private readonly adminEmail: string | null;
  /** Null without a database: then only the administrator may create an account. */
  readonly allowlist: Allowlist | null;

  constructor(options: { adminEmail: string | undefined; allowlist?: Allowlist | null }) {
    const admin = normaliseEmail(options.adminEmail ?? "");
    this.adminEmail = admin === "" ? null : admin;
    this.allowlist = options.allowlist ?? null;
  }

  /** Whether this address is the administrator's (FR-013, FR-025). Checked on each request. */
  isAdmin(email: string): boolean {
    return this.adminEmail !== null && normaliseEmail(email) === this.adminEmail;
  }

  /** How a new account with this address may be created, or null when it may not (FR-011, FR-012). */
  newAccountRoute(email: string): Exclude<NewAccountRoute, "invitation"> | null {
    if (this.isAdmin(email)) return "admin";
    if (this.allowlist?.has(email)) return "allowlist";
    return null;
  }
}
