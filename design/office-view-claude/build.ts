// Makes index.html, the office's examples: one page that opens by itself (it only links the kit beside it), with the
// app's own drawing code and styles inside, so it shows what the app draws. Run it again after changing those:
//   npx tsx design/office-view-claude/build.ts
import fs from "node:fs";
import path from "node:path";
import { buildSync } from "esbuild";

const here = import.meta.dirname, root = path.join(here, "../..");
const js = buildSync({ entryPoints: [path.join(here, "examples.ts")], bundle: true, write: false, format: "iife", target: "es2022", charset: "utf8" }).outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const css = fs.readFileSync(path.join(root, "src/projects/office.css"), "utf8").replace(/\r\n/g, "\n");
fs.writeFileSync(path.join(here, "index.html"), `<!doctype html>
<!-- Made by build.ts from examples.ts and the app's own office code: change those and run it again, not this file. -->
<html lang="en" data-scheme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Office examples</title>
<link rel="stylesheet" href="../../kit/kit.css">
<style>
${css}
/* ---- Only this page's own ---- */
#root { display: flex; flex-direction: column; }
.ex-bar { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; padding: 12px 16px; border-bottom: 1px solid var(--line); background: var(--sidebar); }
.ex-bar .seg { flex-wrap: wrap; }
.ex-width { display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: .9em; }
.ex-width input { width: 150px; }
.ex-width span { width: 4em; font-variant-numeric: tabular-nums; }
.ex-say { flex: none; margin: 0; padding: 10px 16px; color: var(--muted); }
.ex-stage { flex: 1; min-height: 0; display: flex; padding: 0 16px 16px; }
#pane { flex: none; max-width: 100%; border: 1px solid var(--line); border-radius: var(--radius); background: var(--sidebar); overflow: hidden; }
#pane.all { flex: 1; }
#pane.all .of-rooms { grid-template-columns: repeat(auto-fill, 300px); gap: 12px; justify-content: center; }
</style>
</head>
<body>
<div id="root">
  <div class="ex-bar">
    <div class="seg" id="scenes"></div>
    <div class="seg"><button type="button" data-style="pixel">Pixel art</button><button type="button" data-style="neon">Neon</button></div>
    <label class="ex-width" id="width-box">Side bar <input type="range" id="width" min="170" max="520" value="300"><span id="width-say">300 px</span></label>
  </div>
  <p class="ex-say" id="say"></p>
  <div class="ex-stage"><div class="of pixel" id="pane"><div class="of-head" id="head"></div><div class="of-floor"><div class="of-rooms" id="floor"></div></div></div></div>
</div>
<div class="of-tip" id="tip" hidden></div>
<div class="of-card" id="card" role="dialog" aria-label="Chat" hidden></div>
<script>
${js}</script>
</body>
</html>
`);
console.log("index.html made");
