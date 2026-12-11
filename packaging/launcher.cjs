// The program itself (Archmarshal.exe, archmarshal): a copy of Node with only this in it (a "single executable
// application", see scripts/package.mjs). Everything else is in the app folder beside it (macOS: in the bundle's
// Resources), which this hands over to: its start.cjs, loaded from disk like any module.
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");

const home = path.dirname(process.execPath);
const app = [path.join(home, "app"), path.join(home, "..", "Resources", "app")].find((d) => fs.existsSync(path.join(d, "start.cjs")));
if (!app) throw new Error(`Archmarshal's app folder is missing next to ${process.execPath}. Install it again.`);
createRequire(path.join(app, "start.cjs"))("./start.cjs");
