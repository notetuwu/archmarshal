// Sharing Drive folders: the holes found in the security review of 2026-12-15 (docs/sharing-security.md), each closed.
// What a guest must not read (the trash, a closed folder renamed, what lies beside a shared file, Archmarshal's own
// data), what they must not add, and what neither a guest nor a stranger can do to the computer (end the program, fill
// its memory or its disk, keep it busy, hold every connection). Throwaway folders and ports; no mail is ever sent.
// Run: npx tsx --test tests/drive-share-holes.test.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { makeZip } from "./fixtures/zip";

const WIN = process.platform === "win32";
const data = fs.mkdtempSync(path.join(os.tmpdir(), "drive-holes-data-"));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "drive-holes-root-"));
process.env.PORTAL_DATA = data;
const put = (p: string, text: string | Buffer) => {
  fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
  fs.writeFileSync(path.join(root, p), text);
};
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

let S: typeof import("../server/share/server");
let T: typeof import("../server/share/tokens");
let L: typeof import("../server/share/limits");
let R: typeof import("../server/drive/routes");
let port = 0,
  mailMs = 0;
const mails: { to: string; text: string }[] = [];

before(async () => {
  fs.writeFileSync(
    path.join(data, "drive.json"),
    JSON.stringify({ drives: [{ id: "d1", name: "Test", path: root, color: "#d64545" }], pinned: [] }),
  );
  S = await import("../server/share/server");
  T = await import("../server/share/tokens");
  L = await import("../server/share/limits");
  R = await import("../server/drive/routes");
  S.setSendMail(async (m) => {
    await sleep(mailMs);
    mails.push(m);
  });
  port = await S.startShareServer({ port: 0, here: true });
});
after(async () => {
  await S.stopShareServer();
  await (await import("../server/drive/pictures")).stopPictures();
  for (const d of [data, root]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
beforeEach(() => T.resetTries());

const call = async (
  method: string,
  url: string,
  o: { cookie?: string; body?: string; headers?: Record<string, string> } = {},
) => {
  const res = await fetch(`http://127.0.0.1:${port}${url}`, {
    method,
    redirect: "manual",
    headers: { ...(o.cookie ? { cookie: o.cookie } : {}), ...o.headers },
    body: o.body,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, text, json, headers: res.headers };
};
/** A guest with one share, signed in. */
const guest = (email: string, rel: string, role: "view" | "upload" = "view") => {
  const id = S.createShare({ drive: "d1", rel, email, role }).id,
    cookie = `am_share=${T.startSession(email).key}`;
  return {
    id,
    cookie,
    list: (dir = "") => call("GET", `/api/drive/list?drive=${id}&dir=${encodeURIComponent(dir)}`, { cookie }),
    read: (p: string) => call("GET", `/api/drive/file?drive=${id}&path=${encodeURIComponent(p)}`, { cookie }),
    get: (route: string, p: string) =>
      call("GET", `/api/drive/${route}?drive=${id}&path=${encodeURIComponent(p)}&rel=${encodeURIComponent(p)}`, {
        cookie,
      }),
    up: (name: string, dir = "", body = "x") =>
      call("POST", `/api/drive/upload?drive=${id}&dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(name)}`, {
        cookie,
        body,
      }),
  };
};
const names = (r: { json: any }) => (r.json?.entries || []).map((e: any) => e.name).sort();
/** The owner's own Drive, as main.ts hands it over. */
const owner = async (route: string, body: object) => {
  let status = 0;
  const res: any = {
    headersSent: false,
    writableEnded: false,
    writeHead(s: number) {
      status = s;
      this.headersSent = true;
      return this;
    },
    end() {
      this.writableEnded = true;
    },
  };
  await R.handleDrive(
    { method: "POST", headers: {} } as any,
    res,
    new URL(`http://x/api/drive/${route}?drive=d1`),
    true,
    async () => body,
  );
  return status;
};

describe("what a guest must not read", () => {
  it("the trash, by any name, though the whole drive is shared", async () => {
    put("gone.txt", "deleted");
    put("keep.txt", "keep");
    put("shut/fired.txt", "closed");
    const g = guest("trash@example.org", "", "upload");
    S.setOverride({ drive: "d1", rel: "shut", email: "trash@example.org", role: "none" });
    assert.equal(await owner("delete", { items: ["gone.txt", "shut/fired.txt"] }), 200);
    const inside = fs.readdirSync(path.join(root, ".trash"));
    assert.equal(inside.length, 2);
    const short = WIN
      ? execFileSync("cmd", ["/c", "dir", "/x", "/a", root], { encoding: "utf8" })
          .split("\n")
          .find((l) => /\.trash/i.test(l))
          ?.split(/\s+/)
          .find((w) => /~\d/.test(w))
      : "";
    for (const dir of [".trash", ".TRASH", "./.trash", ".trash/", "%2etrash", ...(short ? [short] : [])]) {
      assert.notEqual((await g.list(dir)).status, 200, `list ${dir}`);
      for (const f of inside)
        for (const route of ["file", "preview", "thumb", "notes"])
          assert.notEqual((await g.get(route, `${dir}/${f}`)).status, 200, `${route} ${dir}`);
      assert.notEqual((await g.up("in.txt", dir)).status, 200, `upload ${dir}`);
    }
    assert.equal((await g.up(".trash")).status, 403, "nor is it made a file");
    assert.throws(() => S.createShare({ drive: "d1", rel: ".trash", email: "trash@example.org" }), /can't be shared/);
    assert.equal((await g.read("keep.txt")).text, "keep", "the rest still answers");
  });

  it("a closed folder, renamed or moved in Drive", async () => {
    put("move/Private/pay.txt", "pay");
    put("move/other/o.txt", "o");
    put("move/a.txt", "a");
    const g = guest("move@example.org", "move");
    S.setOverride({ drive: "d1", rel: "move/Private", email: "move@example.org", role: "none" });
    assert.equal((await g.read("Private/pay.txt")).status, 404);
    assert.equal(await owner("rename", { dir: "move", from: "Private", to: "Private 2026" }), 200);
    assert.equal((await g.read("Private 2026/pay.txt")).status, 404, "renamed");
    assert.equal(await owner("move", { from: "move", items: ["Private 2026"], to: "move/other" }), 200);
    assert.equal((await g.read("other/Private 2026/pay.txt")).status, 404, "moved");
    assert.deepEqual(names(await g.list("other")), ["o.txt"], "nor listed");
    assert.equal(S.overridesOf("move@example.org")[0].rel, "move/other/Private 2026", "the override went along");
  });

  it("a closed folder, renamed or moved outside Archmarshal, or whose folder above is", async () => {
    put("out/Private/pay.txt", "pay");
    put("out/x/y.txt", "y");
    const g = guest("out@example.org", "out");
    S.setOverride({ drive: "d1", rel: "out/Private", email: "out@example.org", role: "none" });
    const at = (p: string) => path.join(root, "out", p);
    fs.renameSync(at("Private"), at("Holiday"));
    assert.equal((await g.read("Holiday/pay.txt")).status, 404, "renamed in Explorer");
    assert.deepEqual(names(await g.list()), ["x"]);
    fs.renameSync(at("Holiday"), at("x/Holiday"));
    assert.equal((await g.read("x/Holiday/pay.txt")).status, 404, "moved in Explorer");
    put("out/Private/new.txt", "new");
    assert.equal((await g.read("Private/new.txt")).status, 404, "a new folder under the old name is as closed");
    assert.equal(
      S.removeOverride("d1", "out/x/Holiday", "out@example.org"),
      true,
      "the owner takes it away where the folder is now",
    );
    assert.equal((await g.read("x/Holiday/pay.txt")).text, "pay");
  });

  it("an upload override doesn't pass to another folder under the old name", async () => {
    put("inbox/In/a.txt", "a");
    const g = guest("inbox@example.org", "inbox");
    S.setOverride({ drive: "d1", rel: "inbox/In", email: "inbox@example.org", role: "upload" });
    assert.equal((await g.up("1.txt", "In")).status, 200);
    fs.renameSync(path.join(root, "inbox/In"), path.join(root, "inbox/Old"));
    put("inbox/In/b.txt", "b");
    assert.equal((await g.up("2.txt", "In")).status, 403);
    assert.equal((await g.up("2.txt", "Old")).status, 200);
  });

  it("a shared file closed to them, and what lies beside one", async () => {
    put("papers/one.txt", "one");
    put("papers/two-secret.txt", "two");
    const g = guest("file@example.org", "papers/one.txt");
    assert.deepEqual(names(await g.list()), ["one.txt"]);
    for (const p of [
      "/api/list?path=papers",
      `/api/list?share=${g.id}&path=papers`,
      "/api/read?path=papers/one.txt",
      "/api/shares",
    ]) {
      const r = await call("GET", p, { cookie: g.cookie });
      assert.equal(r.status, 404, `${p}: the older routes are gone`);
      assert.ok(!r.text.includes("secret"));
    }
    S.setOverride({ drive: "d1", rel: "papers", email: "file@example.org", role: "none" });
    for (const route of ["file", "preview", "notes"]) assert.equal((await g.get(route, "one.txt")).status, 404, route);
    assert.deepEqual((await call("GET", "/api/drive/state", { cookie: g.cookie })).json.drives, []);
  });

  it("Archmarshal's own data folder, inside what's shared", async () => {
    put("pc/app/settings.json", '{"key":"sk-1"}');
    put("pc/app/remote.json", "{}");
    put("pc/app/chats/c.json", "chat");
    put("pc/ok/settings.json", "{}");
    const g = guest("data@example.org", "pc", "upload");
    assert.deepEqual(names(await g.list()), ["ok"]);
    for (const p of ["app/settings.json", "app/chats/c.json"]) assert.equal((await g.read(p)).status, 404, p);
    assert.equal((await g.up("x.txt", "app/chats")).status, 404);
    assert.equal((await g.read("ok/settings.json")).status, 200, "another program's settings are only files");
    assert.throws(
      () => S.createShare({ drive: "d1", rel: "pc/app/chats", email: "data@example.org" }),
      /can't be shared/,
    );
  });

  it("the recycle bin of a disk shared whole", async () => {
    put("$RECYCLE.BIN/S-1-5-21-1/$RABC.txt", "deleted in Explorer");
    put("System Volume Information/x.txt", "x");
    put("bin.txt", "b");
    const g = guest("bin@example.org", "", "upload");
    const seen = names(await g.list());
    assert.ok(seen.includes("bin.txt") && !seen.some((n: string) => /recycle|volume/i.test(n)), seen.join());
    for (const d of ["$RECYCLE.BIN", "$Recycle.Bin", "System Volume Information"])
      assert.equal((await g.list(d)).status, 404, d);
    assert.equal((await g.read("$RECYCLE.BIN/S-1-5-21-1/$RABC.txt")).status, 404);
    assert.throws(
      () => S.createShare({ drive: "d1", rel: "$RECYCLE.BIN", email: "bin@example.org" }),
      /can't be shared/,
    );
  });

  it("a folder closed through one drive, through another that holds it too", async () => {
    put("nest/Private/p.txt", "p");
    put("nest/in/deep/q.txt", "q");
    put("nest/in/r.txt", "r");
    const file = path.join(data, "drive.json"),
      kept = fs.readFileSync(file, "utf8"),
      d = JSON.parse(kept);
    d.drives.push(
      { id: "d2", name: "Nest", path: path.join(root, "nest"), color: "#d64545" },
      { id: "d3", name: "Deep", path: path.join(root, "nest", "in", "deep"), color: "#d64545" },
    );
    fs.writeFileSync(file, JSON.stringify(d));
    try {
      const who = "nest@example.org",
        cookie = `am_share=${T.startSession(who).key}`;
      const a = S.createShare({ drive: "d2", rel: "", email: who, role: "upload" }).id,
        b = S.createShare({ drive: "d3", rel: "", email: who }).id;
      const read = async (id: string, p: string) =>
        (await call("GET", `/api/drive/file?drive=${id}&path=${p}`, { cookie })).status;
      assert.deepEqual([await read(a, "Private/p.txt"), await read(b, "q.txt")], [200, 200]);
      S.setOverride({ drive: "d1", rel: "nest/Private", email: who, role: "none" });
      S.setOverride({ drive: "d1", rel: "nest/in", email: who, role: "none" });
      assert.deepEqual([await read(a, "Private/p.txt"), await read(a, "in/r.txt")], [404, 404], "closed here too");
      assert.equal(await read(b, "q.txt"), 404, "and in a drive inside the closed folder");
      assert.deepEqual(names(await call("GET", `/api/drive/list?drive=${a}&dir=`, { cookie })), []);
      fs.rmSync(path.join(root, "nest/Private"), { recursive: true });
      put("nest/Private/new.txt", "n");
      assert.equal(await read(a, "Private/new.txt"), 404, "a new folder under the old name as well");
      S.setOverride({ drive: "d1", rel: "nest", email: who, role: "upload" });
      S.setOverride({ drive: "d2", rel: "in", email: who, role: "view" });
      assert.equal(
        S.overridesOf(who).filter((o) => /in$/.test(o.rel)).length,
        1,
        "one folder has one override, whichever drive it's set through",
      );
      assert.equal(await read(a, "in/r.txt"), 200, "opened again through the other drive");
    } finally {
      fs.writeFileSync(file, kept);
    }
  });

  it("a closed folder with a % in its name, by its short name or any encoding", async () => {
    put("pct/My%20pay/p.txt", "pay");
    put("pct/100%25/a.txt", "a");
    put("pct/My pay/o.txt", "o");
    const g = guest("pct@example.org", "pct");
    assert.equal((await g.read("My%20pay/p.txt")).text, "pay", "it opens under its own name");
    assert.equal((await g.read("100%25/a.txt")).text, "a");
    S.setOverride({ drive: "d1", rel: "pct/My%20pay", email: "pct@example.org", role: "none" });
    assert.deepEqual(names(await g.list()), ["100%25", "My pay"]);
    const shorts = WIN
      ? execFileSync("cmd", ["/c", "dir", "/x", "/a", path.join(root, "pct")], { encoding: "utf8" }).match(
          /\S+~\d\S*/g,
        ) || []
      : [];
    for (const n of ["My%20pay", "MY%20PAY", ...shorts]) {
      let name = n;
      for (let i = 0; i < 14; i++) {
        assert.notEqual((await g.read(`${name}/p.txt`)).text, "pay", name.slice(0, 60));
        name = encodeURIComponent(name);
      }
    }
    assert.equal((await g.read("My pay/o.txt")).text, "o", "another folder isn't closed with it");
  });

  it("another folder that took the name of the one shared", async () => {
    put("trip/a.txt", "a");
    const g = guest("trip@example.org", "trip");
    fs.renameSync(path.join(root, "trip"), path.join(root, "trip 2026"));
    put("trip/taxes.txt", "taxes");
    assert.equal((await g.read("taxes.txt")).status, 409);
    assert.deepEqual((await call("GET", "/api/drive/state", { cookie: g.cookie })).json.drives, []);
    S.createShare({ drive: "d1", rel: "trip", email: "trip@example.org" });
    assert.equal((await g.read("taxes.txt")).text, "taxes", "shared again by the owner, it is");
    put("letter.txt", "1");
    const f = guest("letter@example.org", "letter.txt");
    put("new.txt", "2");
    fs.renameSync(path.join(root, "new.txt"), path.join(root, "letter.txt"));
    assert.equal(
      (await f.read("letter.txt")).text,
      "2",
      "a shared file saved anew (a new file in its place) stays shared",
    );
  });

  it("a closed folder through a drawing that shows its files, named as a photo", async () => {
    const { createRequire } = await import("node:module"),
      sharp = createRequire(import.meta.url)("sharp");
    put(
      "draw/shut/s.png",
      await sharp({ create: { width: 50, height: 50, channels: 3, background: "#f00" } })
        .png()
        .toBuffer(),
    );
    put("draw/shut/s.txt", "secret");
    const g = guest("draw@example.org", "draw", "upload");
    S.setOverride({ drive: "d1", rel: "draw/shut", email: "draw@example.org", role: "none" });
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:xi="http://www.w3.org/2001/XInclude" width="50" height="50"><image xlink:href="shut/s.png" width="50" height="50"/><text y="20"><xi:include href="shut/s.txt" parse="text"/></text></svg>';
    for (const n of ["a.jpg", "b.png", "c.webp", "d.gif", "e.tiff", "f.avif"]) {
      assert.equal((await g.up(n, "", svg)).status, 200);
      assert.equal((await g.get("thumb", n)).status, 404, `${n} isn't drawn`);
    }
    for (const [n, kind] of [
      ["ok.jpg", "jpeg"],
      ["ok.png", "png"],
      ["ok.webp", "webp"],
      ["ok.gif", "gif"],
      ["ok.tiff", "tiff"],
      ["ok.avif", "avif"],
    ]) {
      put(
        `draw/${n}`,
        await sharp({ create: { width: 60, height: 40, channels: 3, background: "#123" } })
          .toFormat(kind)
          .toBuffer(),
      );
      assert.equal((await g.get("thumb", n)).status, 200, `${n} still has a thumbnail`);
    }
  });

  it("a closed file a program saved anew, then renamed", async () => {
    for (const [f, t] of [
      ["pay", "v1"],
      ["other", "o"],
      ["away", "v1"],
    ]) {
      put(`saved/${f}.txt`, t);
      await sleep(40);
    } // (Not in the same moment.)
    const g = guest("saved@example.org", "saved"),
      at = (p: string) => path.join(root, "saved", p);
    for (const f of ["pay.txt", "away.txt"])
      S.setOverride({ drive: "d1", rel: `saved/${f}`, email: "saved@example.org", role: "none" });
    // (As programs save: the old one put aside, the new one in its place.)
    fs.writeFileSync(at("pay.tmp"), "v2");
    fs.renameSync(at("pay.txt"), at("pay.bak"));
    fs.renameSync(at("pay.tmp"), at("pay.txt"));
    S.listOverrides(); // (What the share server does every few seconds.)
    fs.renameSync(at("pay.txt"), at("pay 2026.txt"));
    assert.equal((await g.read("pay 2026.txt")).status, 404, "the new one");
    assert.equal((await g.read("pay.bak")).status, 404, "and the one put aside");
    assert.deepEqual(names(await g.list()), ["other.txt"]);
    assert.equal(S.removeOverride("d1", "saved/pay 2026.txt", "saved@example.org"), true, "opened where it is now");
    assert.equal((await g.read("pay 2026.txt")).text, "v2");
    // Renamed before anyone looked: told by when it was made, which Windows and most programs keep.
    const born = fs.statSync(at("away.txt"), { bigint: true }).birthtimeNs;
    fs.writeFileSync(at("away.tmp"), "v2");
    fs.rmSync(at("away.txt"));
    fs.renameSync(at("away.tmp"), at("away.txt"));
    if (fs.statSync(at("away.txt"), { bigint: true }).birthtimeNs === born) {
      fs.renameSync(at("away.txt"), at("away 2026.txt"));
      assert.equal((await g.read("away 2026.txt")).status, 404);
    }
  });

  it("but files made in the same moment as a closed one aren't closed with it", async () => {
    const at = (p: string) => path.join(root, "twins", p),
      born = new Map<bigint, string>();
    let twins: string[] = [];
    for (let i = 0; i < 2000 && !twins.length; i++) {
      put(`twins/f${i}.txt`, "x");
      const t = fs.statSync(at(`f${i}.txt`), { bigint: true }).birthtimeNs;
      if (born.has(t)) twins = [born.get(t)!, `f${i}.txt`];
      else born.set(t, `f${i}.txt`);
    }
    if (!twins.length) return; // (A disk that tells every two apart.)
    const g = guest("twins@example.org", "twins");
    S.setOverride({ drive: "d1", rel: `twins/${twins[0]}`, email: "twins@example.org", role: "none" });
    assert.deepEqual([(await g.read(twins[0])).status, (await g.read(twins[1])).status], [404, 200]);
    fs.renameSync(at(twins[0]), at("moved.txt"));
    assert.deepEqual([(await g.read("moved.txt")).status, (await g.read(twins[1])).status], [404, 200]);
    console.log("# twins found");
  });

  it("a new folder under the name of one that was opened inside a closed one", async () => {
    put("reopen/Private/Pub/ok.txt", "ok");
    const g = guest("reopen@example.org", "reopen");
    S.setOverride({ drive: "d1", rel: "reopen/Private/Pub", email: "reopen@example.org", role: "view" });
    S.setOverride({ drive: "d1", rel: "reopen/Private", email: "reopen@example.org", role: "none" });
    assert.equal((await g.read("Private/Pub/ok.txt")).status, 404, "closed means everything in it");
    fs.renameSync(path.join(root, "reopen/Private/Pub"), path.join(root, "reopen/Private/Old"));
    put("reopen/Private/Pub/new.txt", "secret");
    for (const p of ["Private/Pub/new.txt", "Private/Old/ok.txt"]) assert.equal((await g.read(p)).status, 404, p);
  });

  it("where programs keep keys and sign-ins", async () => {
    const shut = [
      ".ssh/id_x",
      ".aws/credentials",
      ".claude/.credentials.json",
      ".git-credentials",
      "proj/.env",
      "proj/.env.local",
      "AppData/Roaming/a.txt",
      "keys/id_ed25519",
      ".config/gh/hosts.yml",
      "proj/.env.example",
      "proj/.git/config",
    ];
    for (const p of [...shut, "proj/environment.txt"]) put(`me/${p}`, "secret");
    const g = guest("me@example.org", "me", "upload");
    for (const p of shut) assert.equal((await g.read(p)).status, 404, p);
    for (const p of ["proj/environment.txt"]) assert.equal((await g.read(p)).status, 200, p);
    assert.deepEqual(names(await g.list()), ["keys", "proj"]);
    assert.equal((await g.up("a.txt", "AppData/Roaming")).status, 404);
    for (const rel of ["me/.ssh", "me/AppData/Roaming", "me/proj/.env"])
      assert.throws(() => S.createShare({ drive: "d1", rel, email: "me@example.org" }), /can't be shared/, rel);
  });

  it("the disk the system is on", async () => {
    const { SYSTEM_DISK } = await import("../server/drive/private"),
      D = await import("../server/drive/store");
    const ways = WIN ? [SYSTEM_DISK, SYSTEM_DISK.toLowerCase(), `${SYSTEM_DISK}Windows\\..`] : ["/", "/usr/.."];
    for (const p of ways) assert.throws(() => D.addDrive("", p), /can't be a drive/, p);
    assert.ok(!D.availableDrives().includes(SYSTEM_DISK));
    const file = path.join(data, "drive.json"),
      kept = fs.readFileSync(file, "utf8"),
      d = JSON.parse(kept),
      shares = path.join(data, "drive-shares.json");
    d.drives.push({ id: "sys", name: "System", path: SYSTEM_DISK, color: "#d64545" });
    fs.writeFileSync(file, JSON.stringify(d));
    try {
      assert.throws(() => S.createShare({ drive: "sys", rel: "", email: "sys@example.org" }), /can't be shared/);
      // (One made a drive and shared before it couldn't be.)
      const s = JSON.parse(fs.readFileSync(shares, "utf8"));
      s.shares.push({
        id: "sold",
        drive: "sys",
        rel: "",
        email: "sys@example.org",
        role: "view",
        created: 1,
        lastSeen: 1,
      });
      fs.writeFileSync(shares, JSON.stringify(s));
      const r = await call("GET", "/api/drive/list?drive=sold&dir=", {
        cookie: `am_share=${T.startSession("sys@example.org").key}`,
      });
      assert.equal(r.status, 409);
      S.removeShare("sold");
    } finally {
      fs.writeFileSync(file, kept);
    }
  });

  it("where the files are on this computer, or who its user is", async () => {
    put("say/a.txt", "a");
    const g = guest("say@example.org", "say", "upload");
    const said = [
      await g.up("n".repeat(300)),
      await g.up("ok".repeat(60) + "ü".repeat(100)),
      await g.read("nope.txt"),
      await g.list("nope"),
      await g.get("thumb", "a.txt"),
    ];
    for (const r of said) {
      assert.notEqual(r.status, 200);
      assert.notEqual(r.status, 500);
      assert.ok(!/[A-Z]:\\|drive-holes|ENOENT/.test(r.text), r.text);
    }
  });
});

describe("what a guest must not add", () => {
  it("files that act by lying there, and names that deceive", async () => {
    put("add/.git/HEAD", "x");
    put("add/.vscode/settings.json", "{}");
    put("add/node_modules/p/i.js", "x");
    put("add/sub/s.txt", "s");
    const g = guest("add@example.org", "add", "upload");
    for (const n of [
      "desktop.ini",
      "Desktop.INI",
      "a.lnk",
      "b.URL",
      "c.scf",
      "d.library-ms",
      "CLAUDE.md",
      "agents.md",
      ".env",
      ".mcp.json",
      "photo‮gpj.exe",
      "a.theme",
      "b.themepack",
      "AGENT.md",
      "SKILL.md",
      "copilot-instructions.md",
    ]) {
      assert.equal((await g.up(n)).status, 403, JSON.stringify(n));
    }
    for (const d of [".git", ".vscode"])
      assert.equal((await g.up("hook.txt", d)).status, 404, `${d}: it isn't there for them`);
    for (const d of ["node_modules", "node_modules/p"]) assert.equal((await g.up("hook.txt", d)).status, 403, d);
    assert.equal((await g.up("notes.md", "sub")).status, 200);
    assert.equal((await g.up("Straße (1).jpg", "sub")).status, 200);
  });

  it("programs and code, what they load from beside them, and names that hide their ending", async () => {
    put("run/Setup.exe", "x");
    const g = guest("run@example.org", "run", "upload");
    for (const n of [
      "version.dll",
      "Setup.exe.config",
      "Setup.exe.manifest",
      "Setup.exe.local",
      "python311._pth",
      "json.py",
      "package.json",
      "Makefile",
      "docker-compose.yml",
      "a.EXE",
      "a.bat",
      "a.ps1",
      "a.js",
      "a.hta",
      "a.reg",
      "a.sh",
      "lib.so.6",
      "a.rdp",
      "a.wsb",
      "a.diagcab",
      "a.iso",
      "a.vhdx",
      "a.docm",
      "a.XLSM",
      "a.iqy",
      "a.slk",
      `Invoice.pdf${" ".repeat(20)}.txt`,
    ])
      assert.equal((await g.up(n)).status, 403, n);
    assert.match((await g.up("tool.exe")).text, /zip/, "and says how to send them");
    for (const n of [
      "photo.jpg",
      "film.mp4",
      "letter.docx",
      "sheet.xlsx",
      "code.zip",
      "notes.json",
      "Dr. Who.pdf",
      "a.b.c.txt",
      "no ending",
      "site.html",
    ])
      assert.equal((await g.up(n)).status, 200, n);
  });

  it("to a new folder that took the name of one they could upload to", async () => {
    put("top2/In/a.txt", "a");
    const g = guest("top2@example.org", "top2");
    S.createShare({ drive: "d1", rel: "top2/In", email: "top2@example.org", role: "upload" });
    assert.equal((await g.up("1.txt", "In")).status, 200);
    fs.renameSync(path.join(root, "top2/In"), path.join(root, "top2/Old"));
    put("top2/In/b.txt", "b");
    assert.equal((await g.up("2.txt", "In")).status, 403);
    assert.equal((await g.read("In/b.txt")).status, 200, "still looked at, through the folder above");
  });

  it("without the mark Windows gives what comes from the internet", { skip: !WIN }, async () => {
    put("mark/a.txt", "a");
    const g = guest("mark@example.org", "mark", "upload");
    assert.equal((await g.up("letter.docx")).status, 200);
    assert.match(fs.readFileSync(path.join(root, "mark", "letter.docx:Zone.Identifier"), "utf8"), /ZoneId=3/);
  });

  it("anything through a share of one file", async () => {
    put("top.txt", "top");
    const g = guest("onefile@example.org", "top.txt");
    assert.throws(() => S.setShareRole(g.id, "upload"), /only be looked at/);
    // (Even had it been kept so before.)
    const file = path.join(data, "drive-shares.json"),
      kept = JSON.parse(fs.readFileSync(file, "utf8"));
    kept.shares.find((s: any) => s.id === g.id).role = "upload";
    fs.writeFileSync(file, JSON.stringify(kept));
    assert.equal((await g.up("planted.txt")).status, 403);
    assert.notEqual(
      (await call("POST", "/api/upload?path=&name=planted.txt", { cookie: g.cookie, body: "x" })).status,
      200,
    );
    assert.ok(!fs.existsSync(path.join(root, "planted.txt")));
  });

  it("over another's file: the same name at the same moment keeps both, and a broken upload leaves nothing", async () => {
    put("both/a.txt", "a");
    const g = guest("both@example.org", "both", "upload");
    const sent = await Promise.all(["A", "B", "C", "D"].map((b) => g.up("same.txt", "", b)));
    assert.deepEqual(
      sent.map((r) => r.status),
      [200, 200, 200, 200],
    );
    assert.deepEqual(
      sent.map((r) => fs.readFileSync(path.join(root, "both", r.json.name), "utf8")),
      ["A", "B", "C", "D"],
    );
    await new Promise<void>((ok) => {
      const r = http.request({
        host: "127.0.0.1",
        port,
        method: "POST",
        path: `/api/drive/upload?drive=${g.id}&dir=&name=half.bin`,
        headers: { cookie: g.cookie, "content-length": "1000" },
      });
      r.on("error", () => ok());
      r.write("x".repeat(500));
      setTimeout(() => r.destroy(), 300);
    });
    await sleep(400);
    assert.ok(!fs.readdirSync(path.join(root, "both")).some((n) => n.startsWith("half")));
  });
});

describe("who gets in", () => {
  it("an invite opened from webmail works; another site's request doesn't", async () => {
    put("mail/a.txt", "a");
    const inv = await S.sendInvite(S.createShare({ drive: "d1", rel: "mail", email: "mail@example.org" }).id);
    // (fetch sets these headers itself: a plain request says what a browser would.)
    const open = (p: string, mode: string, dest: string) =>
      new Promise<number>((ok) => {
        http.get(
          {
            host: "127.0.0.1",
            port,
            path: p,
            headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": mode, "sec-fetch-dest": dest },
          },
          (r) => {
            r.resume();
            ok(r.statusCode || 0);
          },
        );
      });
    assert.equal(await open(`/inv/${inv!.token}`, "no-cors", "image"), 403, "as a picture on another page");
    assert.equal(await open(`/inv/${inv!.token}`, "navigate", "iframe"), 403, "in a frame of another page");
    assert.equal(await open("/api/me", "navigate", "document"), 403, "only the page and invites");
    for (let i = 0; i < 10; i++) await call("POST", `/inv/wrong${i}`);
    assert.equal(await open(`/inv/${inv!.token}`, "navigate", "document"), 200, "clicked");
    for (const ua of ["Discordbot/2.0", "WhatsApp/2", "Mozilla/5.0"]) {
      const seen = await fetch(`http://127.0.0.1:${port}/inv/${inv!.token}`, { headers: { "user-agent": ua } });
      assert.equal(seen.headers.get("set-cookie"), null, "a preview of the link signs nobody in");
    }
    assert.equal(
      (await call("POST", `/inv/${inv!.token}`, { headers: { origin: "https://evil.example" } })).status,
      403,
      "nor does another site press the button",
    );
    const pressed = await call("POST", `/inv/${inv!.token}`);
    assert.equal(pressed.status, 200, "and the link still works after all that, wrong tries of others included");
    assert.match(pressed.headers.get("set-cookie") || "", /am_share=/);
    T.resetTries();
    assert.equal((await call("POST", `/inv/${inv!.token}`)).status, 403, "once");
    for (const f of fs.readdirSync(data).filter((n) => n.includes(".log")))
      assert.ok(!fs.readFileSync(path.join(data, f), "utf8").includes(inv!.token), `${f} doesn't hold the token`);
  });

  it("a share taken away ends the sign-in and its links: sharing again later starts anew", async () => {
    put("again/a.txt", "a");
    const g = guest("again@example.org", "again"),
      inv = await S.sendInvite(g.id);
    S.removeShare(g.id);
    S.createShare({ drive: "d1", rel: "again", email: "again@example.org" });
    assert.equal((await call("GET", "/api/me", { cookie: g.cookie })).status, 401);
    assert.equal((await call("POST", `/inv/${inv!.token}`)).status, 403);
  });

  it("a device that never had access can't ask for a code, and one whose shares are gone neither", async () => {
    put("time/a.txt", "a");
    const g = guest("time@example.org", "time"),
      cookie = `am_share_device=${T.rememberDevice("time@example.org")}`;
    assert.equal(
      (await call("POST", "/request-code", { body: JSON.stringify({ email: "time@example.org" }) })).status,
      403,
    );
    mailMs = 600;
    const began = Date.now();
    assert.equal((await call("POST", "/request-code", { cookie })).status, 200);
    assert.ok(Date.now() - began < 300, "it doesn't wait for the mail");
    await sleep(700);
    mailMs = 0;
    assert.equal(mails.at(-1)?.to, "time@example.org", "which goes all the same");
    S.removeShare(g.id);
    T.resetTries();
    assert.equal((await call("GET", "/api/known", { cookie })).json.email, null);
    assert.equal((await call("POST", "/request-code", { cookie })).status, 403);
  });
});

describe("what nobody can do to the computer", () => {
  it("end the program with a file that can't be read", async () => {
    put("locked/a.txt", "a");
    put("locked/b.txt", "b");
    const g = guest("locked@example.org", "locked"),
      file = path.join(root, "locked", "a.txt"),
      me = os.userInfo().username;
    if (WIN) execFileSync("icacls", [file, "/deny", `${me}:(RD)`]);
    else fs.chmodSync(file, 0);
    try {
      const r = await g.read("a.txt");
      if (WIN || process.getuid?.() !== 0) assert.equal(r.status, 403);
      await sleep(100);
      assert.equal((await g.read("b.txt")).text, "b", "still running");
    } finally {
      if (WIN) execFileSync("icacls", [file, "/remove:d", me]);
      else fs.chmodSync(file, 0o600);
    }
  });

  it("leave files open by breaking downloads off", async () => {
    put("big/big.bin", Buffer.alloc(20e6));
    const g = guest("big@example.org", "big"),
      file = path.join(root, "big", "big.bin");
    const { default: fsp } = await import("node:fs/promises");
    const real = fsp.open,
      open: any[] = [];
    (fsp as any).open = async (...a: any[]) => {
      const fh = await (real as any)(...a);
      if (String(a[0]) === fs.realpathSync(file)) open.push(fh);
      return fh;
    };
    try {
      for (let i = 0; i < 10; i++)
        await new Promise<void>((ok) => {
          const r = http.get(
            {
              host: "127.0.0.1",
              port,
              agent: false,
              path: `/api/drive/file?drive=${g.id}&path=big.bin`,
              headers: { cookie: g.cookie },
            },
            (res) =>
              res.once("data", () => {
                r.destroy();
                ok();
              }),
          );
          r.on("error", () => {});
        });
      await sleep(500);
    } finally {
      (fsp as any).open = real;
    }
    assert.equal(open.length, 10);
    assert.deepEqual(
      open.map((fh) => fh.fd),
      Array(10).fill(-1),
      "every one closed",
    );
  });

  it("fill the memory with addresses", async () => {
    const before = L.keysKept();
    for (let i = 0; i < 60; i++)
      assert.equal(
        (
          await call("POST", "/request-code", {
            body: JSON.stringify({ email: `${i}${"x".repeat(60_000)}@example.org` }),
          })
        ).status,
        403,
      );
    for (let i = 0; i < 60; i++)
      await call("POST", "/request-code", { body: JSON.stringify({ email: `n${i}@example.org` }) });
    assert.ok(L.keysKept() - before <= 25, `${L.keysKept() - before} kept: only those within the visitor's own limit`);
    for (let i = 0; i < 60_000; i++) L.note(`t:${i}`);
    assert.ok(L.keysKept() <= 50_000);
  });

  it("push what they opened out of the log, or the owner's history out of the activity", async () => {
    const { createRequire } = await import("node:module"),
      sharp = createRequire(import.meta.url)("sharp");
    put(
      "log/pic.png",
      await sharp({ create: { width: 40, height: 40, channels: 3, background: "#123" } })
        .png()
        .toBuffer(),
    );
    put("log/a.txt", "a");
    const g = guest("log@example.org", "log"),
      files = () =>
        fs
          .readFileSync(path.join(data, "drive-shares-files.log"), "utf8")
          .split("\n")
          .filter((l) => l.includes("log@example.org"));
    assert.equal((await g.get("thumb", "pic.png")).status, 200);
    assert.match(
      fs.readFileSync(path.join(data, "drive-shares.log"), "utf8"),
      /log@example\.org\tGET \/api\/drive\/thumb\S*pic\.png/,
      "thumbnails are logged too",
    );
    for (const p of ["a.txt", "./a.txt", "a.txt", ".//a.txt"]) assert.equal((await g.read(p)).status, 200);
    await g.read("nope.txt");
    assert.equal(files().length, 1, "one line, however often and however it's asked for");
    assert.match(files()[0], /opened \S+ a\.txt$/);
    const act = await import("../server/drive/activity"),
      file = path.join(data, "drive-activity.json");
    const ev = (i: number, who: string) => ({ at: i, drive: "d1", rel: `f${i}`, who, what: "upload", detail: "" });
    fs.writeFileSync(
      file,
      JSON.stringify([ev(0, "me"), ...Array.from({ length: 10_000 }, (_, i) => ev(i + 1, "guest:log@example.org"))]),
    );
    act.recordActivity({ drive: "d1", rel: "new.txt", who: "guest:log@example.org", what: "upload" });
    const left = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(left.length, 10_001);
    assert.equal(left[0].who, "me");
    assert.equal(left[1].at, 2, "the oldest guest's went");
    assert.equal(left.at(-1).rel, "new.txt");
    fs.rmSync(file);
  });

  it("hold it up with a name that's taken thousands of times", async () => {
    const { uniqueName } = await import("../server/drive/safe"),
      dir = path.join(root, "taken");
    put("taken/a.txt", "");
    for (let i = 2; i <= 4000; i++) if (i !== 3500) fs.writeFileSync(path.join(dir, `A (${i}).txt`), "");
    const began = performance.now();
    assert.equal(uniqueName(dir, "a.txt"), WIN ? "a (3500).txt" : "a (2).txt");
    const took = performance.now() - began;
    console.log(`# a free name took ${Math.round(took)} ms`);
    assert.ok(took < 100, `${took} ms`);
  });

  it("fill the disk with the log", async () => {
    const size = () =>
      fs
        .readdirSync(data)
        .filter((n) => n.includes(".log"))
        .reduce((n, f) => n + fs.statSync(path.join(data, f)).size, 0);
    const a = size();
    for (let i = 0; i < 20; i++) await call("GET", `/x?${"q".repeat(14_000)}`);
    assert.ok(size() - a < 20 * 600, "a line is short");
    for (let i = 0; i < 600; i++) L.note("req:127.0.0.1");
    const b = size();
    for (let i = 0; i < 50; i++) assert.equal((await call("GET", "/x")).status, 429);
    assert.equal(size(), b, "past the limit nothing is written");
    const file = path.join(data, "drive-shares-visitors.log");
    fs.writeFileSync(file, Buffer.alloc(6e6));
    T.resetTries();
    await call("GET", "/x");
    assert.ok(fs.statSync(file).size < 1000, "and a full one is put aside");
  });

  it("keep it busy with a crafted document", async () => {
    const n = 500_000,
      g = (put("evil/a.txt", "a"), guest("evil@example.org", "evil"));
    const evil: Record<string, Record<string, string>> = {
      "strings.xlsx": {
        "xl/sharedStrings.xml": `<si>${"<".repeat(n)}</si>`,
        "xl/worksheets/sheet1.xml": '<row><c t="s"><v>0</v></c></row>',
      },
      "cells.xlsx": { "xl/worksheets/sheet1.xml": `<row>${`<c r="A1">${"<v>".repeat(800)}</c>`.repeat(190)}</row>` },
      "book.xlsx": { "xl/workbook.xml": '<sheet name="'.repeat(n / 13), "xl/worksheets/sheet1.xml": "<row/>" },
      "runs.docx": { "word/document.xml": `<w:p>${"<w:t ".repeat(n / 5)}</w:p>` },
      "open.odt": { "content.xml": `<text:p>${"<text:s ".repeat(n / 8)}</text:p>` },
      "slide.pptx": { "ppt/slides/slide1.xml": `<a:p>${"<a:t>".repeat(n / 5)}</a:p>` },
      "big.docx": { "word/document.xml": "<w:p><w:r><w:t>a &#99999999; &#1114112; b</w:t></w:r></w:p>" },
    };
    for (const [name, parts] of Object.entries(evil)) {
      put(`evil/${name}`, makeZip(parts));
      const began = performance.now(),
        r = await g.get("preview", name),
        took = performance.now() - began;
      assert.equal(r.status, 200, name);
      assert.ok(took < 1000, `${name} took ${Math.round(took)} ms`);
    }
  });

  it("make it unpack a picture too large for it", async () => {
    const { createRequire } = await import("node:module"),
      sharp = createRequire(import.meta.url)("sharp");
    const { PIXELS_MAX } = await import("../server/drive/thumb");
    // (A PNG that says it's 60000 × 60000: only its head is looked at.)
    const png: Buffer = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#123" } })
      .png()
      .toBuffer();
    png.writeUInt32BE(60_000, 16);
    png.writeUInt32BE(60_000, 20);
    const crc = (await import("node:zlib")).crc32(png.subarray(12, 29));
    png.writeUInt32BE(crc >>> 0, 29);
    assert.ok(60_000 ** 2 > PIXELS_MAX);
    put("pics/bomb.png", png);
    put(
      "pics/ok.png",
      await sharp({ create: { width: 800, height: 600, channels: 3, background: "#123" } })
        .png()
        .toBuffer(),
    );
    const g = guest("pics@example.org", "pics");
    assert.equal((await g.get("thumb", "bomb.png")).status, 404);
    assert.equal((await g.get("thumb", "ok.png")).status, 200);
    assert.ok(
      !fs.readdirSync(path.join(data, "drive-thumbs")).some((n) => n.endsWith(".tmp")),
      "nothing half-made is left",
    );
  });

  it("hold everything up with a folder of thousands of files", async () => {
    for (let i = 0; i < 3000; i++) put(`many/f${i}.txt`, "x");
    const g = guest("many@example.org", "many");
    S.setOverride({ drive: "d1", rel: "many/f7.txt", email: "many@example.org", role: "none" });
    let worst = 0,
      last = performance.now();
    const tick = setInterval(() => {
      const now = performance.now();
      worst = Math.max(worst, now - last);
      last = now;
    }, 5);
    const all = await Promise.all(Array.from({ length: 12 }, () => g.list()));
    clearInterval(tick);
    assert.ok(
      all.every((r) => r.json.entries.length === 2999),
      "each whole, but for the closed one",
    );
    console.log(`# held up ${Math.round(worst)} ms at most`);
    assert.ok(worst < 400, `held up ${Math.round(worst)} ms`);
  });

  it("hold every connection with requests that never finish", async () => {
    const was = L.LIMITS.bodyMs,
      socks: net.Socket[] = [];
    (L.LIMITS as any).bodyMs = 600;
    const status = () =>
      new Promise<number>((ok) => {
        http
          .get({ host: "127.0.0.1", port, path: "/", agent: false }, (r) => {
            r.resume();
            ok(r.statusCode || 0);
          })
          .on("error", () => ok(0));
      });
    try {
      for (let i = 0; i < 300; i++) {
        const s = net.connect(port, "127.0.0.1");
        s.on("error", () => {});
        s.resume();
        s.write("POST /request-code HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 1000\r\n\r\n{");
        socks.push(s);
      }
      await sleep(250);
      assert.equal(await status(), 429, "one visitor has only so many at once");
      const other = await new Promise<number>((ok) => {
        http
          .get(
            { host: "127.0.0.1", port, path: "/", agent: false, headers: { "x-forwarded-for": "203.0.113.9" } },
            (r) => {
              r.resume();
              ok(r.statusCode || 0);
            },
          )
          .on("error", () => ok(0));
      });
      assert.equal(other, 200, "everyone else gets in meanwhile");
      await sleep(1200);
      assert.equal(socks.filter((s) => !s.destroyed).length, 0, "they're ended");
      assert.equal(await status(), 200);
    } finally {
      (L.LIMITS as any).bodyMs = was;
      for (const s of socks) s.destroy();
    }
  });

  it("count as many visitors from one IPv6 connection", () => {
    const of = (ip: string) =>
      L.clientOf({ socket: { remoteAddress: "127.0.0.1" }, headers: { "x-forwarded-for": ip } } as any);
    assert.equal(of("2001:db8:1:2:3:4:5:6"), of("2001:db8:1:2::9"));
    assert.equal(of("2001:0db8:0001:0002:ffff::1"), of("2001:db8:1:2::9"));
    assert.notEqual(of("2001:db8:1:3::9"), of("2001:db8:1:2::9"));
    assert.notEqual(of("2001:db8::9"), of("2001:db8:1:2::9"));
    assert.equal(of("::ffff:203.0.113.7"), of("203.0.113.7"));
    assert.notEqual(of("203.0.113.7"), of("203.0.113.8"));
  });
});
