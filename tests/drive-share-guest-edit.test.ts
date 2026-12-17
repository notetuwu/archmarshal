// Sharing Drive folders, what a GUEST MAY CHANGE (server/share/edits.ts): delete, rename, move and make folders are
// each granted on their own (a share's or an override's `may`), none by default, an upload share included. Checked on
// the server for every request: the share's own folder, what's kept from the guest (inside a folder too), dot folders,
// names an upload is refused under, and taken names (nothing ever replaces what's there). An override through another
// drive, or one that only matches by name, never grants a power. Throwaway folders and ports.
// Run: npx tsx --test tests/drive-share-guest-edit.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "drive-edit-data-"));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "drive-edit-root-"));
process.env.PORTAL_DATA = data;
const put = (rel: string, text = rel) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
for (const d of ["work/dest", "work/empty", "del", "old/nm"]) fs.mkdirSync(path.join(root, d), { recursive: true });
put("box/keep.txt", "the original");
put("box/dup.txt", "the original dup");
for (const f of [
  "a.txt",
  "b.txt",
  "b3.txt",
  "dest/b3.txt",
  "sub/c.txt",
  "closed/x.txt",
  "outer/ok.txt",
  "outer/shut/y.txt",
  "keys/.ssh/id",
  "view/v.txt",
  "node_modules/config",
  "evil.txt",
])
  put(`work/${f}`);
put("del/a.txt");
put("del/b.txt");
put("del/sub/c.txt");
put("info.txt");

let S: typeof import("../server/share/server");
let port = 0;
before(async () => {
  fs.writeFileSync(
    path.join(data, "drive.json"),
    JSON.stringify({
      drives: [
        { id: "dg1", name: "Test", path: root, color: "#d64545" },
        { id: "dg2", name: "Work too", path: path.join(root, "work"), color: "#d64545" },
      ],
      pinned: [],
    }),
  );
  S = await import("../server/share/server");
  S.setSendMail(() => {});
  port = await S.startShareServer({ port: 0, here: true });
});
after(async () => {
  await S.stopShareServer();
  for (const d of [data, root]) fs.rmSync(d, { recursive: true, force: true });
});

