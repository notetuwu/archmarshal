// Game mode (server/games.ts): what leaves the graphics card and when it comes back, with a stand-in for the models;
// and on Windows the real look at the running programs. Run: npx tsx --test tests/games.test.ts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "games-"));
process.env.PORTAL_DATA = data;
// (Strata's own commands act on whatever model runs on this computer, the person's too: with no Strata here there are none.)
process.env.STRATA_DATA_DIR = path.join(data, "no-strata");
const store = await import("../server/store");
// (Never the person's own Strata: an address where nothing answers.)
store.writeSettings({ ai: { strataUrl: "http://127.0.0.1:9", ollamaUrl: "http://127.0.0.1:9", findLocal: false } });
const G = await import("../server/games"),
  { cardHeld, gameMode } = await import("../server/gamestate"),
  { roomFor } = await import("../server/local");

test("a game has the card", async () => {
  let loaded: any[] = [{ providerId: "strata", provider: "Strata", model: "qwen" }],
    busy = "",
    stopped = 0;
  const log: string[] = [];
  Object.assign(G.card, {
    loaded: async () => loaded,
    inUse: async () => busy,
    stopChats: () => {
      stopped++;
      busy = "";
    },
    unload: async (l: any) => {
      log.push(`out ${l.model}`);
      loaded = loaded.filter((x) => x !== l);
    },
    load: async (m: string) => {
      log.push(`in ${m}`);
      loaded = [{ providerId: "strata", provider: "Strata", model: m }];
    },
  });
  const game = { key: "C:\\g\\a.exe", name: "A" },
    t = 1_000_000;
  await G.seen(null, t);
  assert.deepEqual(log, []);
  // An answer is let finish first.
  busy = "is answering something";
  await G.seen(game, t);
  assert.deepEqual(log, []);
  assert.ok(cardHeld());
  busy = "";
  await G.seen(game, t + 4000);
  assert.deepEqual(log, ["out qwen"]);
  await assert.rejects(
    roomFor(
      {
        id: "ollama",
        kind: "ollama",
        name: "Ollama",
        baseUrl: "http://127.0.0.1:9",
        local: true,
        place: "here",
      } as any,
      "m",
    ),
    /Game mode is on \(A\)/,
  );
  // Gone for a moment only: nothing is loaded. Gone for good: it comes back, once.
  await G.seen(null, t + 8000);
  await G.seen(game, t + 12000);
  await G.seen(null, t + 16000);
  await G.seen(null, t + 16000 + G.AFTER_MS - 1);
  assert.deepEqual(log, ["out qwen"]);
  await G.seen(null, t + 16000 + G.AFTER_MS);
  await G.seen(null, t + 99000);
  assert.deepEqual(log, ["out qwen", "in qwen"]);
  assert.ok(!gameMode.on);
  // Load anyway: it stays for that game, and the next game takes it again.
  log.length = 0;
  await G.seen(game, t + 200000);
  await G.anyway();
  await G.seen(game, t + 204000);
  assert.deepEqual(log, ["out qwen", "in qwen"]);
  await G.seen(null, t + 210000);
  await G.seen(null, t + 250000);
  await G.seen(game, t + 260000);
  assert.deepEqual(log, ["out qwen", "in qwen", "out qwen"]);
  // Another model was loaded meanwhile: left alone.
  loaded = [{ providerId: "ollama", provider: "Ollama", model: "x" }];
  gameMode.anyway = true;
  await G.seen(null, t + 270000);
  await G.seen(null, t + 310000);
  assert.deepEqual(log, ["out qwen", "in qwen", "out qwen"]);
  // By hand, with answers stopped.
  store.writeSettings({ games: { stop: true } });
  log.length = 0;
  loaded = [{ providerId: "strata", provider: "Strata", model: "qwen" }];
  busy = "is answering something";
  await G.byHand(true);
  assert.equal(stopped, 1);
  await G.seen(null, t + 400000);
  assert.deepEqual(log, ["out qwen"]);
  await G.byHand(false);
  assert.deepEqual(log, ["out qwen", "in qwen"]);
});

test("settings are kept clean", () => {
  const g = store.writeSettings({
    games: { on: true, extra: ['"C:\\A\\b.exe"', "c:\\a\\B.exe", "", "x|y"], not: ["steam:1"] },
  }).games;
  assert.deepEqual(g, { on: true, stop: true, extra: ["C:\\A\\b.exe"], not: ["steam:1"] });
});

test("the look at the programs", { skip: process.platform !== "win32" }, async () => {
  const exe = path.join(data, "Spiel ä.exe");
  fs.copyFileSync(path.join(process.env.SystemRoot!, "System32", "PING.EXE"), exe);
  const child = spawn(exe, ["-n", "60", "127.0.0.1"], { windowsHide: true, stdio: "ignore" });
  const first = (extra: string[], not: string[]) =>
    new Promise<any>((done, fail) => {
      const end = G.eyes.watch(
        extra,
        not,
        (g) => {
          end();
          done(g);
        },
        () => fail(new Error("it ended")),
      );
      setTimeout(() => {
        end();
        fail(new Error("no look in 20 s"));
      }, 20_000).unref();
    });
  try {
    assert.equal((await first([exe], []))?.key.toLowerCase(), exe.toLowerCase());
    assert.equal((await first(["spiel ä.exe"], []))?.key.toLowerCase(), exe.toLowerCase(), "by its name alone");
    assert.notEqual((await first([exe], [exe]))?.key.toLowerCase(), exe.toLowerCase(), "said not to be a game");
  } finally {
    child.kill();
    await new Promise((r) => setTimeout(r, 500));
    fs.rmSync(data, { recursive: true, force: true });
  }
  setTimeout(() => process.exit(), 200).unref();
});
