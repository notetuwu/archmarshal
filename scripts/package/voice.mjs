// Step 1 of packaging: the voice engine, an archive of its own beside the app.
import fs from "node:fs";
import path from "node:path";
import { OUT, WORK, base, install, run, versionOf, win } from "./common.mjs";

// 1. The voice engine, an archive of its own: a folder "voice" with the packages, two small modules that hand them on
// (server/voice/ loads those, so the packages are found beside them), and which engine it is.
// Answers which engine it is, and where its archive is.
export function packVoice() {
  const VOICE = path.join(WORK, "voice");
  fs.mkdirSync(VOICE);
  install(VOICE, ["@huggingface/transformers"]);
  // transformers.js loads sharp (pictures) as it starts, but voice input never uses it: a stand-in instead of its 30 MB.
  fs.rmSync(path.join(VOICE, "node_modules", "@img"), { recursive: true, force: true });
  fs.rmSync(path.join(VOICE, "node_modules", "sharp"), { recursive: true, force: true });
  fs.mkdirSync(path.join(VOICE, "node_modules", "sharp"));
  fs.writeFileSync(
    path.join(VOICE, "node_modules", "sharp", "package.json"),
    JSON.stringify({ name: "sharp", version: "0.0.0-archmarshal", main: "index.js" }),
  );
  fs.writeFileSync(
    path.join(VOICE, "node_modules", "sharp", "index.js"),
    'module.exports = () => { throw new Error("Archmarshal\'s voice engine has no picture support."); };\n',
  );
  fs.writeFileSync(path.join(VOICE, "transformers.mjs"), 'export * from "@huggingface/transformers";\n');
  fs.writeFileSync(path.join(VOICE, "ort.mjs"), 'import ort from "onnxruntime-node";\nexport default ort;\n');
  const engineId = `transformers-${versionOf("@huggingface/transformers")}-ort-${JSON.parse(fs.readFileSync(path.join(VOICE, "node_modules/onnxruntime-node/package.json"), "utf8")).version}`;
  fs.writeFileSync(path.join(VOICE, "engine.json"), JSON.stringify({ id: engineId }));
  const voiceArchive = path.join(OUT, `${base}-voice.${win ? "zip" : "tar.gz"}`);
  // (Windows' own tar writes zips, and unlike Compress-Archive it doesn't stumble over many files.)
  if (win)
    run(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"), [
      "-a",
      "-cf",
      voiceArchive,
      "-C",
      WORK,
      "voice",
    ]);
  else run("tar", ["-czf", voiceArchive, "-C", WORK, "voice"]);
  return { engineId, voiceArchive };
}
