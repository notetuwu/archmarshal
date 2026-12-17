// Phone access (server/remote.ts): only a paired device gets in from another address, only while it's on, only for its
// own page's requests, and a code pairs once. Run: npx tsx --test tests/remote.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

test("pairing a phone", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "remote-"));
  process.env.PORTAL_DATA = data;
  const { deviceOf, handleRemote } = await import("../server/remote");
  const host = "pc.tail1.ts.net";
  const req = (url: string, method = "GET", headers: Record<string, string> = {}) =>
    ({ url, method, headers: { host, ...headers } }) as any;
  const call = async (r: any, local: boolean, body: object = {}) => {
    let status = 0,
      sent = "",
      head: Record<string, string> = {};
    const res = {
      writeHead: (s: number, h: Record<string, string>) => {
        status = s;
        head = h || {};
        return res;
      },
      end: (b?: string) => {
        sent = b || "";
      },
    } as any;
    await handleRemote(r, res, r.url, local, async () => body);
    return { status, body: sent ? JSON.parse(sent) : null, cookie: head["Set-Cookie"] || "" };
  };
  assert.equal((await call(req("/api/remote/pair", "POST"), false)).status, 403, "never from outside");
  assert.equal((await call(req("/api/remote/pair", "POST"), true)).status, 409, "only while it's on");
  await call(req("/api/remote", "PUT"), true, { on: true });
  const { token } = (await call(req("/api/remote/pair", "POST"), true)).body;
  assert.equal((await call(req("/api/remote/claim", "POST"), false, { token: "x" })).status, 403);
  const ok = await call(req("/api/remote/claim", "POST", { "user-agent": "iPhone" }), false, { token });
  assert.equal(ok.status, 200);
  assert.match(ok.cookie, /HttpOnly; Secure; SameSite=Strict/);
  assert.equal((await call(req("/api/remote/claim", "POST"), false, { token })).status, 403, "once");
  const key = /am_device=([^;]+)/.exec(ok.cookie)![1],
    cookie = `am_device=${key}`;
  assert.equal(deviceOf(req("/api/settings", "GET", { cookie }))?.name, "iPhone");
  assert.equal(deviceOf(req("/api/settings", "GET", { cookie: "am_device=nope" })), null);
  assert.equal(
    deviceOf(req("/api/settings", "GET", { cookie, origin: "https://evil.example" })),
    null,
    "another site's page",
  );
  assert.ok(!fs.readFileSync(path.join(data, "remote.json"), "utf8").includes(key), "kept scrambled");
  await call(req("/api/remote", "PUT"), true, { on: false });
  assert.equal(deviceOf(req("/api/settings", "GET", { cookie })), null, "off");
  for (let i = 0; i < 9; i++) await call(req("/api/remote/claim", "POST"), false, { token: "guess" });
  assert.equal((await call(req("/api/remote/claim", "POST"), false, { token: "guess" })).status, 429, "no guessing");
  fs.rmSync(data, { recursive: true, force: true });
});

test("only what's asked here counts as this computer", async () => {
  const { isLocalHost } = await import("../server/remote");
  const is = (headers: Record<string, string>) => isLocalHost({ headers } as any);
  assert.ok(is({ host: "localhost:8787" }) && is({ host: "127.0.0.1:8787" }) && is({ host: "[::1]:8787" }));
  assert.ok(!is({ host: "pc.tail1.ts.net" }) && !is({}));
  // (What Tailscale adds to every request it passes on: the Host is whatever the visitor wrote.)
  assert.ok(
    !is({ host: "localhost", "x-forwarded-for": "100.64.0.9" }),
    "a device of the tailnet that says it's localhost",
  );
  assert.ok(!is({ host: "127.0.0.1:8787", "tailscale-user-login": "someone@example.org" }));
});

