// A trial for the palette's pure parts (run: npx tsx scripts/test-palette.mjs). Builds synthetic pictures and checks
// what paletteFromPixels and the contrast helpers make of them.
import {
  contrast,
  fixColors,
  contrastReport,
  paletteFromPixels,
  enforceAccentInk,
  mixHex,
  hexToRgb,
} from "../src/palette/index.ts";

let fails = 0;
const ok = (cond, what) => {
  if (!cond) {
    fails++;
    console.log("FAIL:", what);
  }
};

/** A picture from bands: each band is [r,g,b] filling a slice of the width. */
function picture(bands, w = 200, h = 100) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = bands[Math.floor((x / w) * bands.length)];
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  return { data, w, h };
}

// A dark picture: near-black with a strong red patch.
{
  const { data, w, h } = picture([
    [10, 12, 16],
    [10, 12, 16],
    [10, 12, 16],
    [200, 30, 40],
  ]);
  const { colors, scheme } = paletteFromPixels(data, w, h);
  ok(scheme === "dark", "dark picture reads dark");
  const report = contrastReport(colors);
  for (const r of report) ok(r.ok, `dark picture passes "${r.label}" (${r.ratio.toFixed(2)} < ${r.need})`);
  ok(
    hexToRgb(colors.accent)[0] > hexToRgb(colors.accent)[1] + 30 || colors.accent !== "#7aa2f7",
    "accent has some life of its own",
  );
  console.log("dark picture:", JSON.stringify(colors));
}

// A light picture: paper with a green stripe.
{
  const { data, w, h } = picture([
    [235, 232, 226],
    [235, 232, 226],
    [70, 150, 90],
    [235, 232, 226],
  ]);
  const { colors, scheme } = paletteFromPixels(data, w, h);
  ok(scheme === "light", "light picture reads light");
  for (const r of contrastReport(colors))
    ok(r.ok, `light picture passes "${r.label}" (${r.ratio.toFixed(2)} < ${r.need})`);
  console.log("light picture:", JSON.stringify(colors));
}

// A mid-grey picture: no liveliness anywhere — the accent falls back, everything else still passes.
{
  const { data, w, h } = picture([[128, 128, 128]]);
  const { colors, scheme } = paletteFromPixels(data, w, h);
  for (const r of contrastReport(colors)) ok(r.ok, `grey picture passes "${r.label}"`);
  ok(scheme === "dark" || scheme === "light", "grey picture picks a scheme");
  console.log("grey picture:", scheme, JSON.stringify(colors));
}

// A single pixel (the smallest picture there is).
{
  const { data, w, h } = picture([[30, 60, 200]]);
  const { colors, scheme } = paletteFromPixels(data, 1, 1);
  ok(!!scheme, "one pixel picks a scheme");
  for (const r of contrastReport(colors)) ok(r.ok, `one pixel passes "${r.label}"`);
}

// fixColors rescues a deliberately awful theme.
{
  const awful = {
    bg: "#777777",
    sidebar: "#777777",
    panel: "#808080",
    field: "#808080",
    ink: "#8a8a8a",
    muted: "#909090",
    line: "#888888",
    accent: "#888888",
    accentInk: "#888888",
    ok: "#888888",
    warn: "#888888",
  };
  const fixed = fixColors(awful, "dark");
  for (const r of contrastReport(fixed))
    ok(r.ok, `fixed theme passes "${r.label}" (${r.ratio.toFixed(2)} < ${r.need})`);
  console.log("fixed awful theme:", JSON.stringify(fixed));
}

// enforceAccentInk on a mid accent: it moves the accent until white or near-black reads 4.5:1.
{
  const c = {
    bg: "#101010",
    sidebar: "#101010",
    panel: "#181818",
    field: "#181818",
    ink: "#eee",
    muted: "#aaa",
    line: "#333",
    accent: "#887733",
    accentInk: "",
    ok: "#6cc890",
    warn: "#e6a640",
  };
  const ink = enforceAccentInk(c);
  ok(ink === "#ffffff" || ink === "#141210", "accentInk is white or near-black");
  ok(
    Math.max(contrast("#ffffff", c.accent), contrast("#141210", c.accent)) >= 4.5,
    `accent moved so text on it passes (worst ${Math.max(contrast("#ffffff", c.accent), contrast("#141210", c.accent)).toFixed(2)})`,
  );
}

// mixHex's ends.
ok(mixHex("#000000", "#ffffff", 0) === "#000000" && mixHex("#000000", "#ffffff", 1) === "#ffffff", "mixHex's ends");
ok(
  mixHex("#000000", "#ffffff", 0.5) === "#808080" || mixHex("#000000", "#ffffff", 0.5) === "#7f7f7f",
  "mixHex halfway is mid grey",
);

console.log(fails === 0 ? "all palette tests pass" : `${fails} FAILURES`);
process.exit(fails === 0 ? 0 : 1);
