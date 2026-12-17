// Tries voice input against a running copy of the server: sends a WAV file (16 kHz, mono, 16-bit) the way the page
// does, in quarter seconds at the pace it was spoken, with each engine, and says what came back and how long stopping took.
//   node scripts/test-voice.mjs <port> <file.wav> [whisper|parakeet ...]
import fs from "node:fs";

const [port, file, ...engines] = process.argv.slice(2);
const base = `http://127.0.0.1:${port}/api/voice`;
const wav = fs.readFileSync(file),
  pcm = wav.subarray(44);
const step = (16000 * 2) / 4; // a quarter second of samples, in bytes

for (const engine of engines.length ? engines : ["whisper", "parakeet"]) {
  const set = await fetch(`${base}/engine`, { method: "PUT", body: JSON.stringify({ engine }) });
  if (!set.ok) {
    console.log(engine, "can't be used:", (await set.json()).error);
    continue;
  }
  // (Warmed first, as the page does when the pointer is on the microphone, so the model's loading isn't counted.)
  await fetch(`${base}/warm`);
  for (let i = 0; i < 600 && !(await (await fetch(base)).json()).ready; i++)
    await new Promise((r) => setTimeout(r, 200));
  const { id } = await (await fetch(`${base}/start`, { method: "POST" })).json();
  const t0 = Date.now();
  for (let at = 0; at < pcm.length; at += step) {
    await fetch(`${base}/${id}/audio`, { method: "POST", body: pcm.subarray(at, at + step) });
    const due = t0 + ((at + step) / step) * 250;
    if (due > Date.now()) await new Promise((r) => setTimeout(r, due - Date.now()));
  }
  const s0 = Date.now();
  const r = await (await fetch(`${base}/${id}/stop`, { method: "POST" })).json();
  console.log(`\n${engine} (stopping took ${Date.now() - s0} ms):\n${r.text}`);
}
