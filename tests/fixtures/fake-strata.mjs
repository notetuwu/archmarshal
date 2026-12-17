// A stand-in for Strata's command and server, for looking at every state of Strata in a throwaway copy of Archmarshal
// without touching the real one. Put it where server/strata.ts looks for the command (Windows):
//   $STRATA_DATA_DIR/terminal/current/bin/strata.cmd  containing  @node "<this file>" %*
// and give the copy's settings a Strata address on a free port (ai.strataUrl), never 8080. It keeps its state in
// $STRATA_DATA_DIR/fake.json. Installed: qwen4-35b-a3b-balanced and -compact; Ultra is "downloaded" (chunk files
// written into $STRATA_DATA_DIR/Strata-data/models, FAKE_STRATA_GBPS GB a second, 1 by default; it goes on where a
// paused one was) when launched.
// `update --check` offers a newer build until `update --yes` has "installed" it; FAKE_STRATA_UPDATE=fail makes that
// fail. `"busy": true` in fake.json makes the served model say it's answering.
// A launched model answers /health at once and is "loaded" after FAKE_STRATA_LOAD_S seconds (8 by default).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";

const root = process.env.STRATA_DATA_DIR;
if (!root) {
  console.error("STRATA_DATA_DIR isn't set");
  process.exit(2);
}
const data = path.join(root, "Strata-data"),
  stateFile = path.join(root, "fake.json");
