// Sharing Drive folders, the processes kept apart (docs/sharing-security.md, "In processes of their own"): what answers the
// internet and what reads pictures run locked (server/locked.ts), can reach nothing but what they need, and can fall over
// without taking Archmarshal along. And what must never be lost or left open: the list of shares, a closed folder.
// The real processes here, not stand-ins. Throwaway folders and ports. Run: npx tsx --test tests/drive-share-locked.test.ts
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

const WIN = process.platform === "win32";
// (A space and an accent in the names: they're handed over in a variable.)
const data = fs.mkdtempSync(path.join(os.tmpdir(), "drive locked dätä-")),
  root = fs.mkdtempSync(path.join(os.tmpdir(), "drive locked röot-"));
process.env.PORTAL_DATA = data;
process.env.AM_SECRET_FOR_TEST = "sk-1";
const put = (p: string, text: string | Buffer = "x") => {
  fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
  fs.writeFileSync(path.join(root, p), text);
};
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const until = async (test: () => boolean | Promise<boolean>, ms = 15_000) => {
  for (const began = Date.now(); Date.now() - began < ms; await sleep(50)) if (await test()) return true;
  return false;
};

let S: typeof import("../server/share/server");
let T: typeof import("../server/share/tokens");
let F: typeof import("../server/share/front");
let K: typeof import("../server/locked");
let P: typeof import("../server/drive/pictures");
let H: typeof import("../server/drive/thumb");
let port = 0;

