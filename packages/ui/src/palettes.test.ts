import { describe, expect, it } from "vitest";
import { contrast, DEFAULT_PALETTE_ID, PALETTES, paletteCss } from "./palettes.js";

describe("palettes", () => {
  it("has five palettes with the agreed default", () => {
    expect(PALETTES).toHaveLength(5);
    expect(PALETTES.some(p => p.id === DEFAULT_PALETTE_ID)).toBe(true);
  });

  for (const p of PALETTES) {
    it(`${p.name} meets WCAG AA for text`, () => {
      const t = p.tokens;
      expect(contrast(t.fg, t.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.fg, t.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.muted, t.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.accentInk, t.accent)).toBeGreaterThanOrEqual(4.5);
      // Accent and status colours used as text or icons need at least 3:1 (WCAG 1.4.11 non-text contrast).
      for (const c of [t.accent, t.good, t.warn, t.crit]) expect(contrast(c, t.surface)).toBeGreaterThanOrEqual(3);
    });
  }

  it("emits CSS variables for every palette", () => {
    const css = paletteCss();
    expect(css).toContain(":root {");
    expect(css).toContain(':root[data-palette="systal-light"]');
    expect(css).toContain("--accent-ink:");
  });
});
