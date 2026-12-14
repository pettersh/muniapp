import { describe, expect, it } from "vitest";
import { SwipeTracker, doneAtPx } from "../src/components/swipe";

/** A swipe from (x, y) through the given moves, then up. Returns whether it was done. */
function swipe(
  tracker: SwipeTracker,
  from: { x: number; y: number },
  moves: { x: number; y: number }[],
  { pointerType = "touch", width = 400, dragging = false } = {},
): boolean {
  tracker.down(from, pointerType, width, dragging);
  for (const move of moves) tracker.move(move);
  return tracker.up();
}

describe("SwipeTracker", () => {
  it("is done after a swipe to the right past 80 px", () => {
    const tracker = new SwipeTracker();
    expect(
      swipe(tracker, { x: 100, y: 100 }, [
        { x: 120, y: 102 },
        { x: 200, y: 105 },
      ]),
    ).toBe(true);
  });

  it("follows the finger once recognised", () => {
    const tracker = new SwipeTracker();
    tracker.down({ x: 100, y: 100 }, "touch", 400, false);
    expect(tracker.move({ x: 105, y: 100 })).toBe(false);
    expect(tracker.offset).toBe(0);
    expect(tracker.move({ x: 140, y: 102 })).toBe(true);
    expect(tracker.offset).toBe(40);
    expect(tracker.swiping).toBe(true);
  });

  it("springs back after a short swipe", () => {
    const tracker = new SwipeTracker();
    expect(swipe(tracker, { x: 100, y: 100 }, [{ x: 150, y: 100 }])).toBe(false);
    expect(tracker.offset).toBe(0);
  });

  it("uses 30% of a narrow row as the threshold", () => {
    const tracker = new SwipeTracker();
    // 30% of 200 px is 60 px, less than 80 px.
    expect(swipe(tracker, { x: 50, y: 100 }, [{ x: 115, y: 100 }], { width: 200 })).toBe(true);
    tracker.down({ x: 50, y: 100 }, "touch", 1000, false);
    expect(tracker.threshold()).toBe(doneAtPx);
    tracker.down({ x: 50, y: 100 }, "touch", 0, false);
    expect(tracker.threshold()).toBe(doneAtPx);
  });

  it("leaves a vertical scroll alone", () => {
    const tracker = new SwipeTracker();
    tracker.down({ x: 100, y: 100 }, "touch", 400, false);
    expect(tracker.move({ x: 104, y: 130 })).toBe(false);
    // A move to the right after the scroll began is not a swipe either.
    expect(tracker.move({ x: 250, y: 135 })).toBe(false);
    expect(tracker.up()).toBe(false);
  });

  it("needs twice as much horizontal as vertical movement", () => {
    const tracker = new SwipeTracker();
    expect(
      swipe(tracker, { x: 100, y: 100 }, [
        { x: 115, y: 112 },
        { x: 250, y: 112 },
      ]),
    ).toBe(false);
  });

  it("leaves a start at the screen's left edge to the browser", () => {
    const tracker = new SwipeTracker();
    expect(tracker.down({ x: 10, y: 100 }, "touch", 400, false)).toBe(false);
    expect(swipe(tracker, { x: 10, y: 100 }, [{ x: 200, y: 100 }])).toBe(false);
  });

  it("ignores the mouse, and works with a pen", () => {
    const tracker = new SwipeTracker();
    expect(swipe(tracker, { x: 100, y: 100 }, [{ x: 250, y: 100 }], { pointerType: "mouse" })).toBe(
      false,
    );
    expect(swipe(tracker, { x: 100, y: 100 }, [{ x: 250, y: 100 }], { pointerType: "pen" })).toBe(
      true,
    );
  });

  it("is off while a drag runs", () => {
    const tracker = new SwipeTracker();
    expect(swipe(tracker, { x: 100, y: 100 }, [{ x: 250, y: 100 }], { dragging: true })).toBe(
      false,
    );
  });

  it("is not a swipe to the left", () => {
    const tracker = new SwipeTracker();
    expect(swipe(tracker, { x: 300, y: 100 }, [{ x: 100, y: 100 }])).toBe(false);
  });

  it("does nothing after a cancel", () => {
    const tracker = new SwipeTracker();
    tracker.down({ x: 100, y: 100 }, "touch", 400, false);
    tracker.move({ x: 250, y: 100 });
    tracker.cancel();
    expect(tracker.up()).toBe(false);
  });
});
