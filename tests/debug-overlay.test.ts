import { expect, it } from "vitest";
import { DEBUG_OVERLAY_SCRIPT } from "@/lib/debug-overlay";

// The overlay must run on browsers that cannot run the app, and a typo in it fails silently on the
// tablet. Guard: it is valid JavaScript, and it avoids syntax newer than ES5.
it("the debug overlay is valid script without modern syntax", () => {
  expect(() => new Function(DEBUG_OVERLAY_SCRIPT)).not.toThrow();
  const code = DEBUG_OVERLAY_SCRIPT.replace(/'(?:[^'\\]|\\.)*'/g, "''"); // ignore string contents (the probes)
  expect(code).not.toMatch(/=>|\b(?:let|const|class|async|await)\b|`|\?\.|\?\?/);
});
