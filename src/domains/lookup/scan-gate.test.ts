import { describe, expect, it } from "vitest";
import { createScanGate } from "./scan-gate";

describe("createScanGate", () => {
  it("ignores the camera reading the same code on consecutive frames", () => {
    const gate = createScanGate(1500);
    expect(gate.accept("X", "camera", 0)).toBe(true);
    expect(gate.accept("X", "camera", 500)).toBe(false);
    expect(gate.accept("X", "camera", 2000)).toBe(true);
  });

  it("counts a barcode held in front of the camera once, however long it stays", () => {
    const gate = createScanGate(1500);
    const accepted = [0, 550, 1100, 1650, 2200, 2750].filter((t) => gate.accept("X", "camera", t));
    expect(accepted).toEqual([0]);
  });

  it("counts it again after it has been out of view for the window", () => {
    const gate = createScanGate(1500);
    gate.accept("X", "camera", 0);
    gate.accept("X", "camera", 500);
    expect(gate.accept("X", "camera", 2100)).toBe(true);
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
