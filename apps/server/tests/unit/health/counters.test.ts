import { describe, expect, it } from "vitest";
import { HealthCounters } from "../../../src/health/counters.js";

const hour = 60 * 60 * 1000;
const start = Date.UTC(2026, 11, 16, 9, 30);

describe("HealthCounters (data-model.md, Health counters)", () => {
  it("starts at zero", () => {
    const counters = new HealthCounters(start);
    expect(counters.sum("serverErrors", start)).toBe(0);
    expect(counters.sum("clientErrors", start)).toBe(0);
    expect(counters.sum("pushFailed", start)).toBe(0);
  });

  it("adds within the hour and keeps the names apart", () => {
    const counters = new HealthCounters(start);
    counters.add("serverErrors", 1, start);
    counters.add("serverErrors", 2, start + 10 * 60_000);
    counters.add("clientErrors", 5, start);
    expect(counters.sum("serverErrors", start + 20 * 60_000)).toBe(3);
    expect(counters.sum("clientErrors", start + 20 * 60_000)).toBe(5);
    expect(counters.sum("pushFailed", start + 20 * 60_000)).toBe(0);
  });

  it("sums the last 24 hours and drops older buckets", () => {
    const counters = new HealthCounters(start);
    counters.add("serverErrors", 1, start);
    counters.add("serverErrors", 1, start + 5 * hour);
    counters.add("serverErrors", 1, start + 23 * hour);
    expect(counters.sum("serverErrors", start + 23 * hour)).toBe(3);
    // 24 hours later the first bucket is out, and the one 5 hours in is still counted.
    expect(counters.sum("serverErrors", start + 24 * hour)).toBe(2);
    expect(counters.sum("serverErrors", start + 29 * hour)).toBe(1);
    expect(counters.sum("serverErrors", start + 47 * hour)).toBe(0);
  });

  it("ignores zero and negative amounts", () => {
    const counters = new HealthCounters(start);
    counters.add("pushFailed", 0, start);
    counters.add("pushFailed", -3, start);
    expect(counters.sum("pushFailed", start)).toBe(0);
  });

  it("tells when counting began only within 24 hours of the start", () => {
    const counters = new HealthCounters(start);
    expect(counters.countedSince(start + 23 * hour)).toBe(start);
    expect(counters.countedSince(start + 24 * hour)).toBeNull();
  });
});
