// Sharing Drive folders, HOLES FOUND ON 2026-12-16 in what guests may change (edits.ts) and links for apps (applinks.ts),
// each closed and kept closed here: a right on one folder never reaches that folder itself from the one above; a change
// waiting in line is checked again when its turn comes; a guest's link stays with its folder, not with its name; a new
// version that can't be put in place leaves the old one there; a guest can't hide a folder from everyone, move the folder
// a drive is, or flood what Drive remembers. Throwaway folders and ports.
// Run: npx tsx --test tests/drive-share-edit-holes.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it, mock } from "node:test";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "drive-eholes-data-"));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "drive-eholes-root-"));
process.env.PORTAL_DATA = data;
process.env.STRATA_DATA_DIR = path.join(data, "strata");
const put = (rel: string, text = rel) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const exists = (rel: string) => fs.existsSync(path.join(root, rel));
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

let S: typeof import("../server/share/server");
let E: typeof import("../server/share/edits");
let St: typeof import("../server/share/state");
let Act: typeof import("../server/drive/activity");
let port = 0;
before(async () => {
  fs.mkdirSync(path.join(root, "outer/asdrive"), { recursive: true });
  fs.writeFileSync(
    path.join(data, "drive.json"),
    JSON.stringify({
      drives: [
        { id: "dh1", name: "Test", path: root, color: "#d64545" },
        { id: "dh2", name: "Inner", path: path.join(root, "outer/asdrive"), color: "#d64545" },
      ],
      pinned: [],
    }),
  );
  S = await import("../server/share/server");
  E = await import("../server/share/edits");
  St = await import("../server/share/state");
  Act = await import("../server/drive/activity");
  S.setSendMail(() => {});
  port = await S.startShareServer({ port: 0, here: true });
  S.setPublicBase("https://box.example.ts.net:8443");
});
after(async () => {
  await S.stopShareServer();
  for (const d of [data, root]) fs.rmSync(d, { recursive: true, force: true });
});

