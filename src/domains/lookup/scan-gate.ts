export type ScanSource = "camera" | "keyboard";

/**
 * Cameras decode the same barcode on many consecutive frames; count it once while it stays in view.
 * Keyboard-wedge scanners only send when the trigger is pulled, so every keyboard scan counts
 * (deliberately scanning the same SKU three times adds three units).
 */
export function createScanGate(windowMs = 1500) {
  let last: { code: string; at: number } | null = null;
  return {
    accept(code: string, source: ScanSource, now: number = Date.now()): boolean {
      if (source === "keyboard") return true;
      const repeat = last !== null && last.code === code && now - last.at < windowMs;
      last = { code, at: now }; // sliding: a code must leave view for the whole window before it counts again
      return !repeat;
    },
  };
}
