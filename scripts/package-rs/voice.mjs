// Step 1 of packaging the Rust release: the voice engine, an archive of its own beside the app, under the same name as
// the Node release's (…-voice.zip or .tar.gz). The Rust server runs the models itself (the `ort` crate, loading
// onnxruntime at run time), so the engine is only onnxruntime's own library for this system, taken from the
// onnxruntime-node package this folder has installed (its Node binding and JavaScript left out).
import fs from "node:fs";
import path from "node:path";
import { OUT, ROOT, WORK, base, run, win } from "../package/common.mjs";

// Answers which engine it is, where its archive is and how big; or nothing when there's no onnxruntime here to take.
export function packVoiceRs() {
  const ortPkg = path.join(ROOT, "node_modules", "onnxruntime-node");
  const bin = path.join(ortPkg, "bin");
  const napi = fs.existsSync(bin) ? fs.readdirSync(bin) : [];
  const from = napi.map((n) => path.join(bin, n, process.platform, process.arch)).find((d) => fs.existsSync(d));
  if (!from) {
    console.warn("No onnxruntime for this system in node_modules/onnxruntime-node: no voice engine archive made.");
    return undefined;
  }
  const VOICE = path.join(WORK, "voice");
  fs.mkdirSync(VOICE, { recursive: true });
  // (The graphics card providers are left out, as for the Node release: huge, and not used.)
  for (const f of fs.readdirSync(from))
    if (!/\.node$/i.test(f) && !/providers_(cuda|tensorrt)/.test(f))
      fs.cpSync(path.join(from, f), path.join(VOICE, f), { recursive: true, dereference: true });
  const ortVersion = JSON.parse(fs.readFileSync(path.join(ortPkg, "package.json"), "utf8")).version;
  const engineId = `ort-${ortVersion}`;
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
  return { engineId, voiceArchive, size: fs.statSync(voiceArchive).size };
}
