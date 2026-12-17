// How conversation mode hears: the voice activity model worked out in plain code (src/voice/vad.ts) against what the
// published model says, the microphone's listener (src/voice/listen.ts) with it on sounds that aren't talk and on a
// voice-like sound, and how much of the room the server's last pass keeps around what was said (server/voice.ts).
// Run: npx tsx tests/voice-hearing.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let failed = 0;
const ok = (name: string, cond: boolean, more = "") => {
  if (!cond) {
    failed++;
    console.log(`WRONG ${name}${more ? `: ${more}` : ""}`);
  }
};

// The page's world, as much of it as listen.ts touches: no server (a recording that hears no words).
const g = globalThis as any;
g.window = g;
g.localStorage = { getItem: () => null, setItem() {} };
let rec = 0;
g.fetch = async (u: string) =>
  new Response(
    JSON.stringify(
      String(u).endsWith("/start") ? { id: `r${++rec}` } : String(u).endsWith("/stop") ? { text: "" } : {},
    ),
  );
g.EventSource = class {
  onmessage = null;
  close() {}
};
process.env.PORTAL_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "hearing-"));

const { Vad, VAD_NUMBERS, fromHalf } = await import("../src/voice/vad");
const { Listener } = await import("../src/voice/listen");
const { speechFrames } = await import("../server/voice");

// ---- The model's numbers ----
const half = (...v: number[]) => fromHalf(Uint16Array.from(v).buffer);
ok(
  "half floats",
  JSON.stringify([...half(0x3c00, 0xc000, 0x7bff, 0x0001, 0x0000, 0x3555)].map((x) => +x.toPrecision(5))) ===
    JSON.stringify([1, -2, 65504, 5.9605e-8, 0, 0.33325]),
);
const file = fs.readFileSync(path.join(import.meta.dirname, "../public/voice/silero-vad-16k.f16"));
const numbers = fromHalf(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
ok("the file has the model's numbers", numbers.length === VAD_NUMBERS, `${numbers.length}`);

// ---- Sounds ----
const R = 16000;
/** Vowels: glottal pulses (120 Hz, wandering) through three formants, four syllables a second. */
function vowels(secs: number) {
  const x = new Float32Array(R * secs);
  let ph = 0;
  const F = [
    [730, 1090, 2440],
    [270, 2290, 3010],
    [300, 870, 2240],
    [530, 1840, 2480],
  ];
  const st: number[][] = F[0].map(() => [0, 0]);
  for (let i = 0; i < x.length; i++) {
    const t = i / R,
      f0 = 120 + 20 * Math.sin(2 * Math.PI * 1.3 * t),
      syl = Math.floor(t * 4) % 4,
      env = Math.max(0, Math.sin(Math.PI * ((t * 4) % 1)));
    ph += f0 / R;
    let src = 0;
    if (ph >= 1) {
      ph -= 1;
      src = 1;
    }
    let y = 0;
    F[syl].forEach((f, k) => {
      const bw = 80 + k * 40,
        r = Math.exp((-Math.PI * bw) / R),
        c = 2 * r * Math.cos((2 * Math.PI * f) / R);
      const o = src + c * st[k][0] - r * r * st[k][1];
      st[k][1] = st[k][0];
      st[k][0] = o;
      y += o / (k + 1);
    });
    x[i] = 0.05 * env * y;
  }
  return x;
}
let seed = 1;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
/** The room: quiet noise. */
const room = (secs: number) => Float32Array.from({ length: R * secs }, () => rnd() * 0.0005);
/** Typing: sharp clicks with a short ring, eight a second, over the room. */
function typing(secs: number) {
  const x = room(secs);
  for (let at = 0; at < x.length; at += Math.round(R / 8 + rnd() * 600))
    for (let i = 0; i < 400 && at + i < x.length; i++)
      x[at + i] += 0.25 * Math.exp(-i / 40) * (rnd() * 0.6 + Math.sin((2 * Math.PI * 900 * i) / R));
  return x;
}
const join = (...xs: Float32Array[]) => {
  const all = new Float32Array(xs.reduce((a, x) => a + x.length, 0));
  let at = 0;
  for (const x of xs) {
    all.set(x, at);
    at += x.length;
  }
  return all;
};

// ---- The model, as the published one says (onnxruntime on silero_vad.onnx, the same 2 s of vowels) ----
const REF = [
  0.7432, 0.9178, 0.699, 0.5497, 0.5097, 0.3567, 0.7951, 0.9257, 0.9871, 0.9966, 0.9981, 0.9983, 0.9971, 0.9971, 0.9986,
  0.997, 0.9903, 0.9892, 0.9718, 0.9417, 0.9102, 0.9524, 0.9789, 0.9288, 0.8735, 0.6835, 0.8402, 0.857, 0.9059, 0.9185,
  0.9879, 0.9668, 0.9058, 0.8171, 0.7167, 0.3492, 0.4501, 0.5985, 0.8849, 0.8858, 0.9367, 0.8969, 0.9076, 0.9169,
  0.9345, 0.9648, 0.9221, 0.6909, 0.7034, 0.4584, 0.3075, 0.2581, 0.3444, 0.4302, 0.5542, 0.4877, 0.4288, 0.4056,
  0.2658, 0.2981, 0.4368, 0.4889,
];
{
  const v = new Vad(numbers),
    x = vowels(2),
    got: number[] = [];
  for (let i = 0; i + 512 <= x.length; i += 512) got.push(v.step(x.subarray(i, i + 512)));
  const most = Math.max(...got.map((p, i) => Math.abs(p - REF[i])));
  ok(
    "the model in plain code says what the published one says",
    got.length === REF.length && most < 0.01,
    `off by ${most.toFixed(4)}`,
  );
  v.reset();
  const quiet: number[] = [];
  const r = room(2);
  for (let i = 0; i + 512 <= r.length; i += 512) quiet.push(v.step(r.subarray(i, i + 512)));
  ok("the room isn't speech", Math.max(...quiet) < 0.2, Math.max(...quiet).toFixed(2));
  v.reset();
  const t = typing(3),
    clicks: number[] = [];
  for (let i = 0; i + 512 <= t.length; i += 512) clicks.push(v.step(t.subarray(i, i + 512)));
  ok(
    "typing isn't speech",
    clicks.filter((p) => p >= 0.5).length <= 2,
    clicks.filter((p) => p >= 0.5).length + " pieces",
  );
}

// ---- The listener ----
/** What the listener does with this sound (16 kHz), and when (seconds); `model`: with the voice activity model. */
async function hear(x: Float32Array, { model = true, strict = false } = {}) {
  const evs: { ev: string; t: number; from?: number }[] = [];
  const l: any = new Listener(
    {
      state() {},
      level() {},
      text() {},
      sure() {
        evs.push({ ev: "sure", t: l.at });
      },
      start() {
        evs.push({ ev: "start", t: l.at, from: (l.n - l.utt.pending.length) / 50 });
      },
      nothing() {
        evs.push({ ev: "nothing", t: l.at });
      },
      wrapping(on: boolean) {
        if (on) evs.push({ ev: "end", t: l.at });
      },
      said() {},
    },
    { strict: () => strict, deaf: () => false, echo: () => false },
  );
  if (model) l.vad = new Vad(numbers);
  const pcm = Int16Array.from(x, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32767))));
  for (let i = 0; i < pcm.length; i += 640) {
    l.take(pcm.subarray(i, i + 640));
    await new Promise((r) => setImmediate(r));
  }
  l.close();
  return evs;
}
{
  for (const strict of [false, true]) {
    const evs = await hear(join(room(2), typing(6)), { strict });
    ok(
      `typing doesn't start a recording${strict ? " while a reply is spoken" : ""}`,
      !evs.some((e) => e.ev === "start"),
      JSON.stringify(evs),
    );
  }
  // (Without the model, the plain rule still hears a voice.)
  const plain = (await hear(join(room(2), vowels(2), room(3)), { model: false })).find((e) => e.ev === "start");
  ok("without the model, the plain rule", !!plain && plain.t >= 2 && plain.t - 2 <= 0.4, JSON.stringify(plain));
  for (const strict of [false, true]) {
    const evs = await hear(join(room(2), vowels(2), room(3)), { strict }),
      s = evs.find((e) => e.ev === "start");
    ok(
      `a voice starts one at once${strict ? " while a reply is spoken" : ""}`,
      !!s && s.t >= 2 && s.t - 2 <= (strict ? 0.3 : 0.25),
      JSON.stringify(evs),
    );
    ok("with its beginning in it", !!s && s.from! <= 2);
  }
  // Something short ("Wait.") is heard out by the recogniser when it ends, not dropped before its words come.
  const short = await hear(join(room(2), vowels(0.5), room(2)));
  ok(
    "a short thing said is heard out",
    short.some((e) => e.ev === "end") &&
      !short.some((e) => e.ev === "nothing" && e.t < (short.find((x) => x.ev === "end")?.t ?? 0)),
    JSON.stringify(short),
  );
  // Typing on after talking doesn't keep the recording open: it ends as when it's quiet.
  const quiet = await hear(join(room(2), vowels(1.5), room(4))),
    typed = await hear(join(room(2), vowels(1.5), typing(4)));
  const over = (evs: { ev: string; t: number }[]) =>
    evs.find((e) => e.ev === "nothing" || e.ev === "end")?.t ?? Infinity;
  ok(
    "typing after talking doesn't keep it open",
    Math.abs(over(typed) - over(quiet)) < 0.3 && over(typed) < 5,
    `${over(quiet)} ${over(typed)}`,
  );
}