const call = async (method: string, url: string, o: { cookie?: string; json?: unknown; raw?: string } = {}) => {
  const res = await fetch(`http://127.0.0.1:${port}${url}`, {
    method,
    redirect: "manual",
    headers: {
      ...(o.cookie ? { cookie: o.cookie } : {}),
      ...(o.json !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: o.json !== undefined ? JSON.stringify(o.json) : o.raw,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return {
    status: res.status,
    json,
    text,
    cookie: /am_share=([^;]+)/.exec(res.headers.get("set-cookie") || "")?.[1] || "",
  };
};
const signIn = async (email: string) => {
  const inv = await S.sendInvite(S.listShares().find((s) => s.email === email)!.id);
  const ok = await call("POST", `/inv/${inv!.token}`);
  assert.equal(ok.status, 200);
  return `am_share=${ok.cookie}`;
};
const exists = (rel: string) => fs.existsSync(path.join(root, rel));
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
const trashed = (name: string) =>
  (fs.existsSync(path.join(root, ".trash")) ? fs.readdirSync(path.join(root, ".trash")) : []).some((x) =>
    x.endsWith(` ${name}`),
  );
const NOTHING = { upload: false, delete: false, rename: false, move: false, mkdir: false };

describe("an upload share grants no changes", () => {
  let cookie = "",
    box = "";
  before(async () => {
    box = S.createShare({ drive: "dg1", rel: "box", email: "ann@example.org", role: "upload" }).id;
    cookie = await signIn("ann@example.org");
  });

  it("says so in its listing, and refuses every change", async () => {
    assert.deepEqual((await call("GET", `/api/drive/list?drive=${box}`, { cookie })).json.may, {
      ...NOTHING,
      upload: true,
    });
    const tries: [string, unknown][] = [
      ["delete", { items: ["keep.txt"] }],
      ["rename", { dir: "", from: "keep.txt", to: "k.txt" }],
      ["move", { from: "", items: ["keep.txt"], to: "" }],
      ["mkdir", { dir: "", name: "n" }],
    ];
    for (const [r, json] of tries)
      assert.equal((await call("POST", `/api/drive/${r}?drive=${box}`, { cookie, json })).status, 403, r);
    assert.equal(read("box/keep.txt"), "the original");
    assert.ok(!exists("box/n"));
  });

  it("never uploads over a file: a taken name is kept under another", async () => {
    const r = await call("POST", `/api/drive/upload?drive=${box}&dir=&name=dup.txt`, { cookie, raw: "new bytes" });
    assert.equal(r.status, 200);
    assert.equal(r.json.name, "dup (2).txt");
    assert.equal(read("box/dup.txt"), "the original dup");
    assert.equal(read("box/dup (2).txt"), "new bytes");
  });

  it("is refused before what's sent is read: a body past the limit is no matter", async () => {
    // (Read, it would be refused as too large, 400. Unread: who's asking decides, 401 or 403.)
    const big = JSON.stringify({ items: ["keep.txt"], pad: "x".repeat(100 * 1024) });
    const send = (cookieH: string) =>
      fetch(`http://127.0.0.1:${port}/api/drive/delete?drive=${box}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(cookieH ? { cookie: cookieH } : {}) },
        body: big,
      }).then((r) => r.status);
    assert.equal(await send(""), 401, "not signed in");
    assert.equal(await send(cookie), 403, "not granted");
    assert.equal(read("box/keep.txt"), "the original");
  });

  it("is what a share kept from before powers existed reads as", () => {
    const store = JSON.parse(fs.readFileSync(path.join(data, "drive-shares.json"), "utf8"));
    assert.equal(store.shares.find((s: any) => s.id === box).may, undefined);
  });
});

describe("one power grants only itself", () => {
  let cookie = "",
    del = "";
  before(async () => {
    del = S.createShare({ drive: "dg1", rel: "del", email: "dan@example.org", role: "view", may: ["delete"] }).id;
    cookie = await signIn("dan@example.org");
  });

  it("deletes into the drive's trash, and nothing else", async () => {
    assert.deepEqual((await call("GET", `/api/drive/list?drive=${del}`, { cookie })).json.may, {
      ...NOTHING,
      delete: true,
    });
    assert.equal(
      (await call("POST", `/api/drive/rename?drive=${del}`, { cookie, json: { dir: "", from: "b.txt", to: "b2.txt" } }))
        .status,
      403,
    );
    assert.equal(
      (await call("POST", `/api/drive/move?drive=${del}`, { cookie, json: { from: "", items: ["b.txt"], to: "sub" } }))
        .status,
      403,
    );
    assert.equal(
      (await call("POST", `/api/drive/mkdir?drive=${del}`, { cookie, json: { dir: "", name: "n" } })).status,
      403,
    );
    assert.equal(
      (await call("POST", `/api/drive/upload?drive=${del}&dir=&name=u.txt`, { cookie, raw: "u" })).status,
      403,
    );
    const r = await call("POST", `/api/drive/delete?drive=${del}`, { cookie, json: { items: ["a.txt", "sub"] } });
    assert.equal(r.status, 200, r.text);
    assert.ok(!exists("del/a.txt") && !exists("del/sub"));
    assert.ok(trashed("a.txt") && trashed("sub"), "in the trash, to be restored");
    assert.ok(exists("del/b.txt"));
  });

  it("never the share's own folder, nor anything outside it", async () => {
    for (const items of [
      [""],
      ["."],
      ["../box/keep.txt"],
      ["..%2Fbox%2Fkeep.txt"],
      ["/info.txt"],
      [path.join(root, "info.txt")],
    ]) {
      assert.notEqual(
        (await call("POST", `/api/drive/delete?drive=${del}`, { cookie, json: { items } })).status,
        200,
        JSON.stringify(items),
      );
    }
    assert.ok(exists("del") && exists("box/keep.txt") && exists("info.txt"));
  });

  it("nothing of the trash is theirs", async () => {
    assert.notEqual((await call("GET", `/api/drive/list?drive=${del}&dir=../.trash`, { cookie })).status, 200);
    assert.notEqual(
      (await call("POST", `/api/drive/delete?drive=${del}`, { cookie, json: { items: ["../.trash"] } })).status,
      200,
    );
  });
});

describe("every power, within what's theirs", () => {
  let cookie = "",
    work = "";
  before(async () => {
    work = S.createShare({
      drive: "dg1",
      rel: "work",
      email: "amy@example.org",
      role: "upload",
      may: ["delete", "rename", "move", "mkdir"],
    }).id;
    S.setOverride({ drive: "dg1", rel: "work/closed", email: "amy@example.org", role: "none" });
    S.setOverride({ drive: "dg1", rel: "work/outer/shut", email: "amy@example.org", role: "none" });
    S.setOverride({ drive: "dg1", rel: "work/view", email: "amy@example.org", role: "view" });
    cookie = await signIn("amy@example.org");
  });
  const post = (route: string, json: unknown) => call("POST", `/api/drive/${route}?drive=${work}`, { cookie, json });

  it("lists what it may do where", async () => {
    assert.deepEqual((await call("GET", `/api/drive/list?drive=${work}`, { cookie })).json.may, {
      upload: true,
      delete: true,
      rename: true,
      move: true,
      mkdir: true,
    });
    assert.deepEqual(
      (await call("GET", `/api/drive/list?drive=${work}&dir=view`, { cookie })).json.may,
      NOTHING,
      "a view override without powers takes them away",
    );
    assert.deepEqual(
      (await call("GET", `/api/drive/list?drive=${work}&dir=node_modules`, { cookie })).json.may,
      NOTHING,
      "nothing in node_modules",
    );
  });

  it("renames, never onto a taken name or a name an upload is refused under", async () => {
    assert.equal((await post("rename", { dir: "", from: "b.txt", to: "b2.txt" })).status, 200);
    assert.ok(exists("work/b2.txt") && !exists("work/b.txt"));
    assert.equal((await post("rename", { dir: "", from: "b2.txt", to: "a.txt" })).status, 409);
    assert.equal(read("work/a.txt"), "work/a.txt");
    assert.equal((await post("rename", { dir: "", from: "b2.txt", to: "dest" })).status, 409);
    assert.equal((await post("rename", { dir: "", from: "evil.txt", to: "evil.exe" })).status, 403);
    assert.equal((await post("rename", { dir: "", from: "evil.txt", to: ".bashrc" })).status, 403);
    assert.equal((await post("rename", { dir: "", from: "empty", to: ".git2" })).status, 403);
    assert.equal((await post("rename", { dir: "", from: "evil.txt", to: "../evil.txt" })).status, 400);
    assert.equal(
      (await post("rename", { dir: "node_modules", from: "config", to: "c" })).status,
      403,
      "nothing in node_modules",
    );
    assert.equal((await post("rename", { dir: "view", from: "v.txt", to: "w.txt" })).status, 403, "view override");
    assert.ok(exists("work/evil.txt") && exists("work/node_modules/config") && exists("work/view/v.txt"));
  });

  it("makes folders, never over one that's there", async () => {
    assert.equal((await post("mkdir", { dir: "", name: "made" })).status, 200);
    assert.ok(fs.statSync(path.join(root, "work/made")).isDirectory());
    assert.equal((await post("mkdir", { dir: "", name: "made" })).status, 409);
    assert.equal((await post("mkdir", { dir: "", name: "a.txt" })).status, 409);
    assert.equal((await post("mkdir", { dir: "", name: ".hidden" })).status, 403);
    assert.equal((await post("mkdir", { dir: "", name: "node_modules" })).status, 403);
    assert.equal((await post("mkdir", { dir: "view", name: "n" })).status, 403);
  });

  it("moves inside the share, never onto a taken name, into itself or out", async () => {
    assert.equal((await post("move", { from: "", items: ["b2.txt"], to: "dest" })).status, 200);
    assert.ok(exists("work/dest/b2.txt") && !exists("work/b2.txt"));
    const taken = await post("move", { from: "", items: ["b3.txt"], to: "dest" });
    assert.equal(taken.status, 409);
    assert.equal(read("work/b3.txt"), "work/b3.txt");
    assert.equal(read("work/dest/b3.txt"), "work/dest/b3.txt");
    assert.equal((await post("move", { from: "", items: ["dest"], to: "dest" })).status, 400);
    assert.equal((await post("move", { from: "", items: ["made"], to: "made" })).status, 400);
    assert.notEqual((await post("move", { from: "", items: ["a.txt"], to: "../box" })).status, 200);
    assert.notEqual((await post("move", { from: "", items: ["a.txt"], to: "closed" })).status, 200);
    assert.equal(
      (await post("move", { from: "", items: ["a.txt"], to: "view" })).status,
      403,
      "view override at the destination",
    );
    assert.ok(exists("work/a.txt") && !exists("box/a.txt"));
  });

  it("never takes along what's kept from them", async () => {
    assert.equal((await post("delete", { items: ["closed"] })).status, 404);
    assert.equal((await post("delete", { items: ["outer"] })).status, 403, "a closed folder inside");
    assert.equal((await post("move", { from: "", items: ["outer"], to: "dest" })).status, 403);
    assert.equal((await post("rename", { dir: "", from: "outer", to: "outer2" })).status, 403);
    assert.equal((await post("delete", { items: ["keys"] })).status, 403, "never-shared inside");
    assert.equal((await post("delete", { items: ["view"] })).status, 403, "a view override takes the power away");
    assert.ok(
      exists("work/closed/x.txt") &&
        exists("work/outer/shut/y.txt") &&
        exists("work/keys/.ssh/id") &&
        exists("work/view/v.txt"),
    );
    assert.equal((await post("delete", { items: ["outer/ok.txt"] })).status, 200, "what is theirs in it");
  });

  it("checks every thing before changing any", async () => {
    assert.equal((await post("delete", { items: ["a.txt", "closed"] })).status, 404);
    assert.ok(exists("work/a.txt"));
    assert.equal((await post("delete", { items: Array(201).fill("a.txt") })).status, 400);
  });

  it("deletes a thing named twice, or with what's in it, once and whole", async () => {
    put("work/twice/in.txt");
    put("work/once.txt");
    const r = await post("delete", { items: ["once.txt", "once.txt", "twice/in.txt", "twice"] });
    assert.equal(r.status, 200, r.text);
    assert.ok(!exists("work/once.txt") && !exists("work/twice"));
  });

  it("walks at most so much for one request, all its folders together", async () => {
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2000; j++) put(`work/heavy${i}/f${j}.txt`, "");
    assert.equal((await post("delete", { items: ["heavy0"] })).status, 200, "one folder within the limit");
    assert.equal(
      (await post("delete", { items: ["heavy1", "heavy2", "heavy3"] })).status,
      403,
      "6,000 together is too much",
    );
    assert.ok(exists("work/heavy1") && exists("work/heavy2") && exists("work/heavy3"), "and nothing went");
  });

  it("reads what a granted guest sends, up to its limit", async () => {
    const big = await post("delete", { items: ["a.txt"], pad: "x".repeat(100 * 1024) });
    assert.equal(big.status, 400, "too large, once it's theirs to send");
    assert.ok(exists("work/a.txt"));
  });
});

describe("overrides grant no power by the back door", () => {
  it("not through another drive on the same folder", async () => {
    const id = S.createShare({ drive: "dg1", rel: "work", email: "ola@example.org", role: "view" }).id;
    S.setOverride({ drive: "dg2", rel: "", email: "ola@example.org", role: "view", may: ["delete"] });
    const cookie = await signIn("ola@example.org");
    assert.equal((await call("GET", `/api/drive/list?drive=${id}`, { cookie })).json.may.delete, false);
    assert.equal(
      (await call("POST", `/api/drive/delete?drive=${id}`, { cookie, json: { items: ["a.txt"] } })).status,
      403,
    );
    assert.ok(exists("work/a.txt"));
  });

  it("not by name alone, on another folder that took the name", async () => {
    const id = S.createShare({ drive: "dg1", rel: "old", email: "nia@example.org", role: "view" }).id;
    S.setOverride({ drive: "dg1", rel: "old/nm", email: "nia@example.org", role: "view", may: ["delete"] });
    fs.renameSync(path.join(root, "old/nm"), path.join(root, "old/nm-was"));
    fs.mkdirSync(path.join(root, "old/nm"));
    const cookie = await signIn("nia@example.org");
    assert.equal((await call("GET", `/api/drive/list?drive=${id}&dir=nm`, { cookie })).json.may.delete, false);
    assert.equal(
      (await call("GET", `/api/drive/list?drive=${id}&dir=nm-was`, { cookie })).json.may.delete,
      true,
      "the folder it was set on keeps it",
    );
  });
});

describe("the owner's side", () => {
  it("grants powers to folders only, by known names, and keeps them when the role changes", () => {
    const file = S.createShare({ drive: "dg1", rel: "info.txt", email: "fay@example.org" });
    assert.throws(() => S.setShareAccess(file.id, { may: ["delete"] }), /only be looked at/);
    assert.throws(
      () => S.createShare({ drive: "dg1", rel: "info.txt", email: "fay@example.org", may: ["rename"] }),
      /only be looked at/,
    );
    assert.throws(
      () => S.setOverride({ drive: "dg1", rel: "info.txt", email: "fay@example.org", role: "view", may: ["delete"] }),
      /only be looked at/,
    );
    const s = S.createShare({ drive: "dg1", rel: "work", email: "gil@example.org", may: ["move"] });
    assert.throws(() => S.setShareAccess(s.id, { may: ["delete", "explode"] }), /is a list of/);
    assert.throws(() => S.setShareAccess(s.id, { may: "delete" }), /is a list of/);
    assert.deepEqual(S.setShareRole(s.id, "upload")!.may, ["move"]);
    assert.deepEqual(S.setShareAccess(s.id, { may: ["mkdir", "delete"] })!.may, ["delete", "mkdir"]);
    assert.equal(S.setShareAccess(s.id, { may: [] })!.may, undefined);
    const o = S.setOverride({
      drive: "dg1",
      rel: "work/sub2",
      email: "gil@example.org",
      role: "view",
      may: ["rename"],
    });
    assert.deepEqual(
      S.setOverride({ drive: "dg1", rel: "work/sub2", email: "gil@example.org", role: "upload" }).may,
      ["rename"],
      "kept when not named",
    );
    assert.equal(
      S.setOverride({ drive: "dg1", rel: "work/sub2", email: "gil@example.org", role: "none" }).may,
      undefined,
      "none grants nothing",
    );
    assert.ok(o.id);
  });
});