const call = async (
  method: string,
  url: string,
  o: { cookie?: string; bearer?: string; json?: unknown; raw?: string; ifMatch?: string } = {},
) => {
  const res = await fetch(`http://127.0.0.1:${port}${url}`, {
    method,
    redirect: "manual",
    headers: {
      ...(o.cookie ? { cookie: o.cookie } : {}),
      ...(o.bearer ? { authorization: `Bearer ${o.bearer}` } : {}),
      ...(o.ifMatch ? { "if-match": o.ifMatch } : {}),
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
const ALL = ["delete", "rename", "move", "mkdir"];
const signIn = async (email: string) => {
  const inv = await S.sendInvite(S.listShares().find((s) => s.email === email)!.id);
  return `am_share=${(await call("POST", `/inv/${inv!.token}`)).cookie}`;
};
const share = (rel: string, email: string, role: "view" | "upload" = "view", may: string[] = []) =>
  S.createShare({ drive: "dh1", rel, email, role, may }).id;
const change = (cookie: string, id: string, route: string, json: unknown) =>
  call("POST", `/api/drive/${route}?drive=${id}`, { cookie, json });
const linkTo = async (cookie: string, drive: string, dir: string) => {
  const r = await call("POST", "/api/applinks", { cookie, json: { drive, dir } });
  assert.equal(r.status, 200, r.text);
  return { token: String(r.json.link).split("#")[1], id: r.json.applink.id as string };
};
const etag = async (l: { token: string; id: string }, p: string) =>
  (await call("GET", `/api/drive/meta?drive=${l.id}&path=${p}`, { bearer: l.token })).json?.etag as string;
const save = (l: { token: string; id: string }, p: string, raw: string, ifMatch: string) =>
  call("PUT", `/api/drive/file?drive=${l.id}&path=${p}`, { bearer: l.token, raw, ifMatch });
/** Holds the line of changes until it's let go, so one asked for meanwhile waits. */
const hold = () => {
  let go!: () => void;
  const held = new Promise<void>((r) => {
    go = r;
  });
  void E.inLine(() => held);
  return go;
};
const soon = () => new Promise((r) => setTimeout(r, 250));

describe("a right on a folder isn't one on the folder itself", () => {
  it("not through a share of the folder above it", async () => {
    put("top/sub/a.txt");
    put("top/b.txt");
    const top = share("top", "ivy@example.org");
    share("top/sub", "ivy@example.org", "view", ALL);
    const cookie = await signIn("ivy@example.org");
    assert.equal((await change(cookie, top, "delete", { items: ["sub"] })).status, 403, "delete");
    assert.equal((await change(cookie, top, "rename", { dir: "", from: "sub", to: "sub2" })).status, 403, "rename");
    assert.ok(exists("top/sub/a.txt"));
    assert.equal(
      (await change(cookie, top, "rename", { dir: "sub", from: "a.txt", to: "a2.txt" })).status,
      200,
      "what's in it is theirs to change",
    );
  });
  it("not through an override that grants it there", async () => {
    put("ov/drop/a.txt");
    const id = share("ov", "joe@example.org");
    S.setOverride({ drive: "dh1", rel: "ov/drop", email: "joe@example.org", role: "upload", may: ALL });
    const cookie = await signIn("joe@example.org");
    assert.equal((await change(cookie, id, "delete", { items: ["drop"] })).status, 403);
    assert.equal((await change(cookie, id, "rename", { dir: "", from: "drop", to: "d2" })).status, 403);
    assert.ok(exists("ov/drop/a.txt"));
    assert.equal((await change(cookie, id, "delete", { items: ["drop/a.txt"] })).status, 200);
  });
});

describe("a change waiting in line is checked again when its turn comes", () => {
  it("a share taken away, a folder closed and a right withdrawn meanwhile", async () => {
    const cases: [string, (id: string, rel: string, email: string) => void][] = [
      [
        "removed",
        (id) => {
          S.removeShare(id);
        },
      ],
      [
        "closed",
        (_id, rel, email) => {
          S.setOverride({ drive: "dh1", rel, email, role: "none" });
        },
      ],
      [
        "withdrawn",
        (id) => {
          S.setShareAccess(id, { may: [] });
        },
      ],
    ];
    for (const [name, take] of cases) {
      put(`wait-${name}/a.txt`);
      const email = `${name}@example.org`,
        id = share(`wait-${name}`, email, "view", ALL),
        cookie = await signIn(email),
        go = hold();
      const asked = change(cookie, id, "delete", { items: ["a.txt"] });
      await soon();
      take(id, `wait-${name}`, email);
      go();
      assert.notEqual((await asked).status, 200, name);
      assert.ok(exists(`wait-${name}/a.txt`), name);
    }
  });
  it("sharing paused meanwhile", async () => {
    put("wait-p/a.txt");
    const id = share("wait-p", "pat@example.org", "view", ALL),
      cookie = await signIn("pat@example.org"),
      go = hold();
    const asked = change(cookie, id, "delete", { items: ["a.txt"] });
    await soon();
    St.setSharingState({ paused: true });
    go();
    const r = await asked;
    St.setSharingState({ paused: false });
    assert.notEqual(r.status, 200);
    assert.ok(exists("wait-p/a.txt"));
  });
  it("a new version through a link for apps, its link revoked meanwhile", async () => {
    put("wait-v/trip.json", '{"v":1}');
    const id = share("wait-v", "val@example.org", "upload", ["delete"]),
      cookie = await signIn("val@example.org");
    const l = await linkTo(cookie, id, ""),
      e = await etag(l, "trip.json"),
      go = hold();
    const asked = save(l, "trip.json", '{"v":2}', e);
    await soon();
    assert.equal((await call("DELETE", `/api/applinks/${l.id}`, { cookie })).status, 200);
    go();
    assert.notEqual((await asked).status, 200);
    assert.equal(read("wait-v/trip.json"), '{"v":1}');
  });
});

describe("a guest's link for apps stays with its folder", () => {
  it("another folder that takes the name isn't it; renamed in Drive or by a guest, it goes along", async () => {
    put("links/japan/a.txt", "japan");
    const id = share("links", "kim@example.org", "view", ["rename"]),
      cookie = await signIn("kim@example.org"),
      l = await linkTo(cookie, id, "japan");
    const list = () => call("GET", `/api/drive/list?drive=${l.id}`, { bearer: l.token });
    assert.deepEqual(
      (await list()).json.entries.map((x: any) => x.name),
      ["a.txt"],
    );
    assert.equal((await change(cookie, id, "rename", { dir: "", from: "japan", to: "nippon" })).status, 200);
    assert.deepEqual(
      (await list()).json?.entries?.map((x: any) => x.name),
      ["a.txt"],
      "renamed by the guest: still its folder",
    );
    fs.renameSync(path.join(root, "links/nippon"), path.join(root, "links/elsewhere")); // (Outside Archmarshal.)
    put("links/nippon/private.txt", "another folder");
    const r = await list();
    assert.notEqual(r.status, 200, "another folder under its name");
    assert.ok(!r.text.includes("private.txt"));
    assert.notEqual(
      (await call("GET", `/api/drive/file?drive=${l.id}&path=private.txt`, { bearer: l.token })).status,
      200,
    );
  });
});

describe("a new version that can't be put in place", () => {
  it("leaves the old one where it was", async () => {
    put("swap/trip.json", '{"v":1}');
    const id = share("swap", "lee@example.org", "upload", ["delete"]),
      l = await linkTo(await signIn("lee@example.org"), id, ""),
      e = await etag(l, "trip.json");
    const m = mock.method(fsp, "link", async () => {
      throw Object.assign(new Error("busy"), { code: "EBUSY" });
    });
    const r = await save(l, "trip.json", '{"v":2}', e);
    m.mock.restore();
    assert.notEqual(r.status, 200);
    assert.ok(exists("swap/trip.json"), "still there");
    assert.equal(read("swap/trip.json"), '{"v":1}');
  });
});

describe("what a guest can't do to everyone else", () => {
  it("make a shared folder look like Archmarshal's data, which is never shared", async () => {
    put("mark/keep.txt");
    put("mark/settings.json", "{}");
    put("mark/x.json", "{}");
    const id = share("mark", "max@example.org", "upload", ALL),
      cookie = await signIn("max@example.org");
    for (const n of ["running.json", "remote.json", "google.json", "drive-shares.json", "Remote.JSON"]) {
      assert.equal(
        (await call("POST", `/api/drive/upload?drive=${id}&dir=&name=${n}`, { cookie, raw: "{}" })).status,
        403,
        `upload ${n}`,
      );
      assert.equal((await change(cookie, id, "rename", { dir: "", from: "x.json", to: n })).status, 403, `rename ${n}`);
      assert.equal((await change(cookie, id, "mkdir", { dir: "", name: n })).status, 403, `mkdir ${n}`);
    }
    assert.equal((await call("GET", `/api/drive/list?drive=${id}`, { cookie })).status, 200);
  });
  it("move, rename or delete the folder another drive is, or one that holds it", async () => {
    put("outer/asdrive/a.txt");
    put("outer/b.txt");
    const id = share("", "ned@example.org", "view", ALL),
      cookie = await signIn("ned@example.org");
    assert.equal((await change(cookie, id, "rename", { dir: "outer", from: "asdrive", to: "x" })).status, 403);
    assert.equal((await change(cookie, id, "delete", { items: ["outer"] })).status, 403);
    assert.ok(exists("outer/asdrive/a.txt"));
    assert.equal((await change(cookie, id, "delete", { items: ["outer/b.txt"] })).status, 200);
  });
  it("push what the owner did out of Drive's activity, through a link for apps either", () => {
    const at = Date.now(),
      ev = (who: string) => ({ at, drive: "dh1", rel: "f", who, what: "update", detail: "" });
    const file = path.join(data, "drive-activity.json");
    fs.writeFileSync(
      file,
      JSON.stringify([
        ...Array.from({ length: 8000 }, () => ev("me")),
        ...Array.from({ length: 12_000 }, () => ev("app:eve@example.org")),
      ]),
    );
    for (let i = 0; i < 3; i++)
      Act.recordActivity({ drive: "dh1", rel: "f", who: "app:eve@example.org", what: "update" });
    const left = JSON.parse(fs.readFileSync(file, "utf8")) as { who: string }[];
    assert.equal(left.filter((x) => x.who === "me").length, 8000);
    assert.equal(left.filter((x) => x.who !== "me").length, 10_000);
  });
  it("keep Archmarshal busy writing down one request's changes one by one", async () => {
    for (let i = 0; i < 100; i++) put(`many/f${i}.txt`, "");
    const id = share("many", "oz@example.org", "view", ALL),
      cookie = await signIn("oz@example.org");
    const real = fs.writeFileSync;
    let writes = 0;
    const m = mock.method(fs, "writeFileSync", ((f: any, ...a: any[]) => {
      if (String(f).includes("drive-activity")) writes++;
      return (real as any)(f, ...a);
    }) as any);
    const r = await change(cookie, id, "delete", { items: Array.from({ length: 100 }, (_, i) => `f${i}.txt`) });
    m.mock.restore();
    assert.equal(r.status, 200, r.text);
    assert.ok(writes >= 1 && writes <= 2, `${writes} writes for one request`);
    assert.ok(fs.readFileSync(path.join(data, "drive-activity.json"), "utf8").includes("many/f99.txt"));
  });
  it("make folders without end: they count in the day's files, and are written down", async () => {
    fs.mkdirSync(path.join(root, "dirs"));
    const id = share("dirs", "pia@example.org", "view", ALL),
      cookie = await signIn("pia@example.org");
    assert.equal((await change(cookie, id, "mkdir", { dir: "", name: "one" })).status, 200);
    assert.equal(S.uploadUsage()["pia@example.org"]?.files, 1);
    assert.ok(Act.activityFor("dh1", "dirs/one", false).some((x) => x.who === "guest:pia@example.org"));
  });
});

describe("moving gives no right", () => {
  it("not to delete or rename what they couldn't where it was", async () => {
    put("gain/a.txt");
    put("gain/drop/in.txt");
    fs.mkdirSync(path.join(root, "gain/plain"));
    const id = share("gain", "quinn@example.org", "view", ["move"]);
    S.setOverride({
      drive: "dh1",
      rel: "gain/drop",
      email: "quinn@example.org",
      role: "upload",
      may: ["move", "delete"],
    });
    const cookie = await signIn("quinn@example.org");
    assert.equal((await change(cookie, id, "move", { from: "", items: ["a.txt"], to: "drop" })).status, 403);
    assert.ok(exists("gain/a.txt"));
    assert.equal(
      (await change(cookie, id, "move", { from: "", items: ["a.txt"], to: "plain" })).status,
      200,
      "to where they may no more",
    );
    assert.equal(
      (await change(cookie, id, "move", { from: "drop", items: ["in.txt"], to: "plain" })).status,
      200,
      "to where they may less",
    );
  });
});

describe("a guest's link made to only look", () => {
  it("reads, and changes nothing, whatever they may do themselves, by an override too; one made without that does what they may", async () => {
    put("look/trip.json", '{"v":1}');
    put("look/free/trip.json", '{"v":1}');
    const id = share("look", "ray@example.org", "upload", ["delete"]);
    S.setOverride({ drive: "dh1", rel: "look/free", email: "ray@example.org", role: "upload", may: ["delete"] });
    const cookie = await signIn("ray@example.org");
    assert.equal(
      (await call("POST", "/api/applinks", { cookie, json: { drive: id, dir: "", role: "edit" } })).status,
      400,
    );
    const r = await call("POST", "/api/applinks", { cookie, json: { drive: id, dir: "", role: "view" } });
    const l = { token: String(r.json.link).split("#")[1], id: r.json.applink.id as string },
      full = await linkTo(cookie, id, "");
    for (const p of ["trip.json", "free/trip.json"]) {
      const e = await etag(l, p),
        dir = p.includes("/") ? "free" : "";
      assert.ok(e, "read");
      assert.equal(
        (await call("GET", `/api/drive/list?drive=${l.id}&dir=${dir}`, { bearer: l.token })).json.upload,
        false,
      );
      assert.equal((await save(l, p, '{"v":2}', e)).status, 403, p);
      assert.equal(
        (await call("POST", `/api/drive/upload?drive=${l.id}&dir=${dir}&name=n.json`, { bearer: l.token, raw: "{}" }))
          .status,
        403,
        p,
      );
      assert.equal((await save(full, p, '{"v":2}', e)).status, 200, "as them");
    }
  });
});
