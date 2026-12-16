import { describe, expect, it } from "vitest";
import {
  ClientErrorLimits,
  clientErrorLimits,
  clientErrorWindowMs,
} from "../../src/health/client-error-limits.js";

// The limits on error reports (feature 8 US8, contracts/error-reports.md Limits).

function setup() {
  let now = 10 * clientErrorWindowMs;
  const limits = new ClientErrorLimits(() => now);
  return { limits, advance: (ms: number) => (now += ms) };
}

describe("ClientErrorLimits", () => {
  it("lets a session send 20 reports in 10 minutes, and no more", () => {
    const { limits } = setup();
    const who = { sessionId: "s1", address: "1.1.1.1" };
    for (let i = 0; i < 20; i++) expect(limits.admit(who, 1)).toBe(true);
    expect(limits.admit(who, 1)).toBe(false);
    expect(limits.admit({ sessionId: "s2", address: "1.1.1.1" }, 1)).toBe(true);
  });

  it("lets an address without a session send 5 reports in 10 minutes", () => {
    const { limits } = setup();
    const who = { sessionId: null, address: "2.2.2.2" };
    for (let i = 0; i < 5; i++) expect(limits.admit(who, 1)).toBe(true);
    expect(limits.admit(who, 1)).toBe(false);
    expect(limits.admit({ sessionId: null, address: "3.3.3.3" }, 1)).toBe(true);
  });

  it("counts every report of a batch, and takes none when the batch does not fit", () => {
    const { limits } = setup();
    const who = { sessionId: null, address: "2.2.2.2" };
    expect(limits.admit(who, 4)).toBe(true);
    expect(limits.admit(who, 2)).toBe(false);
    expect(limits.admit(who, 1)).toBe(true);
  });

  it("limits the whole server to 200 reports", () => {
    const { limits } = setup();
    for (let i = 0; i < clientErrorLimits.total / 10; i++) {
      expect(limits.admit({ sessionId: `s${i}`, address: "x" }, 10)).toBe(true);
    }
    expect(limits.admit({ sessionId: "another", address: "x" }, 1)).toBe(false);
    expect(limits.admit({ sessionId: null, address: "fresh" }, 1)).toBe(false);
  });

  it("starts over in the next window", () => {
    const { limits, advance } = setup();
    const who = { sessionId: null, address: "2.2.2.2" };
    for (let i = 0; i < 5; i++) limits.admit(who, 1);
    expect(limits.admit(who, 1)).toBe(false);
    advance(clientErrorWindowMs);
    expect(limits.admit(who, 1)).toBe(true);
  });

  it("holds an address only as a hash", () => {
    const { limits } = setup();
    limits.admit({ sessionId: null, address: "203.0.113.7" }, 1);
    expect(
      JSON.stringify([...(limits as unknown as { used: Map<string, number> }).used.keys()]),
    ).not.toContain("203.0.113.7");
  });
});
