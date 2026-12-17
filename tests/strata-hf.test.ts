// Getting a build from Hugging Face (server/strata-hf.ts) against a stand-in on this computer: which files of a
// repository are listed, a download that broke off going on from where it stopped (Range), the speed limit holding,
// and a cancel leaving the part to go on from. Run: npx tsx tests/strata-hf.test.ts
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "strata-hf-"));
const SIZE = 3 * 1024 * 1024,
  body = Buffer.alloc(SIZE, 7);
for (let i = 0; i < SIZE; i += 4096) body[i] = (i / 4096) & 255;
let ranges: string[] = [],
  cutAt = 0;
const server = http.createServer((req, res) => {
  const url = req.url || "";
  if (url.startsWith("/api/models/me/Qwen4-35B-A3B-Test-GGUF/tree/main")) {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(
      JSON.stringify([
        { type: "file", path: "README.md", size: 900 },
        { type: "file", path: "Qwen4-35B-A3B-Test-Q4_K_M.gguf", size: 36e9 },
        { type: "file", path: "Qwen4-35B-A3B-Test-IQ3_M.gguf", size: 27.7e9 },
        { type: "file", path: "Qwen4-35B-A3B-Test-BF16.gguf", size: 111e9 },
        { type: "file", path: "mmproj-Qwen4-35B-A3B-Test-BF16.gguf", size: 0.9e9 },
        { type: "file", path: "mtp-Qwen4-35B-A3B-Test-Q8_0.gguf", size: 2e9 },
        { type: "directory", path: "eval", size: 0 },
      ]),
    );
  }
  if (url.startsWith("/api/models/")) {
    res.writeHead(401);
    return res.end("{}");
  }
  if (url.startsWith("/me/Qwen4-35B-A3B-Test-GGUF/resolve/main/small.gguf")) {
    const m = /bytes=(\d+)-/.exec(String(req.headers.range || "")),
      from = m ? Number(m[1]) : 0;
    ranges.push(String(req.headers.range || ""));
    const part = body.subarray(from);
    res.writeHead(m ? 206 : 200, {
      "Content-Length": part.length,
      ...(m ? { "Content-Range": `bytes ${from}-${SIZE - 1}/${SIZE}` } : {}),
    });
    // (The first time it breaks off part way, as a line that dropped.)
    if (cutAt) {
      const n = cutAt;
      cutAt = 0;
      res.write(part.subarray(0, n));
      return setTimeout(() => res.destroy(), 50);
    }
    let at = 0;
    const pump = () => {
      while (at < part.length) {
        const ok = res.write(part.subarray(at, at + 65536));
        at += 65536;
        if (!ok) return res.once("drain", pump);
      }
      res.end();
    };
    return pump();
  }
  res.writeHead(404);
  res.end();
});
await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
process.env.STRATA_HF_BASE = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const hf = await import("../server/strata-hf");

let failed = 0;
const ok = (what: string, cond: boolean, more = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${what}${cond || !more ? "" : `: ${more}`}`);
  if (!cond) failed++;
};

const files = await hf.listRepo("me/Qwen4-35B-A3B-Test-GGUF");
ok(
  "only the model's own quantized files are listed, smallest first",
  files.map((f) => f.quant).join(",") === "IQ3_M,Q4_K_M",
  JSON.stringify(files),
);
ok(
  "a missing repository says so",
  await hf.listRepo("nobody/none").then(
    () => false,
    (e) => /isn't on Hugging Face/.test(e.message),
  ),
);
ok(
  "a name that isn't a repository is refused",
  await hf.listRepo("not a repo").then(
    () => false,
    () => true,
  ),
);
ok(
  "size names are read from file names",
  hf.quantOf("Qwen4-35B-A3B-abliterated-Mix-31G.gguf") === "Mix-31G" &&
    hf.quantOf("X-Heretic-SMX4_L.gguf") === "SMX4_L" &&
    hf.quantOf("X-Heretic-IQ2_XXS.gguf") === "IQ2_XXS",
);

const dest = path.join(tmp, "out", "small.gguf");
// Broken off at 1 MB: the part stays, and the next try asks only for the rest.
cutAt = 1024 * 1024;
const first = await hf
  .getFile("me/Qwen4-35B-A3B-Test-GGUF", "small.gguf", dest, {
    signal: new AbortController().signal,
    limit: () => 0,
    tell: () => {},
  })
  .then(
    () => "",
    (e) => String(e.message),
  );
ok(
  "a download that breaks off fails, and keeps its part",
  !!first && fs.existsSync(`${dest}.part`) && !fs.existsSync(dest),
  first,
);
const kept = fs.statSync(`${dest}.part`).size;
ranges = [];
// The rest, at 1 MB a second: about two seconds.
const began = Date.now();
let told = 0;
await hf.getFile("me/Qwen4-35B-A3B-Test-GGUF", "small.gguf", dest, {
  signal: new AbortController().signal,
  limit: () => 1e6,
  tell: () => {
    told++;
  },
});
const secs = (Date.now() - began) / 1000,
  left = SIZE - kept;
ok("it goes on from where it stopped", ranges[0] === `bytes=${kept}-`, ranges.join(" "));
ok(
  "the whole file is there, byte for byte",
  fs.existsSync(dest) && fs.readFileSync(dest).equals(body) && !fs.existsSync(`${dest}.part`),
);
ok(
  "the speed limit holds",
  secs >= (left / 1e6) * 0.8,
  `${secs.toFixed(2)} s for ${(left / 1e6).toFixed(2)} MB at 1 MB/s`,
);
ok("it says how far it is meanwhile", told > 1, String(told));

// A cancel: the part stays, to go on from later.
const dest2 = path.join(tmp, "out", "again.gguf"),
  stop = new AbortController();
setTimeout(() => stop.abort(), 600);
const cancelled = await hf
  .getFile("me/Qwen4-35B-A3B-Test-GGUF", "small.gguf", dest2, { signal: stop.signal, limit: () => 1e6, tell: () => {} })
  .then(
    () => "",
    (e) => String(e.message || e),
  );
ok(
  "a cancel stops it and keeps the part",
  !!cancelled && fs.existsSync(`${dest2}.part`) && fs.statSync(`${dest2}.part`).size < SIZE && !fs.existsSync(dest2),
  cancelled,
);

server.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `strata-hf: ${failed} failed` : "strata-hf: all right");
process.exit(failed ? 1 : 0);