// ---- The server's last pass: how much is kept around what was said ----
{
  // 20 frames of room, a soft "yo" (6 frames), 8 frames of pause, the rest loud (30 frames), the room again.
  const loud = [
    ...Array(20).fill(0.0003),
    ...Array(6).fill(0.004),
    ...Array(8).fill(0.0003),
    ...Array(30).fill(0.05),
    ...Array(40).fill(0.0003),
  ];
  ok("speech by its level", JSON.stringify(speechFrames(loud, 0, loud.length, 0.0125)) === "[34,63]");
  ok(
    "a soft first word next to it is kept",
    JSON.stringify(speechFrames(loud, 0, loud.length, 0.0125, 0.003)) === "[20,63]",
  );
  ok(
    "the room is not",
    JSON.stringify(speechFrames(loud, 0, loud.length, 0.0125, 0.0001 * 9)) === "[20,63]" &&
      speechFrames(loud, 0, 20, 0.0125, 0.003) === null,
  );
  const far = [...Array(6).fill(0.004), ...Array(20).fill(0.0003), ...Array(30).fill(0.05)];
  ok("a sound far before isn't", JSON.stringify(speechFrames(far, 0, far.length, 0.0125, 0.003)) === "[26,55]");
}

console.log(failed ? `${failed} wrong` : "all right");
process.exit(failed ? 1 : 0);
