import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkEveryMs, msUntilNextDay, TodayProvider, useToday } from "../src/lists/today";

function Show() {
  return <p data-testid="today">{useToday()}</p>;
}

const shown = () => screen.getByTestId("today").textContent;

describe("TodayProvider and useToday (feature 5 research R6)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 14, 23, 59, 0));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("gives today's local date, and moves at midnight", () => {
    render(
      <TodayProvider>
        <Show />
      </TodayProvider>,
    );
    expect(shown()).toBe("2026-12-14");
    act(() => vi.advanceTimersByTime(61_000));
    expect(shown()).toBe("2026-12-15");
  });

  it("moves within a minute when the midnight timer was missed", () => {
    render(
      <TodayProvider>
        <Show />
      </TodayProvider>,
    );
    // The clock jumps past midnight without the timer firing, as on a phone that slept.
    vi.setSystemTime(new Date(2026, 11, 15, 0, 10, 0));
    act(() => vi.advanceTimersByTime(checkEveryMs));
    expect(shown()).toBe("2026-12-15");
  });

  it("moves at once when the page becomes visible or gets focus", () => {
    render(
      <TodayProvider>
        <Show />
      </TodayProvider>,
    );
    vi.setSystemTime(new Date(2026, 11, 16, 8, 0, 0));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(shown()).toBe("2026-12-16");
    vi.setSystemTime(new Date(2026, 11, 17, 8, 0, 0));
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(shown()).toBe("2026-12-17");
  });

  it("counts to one second after the next local midnight", () => {
    expect(msUntilNextDay(new Date(2026, 11, 14, 23, 59, 0))).toBe(61_000);
    expect(msUntilNextDay(new Date(2026, 11, 31, 12, 0, 0))).toBe(12 * 3600_000 + 1000);
  });

  it("falls back to the date when rendered outside the provider", () => {
    render(<Show />);
    expect(shown()).toBe("2026-12-14");
  });
});
