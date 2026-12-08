import assert from "node:assert";
import { ratio, ensure, a11y } from "./contrast.js";
assert(ratio("#000000", "#ffffff") > 20.9);
const bg = "#25272b";
const out = ensure("#6b6f76", [bg], "#e6e6e6");
assert(ratio(out, bg) >= 4.5, "nudged color passes");
assert.equal(ensure("#e6e6e6", [bg], "#ffffff"), "#e6e6e6"); // already fine: untouched
assert.equal(ensure("red", [bg], "#fff"), "red");            // non-hex passes through
const t = a11y({ popover: bg, selected: "#33363b", hover: "#2d3035", foreground: "#e6e6e6", muted: "#777777", dim: "#555555", blocked: "#c0392b", working: "#b8860b", idle: "#666666", ansi1: "#aa0000", ansi2: "#00aa00" });
for (const k of ["muted", "dim", "blocked", "working"]) for (const b of [t.popover, t.selected, t.hover]) assert(ratio(t[k], b) >= 4.5, k);
console.log("ok");
