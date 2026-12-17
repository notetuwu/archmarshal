// Strata's downloads go through a pacing proxy of Archmarshal's (server/strata-net.ts): only HTTPS tunnels to port
// 443, and with a limit set, no faster than it, also when it's changed while a download runs.
// Run: npx tsx --test tests/strata-net.test.ts   (the speed part needs the internet; it's skipped without it)
import assert from "node:assert/strict";
import { spawnSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "strata-net-"));
process.env.PORTAL_DATA = data;
process.env.STRATA_DATA_DIR = path.join(data, "no-strata");
delete process.env.HTTPS_PROXY;
delete process.env.https_proxy;
delete process.env.ALL_PROXY;
delete process.env.all_proxy;
const { strataProxy, proxyRate } = await import("../server/strata-net");
const { writeSettings } = await import("../server/store");

/** What the proxy answers to a request's first lines. */
const ask = (port: number, head: string) =>
  new Promise<string>((resolve) => {
    const s = net.connect(port, "127.0.0.1", () => s.write(head));
    let out = "";
    s.on("data", (c) => {
      out += c;
    });
    s.on("close", () => resolve(out));
    s.on("error", () => resolve(out));
    setTimeout(() => s.destroy(), 3000);
  });

test("only HTTPS tunnels to port 443", async () => {
  const at = await strataProxy();
  assert.match(at, /^http:\/\/127\.0\.0\.1:\d+$/);
  const port = Number(at.split(":")[2]);
  assert.match(await ask(port, "CONNECT example.com:22 HTTP/1.1\r\nHost: example.com:22\r\n\r\n"), /^HTTP\/1\.1 403/);
  assert.match(await ask(port, "GET http://example.com/ HTTP/1.1\r\nHost: example.com\r\n\r\n"), /^HTTP\/1\.1 403/);
  assert.equal(await strataProxy(), at, "started once");
  assert.equal(
    fs.readFileSync(path.join(data, "strata-proxy-port"), "utf8"),
    String(port),
    "its port is kept for next time",
  );
});

const online =
  spawnSync(
    "curl",
    ["-s", "-o", os.devNull, "-m", "8", "-w", "%{http_code}", "https://speed.cloudflare.com/__down?bytes=1000"],
    { encoding: "utf8" },
  ).stdout === "200";
test(
  "a limit holds a download to it, and a change applies to the one under way",
  { skip: !online && "offline" },
  async () => {
    const at = await strataProxy();
    // (Low figures: the line this runs on may be slow, or busy with something else.)
    writeSettings({ ai: { strataRate: 0.15 } });
    const curl = spawn("curl", [
      "-s",
      "-o",
      os.devNull,
      "-m",
      "40",
      "-x",
      at,
      "-w",
      "%{size_download}",
      "https://speed.cloudflare.com/__down?bytes=50000000",
    ]);
    let size = "";
    curl.stdout.on("data", (c) => {
      size += c;
    });
    // (Watched from the start: once the limit is lifted, the download may be through before the test ends it.)
    const closed = new Promise((r) => curl.on("close", r));
    await new Promise((r) => setTimeout(r, 10_000));
    const slow = proxyRate().rate;
    // (A little over at most: what the network buffered before the pace took hold lands in the first seconds counted.)
    assert.ok(slow > 0.05e6 && slow < 0.25e6, `about 0.15 MB/s with the limit: ${(slow / 1e6).toFixed(3)}`);
    // Lifted while it runs: it goes faster at once.
    writeSettings({ ai: { strataRate: 0 } });
    await new Promise((r) => setTimeout(r, 10_000));
    const faster = proxyRate().rate;
    assert.ok(
      faster > slow * 1.5,
      `faster once the limit is lifted: ${(slow / 1e6).toFixed(3)} → ${(faster / 1e6).toFixed(3)} MB/s`,
    );
    curl.kill();
    await closed;
    void size;
  },
);

test("cleanup", () => {
  fs.rmSync(data, { recursive: true, force: true });
  setTimeout(() => process.exit(), 100).unref();
});
