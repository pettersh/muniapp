import { createHmac, randomBytes } from "node:crypto";

/**
 * The limits on error reports from the app (feature 8 contracts/error-reports.md, Limits), in
 * fixed windows of 10 minutes, in this instance's memory: 20 reports for a signed-in session, 5 for
 * each client address without a session, and 200 for the whole server. An address is kept only as
 * a keyed hash that this process made up, never logged or stored. A restart resets everything.
 */
export const clientErrorWindowMs = 10 * 60 * 1000;
export const clientErrorLimits = { session: 20, address: 5, total: 200 } as const;

export class ClientErrorLimits {
  private window = -1;
  private total = 0;
  private readonly used = new Map<string, number>();
  private readonly key = randomBytes(32);

  constructor(private readonly clock: () => number = Date.now) {}

  /**
   * Takes `reports` from the limits when they all fit, and says whether they did. Nothing is
   * taken when one limit would be passed. The map holds at most 200 entries, since each entry
   * has at least one report in the server-wide total.
   */
  admit(who: { sessionId: string | null; address: string }, reports: number): boolean {
    const window = Math.floor(this.clock() / clientErrorWindowMs);
    if (window !== this.window) {
      this.window = window;
      this.total = 0;
      this.used.clear();
    }
    const entry = who.sessionId ? `s:${this.hash(who.sessionId)}` : `a:${this.hash(who.address)}`;
    const limit = who.sessionId ? clientErrorLimits.session : clientErrorLimits.address;
    const taken = this.used.get(entry) ?? 0;
    if (taken + reports > limit || this.total + reports > clientErrorLimits.total) return false;
    this.used.set(entry, taken + reports);
    this.total += reports;
    return true;
  }

  private hash(value: string): string {
    return createHmac("sha256", this.key).update(value).digest("hex");
  }
}