test("setting Tailscale up from one button", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "remote-"));
  process.env.PORTAL_DATA = data;
  process.env.FAKE_TS = path.join(data, "fake-ts.json");
  const { handleRemote, useTools } = await import("../server/remote");
  const fake = path.join(import.meta.dirname, "fixtures", "fake-tailscale.mjs"),
    opened: string[] = [];
  const state = () => JSON.parse(fs.readFileSync(process.env.FAKE_TS!, "utf8"));
  useTools({
    tailscale: [process.execPath, fake, "tailscale"],
    winget: [process.execPath, fake, "winget"],
    open: (u: string) => {
      opened.push(u);
    },
    reaches: async () => {
      await new Promise((ok) => setTimeout(ok, 500));
      return !!state().reaches;
    },
    patience: 600,
  });
  const call = async (url: string, method: string, body: object = {}) => {
    let sent = "";
    const res = {
      writeHead: () => res,
      end: (b?: string) => {
        sent = b || "";
      },
    } as any;
    await handleRemote({ url, method, headers: { host: "localhost" } } as any, res, url, true, async () => body);
    return JSON.parse(sent);
  };
  await call("/api/remote/setup", "POST", { port: 5180 });
  const seen = new Set<string>();
  let r: any;
  for (let i = 0; i < 100; i++) {
    r = await call("/api/remote", "GET");
    seen.add(r.setup.step);
    if (r.setup.step === "done" || r.setup.step === "failed") break;
    await new Promise((ok) => setTimeout(ok, 200));
  }
  assert.equal(r.setup.step, "done", r.setup.error);
  assert.ok(seen.has("install") && seen.has("signin") && seen.has("enable") && seen.has("verify"), [...seen].join());
  assert.deepEqual(
    opened,
    ["https://login.tailscale.com/a/fake1", "https://login.tailscale.com/admin/dns"],
    "the page with the HTTPS switch, once",
  );
  assert.equal(r.on, true, "phone access on");
  assert.deepEqual(r.tailscale, { installed: true, state: "Running", name: "pc.tail1.ts.net", serving: true });
  fs.rmSync(data, { recursive: true, force: true });
});

test("signing in again when Tailscale's servers dropped this computer", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "remote-"));
  process.env.FAKE_TS = path.join(data, "fake-ts.json");
  process.env.FAKE_DROPPED = "1";
  const { handleRemote, useTools } = await import("../server/remote");
  const fake = path.join(import.meta.dirname, "fixtures", "fake-tailscale.mjs"),
    opened: string[] = [];
  const state = () => JSON.parse(fs.readFileSync(process.env.FAKE_TS!, "utf8"));
  useTools({
    tailscale: [process.execPath, fake, "tailscale"],
    winget: [process.execPath, fake, "winget"],
    open: (u: string) => {
      opened.push(u);
    },
    reaches: async () => !!state().reaches,
    patience: 600,
  });
  const call = async (url: string, method: string, body: object = {}) => {
    let sent = "";
    const res = {
      writeHead: () => res,
      end: (b?: string) => {
        sent = b || "";
      },
    } as any;
    await handleRemote({ url, method, headers: { host: "localhost" } } as any, res, url, true, async () => body);
    return JSON.parse(sent);
  };
  await call("/api/remote/setup", "POST", { port: 5180 });
  let r: any;
  for (let i = 0; i < 150; i++) {
    r = await call("/api/remote", "GET");
    if (r.setup.step === "done" || r.setup.step === "failed") break;
    await new Promise((ok) => setTimeout(ok, 200));
  }
  assert.equal(r.setup.step, "done", r.setup.error);
  assert.equal(
    opened.filter((u) => u.includes("/a/fake1")).length,
    2,
    "the sign-in page twice: first, and once more after the address didn't answer",
  );
  delete process.env.FAKE_DROPPED;
  fs.rmSync(data, { recursive: true, force: true });
});

test("Tailscale passing requests on to another copy of Archmarshal", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "remote-"));
  process.env.FAKE_TS = path.join(data, "fake-ts.json");
  fs.writeFileSync(
    process.env.FAKE_TS,
    JSON.stringify({ installed: true, state: "Running", https: true, serving: true, servePort: 5180, reaches: true }),
  );
  const { handleRemote, useTools } = await import("../server/remote");
  const fake = path.join(import.meta.dirname, "fixtures", "fake-tailscale.mjs"),
    state = () => JSON.parse(fs.readFileSync(process.env.FAKE_TS!, "utf8"));
  useTools({
    tailscale: [process.execPath, fake, "tailscale"],
    open: () => {},
    reaches: async () => true,
    patience: 600,
  });
  const call = async (url: string, method: string, host: string, body: object = {}) => {
    let sent = "";
    const res = {
      writeHead: () => res,
      end: (b?: string) => {
        sent = b || "";
      },
    } as any;
    await handleRemote({ url, method, headers: { host } } as any, res, url, true, async () => body);
    return JSON.parse(sent);
  };
  assert.equal((await call("/api/remote", "GET", "localhost:5180")).tailscale.serving, true, "the copy it leads to");
  assert.equal(
    (await call("/api/remote", "GET", "127.0.0.1:5190")).tailscale.serving,
    false,
    "not this one: Set up is offered",
  );
  await call("/api/remote/setup", "POST", "127.0.0.1:5190", { port: 5190 });
  let r: any;
  for (let i = 0; i < 100; i++) {
    r = await call("/api/remote", "GET", "127.0.0.1:5190");
    if (r.setup.step === "done" || r.setup.step === "failed") break;
    await new Promise((ok) => setTimeout(ok, 100));
  }
  assert.equal(r.setup.step, "done", r.setup.error);
  assert.equal(state().servePort, 5190, "led here by Set up");
  assert.equal(r.tailscale.serving, true);
  fs.rmSync(data, { recursive: true, force: true });
});
