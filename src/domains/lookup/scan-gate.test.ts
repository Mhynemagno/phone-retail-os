import { describe, expect, it } from "vitest";
import { createScanGate } from "./scan-gate";

describe("createScanGate", () => {
  it("ignores the camera reading the same code on consecutive frames", () => {
    const gate = createScanGate(1500);
    expect(gate.accept("X", "camera", 0)).toBe(true);
    expect(gate.accept("X", "camera", 500)).toBe(false);
    expect(gate.accept("X", "camera", 2000)).toBe(true);
  });

  it("accepts a different code from the camera immediately", () => {
    const gate = createScanGate(1500);
    gate.accept("X", "camera", 0);
    expect(gate.accept("Y", "camera", 100)).toBe(true);
  });

  it("always accepts deliberate keyboard-scanner repeats", () => {
    const gate = createScanGate(1500);
    expect(gate.accept("X", "keyboard", 0)).toBe(true);
    expect(gate.accept("X", "keyboard", 0)).toBe(true);
  });
});
