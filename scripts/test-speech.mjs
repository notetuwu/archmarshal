// Tries reading aloud against a running copy of the server: has a few sentences said with each voice given, writes the
// sound to WAV files in a folder, and says how long each took, how long it lasts and how loud it is (nobody has to
// listen to see it works; to hear it, play the files).
//   node scripts/test-speech.mjs <port> <folder> [F1 M1 bm_george ...]   (Kokoro's voices read the English line only:
//   the German one goes to the German voice picked in Settings, which the output names)
import fs from "node:fs";
import path from "node:path";

const [port, folder, ...voices] = process.argv.slice(2);
const base = `http://127.0.0.1:${port}/api/voice`;
const SAY = [
  ["en", "Hello! This is a sentence read aloud on this computer, without the internet."],
  ["de", "Guten Abend! Das ist ein deutscher Satz, um zu hören, wie die Stimme klingt."],
];
fs.mkdirSync(folder, { recursive: true });
const state = await (await fetch(`${base}/speech`)).json();
if (!state.ready) {
  console.log("Reading aloud isn't set up: download it under Settings → Voice first.");
  process.exit(1);
}
for (const voice of voices.length ? voices : ["F1", "M1", ...(state.kokoro?.installed ? ["bm_george"] : [])]) {
  for (const [lang, text] of SAY) {
    const t = Date.now();
    const r = await fetch(`${base}/speak`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice, lang }),
    });
    if (!r.ok) {
      console.log(voice, lang, "failed:", (await r.json()).error);
      continue;
    }
    const b = Buffer.from(await r.arrayBuffer()),
      rate = b.readUInt32LE(24),
      n = (b.length - 44) / 2;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = b.readInt16LE(44 + i * 2) / 32768;
      sum += v * v;
    }
    const file = path.join(folder, `${voice}-${lang}.wav`);
    fs.writeFileSync(file, b);
    console.log(
      `${voice} ${lang} (said by ${r.headers.get("x-speech-voice")}): ${(n / rate).toFixed(1)} s of sound in ${Date.now() - t} ms (loudness ${Math.sqrt(sum / n).toFixed(3)}) → ${file}`,
    );
  }
}
