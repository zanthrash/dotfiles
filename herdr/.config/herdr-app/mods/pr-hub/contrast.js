// WCAG contrast helpers. Theme colors vary, so text colors are nudged toward the foreground until they pass AA (4.5:1).
// Pure (no herdr imports); test-contrast.mjs runs under node. Non-#rrggbb colors pass through untouched.
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const hex = (v) => "#" + v.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("");
const lum = (c) => { const [r, g, b] = rgb(c).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
export const mix = (a, b, k) => (HEX.test(a) && HEX.test(b) ? hex(rgb(a).map((x, i) => x + (rgb(b)[i] - x) * k)) : a);

// fg nudged toward `toward` until it passes `min` on every bg.
export function ensure(fg, bgs, toward, min = 4.5) {
  const ok = (c) => bgs.every((b) => !HEX.test(b) || ratio(c, b) >= min);
  if (!HEX.test(fg) || ok(fg)) return fg;
  for (const end of [toward, lum(bgs[0]) < 0.5 ? "#ffffff" : "#000000"]) {
    if (!HEX.test(end)) continue;
    for (let k = 0.1; k <= 1.001; k += 0.1) { const c = mix(fg, end, k); if (ok(c)) return c; }
  }
  return fg;
}

// Theme copy whose text colors are readable on the list backgrounds.
export function a11y(t) {
  const bgs = [t.popover, t.selected, t.hover].filter((c) => HEX.test(c));
  if (!bgs.length) return t;
  const f = (c) => ensure(c, bgs, t.foreground);
  // dim is for secondary text, not decoration: it must pass too
  return { ...t, muted: f(t.muted), dim: f(t.dim), blocked: f(t.blocked), working: f(t.working), idle: f(t.idle), ansi1: f(t.ansi1), ansi2: f(t.ansi2) };
}
