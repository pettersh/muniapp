import { describe, expect, it, vi } from "vitest";
import { WriteGate, WriteNotAllowedError } from "../../src/db/write-gate.js";

describe("WriteGate", () => {
  it("runs the write when this instance may write", () => {
    const gate = new WriteGate(() => true);
    expect(gate.run(() => 42)).toBe(42);
  });

  it("throws and does not run the write when this instance may not write", () => {
    const gate = new WriteGate(() => false);
    let ran = false;
    expect(() =>
      gate.run(() => {
        ran = true;
      }),
    ).toThrow(WriteNotAllowedError);
    expect(ran).toBe(false);
  });

  it("asks on every write, so losing the lease closes it at once", () => {
    let held = true;
    const gate = new WriteGate(() => held);
    expect(gate.isOpen()).toBe(true);
    held = false;
    expect(gate.isOpen()).toBe(false);
    expect(() => gate.run(() => undefined)).toThrow(WriteNotAllowedError);
  });

  it("is always open with BACKUP_MODE=none", () => {
    expect(WriteGate.alwaysOpen().run(() => "ok")).toBe("ok");
  });

  it("tells the write listener after a write commits, and not after one that fails or is refused", () => {
    const listener = vi.fn();
    const gate = new WriteGate(() => true);
    gate.setWriteListener(listener);
    gate.run(() => 1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(() =>
      gate.run(() => {
        throw new Error("rolled back");
      }),
    ).toThrow("rolled back");
    expect(listener).toHaveBeenCalledTimes(1);
    const closed = new WriteGate(() => false);
    closed.setWriteListener(listener);
    expect(() => closed.run(() => 1)).toThrow(WriteNotAllowedError);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