before(async () => {
  fs.writeFileSync(
    path.join(data, "drive.json"),
    JSON.stringify({ drives: [{ id: "d1", name: "Test", path: root, color: "#d64545" }], pinned: [] }),
  );
  [S, T, F, K, P, H] = [
    await import("../server/share/server"),
    await import("../server/share/tokens"),
    await import("../server/share/front"),
    await import("../server/locked"),
    await import("../server/drive/pictures"),
    await import("../server/drive/thumb"),
  ];
  port = await S.startShareServer({ port: 0 });
});
after(async () => {
  await S.stopShareServer();
  await P.stopPictures();
  for (const d of [data, root]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const call = async (
  method: string,
  url: string,
  o: { cookie?: string; body?: string | Buffer; headers?: Record<string, string> } = {},
) => {
  const res = await fetch(`http://127.0.0.1:${port}${url}`, {
    method,
    redirect: "manual",
    headers: { ...(o.cookie ? { cookie: o.cookie } : {}), ...o.headers },
    body: o.body as BodyInit,
  });
  const bytes = Buffer.from(await res.arrayBuffer()),
    text = bytes.toString("utf8");
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, text, bytes, json, headers: res.headers };
};
const guest = async (email: string, rel: string, role: "view" | "upload" = "view") => {
  const id = S.createShare({ drive: "d1", rel, email, role }).id,
    cookie = `am_share=${T.startSession(email).key}`;
  await S.sharesChanged();
  const at = (route: string, p: string) => `/api/drive/${route}?drive=${id}&path=${encodeURIComponent(p)}`;
  return {
    id,
    cookie,
    at,
    list: (dir = "") => call("GET", `/api/drive/list?drive=${id}&dir=${encodeURIComponent(dir)}`, { cookie }),
    get: (route: string, p: string, headers?: Record<string, string>) => call("GET", at(route, p), { cookie, headers }),
    up: (name: string, body: string | Buffer = "x", dir = "") =>
      call("POST", `/api/drive/upload?drive=${id}&dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(name)}`, {
        cookie,
        body,
      }),
  };
};
const picture = async () => {
  const { createRequire } = await import("node:module"),
    sharp = createRequire(import.meta.url)("sharp");
  return (n: number): Promise<Buffer> =>
    sharp({ create: { width: 500 + n, height: 400, channels: 3, background: "#248" } })
      .png()
      .toBuffer();
};

describe("a guest, through the real processes", () => {
  it("signs in, looks, downloads, previews and uploads", async () => {
    put("hol/a b.txt", "hello there");
    put("hol/shut/s.txt", "secret");
    put("hol/pic.png", await (await picture())(1));
    const g = await guest("g@example.org", "hol", "upload");
    S.setOverride({ drive: "d1", rel: "hol/shut", email: "g@example.org", role: "none" });
    const inv = await S.sendInvite(g.id),
      pressed = await call("POST", `/inv/${inv!.token}`);
    assert.equal(pressed.status, 200);
    assert.match(pressed.headers.get("set-cookie") || "", /am_share=.*am_share_device=/s);
    assert.equal((await call("GET", "/")).status, 200);
    assert.equal((await call("GET", "/api/drive/state")).status, 401);
    assert.deepEqual(
      (await g.list()).json.entries.map((e: any) => e.name),
      ["a b.txt", "pic.png"],
      "not the closed folder",
    );
    assert.equal((await g.get("file", "a b.txt")).text, "hello there");
    const part = await g.get("file", "a b.txt", { range: "bytes=6-" });
    assert.deepEqual([part.status, part.text], [206, "there"]);
    assert.equal((await g.get("preview", "a b.txt")).json.text, "hello there");
    assert.equal((await g.get("file", "shut/s.txt")).status, 404);
    const thumb = await g.get("thumb", "pic.png");
    assert.deepEqual([thumb.status, thumb.bytes.readUInt16BE(0)], [200, 0xffd8], "a JPEG");
    const big = Buffer.alloc(5_000_000, "abcdefg"),
      sent = await g.up("film.mp4", big);
    assert.deepEqual([sent.status, sent.json.name, sent.json.size], [200, "film.mp4", big.length]);
    assert.match(sent.json.etag, /^[\w-]{27}$/, "its version (etag.ts)");
    assert.ok(fs.readFileSync(path.join(root, "hol/film.mp4")).equals(big), "whole, and in order");
    if (WIN) assert.match(fs.readFileSync(path.join(root, "hol", "film.mp4:Zone.Identifier"), "utf8"), /ZoneId=3/);
    assert.equal((await g.up("a.exe")).status, 403);
    assert.match(
      fs.readFileSync(path.join(data, "drive-shares-files.log"), "utf8"),
      /g@example\.org\topened .*a b\.txt/,
    );
    assert.deepEqual(S.uploadUsage()["g@example.org"], { files: 1, bytes: big.length });
  });
});

describe("the locks", () => {
  /** Runs a script locked as the front is, and answers with what it says. */
  const locked = async (script: string, read: string[]) => {
    const file = path.join(data, `probe-${Math.random().toString(36).slice(2)}.cjs`);
    fs.writeFileSync(file, script);
    const child = await K.startLocked("guest", { read, memory: 256 }, file);
    const said = await new Promise<any>((ok, no) => {
      child.once("message", ok);
      child.once("exit", (c) => no(new Error(`ended (${c})`)));
    });
    await K.endLocked(child);
    return said;
  };

  it("what answers the internet reads what's shared, and nothing else; writes nothing, starts nothing, knows no keys", async () => {
    put("lock/in/ok.txt", "ok");
    put("lock/out/secret.txt", "secret");
    const at = (p: string) => JSON.stringify(path.join(root, p));
    const r = await locked(
      `
      const fs = require("node:fs"), path = require("node:path"), t = (f) => { try { return f() ?? "done"; } catch (e) { return e.code || String(e); } };
      process.send({
        ok: t(() => fs.readFileSync(${at("lock/in/ok.txt")}, "utf8")),
        beside: t(() => fs.readFileSync(${at("lock/out/secret.txt")}, "utf8")),
        up: t(() => fs.readFileSync(${at("lock/in")} + path.sep + ".." + path.sep + "out" + path.sep + "secret.txt", "utf8")),
        long: t(() => fs.readFileSync(${JSON.stringify(WIN ? "\\\\?\\" : "")} + ${at("lock/out/secret.txt")}, "utf8")),
        list: t(() => fs.readdirSync(${at("lock/out")})),
        data: t(() => fs.readFileSync(${JSON.stringify(path.join(data, "drive-shares.json"))}, "utf8")),
        home: t(() => fs.readdirSync(${JSON.stringify(os.homedir())}).length),
        write: t(() => fs.writeFileSync(${at("lock/in/new.txt")}, "x")),
        start: t(() => require("node:child_process").execFileSync(process.execPath, ["-v"])),
        thread: t(() => { new (require("node:worker_threads").Worker)("1", { eval: true }); }),
        env: process.env.AM_SECRET_FOR_TEST || "",
      });`,
      [path.join(root, "lock/in")],
    );
    const { ok, env, ...shut } = r;
    assert.equal(ok, "ok");
    assert.equal(env, "");
    for (const [k, v] of Object.entries(shut)) assert.equal(v, "ERR_ACCESS_DENIED", k);
    assert.ok(!fs.existsSync(path.join(root, "lock/in/new.txt")));
  });

  it("and Windows itself lets it change nothing, whatever code runs in it", { skip: !WIN }, async () => {
    assert.equal(K.lockedLow(), true);
    const exe = path.join(
      data,
      "runtime",
      fs.readdirSync(path.join(data, "runtime")).find((n) => n.endsWith(".exe"))!,
    );
    const file = path.join(data, "native.cjs"),
      here = path.join(root, "low.txt");
    fs.writeFileSync(
      file,
      `const fs = require("fs"); const t = (f) => { try { f(); return "done"; } catch (e) { return e.code; } }; console.log(JSON.stringify([t(() => fs.writeFileSync(${JSON.stringify(here)}, "x")), t(() => fs.writeFileSync(require("path").join(process.env.APPDATA, "am-test-evil.txt"), "x"))]));`,
    );
    const r = spawnSync(exe, [file], {
      encoding: "utf8",
      windowsHide: true,
      env: { SystemRoot: process.env.SystemRoot, APPDATA: process.env.APPDATA },
    }); // (Without Node's own lock.)
    assert.deepEqual(JSON.parse(r.stdout), ["EPERM", "EPERM"]);
    assert.ok(!fs.existsSync(here));
    // (A low process may change low files: its program file is looked at before it's started again.)
    const kept = fs.statSync(exe).size;
    await S.stopShareServer();
    await P.stopPictures();
    fs.appendFileSync(exe, "tampered");
    port = await S.startShareServer({ port: 0 });
    assert.equal(fs.statSync(exe).size, kept, "copied anew");
  });
});

describe("when something goes wrong", () => {
  it("the front falls over: it's back on the same port, and a half upload leaves nothing", async () => {
    put("fall/a.txt", "a");
    const g = await guest("fall@example.org", "fall", "upload"),
      [pid] = F.frontPids();
    const cut = new Promise<void>((ok) => {
      const r = http.request({
        host: "127.0.0.1",
        port,
        method: "POST",
        path: `/api/drive/upload?drive=${g.id}&dir=&name=half.bin`,
        headers: { cookie: g.cookie, "content-length": "1000000" },
      });
      r.on("error", () => ok());
      r.on("close", () => ok());
      r.write(Buffer.alloc(300_000));
    });
    assert.ok(await until(() => fs.readdirSync(path.join(root, "fall")).includes("half.bin")));
    process.kill(pid, "SIGKILL");
    await cut;
    assert.ok(await until(async () => (await g.get("file", "a.txt").catch(() => null))?.text === "a"), "answers again");
    assert.notEqual(F.frontPids()[0], pid);
    assert.ok(await until(() => !fs.readdirSync(path.join(root, "fall")).includes("half.bin")));
  });

  it("another folder is shared while a download runs: it can be read at once, and the download goes on", async () => {
    const big = Buffer.alloc(60_000_000, "0123456789");
    put("one/big.bin", big);
    put("two/b.txt", "b");
    const g = await guest("one@example.org", "one"),
      [pid] = F.frontPids();
    let got = 0,
      res!: http.IncomingMessage;
    const whole = new Promise<number>((ok, no) => {
      http
        .get(
          { host: "127.0.0.1", port, path: g.at("file", "big.bin"), headers: { cookie: g.cookie }, agent: false },
          (r) => {
            res = r;
            r.once("readable", () => {
              /* held */
            });
            r.on("error", no);
            r.on("end", () => ok(got));
          },
        )
        .on("error", no);
    });
    assert.ok(await until(() => !!res));
    const h = await guest("two@example.org", "two");
    assert.equal((await h.get("file", "b.txt")).text, "b");
    assert.ok(F.frontPids().includes(pid) && F.frontPids().length === 2, "the one before finishes first");
    res.on("data", (c: Buffer) => {
      got += c.length;
    });
    assert.equal(await whole, big.length);
    assert.ok(await until(() => !F.frontPids().includes(pid)), "and ends then");
  });

  it("a picture takes its process down: the others are made all the same", async () => {
    const make = await picture();
    const all = Array.from({ length: 12 }, (_, i) => `down/p${i}.png`);
    for (const [i, p] of all.entries()) put(p, await make(i + 10));
    const jobs = Promise.all(all.map((p) => H.thumbnail(root, path.join(data, "drive-thumbs"), p)));
    assert.ok(await until(() => P.picturePids().length > 0));
    process.kill(P.picturePids().at(-1)!, "SIGKILL");
    assert.ok((await jobs).every((x) => x && fs.existsSync(x)));
  });

  it("the list can't be written: Archmarshal goes on", () => {
    put("ro/a.txt", "1");
    S.createShare({ drive: "d1", rel: "ro", email: "ro@example.org" });
    S.setOverride({ drive: "d1", rel: "ro/a.txt", email: "ro@example.org", role: "none" });
    const at = (p: string) => path.join(root, "ro", p),
      file = path.join(data, "drive-shares.json"),
      tmp = `${file}.tmp`;
    fs.writeFileSync(at("new"), "2");
    fs.renameSync(at("new"), at("a.txt"));
    fs.mkdirSync(tmp); // (Nothing can be written there now.)
    try {
      assert.doesNotThrow(() => S.lookAfter());
    } finally {
      fs.rmdirSync(tmp);
    }
    assert.equal(S.sharesDamaged(), false);
  });

  it("the list is damaged: nothing is open, nothing is forgotten, and it's never written over", async () => {
    put("dmg/shut/s.txt", "secret");
    put("dmg/a.txt", "a");
    const g = await guest("dmg@example.org", "dmg");
    S.setOverride({ drive: "d1", rel: "dmg/shut", email: "dmg@example.org", role: "none" });
    const file = path.join(data, "drive-shares.json"),
      kept = fs.readFileSync(file, "utf8"),
      half = kept.slice(0, kept.length / 2);
    fs.writeFileSync(file, half);
    const r = await g.get("file", "a.txt");
    assert.equal(r.status, 503);
    assert.ok(!/Settings|drive-shares/.test(r.text), "a guest isn't told why");
    assert.throws(() => S.createShare({ drive: "d1", rel: "dmg", email: "dmg@example.org" }), /damaged/);
    assert.throws(() => S.setOverride({ drive: "d1", rel: "dmg", email: "dmg@example.org", role: "view" }), /damaged/);
    assert.equal(fs.readFileSync(file, "utf8"), half);
    fs.writeFileSync(file, kept);
    assert.equal((await g.get("file", "shut/s.txt")).status, 404, "still closed once it's whole again");
    assert.equal((await g.get("file", "a.txt")).text, "a");
  });
});

describe("what isn't shared by accident", () => {
  it("a folder that takes the name of a shared file", async () => {
    put("Notes", "only this");
    const g = await guest("notes@example.org", "Notes");
    assert.equal((await g.get("file", "Notes")).text, "only this");
    fs.rmSync(path.join(root, "Notes"));
    put("Notes/private/pay.txt", "secret");
    S.listOverrides();
    assert.equal((await g.list("private")).status, 409);
    assert.equal((await g.get("file", "private/pay.txt")).status, 409);
    assert.deepEqual((await call("GET", "/api/drive/state", { cookie: g.cookie })).json.drives, []);
  });

  it("files that hold keys, by any of their names", async () => {
    const shut = [
      "server.key",
      "cert.pem",
      "login.ppk",
      "pass.kdbx",
      "prod.env",
      "id_ed25519_work",
      "id_rsa.old",
      ".envrc",
      ".env.example",
      ".git/config",
      ".cargo/credentials.toml",
      ".vault-token",
      "credentials.json",
      "client_secret_1.json",
      "terraform.tfstate",
      "home.ovpn",
      "SERVER.KEY2/../server.key",
    ];
    const open = ["environment.txt", "keynotes.txt", "my secrets.docx", "identity.txt", "monkey.jpg"];
    for (const p of [...shut.slice(0, -1), ...open]) put(`keys/${p}`, "secret");
    put("keys/Talk.key", Buffer.from("PK\x03\x04 a presentation"));
    const g = await guest("keys@example.org", "keys");
    for (const p of shut) assert.notEqual((await g.get("file", p)).status, 200, p);
    for (const p of [...open, "Talk.key"]) assert.equal((await g.get("file", p)).status, 200, p);
    assert.deepEqual((await g.list()).json.entries.map((e: any) => e.name).sort(), [...open, "Talk.key"].sort());
  });
});

it("the thumbnails' folder stays within its size, the oldest go first", async () => {
  const dir = path.join(data, "thumbs-test"),
    was = H.CACHE.max;
  fs.mkdirSync(dir);
  for (let i = 0; i < 10; i++) {
    const f = path.join(dir, `${i}.jpg`);
    fs.writeFileSync(f, Buffer.alloc(1000));
    fs.utimesSync(f, 1000 + i, 1000 + i);
  }
  H.CACHE.max = 5000;
  try {
    await H.trimThumbs(dir);
  } finally {
    H.CACHE.max = was;
  }
  assert.deepEqual(fs.readdirSync(dir).sort(), ["6.jpg", "7.jpg", "8.jpg", "9.jpg"]);
});

it("stopped, nothing of it runs any more", async () => {
  const pids = F.frontPids();
  assert.ok(pids.length);
  await S.stopShareServer();
  for (const pid of pids) assert.throws(() => process.kill(pid, 0));
  await assert.rejects(fetch(`http://127.0.0.1:${port}/`));
  if (WIN)
    assert.ok(
      !execFileSync("tasklist", { encoding: "utf8" })
        .split("\n")
        .some((l) => pids.some((p) => l.includes(` ${p} `) && /locked/.test(l))),
    );
});