const read = () => {
  try {
    return JSON.parse(fs.readFileSync(stateFile, "utf8"));
  } catch {
    return { installed: ["qwen4-35b-a3b-balanced", "qwen4-35b-a3b-compact"] };
  }
};
const write = (s) => fs.writeFileSync(stateFile, JSON.stringify(s));
const args = process.argv.slice(2),
  flag = (n) => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : "";
  };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (args[0] === "--version") {
  console.log(`strata 0.2.29 (build ${read().build || "0.1.78"}; fake)`);
  process.exit(0);
}
if (args[0] === "update" && args.includes("--check")) {
  const build = read().build || "0.1.78";
  console.log(
    JSON.stringify({
      ok: true,
      control: { installed: build, offered: "0.1.82", status: build === "0.1.82" ? "current" : "available" },
      engine: { status: "current" },
      shape_engines: [],
    }),
  );
  process.exit(0);
}
if (args[0] === "update") {
  console.log(JSON.stringify({ event: "progress", label: "Control", percent: 50, done: 1, total: 2 }));
  await sleep(Number(process.env.FAKE_STRATA_UPDATE_S || 1) * 1000);
  if (process.env.FAKE_STRATA_UPDATE === "fail") {
    console.log(
      JSON.stringify({
        ok: false,
        results: [{ component: "control", status: "failed", error: "The test start failed." }],
        exit_code: 6,
      }),
    );
    process.exit(6);
  }
  write({ ...read(), build: "0.1.82" });
  console.log(JSON.stringify({ ok: true, results: [{ component: "control", status: "updated" }], exit_code: 0 }));
  process.exit(0);
}
if (args[0] === "models" && args[1] === "list") {
  console.log(
    JSON.stringify({ models: read().installed.map((id) => ({ id, install_dir: path.join(data, "configs") })) }),
  );
  process.exit(0);
}
if (args[0] === "models" && args[1] === "remove") {
  const s = read();
  s.installed = s.installed.filter((x) => x !== String(args[2] || "").toLowerCase());
  write(s);
  process.exit(0);
}
if (args[0] === "models" && args[1] === "explain") {
  console.log(JSON.stringify({ data_dir: data }));
  process.exit(0);
}
if (args[0] === "serve") {
  // The server: one model, loaded after a while.
  const model = args[1],
    port = Number(args[2]),
    began = Date.now(),
    loadMs = Number(process.env.FAKE_STRATA_LOAD_S || 8) * 1000;
  const loaded = () => Date.now() - began > loadMs;
  http
    .createServer((req, res) => {
      const json = (b) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(b));
      };
      if (req.url === "/health")
        return json({ status: "ok", model, loaded: loaded(), max_context: 131072, service: "strata" });
      if (req.url === "/v1/models")
        return json({ object: "list", data: loaded() ? [{ id: model, object: "model" }] : [] });
      if (req.url === "/metrics")
        return json({ live: { state: read().busy ? "generating" : "idle", queued: 0 }, requests: [] });
      res.writeHead(404);
      res.end();
    })
    .listen(port, "127.0.0.1");
} else if (args[0] === "launch" && args.includes("--stop")) {
  const s = read();
  if (s.pid) {
    try {
      process.kill(s.pid);
    } catch {
      /* gone */
    }
    s.pid = 0;
    write(s);
  }
  await sleep(1500);
  console.log("Stopped.");
  process.exit(0);
} else if (args[0] === "launch" && args.includes("--plan")) {
  console.log(
    JSON.stringify({ ok: true, plan: { model: { model: flag("--model"), family: flag("--family") }, warnings: [] } }),
  );
  process.exit(0);
} else if (args[0] === "launch") {
  const family = flag("--family") || "qwen4-35b-a3b",
    size = flag("--model"),
    port = Number(flag("--port")) || 8080;
  // (Files one has, a custom build: --model-path FILE --custom-label NAME. Listed by its name, nothing downloaded.)
  const own = flag("--model-path"),
    id = own
      ? (flag("--custom-label") || path.basename(own, ".gguf")).toLowerCase()
      : `${family}-${size.toLowerCase()}`;
  if (port === 8080) {
    console.error("The fake never serves on 8080 (the real Strata's port).");
    process.exit(3);
  }
  if (own && !fs.existsSync(own)) {
    console.error(`No such file: ${own}`);
    process.exit(4);
  }
  let s = read();
  if (own && !s.installed.includes(id)) {
    s.installed.push(id);
    write(s);
  }
  if (!s.installed.includes(id)) {
    // One file of 50.7 GB (what the catalog says Ultra is), pieces of 32 MiB, written as the chunk list Strata keeps
    // beside a file it downloads. (No gigabytes are written: the finished file is left empty.)
    const dir = path.join(data, "models", family),
      chunk = 32 << 20,
      total = 50.7e9,
      gbps = Number(process.env.FAKE_STRATA_GBPS || 1);
    const name = path.join(dir, `${size}.gguf`),
      pieces = Math.ceil(total / chunk);
    fs.mkdirSync(dir, { recursive: true });
    let done = 0;
    try {
      done = JSON.parse(fs.readFileSync(`${name}.part.chunks`, "utf8")).done[0][1];
    } catch {
      /* a new download */
    }
    while (done < pieces) {
      done = Math.min(pieces, done + Math.max(1, Math.round((gbps * 1e9 * 0.5) / chunk)));
      fs.writeFileSync(`${name}.part.chunks`, JSON.stringify({ total, chunk, done: [[0, done]] }));
      console.log(
        `Downloading ${size}: ${(Math.min(total, done * chunk) / 1e9).toFixed(1)} of ${(total / 1e9).toFixed(1)} GB`,
      );
      await sleep(500);
    }
    fs.rmSync(`${name}.part.chunks`);
    fs.writeFileSync(name, "");
    s = read();
    s.installed.push(id);
    write(s);
  }
  if (s.pid) {
    try {
      process.kill(s.pid);
    } catch {
      /* gone */
    }
  }
  const server = spawn(process.execPath, [process.argv[1], "serve", id, String(port)], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env: process.env,
  });
  server.unref();
  s = read();
  s.pid = server.pid;
  write(s);
  console.log("Loading the model…");
  const loadMs = Number(process.env.FAKE_STRATA_LOAD_S || 8) * 1000;
  await sleep(loadMs + 1000);
  console.log(`Serving ${id} at http://127.0.0.1:${port}`);
  process.exit(0);
} else {
  console.error(`fake strata: ${args.join(" ")}?`);
  process.exit(1);
}
