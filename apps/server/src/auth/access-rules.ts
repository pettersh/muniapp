/**
 * Who is the administrator and who may create an account (research R5). The addresses come from
 * `ADMIN_EMAIL` and `ALLOWED_EMAILS`. They are personal data and are never logged: only the count
 * of invalid allowlist entries is.
 */

export type NewAccountRoute = "admin" | "allowlist";

/** Trims and lower-cases an email address, so that comparisons ignore case and spaces. */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export interface Allowlist {
  emails: ReadonlySet<string>;
  /** Entries without exactly one `@`, which are dropped. */
  invalidCount: number;
}

/** Splits on commas, semicolons and whitespace, and drops empty and invalid entries. */
export function parseAllowlist(value: string | undefined): Allowlist {
  const emails = new Set<string>();
  let invalidCount = 0;
  for (const entry of (value ?? "").split(/[\s,;]+/)) {
    if (entry === "") continue;
    if (entry.split("@").length !== 2 || entry.startsWith("@") || entry.endsWith("@")) {
      invalidCount++;
      continue;
    }
    emails.add(normaliseEmail(entry));
  }
  return { emails, invalidCount };
}

export class AccessRules {
  private readonly adminEmail: string | null;
  readonly allowlist: Allowlist;

  constructor(options: { adminEmail: string | undefined; allowedEmails: string | undefined }) {
    const admin = normaliseEmail(options.adminEmail ?? "");
    this.adminEmail = admin === "" ? null : admin;
    this.allowlist = parseAllowlist(options.allowedEmails);
  }

  /** Whether this address is the administrator's (FR-013, FR-025). Checked on each request. */
  isAdmin(email: string): boolean {
    return this.adminEmail !== null && normaliseEmail(email) === this.adminEmail;
  }

  /** How a new account with this address may be created, or null when it may not (FR-011, FR-012). */
  newAccountRoute(email: string): NewAccountRoute | null {
    if (this.isAdmin(email)) return "admin";
    if (this.allowlist.emails.has(normaliseEmail(email))) return "allowlist";
    return null;
  }
}
