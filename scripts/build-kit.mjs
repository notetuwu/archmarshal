// Builds kit/kit.css, the one stylesheet apps copy, from its parts in kit/parts (in the order of their numbers).
// Run: npm run kit. Edit the parts, never kit/kit.css itself; then copy kit/kit.css into the apps (see CLAUDE.md).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const kit = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "kit");
const parts = fs
  .readdirSync(path.join(kit, "parts"))
  .filter((name) => name.endsWith(".css"))
  .sort();
const text = parts.map((name) =>
  fs
    .readFileSync(path.join(kit, "parts", name), "utf8")
    .replace(/\r\n/g, "\n")
    .trimEnd(),
);
const out = text.join("\n\n") + "\n";
const target = path.join(kit, "kit.css");
const before = fs.existsSync(target) ? fs.readFileSync(target, "utf8").replace(/\r\n/g, "\n") : "";
if (process.argv.includes("--check")) {
  if (before !== out) {
    console.error("kit/kit.css is out of date with kit/parts: run npm run kit");
    process.exit(1);
  }
} else {
  fs.writeFileSync(target, out);
  console.log(
    `kit/kit.css: ${parts.length} parts, ${out.split("\n").length - 1} lines${before === out ? " (unchanged)" : ""}`,
  );
}
