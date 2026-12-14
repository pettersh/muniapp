import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

/**
 * The swipe to the right on a task row that adds it to My Day or removes it (feature 5 MD-01,
 * FR-001, research R9). Built on pointer events, without a gesture library:
 *
 * - touch and pen only; a start within 24 px of the screen's left edge is left to the browser's own
 *   "back" swipe;
 * - recognised once the pointer has moved more than 10 px to the right, and twice as far
 *   horizontally as vertically; a vertical move first is a scroll, and ends the swipe;
 * - done when released past 30% of the row's width or 80 px, whichever is smaller; anything less
 *   springs back;
 * - off while a dnd-kit drag runs.
 *
 * The menu and the task page do the same, for anyone who does not swipe (FR-005, WCAG 2.5.1).
 */

export const edgeGuardPx = 24;
export const recogniseAfterPx = 10;
export const doneAtPx = 80;
export const doneAtShare = 0.3;

export interface SwipePoint {
  x: number;
  y: number;
}

type State = "idle" | "pending" | "swiping" | "ignored";

/** The recognition alone, without React or the DOM, so it can be tested with plain numbers. */
export class SwipeTracker {
  private state: State = "idle";
  private start: SwipePoint = { x: 0, y: 0 };
  private width = 0;
  /** How far the row follows the finger, in px; 0 unless a swipe is recognised. */
  offset = 0;

  /** A pointer went down. Returns whether the tracker follows it. */
  down(point: SwipePoint, pointerType: string, rowWidth: number, dragging: boolean): boolean {
    this.offset = 0;
    const accepted =
      (pointerType === "touch" || pointerType === "pen") && point.x >= edgeGuardPx && !dragging;
    this.state = accepted ? "pending" : "ignored";
    this.start = point;
    this.width = rowWidth;
    return accepted;
  }

  /** The pointer moved. Returns whether a swipe is under way. */
  move(point: SwipePoint): boolean {
    if (this.state === "idle" || this.state === "ignored") return false;
    const dx = point.x - this.start.x;
    const dy = Math.abs(point.y - this.start.y);
    if (this.state === "pending") {
      if (dx > recogniseAfterPx && dx >= 2 * dy) this.state = "swiping";
      else if (dy > recogniseAfterPx || dx < -recogniseAfterPx) {
        // A scroll, or a move to the left: not a swipe.
        this.state = "ignored";
        return false;
      } else return false;
    }
    this.offset = Math.max(0, dx);
    return true;
  }

  /** The pointer went up. Returns whether the swipe is done. */
  up(): boolean {
    const done = this.state === "swiping" && this.offset >= this.threshold();
    this.cancel();
    return done;
  }

  cancel(): void {
    this.state = "idle";
    this.offset = 0;
  }

  get swiping(): boolean {
    return this.state === "swiping";
  }

  threshold(): number {
    // A row with no width yet (not laid out) uses the fixed distance.
    return this.width > 0 ? Math.min(this.width * doneAtShare, doneAtPx) : doneAtPx;
  }
}

/** Whether a dnd-kit drag is running somewhere on the page. */
function dragRunning(): boolean {
  return document.querySelector("[data-dragging]") !== null;
}

/**
 * The swipe for one row: pointer handlers for the row, how far it is moved, and whether a click
 * that ends a swipe must be swallowed, so it does not open the task.
 */
export function useSwipe(enabled: boolean, onSwipe: () => void) {
  const tracker = useRef(new SwipeTracker());
  const swallowClick = useRef(false);
  const [offset, setOffset] = useState(0);
  const [ready, setReady] = useState(false);

  const handlers = enabled
    ? {
        onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
          swallowClick.current = false;
          const width = event.currentTarget.getBoundingClientRect().width;
          tracker.current.down(
            { x: event.clientX, y: event.clientY },
            event.pointerType,
            width,
            dragRunning(),
          );
        },
        onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
          const wasSwiping = tracker.current.swiping;
          if (!tracker.current.move({ x: event.clientX, y: event.clientY })) return;
          if (!wasSwiping) event.currentTarget.setPointerCapture?.(event.pointerId);
          setOffset(tracker.current.offset);
          setReady(tracker.current.offset >= tracker.current.threshold());
        },
        onPointerUp: () => {
          const swiped = tracker.current.swiping;
          const done = tracker.current.up();
          setOffset(0);
          setReady(false);
          if (swiped) swallowClick.current = true;
          if (done) {
            onSwipe();
            navigator.vibrate?.(10);
          }
        },
        onPointerCancel: () => {
          tracker.current.cancel();
          setOffset(0);
          setReady(false);
        },
        onClickCapture: (event: React.MouseEvent) => {
          if (!swallowClick.current) return;
          swallowClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        },
      }
    : {};

  return { offset, ready, handlers };
}
