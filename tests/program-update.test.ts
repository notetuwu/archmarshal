// The Update buttons of Strata and Ollama (server/program-update.ts, strata.ts, ollama.ts), with a stand-in for Strata
// (fixtures/fake-strata.mjs) and for what Ollama's update reaches outside for. Nothing real is updated, started or
// asked. Windows only (the stand-in is a strata.cmd). Run: npx tsx --test tests/program-update.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const freePort = () =>
  new Promise<number>((r) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => r(port));
    });
  });
const base = fs.mkdtempSync(path.join(os.tmpdir(), "program-update-"));
const strataDir = path.join(base, "strata"),
  data = path.join(base, "data"),
  models = path.join(base, "ollama-models");
const strataPort = await freePort(),
  ollamaPort = await freePort();
fs.mkdirSync(path.join(strataDir, "terminal", "current", "bin"), { recursive: true });
fs.mkdirSync(path.join(models, "blobs"), { recursive: true });
fs.mkdirSync(data);
const fake = fileURLToPath(new URL("./fixtures/fake-strata.mjs", import.meta.url));
fs.writeFileSync(
  path.join(strataDir, "terminal", "current", "bin", "strata.cmd"),
  `@"${process.execPath}" "${fake}" %*\r\n`,
);
// (Set before the server is loaded: never the repo's data/, the real Strata or the real Ollama.)
Object.assign(process.env, {
  PORTAL_DATA: data,
  STRATA_DATA_DIR: strataDir,
  STRATA_COMPONENTS_DIR: path.join(base, "components"),
  OLLAMA_MODELS: models,
  FAKE_STRATA_LOAD_S: "1",
});
const { writeSettings } = await import("../server/store");
writeSettings({ ai: { strataUrl: `http://127.0.0.1:${strataPort}`, ollamaUrl: `http://127.0.0.1:${ollamaPort}` } });

/** Ollama's server and GitHub, made up: everything else goes through. */
const ollama = { installed: true, up: true, version: "0.40.1", latest: "v0.40.22", github: true };
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: any, init?: any) => {
  const url = String(input);
  if (url.startsWith("https://api.github.com/repos/ollama/"))
    return ollama.github ? Response.json({ tag_name: ollama.latest }) : new Response("", { status: 403 });
  if (url.startsWith(`http://127.0.0.1:${ollamaPort}/`)) {
    if (!ollama.up) throw new TypeError("fetch failed");
    // (A download that goes on until it's cancelled.)
    if (url.endsWith("/api/pull"))
      return new Promise((_, no) => init.signal.addEventListener("abort", () => no(new Error("aborted"))));
    return Response.json(url.endsWith("/api/version") ? { version: ollama.version } : { models: [] });
  }
  if (/^http:\/\/(127\.0\.0\.1|localhost):(11434|8080)\//.test(url))
    throw new TypeError("the test never asks the real ones");
  return realFetch(input, init);
}) as typeof fetch;

const { handleOllama, ollamaSystem, ollamaUpdate } = await import("../server/ollama");
const { handleStrata, strataUpdate, strataReady } = await import("../server/strata");

type Answer = { status: number; body: any };
const ask = (run: (send: (status: number, body: unknown) => void) => Promise<unknown>) =>
  new Promise<Answer>((r) => {
    void run((status, body) => r({ status, body }));
  });
const strata = (method: string, p: string, body: unknown = {}) => ask((send) => handleStrata(method, p, body, send));
const ol = (method: string, p: string, body: unknown = {}) =>
  ask((send) => handleOllama(method, p, new URLSearchParams(), body, send));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: () => Promise<boolean> | boolean, ms = 30_000) {
  for (const end = Date.now() + ms; !(await what());) {
    assert.ok(Date.now() < end, "waited too long");
    await sleep(200);
  }
}
const fakeState = () => {
  try {
    return JSON.parse(fs.readFileSync(path.join(strataDir, "fake.json"), "utf8"));
  } catch {
    return {};
  }
};
const setFake = (change: object) =>
  fs.writeFileSync(
    path.join(strataDir, "fake.json"),
    JSON.stringify({ installed: ["qwen4-35b-a3b-balanced"], ...fakeState(), ...change }),
  );
const served = () =>
  realFetch(`http://127.0.0.1:${strataPort}/v1/models`)
    .then((r) => r.json())
    .then(
      (d: any) => d.data[0]?.id || "",
      () => "",
    );

after(async () => {
  await strata("POST", "/api/strata/stop");
  fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  setTimeout(() => process.exit(), 200).unref();
});

const windows = process.platform === "win32" ? {} : { skip: "Windows only" };

test("Strata: the version and what is newer", windows, async () => {
  const { body } = await strata("GET", "/api/strata/update");
  assert.equal(body.installed, "0.2.29 (build 0.1.78)");
  assert.equal(body.latest, "build 0.1.82");
  assert.equal(body.newer, true);
  assert.equal(body.blocked, "");
});

