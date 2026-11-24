/**
 * SyNECC palettes (catalogue M01.2). Taken from the Stitch design systems.
 * Status colours keep their meaning in every palette; each palette is checked against WCAG 2.1 AA in tests.
 */

export interface Palette {
  id: string;
  name: string;
  mode: "dark" | "light";
  tokens: {
    bg: string;
    surface: string;
    surface2: string;
    fg: string;
    muted: string;
    line: string;
    accent: string;
    accentInk: string;
    accent2: string;
    good: string;
    warn: string;
    crit: string;
  };
}

const darkStatus = { good: "#4edea3", warn: "#ffab00", crit: "#ff5c7a" };

export const PALETTES: readonly Palette[] = [
  { id: "synecc-command-console", name: "SyNECC Command Console", mode: "dark",
    tokens: { bg: "#111318", surface: "#1a1c20", surface2: "#282a2e", fg: "#e2e2e8", muted: "#b9cacb", line: "#3a494b", accent: "#00dbe7", accentInk: "#00363a", accent2: "#b6c4ff", ...darkStatus } },
  { id: "systal-command-center", name: "Systal Command Center", mode: "dark",
    tokens: { bg: "#051424", surface: "#0d1c2d", surface2: "#1c2b3c", fg: "#d4e4fa", muted: "#bbc9cd", line: "#3c494c", accent: "#22d3ee", accentInk: "#00363e", accent2: "#bfc6e0", ...darkStatus } },
  { id: "nexus-command", name: "Nexus Command", mode: "dark",
    tokens: { bg: "#0b1326", surface: "#131b2e", surface2: "#222a3d", fg: "#dae2fd", muted: "#bbc9cd", line: "#3c494c", accent: "#22d3ee", accentInk: "#00363e", accent2: "#4edea3", ...darkStatus } },
  { id: "systal-command", name: "Systal Command", mode: "dark",
    tokens: { bg: "#10131a", surface: "#191c22", surface2: "#272a31", fg: "#e1e2eb", muted: "#b9cacb", line: "#3a494b", accent: "#00dbe7", accentInk: "#00363a", accent2: "#d1bcff", ...darkStatus } },
  { id: "systal-light", name: "Systal Light", mode: "light",
    tokens: { bg: "#f7f9fb", surface: "#ffffff", surface2: "#eceef0", fg: "#191c1e", muted: "#424754", line: "#c2c6d6", accent: "#0058be", accentInk: "#ffffff", accent2: "#505f76", good: "#1b7f4b", warn: "#8a5a00", crit: "#ba1a1a" } }
];

export const DEFAULT_PALETTE_ID = "synecc-command-console";

const cssName = (key: string): string => "--" + key.replace(/[A-Z0-9]/g, c => "-" + c.toLowerCase());

/** CSS for all palettes: default on :root, the others under [data-palette="id"]. */
export function paletteCss(): string {
  return PALETTES.map(p => {
    const selector = p.id === DEFAULT_PALETTE_ID ? ":root" : `:root[data-palette="${p.id}"]`;
    const vars = Object.entries(p.tokens).map(([k, v]) => `  ${cssName(k)}: ${v};`).join("\n");
    return `${selector} {\n${vars}\n  color-scheme: ${p.mode};\n}`;
  }).join("\n");
}

/** WCAG 2.1 relative luminance and contrast ratio. */
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const channel = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