test("Strata: not while a model downloads or answers", windows, async () => {
  const chunks = path.join(strataDir, "Strata-data", "models", "q", "Balanced.gguf.part.chunks");
  fs.mkdirSync(path.dirname(chunks), { recursive: true });
  fs.writeFileSync(chunks, JSON.stringify({ total: 1000, chunk: 100, done: [[0, 3]] }));
  const refused = await strata("POST", "/api/strata/update");
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /downloading/);
  assert.equal(strataUpdate.running(), false);
  fs.rmSync(chunks);

  await strata("POST", "/api/strata/start");
  await until(async () => !!(await served()));
  await until(async () => (await strata("GET", "/api/strata/now")).body.state === "running");
  setFake({ busy: true });
  assert.match((await strata("POST", "/api/strata/update")).body.error, /answering/);
  assert.equal(await served(), "qwen4-35b-a3b-balanced", "left alone");
  setFake({ busy: false });
});

test("Strata: a failed update says why, and the model comes back", windows, async () => {
  process.env.FAKE_STRATA_UPDATE = "fail";
  await until(async () => (await strata("POST", "/api/strata/update")).status === 202);
  await until(() => !strataUpdate.running());
  delete process.env.FAKE_STRATA_UPDATE;
  const { body } = await strata("GET", "/api/strata/update");
  assert.equal(body.job.phase, "error");
  assert.equal(body.job.error, "The test start failed.");
  await until(async () => !!(await served()));
});

test("Strata: updated, with requests held back meanwhile and the model started again", windows, async () => {
  await until(async () => (await strata("POST", "/api/strata/update")).status === 202);
  assert.equal((await strata("POST", "/api/strata/start")).status, 409);
  let through = false;
  const waiting = strataReady("qwen4-35b-a3b-balanced").then(() => {
    through = true;
  });
  await sleep(100);
  assert.equal(through, false);
  await until(() => !strataUpdate.running());
  await waiting;
  assert.equal(await served(), "qwen4-35b-a3b-balanced");
  const { body } = await strata("GET", "/api/strata/update");
  assert.equal(body.job.phase, "done");
  assert.equal(body.installed, "0.2.29 (build 0.1.82)");
  assert.equal(body.newer, false);
});

test("Ollama: the version, a newer one, and not installed", async () => {
  ollamaSystem.launcher = () => (ollama.installed ? ["ollama", ["serve"]] : null);
  ollamaSystem.programVersion = async () => ollama.version;
  const fresh = () => ol("POST", "/api/ollama/update/check").then((a) => a.body);
  let s = await fresh();
  assert.deepEqual([s.installed, s.latest, s.newer], ["0.40.1", "0.40.22", true]);
  ollama.github = false;
  s = await fresh();
  assert.deepEqual([s.installed, s.newer, s.checkError], ["0.40.1", null, "GitHub: HTTP 403"]);
  ollama.github = true;
  ollama.installed = false;
  assert.equal((await fresh()).managed, false);
  assert.match(await ollamaUpdate.start(), /isn't installed/);
  ollama.installed = true;
});

test("Ollama: not while a model downloads", windows, async () => {
  const part = path.join(models, "blobs", "sha256-abc-partial");
  fs.writeFileSync(part, "x");
  assert.match((await ol("POST", "/api/ollama/update")).body.error, /downloading a model/);
  fs.rmSync(part);
  await ol("POST", "/api/ollama/pull", { name: "tiny:1b" });
  const refused = await ol("POST", "/api/ollama/update");
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /tiny:1b is downloading/);
  await ol("POST", "/api/ollama/cancel", { name: "tiny:1b" });
});

test("Ollama: progress, the installer's error, an unchanged version, then updated", windows, async () => {
  const run = async () => {
    assert.equal(await ollamaUpdate.start(), "");
    await until(() => !ollamaUpdate.running());
    return (await ol("GET", "/api/ollama/update")).body.job;
  };
  ollamaSystem.install = async (line) => {
    line("Invoke-WebRequest : no connection");
    return 1;
  };
  assert.deepEqual([(await run()).error], ["Invoke-WebRequest : no connection"]);

  ollamaSystem.install = async () => 0;
  assert.match((await run()).error, /still 0\.40\.1/);

  let finish = () => {};
  ollamaSystem.install = (line) =>
    new Promise((done) => {
      line("Downloading 42%");
      finish = () => {
        ollama.version = "0.40.22";
        done(0);
      };
    });
  assert.equal(await ollamaUpdate.start(), "");
  await until(async () => (await ol("GET", "/api/ollama/update")).body.job.pct === 42);
  assert.equal((await ol("POST", "/api/ollama/pull", { name: "tiny:1b" })).status, 409);
  assert.equal((await ol("GET", "/api/ollama")).status, 200, "the page doesn't wait for the update");
  finish();
  await until(() => !ollamaUpdate.running());
  const { body } = await ol("GET", "/api/ollama/update");
  assert.deepEqual([body.job.phase, body.installed, body.newer], ["done", "0.40.22", false]);
});
