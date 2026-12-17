// Sharing Drive folders, LINKS FOR APPS (server/share/applinks.ts): a bearer token for one folder, which a program sends
// as `Authorization: Bearer <token>` to the guest routes (desk.ts). A guest's acts as them, under its folder; the owner's
// as a share of its folder with no address. Each is limited to its folder (no `..`, no sibling, no other share), ends at
// once when it's revoked, its share is removed or its folder closed by an override, reads files in parts (Range), uploads
// only where allowed, and a wrong token counts as a failed try. Throwaway folders and ports.
// Run: npx tsx --test tests/drive-share-applinks.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "drive-applinks-data-"));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "drive-applinks-root-"));
process.env.PORTAL_DATA = data;
process.env.STRATA_DATA_DIR = path.join(data, "strata");
for (const d of ["trip/day1", "trip/day2", "trip/private", "other", "own/photos", "own/up"])
  fs.mkdirSync(path.join(root, d), { recursive: true });
fs.writeFileSync(path.join(root, "trip", "plan.txt"), "the plan");
fs.writeFileSync(path.join(root, "trip", "day1", "a.txt"), "0123456789abcdef");
fs.writeFileSync(path.join(root, "trip", "day2", "b.txt"), "day two");
fs.writeFileSync(path.join(root, "trip", "private", "p.txt"), "private");
fs.writeFileSync(path.join(root, "other", "o.txt"), "other");
fs.writeFileSync(path.join(root, "own", "photos", "x.txt"), "x");
fs.writeFileSync(path.join(root, "own", "secret.txt"), "beside the link's folder");

let S: typeof import("../server/share/server");
let A: typeof import("../server/share/api");
let T: typeof import("../server/share/tokens");
let L: typeof import("../server/share/applinks");
let port = 0;
before(async () => {
  fs.writeFileSync(
    path.join(data, "drive.json"),
    JSON.stringify({ drives: [{ id: "dl1", name: "Test", path: root, color: "#d64545" }], pinned: [] }),
  );
  S = await import("../server/share/server");
  A = await import("../server/share/api");
  T = await import("../server/share/tokens");
  L = await import("../server/share/applinks");
  S.setSendMail(() => {});
  port = await S.startShareServer({ port: 0, here: true });
  S.setPublicBase("https://box.example.ts.net:8443");
});
after(async () => {
  await S.stopShareServer();
  for (const d of [data, root]) fs.rmSync(d, { recursive: true, force: true });
});
beforeEach(() => T.resetTries());

const call = async (
  method: string,
  url: string,
  o: {
    cookie?: string;
    bearer?: string;
    auth?: string;
    json?: unknown;
    raw?: string | Buffer;
    headers?: Record<string, string>;
  } = {},
) => {
  const res = await fetch(`http://127.0.0.1:${port}${url}`, {
    method,
    redirect: "manual",
    headers: {
      ...(o.cookie ? { cookie: o.cookie } : {}),
      ...(o.bearer ? { authorization: `Bearer ${o.bearer}` } : {}),
      ...(o.auth ? { authorization: o.auth } : {}),
      ...(o.json !== undefined ? { "content-type": "application/json" } : {}),
      ...o.headers,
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
  return { status: res.status, json, text, headers: res.headers };
};
/** The owner's API (server/share/api.ts), as main.ts hands it over. */
const own = async (method: string, p: string, body: object = {}) => {
  let status = 0,
    sent = "";
  await new Promise<void>((done) => {
    const res: any = {
      headersSent: false,
      writableEnded: false,
      writeHead(s: number) {
        status = s;
        this.headersSent = true;
        return this;
      },
      end(c?: string) {
        if (c) sent = c;
        this.writableEnded = true;
        done();
      },
    };
    const req: any = { method, url: p, headers: { host: "localhost" } };
    void A.handleDriveShares(req, res, p, true, async () => body).then((hit) => {
      if (!hit) {
        status = 404;
        done();
      }
    });
  });
  return { status, body: sent ? JSON.parse(sent) : null };
};
const signIn = async (email: string) => {
  const inv = await S.sendInvite(S.listShares().find((s) => s.email === email)!.id);
  const res = await fetch(`http://127.0.0.1:${port}/inv/${inv!.token}`, { method: "POST" });
  assert.equal(res.status, 200);
  return `am_share=${/am_share=([^;]+)/.exec(res.headers.get("set-cookie") || "")![1]}`;
};
const made: string[] = [];
const tokenOf = (link: string) => {
  const m = /^https:\/\/box\.example\.ts\.net:8443\/app#([A-Za-z0-9_-]{43})$/.exec(link);
  assert.ok(m, `link format: ${link}`);
  made.push(m![1]);
  return m![1];
};

describe("a guest's link for apps", () => {
  let cookie = "",
    trip = "",
    other = "",
    token = "",
    id = "";
  before(async () => {
    trip = S.createShare({ drive: "dl1", rel: "trip", email: "gus@example.org", role: "upload" }).id;
    other = S.createShare({ drive: "dl1", rel: "other", email: "gus@example.org", role: "view" }).id;
    S.setOverride({ drive: "dl1", rel: "trip/day1/closed", email: "gus@example.org", role: "none" });
    cookie = await signIn("gus@example.org");
  });

  it("is made on the guest page for a folder of theirs, as the public address with the token after #", async () => {
    const r = await call("POST", "/api/applinks", {
      cookie,
      json: { drive: trip, dir: "day1", label: "Trip planner" },
    });
    assert.equal(r.status, 200, r.text);
    token = tokenOf(r.json.link);
    id = r.json.applink.id;
    assert.equal(r.json.applink.hash, undefined, "the hash is never handed out");
    assert.ok(
      !fs.readFileSync(path.join(data, "drive-share-applinks.json"), "utf8").includes(token),
      "only its hash is kept",
    );
    const mine = await call("GET", "/api/applinks", { cookie });
    assert.deepEqual(
      mine.json.links.map((l: any) => [l.id, l.label, l.name]),
      [[id, "Trip planner", "day1"]],
    );
    assert.equal((await call("POST", "/api/applinks", { cookie, json: { drive: other, dir: "../trip" } })).status, 400);
    assert.equal((await call("POST", "/api/applinks", { cookie, json: { drive: "nope", dir: "" } })).status, 404);
  });

  it("names a link to the share's own folder by that folder, in the list as when it was made", async () => {
    const r = await call("POST", "/api/applinks", { cookie, json: { drive: trip, dir: "" } });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.applink.name, "trip");
    const mine = await call("GET", "/api/applinks", { cookie });
    assert.equal(mine.json.links.find((l: any) => l.id === r.json.applink.id)?.name, "trip");
    assert.equal((await call("DELETE", `/api/applinks/${r.json.applink.id}`, { cookie })).status, 200);
  });

  it("shows exactly its folder as the one drive, and lists it", async () => {
    const st = await call("GET", "/api/drive/state", { bearer: token });
    assert.equal(st.status, 200);
    assert.deepEqual(
      st.json.drives.map((d: any) => [d.id, d.name]),
      [[id, "day1"]],
    );
    const ls = await call("GET", `/api/drive/list?drive=${id}&dir=`, { bearer: token });
    assert.deepEqual(
      ls.json.entries.map((e: any) => e.name),
      ["a.txt"],
    );
    assert.equal(ls.json.upload, true);
    for (const k of ["name", "dir", "size", "mtime", "ctime", "kind", "hasKids"]) assert.ok(k in ls.json.entries[0], k);
  });

  it("reads a file, and a part of one (Range)", async () => {
    const f = await call("GET", `/api/drive/file?drive=${id}&path=a.txt`, { bearer: token });
    assert.equal(f.status, 200);
    assert.equal(f.text, "0123456789abcdef");
    const part = await call("GET", `/api/drive/file?drive=${id}&path=a.txt`, {
      bearer: token,
      headers: { range: "bytes=2-5" },
    });
    assert.equal(part.status, 206);
    assert.equal(part.text, "2345");
    assert.equal(part.headers.get("content-range"), "bytes 2-5/16");
  });

  it("reaches nothing outside its folder: no .., no sibling, no other share, not the share's top", async () => {
    for (const q of [
      `file?drive=${id}&path=../plan.txt`,
      `file?drive=${id}&path=..%2Fplan.txt`,
      `file?drive=${id}&path=%252e%252e/plan.txt`,
      `list?drive=${id}&dir=..`,
      `list?drive=${id}&dir=../day2`,
      `file?drive=${id}&path=/trip/plan.txt`,
    ]) {
      const r = await call("GET", `/api/drive/${q}`, { bearer: token });
      assert.ok(r.status === 400 || r.status === 404, `${q}: ${r.status}`);
    }
    assert.equal(
      (await call("GET", `/api/drive/list?drive=${trip}`, { bearer: token })).status,
      404,
      "the share's own id",
    );
    assert.equal(
      (await call("GET", `/api/drive/list?drive=${other}`, { bearer: token })).status,
      404,
      "another share of theirs",
    );
    assert.equal((await call("GET", `/api/drive/list?drive=${id}&dir=closed`, { bearer: token })).status, 404);
  });

  it("can't change anything but by uploading, nor make links or sign in", async () => {
    assert.equal((await call("POST", "/api/drive/delete", { bearer: token, json: { items: ["a.txt"] } })).status, 403);
    assert.equal((await call("POST", "/api/drive/mkdir", { bearer: token, json: { dir: "", name: "x" } })).status, 403);
    assert.equal((await call("POST", "/api/applinks", { bearer: token, json: { drive: trip, dir: "" } })).status, 404);
    assert.equal((await call("GET", "/api/me", { bearer: token })).status, 404);
    assert.ok(fs.existsSync(path.join(root, "trip", "day1", "a.txt")));
  });

  it("uploads where the guest may, into its folder", async () => {
    const r = await call("POST", `/api/drive/upload?drive=${id}&dir=&name=new.txt`, { bearer: token, raw: "hello" });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.name, "new.txt");
    assert.equal(fs.readFileSync(path.join(root, "trip", "day1", "new.txt"), "utf8"), "hello");
    assert.equal(
      (await call("POST", `/api/drive/upload?drive=${id}&dir=..&name=up.txt`, { bearer: token, raw: "x" })).status,
      400,
    );
    assert.equal(
      (await call("POST", `/api/drive/upload?drive=${id}&dir=&name=run.exe`, { bearer: token, raw: "x" })).status,
      403,
      "upload-names.ts holds",
    );
  });

  it("doesn't mix with a browser's cookie: a bad token with a good cookie is refused, a good token ignores the cookie", async () => {
    assert.equal((await call("GET", "/api/drive/state", { bearer: "x".repeat(43), cookie })).status, 401);
    assert.equal((await call("GET", "/api/drive/state", { auth: "Basic abc", cookie })).status, 401);
    const st = await call("GET", "/api/drive/state", { bearer: token, cookie });
    assert.deepEqual(
      st.json.drives.map((d: any) => d.id),
      [id],
    );
  });

  it("is refused for a page of another site, and accepted without Origin or Sec-Fetch-Site", async () => {
    assert.equal(
      (await call("GET", "/api/drive/state", { bearer: token, headers: { origin: "https://evil.example" } })).status,
      403,
    );
    assert.equal((await call("GET", "/api/drive/state", { bearer: token })).status, 200);
  });

  it("ends at once when the folder is closed to the guest by an override, and opens again when it's taken away", async () => {
    S.setOverride({ drive: "dl1", rel: "trip/day1", email: "gus@example.org", role: "none" });
    assert.equal((await call("GET", `/api/drive/list?drive=${id}`, { bearer: token })).status, 404);
    assert.equal((await call("GET", `/api/drive/file?drive=${id}&path=a.txt`, { bearer: token })).status, 404);
    S.removeOverride("dl1", "trip/day1", "gus@example.org");
    S.setOverride({ drive: "dl1", rel: "trip", email: "gus@example.org", role: "none" });
    assert.equal((await call("GET", `/api/drive/list?drive=${id}`, { bearer: token })).status, 404, "closed above");
    S.removeOverride("dl1", "trip", "gus@example.org");
    S.setOverride({ drive: "dl1", rel: "trip/day1", email: "gus@example.org", role: "view" });
    assert.equal(
      (await call("GET", `/api/drive/list?drive=${id}`, { bearer: token })).json.upload,
      false,
      "a view override",
    );
    assert.equal(
      (await call("POST", `/api/drive/upload?drive=${id}&dir=&name=no.txt`, { bearer: token, raw: "x" })).status,
      403,
    );
    S.removeOverride("dl1", "trip/day1", "gus@example.org");
    assert.equal((await call("GET", `/api/drive/list?drive=${id}`, { bearer: token })).status, 200);
  });

  it("ends at once when the guest revokes it", async () => {
    const r = await call("POST", "/api/applinks", { cookie, json: { drive: trip, dir: "day2" } });
    const t2 = tokenOf(r.json.link);
    assert.equal((await call("GET", "/api/drive/state", { bearer: t2 })).status, 200);
    assert.equal((await call("DELETE", `/api/applinks/${r.json.applink.id}`, { cookie })).status, 200);
    assert.equal((await call("GET", "/api/drive/state", { bearer: t2 })).status, 401);
  });

  it("ends at once when the owner revokes it in Settings → Sharing", async () => {
    const r = await call("POST", "/api/applinks", { cookie, json: { drive: trip, dir: "day2" } });
    const t2 = tokenOf(r.json.link);
    assert.equal((await own("DELETE", `/api/drive-shares/applinks/${r.json.applink.id}`)).status, 200);
    assert.equal((await call("GET", "/api/drive/state", { bearer: t2 })).status, 401);
  });

  it("ends at once when its share is removed, and with the address's last share every link of theirs goes", async () => {
    const r = await call("POST", "/api/applinks", { cookie, json: { drive: other, dir: "" } });
    const t2 = tokenOf(r.json.link);
    assert.equal((await call("GET", "/api/drive/state", { bearer: t2 })).status, 200);
    S.removeShare(trip);
    assert.equal((await call("GET", "/api/drive/state", { bearer: token })).status, 401, "its share is gone");
    assert.equal((await call("GET", "/api/drive/state", { bearer: t2 })).status, 200, "another share's link stays");
    S.removeShare(other);
    assert.equal((await call("GET", "/api/drive/state", { bearer: t2 })).status, 401);
    assert.deepEqual(L.listLinks("gus@example.org"), []);
  });
});

describe("the owner's link for apps", () => {
  let view = "",
    vid = "",
    up = "",
    uid = "";
  it("is made for a folder, view or upload, and refused for what can't be shared", async () => {
    const r = await own("POST", "/api/drive-shares/applinks", {
      drive: "dl1",
      rel: "own/photos",
      role: "view",
      label: "Planner",
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    view = tokenOf(r.body.link);
    vid = r.body.applink.id;
    assert.equal(r.body.applink.name, "photos");
    const u = await own("POST", "/api/drive-shares/applinks", { drive: "dl1", rel: "own/up", role: "upload" });
    up = tokenOf(u.body.link);
    uid = u.body.applink.id;
    assert.equal(
      (await own("POST", "/api/drive-shares/applinks", { drive: "dl1", rel: "own/secret.txt", role: "view" })).status,
      400,
      "a file",
    );
    fs.mkdirSync(path.join(root, ".ssh"), { recursive: true });
    assert.equal(
      (await own("POST", "/api/drive-shares/applinks", { drive: "dl1", rel: ".ssh", role: "view" })).status,
      400,
      "never shared",
    );
    assert.equal(
      (await own("POST", "/api/drive-shares/applinks", { drive: "dl1", rel: "../", role: "view" })).status,
      400,
    );
    assert.equal(
      (await own("POST", "/api/drive-shares/applinks", { drive: "dl1", rel: "own", role: "admin" })).status,
      400,
    );
  });

  it("reads its folder only, and uploads only when it was made for that", async () => {
    const st = await call("GET", "/api/drive/state", { bearer: view });
    assert.deepEqual(
      st.json.drives.map((d: any) => [d.id, d.name]),
      [[vid, "photos"]],
    );
    assert.deepEqual(
      (await call("GET", `/api/drive/list?drive=${vid}`, { bearer: view })).json.entries.map((e: any) => e.name),
      ["x.txt"],
    );
    assert.equal((await call("GET", `/api/drive/file?drive=${vid}&path=../secret.txt`, { bearer: view })).status, 400);
    assert.equal(
      (await call("GET", `/api/drive/list?drive=${uid}`, { bearer: view })).status,
      404,
      "another link's folder",
    );
    assert.equal(
      (await call("POST", `/api/drive/upload?drive=${vid}&dir=&name=n.txt`, { bearer: view, raw: "x" })).status,
      403,
    );
    const ok = await call("POST", `/api/drive/upload?drive=${uid}&dir=&name=n.txt`, { bearer: up, raw: "hey" });
    assert.equal(ok.status, 200, ok.text);
    assert.equal(fs.readFileSync(path.join(root, "own", "up", "n.txt"), "utf8"), "hey");
    assert.match(
      (await call("POST", `/api/drive/upload?drive=${uid}&dir=&name=n.txt`, { bearer: up, raw: "again" })).json.name,
      /^n \(\d+\)\.txt$/,
      "never in another's place",
    );
  });

  it("follows its folder when the owner renames it in Drive, and another folder under the old name isn't it", async () => {
    fs.renameSync(path.join(root, "own", "photos"), path.join(root, "own", "pics"));
    (await import("../server/share/store")).followMove("dl1", "own/photos", "own/pics");
    assert.equal((await call("GET", `/api/drive/list?drive=${vid}`, { bearer: view })).status, 200);
    fs.renameSync(path.join(root, "own", "pics"), path.join(root, "own", "moved"));
    fs.mkdirSync(path.join(root, "own", "pics"));
    assert.equal(
      (await call("GET", `/api/drive/list?drive=${vid}`, { bearer: view })).status,
      409,
      "a new folder under its name",
    );
  });

  it("is revoked in Settings → Sharing, and Stop sharing takes every link", async () => {
    assert.equal((await own("DELETE", `/api/drive-shares/applinks/${vid}`)).status, 200);
    assert.equal((await call("GET", "/api/drive/state", { bearer: view })).status, 401);
    assert.equal((await call("GET", "/api/drive/state", { bearer: up })).status, 200);
    S.removeAllShares();
    assert.equal((await call("GET", "/api/drive/state", { bearer: up })).status, 401);
  });
});

describe("wrong tokens", () => {
  it("count as failed tries, like wrong invite links: then 429, while a right one still works", async () => {
    const u = await own("POST", "/api/drive-shares/applinks", { drive: "dl1", rel: "other", role: "view" });
    const good = tokenOf(u.body.link);
    const seen: number[] = [];
    for (let i = 0; i < 10; i++)
      seen.push((await call("GET", "/api/drive/state", { bearer: `${"a".repeat(42)}${i}` })).status);
    assert.deepEqual(seen.slice(0, 8), Array(8).fill(401));
    assert.deepEqual(seen.slice(8), [429, 429]);
    assert.equal((await call("GET", "/api/drive/state", { bearer: good })).status, 200);
  });

  it("count on the upload route as well: then 429, and nothing is written", async () => {
    const seen: number[] = [];
    for (let i = 0; i < 10; i++)
      seen.push(
        (await call("POST", "/api/drive/upload?drive=x&dir=&name=w.txt", { bearer: `${"b".repeat(42)}${i}`, raw: "x" }))
          .status,
      );
    assert.deepEqual(seen.slice(0, 8), Array(8).fill(401));
    assert.deepEqual(seen.slice(8), [429, 429]);
    assert.equal(
      (await call("GET", "/api/drive/state", { bearer: `${"c".repeat(43)}` })).status,
      429,
      "the same count as elsewhere",
    );
  });

  it("never writes the token to a log", async () => {
    const logs = fs
      .readdirSync(data)
      .filter((f) => f.endsWith(".log"))
      .map((f) => fs.readFileSync(path.join(data, f), "utf8"))
      .join("\n");
    assert.ok(logs.includes("app:gus@example.org") || logs.includes("app:owner"), "the who is logged");
    assert.ok(made.length > 5);
    for (const t of made) assert.ok(!logs.includes(t), "no token in the logs");
  });

  it("refuses a new link without a session before reading what was sent", async () => {
    const r = await call("POST", "/api/applinks", {
      raw: "x".repeat(100_000),
      headers: { "content-type": "application/json" },
    });
    assert.equal(r.status, 401);
  });

  it("opens /app as the guest page, for a browser", async () => {
    const r = await call("GET", "/app");
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type") || "", /text\/html/);
  });
});

describe("keeping trip files in step", () => {
  let cookie = "",
    tokUp = "",
    idUp = "",
    tokEdit = "",
    idEdit = "";
  const sync = path.join(root, "sync");
  before(async () => {
    fs.mkdirSync(path.join(sync, "group"), { recursive: true });
    fs.mkdirSync(path.join(sync, "closed"), { recursive: true });
    fs.writeFileSync(path.join(sync, "trip.json"), '{"v":1}');
    fs.writeFileSync(path.join(sync, "notes.txt"), "text");
    fs.writeFileSync(path.join(sync, "closed", "c.json"), "{}");
    T.resetTries();
    const up = S.createShare({ drive: "dl1", rel: "sync", email: "up@example.org", role: "upload" }).id;
    const ed = S.createShare({
      drive: "dl1",
      rel: "sync",
      email: "ed@example.org",
      role: "upload",
      may: ["delete"],
    }).id;
    S.setOverride({ drive: "dl1", rel: "sync/closed", email: "ed@example.org", role: "none" });
    const cUp = await signIn("up@example.org");
    cookie = await signIn("ed@example.org");
    let r = await call("POST", "/api/applinks", { cookie: cUp, json: { drive: up, dir: "" } });
    tokUp = tokenOf(r.json.link);
    idUp = r.json.applink.id;
    r = await call("POST", "/api/applinks", { cookie, json: { drive: ed, dir: "" } });
    tokEdit = tokenOf(r.json.link);
    idEdit = r.json.applink.id;
  });
  const etagIn = async (tok: string, id: string, name: string) =>
    (await call("GET", `/api/drive/list?drive=${id}`, { bearer: tok })).json.entries.find((e: any) => e.name === name)
      ?.etag;
  const put = (tok: string, id: string, p: string, body: string | Buffer, ifMatch?: string) =>
    call("PUT", `/api/drive/file?drive=${id}&path=${encodeURIComponent(p)}`, {
      bearer: tok,
      raw: body,
      headers: ifMatch === undefined ? {} : { "if-match": ifMatch },
    });

  it("gives every file a version in the list, in /meta and in the file's ETag, and a new one when it changes", async () => {
    const e1 = await etagIn(tokUp, idUp, "trip.json");
    assert.match(e1, /^[\w-]{20,}$/);
    const meta = await call("GET", `/api/drive/meta?drive=${idUp}&path=trip.json`, { bearer: tokUp });
    assert.deepEqual([meta.json.name, meta.json.size, meta.json.etag], ["trip.json", 7, e1]);
    assert.equal(typeof meta.json.mtime, "number");
    assert.equal(
      (await call("GET", `/api/drive/file?drive=${idUp}&path=trip.json`, { bearer: tokUp })).headers.get("etag"),
      `"${e1}"`,
    );
    fs.writeFileSync(path.join(sync, "trip.json"), '{"v":2}');
    assert.notEqual(await etagIn(tokUp, idUp, "trip.json"), e1);
    assert.equal((await call("GET", `/api/drive/meta?drive=${idUp}&path=gone.json`, { bearer: tokUp })).status, 404);
    assert.equal(
      (await call("GET", `/api/drive/meta?drive=${idUp}&path=../own/secret.txt`, { bearer: tokUp })).status,
      400,
    );
  });

  it("answers an upload with its version, also into a folder inside the link's", async () => {
    const r = await call("POST", `/api/drive/upload?drive=${idUp}&dir=group&name=new.json`, {
      bearer: tokUp,
      raw: "{}",
    });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.name, "new.json");
    assert.equal(
      r.json.etag,
      (await call("GET", `/api/drive/meta?drive=${idUp}&path=group/new.json`, { bearer: tokUp })).json.etag,
    );
  });

  it("doesn't let a link that may only upload replace a file", async () => {
    const e = await etagIn(tokUp, idUp, "trip.json");
    assert.equal((await put(tokUp, idUp, "trip.json", '{"v":9}', e)).status, 403);
    assert.equal(fs.readFileSync(path.join(sync, "trip.json"), "utf8"), '{"v":2}');
  });

  it("saves a new version where it may upload and delete: If-Match needed and checked, the old one kept in the trash", async () => {
    assert.equal((await put(tokEdit, idEdit, "trip.json", '{"v":3}')).status, 428);
    assert.equal((await put(tokEdit, idEdit, "trip.json", '{"v":3}', "nope")).status, 412);
    const e = await etagIn(tokEdit, idEdit, "trip.json");
    const r = await put(tokEdit, idEdit, "trip.json", '{"v":3}', `"${e}"`);
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.name, "trip.json");
    assert.equal(r.json.size, 7);
    assert.notEqual(r.json.etag, e);
    assert.equal(r.json.etag, await etagIn(tokEdit, idEdit, "trip.json"));
    assert.equal(fs.readFileSync(path.join(sync, "trip.json"), "utf8"), '{"v":3}');
    const kept = fs.readdirSync(path.join(root, ".trash")).filter((n) => n.endsWith("trip.json"));
    assert.ok(
      kept.some((n) => fs.readFileSync(path.join(root, ".trash", n), "utf8") === '{"v":2}'),
      "the replaced version is in the trash",
    );
    assert.ok(
      !fs.readdirSync(path.join(root, ".trash")).some((n) => n.startsWith(".saving-")),
      "nothing half-written is left",
    );
    assert.equal(
      (await put(tokEdit, idEdit, "trip.json", '{"v":4}', e)).status,
      412,
      "the old version again: someone saved in between",
    );
    const act = fs.readFileSync(path.join(data, "drive-activity.json"), "utf8");
    assert.ok(act.includes('"update"') && act.includes("app:ed@example.org"));
  });

  it("only replaces .json files, at most 25 MB, that are there and not closed to them, and never through the browser's session", async () => {
    assert.equal(
      (await put(tokEdit, idEdit, "notes.txt", "x", await etagIn(tokEdit, idEdit, "notes.txt"))).status,
      403,
    );
    assert.equal((await put(tokEdit, idEdit, "none.json", "{}", "x")).status, 404);
    assert.equal((await put(tokEdit, idEdit, "closed/c.json", "{}", "x")).status, 404);
    assert.equal((await put(tokEdit, idEdit, "../trip/plan.txt", "{}", "x")).status, 400);
    const e = await etagIn(tokEdit, idEdit, "trip.json");
    assert.equal((await put(tokEdit, idEdit, "trip.json", Buffer.alloc(25 * 1024 * 1024 + 1, 32), e)).status, 413);
    assert.equal(
      (
        await call(
          "PUT",
          `/api/drive/file?drive=${S.listShares().find((s) => s.email === "ed@example.org")!.id}&path=trip.json`,
          { cookie, raw: "{}", headers: { "if-match": e } },
        )
      ).status,
      403,
    );
    assert.equal((await put("b".repeat(43), idEdit, "trip.json", "{}", e)).status, 401);
    assert.equal(fs.readFileSync(path.join(sync, "trip.json"), "utf8"), '{"v":3}');
  });

  it('lets the owner\'s link replace files only when it was made to ("edit")', async () => {
    const v = await own("POST", "/api/drive-shares/applinks", { drive: "dl1", rel: "sync", role: "upload" });
    const ed = await own("POST", "/api/drive-shares/applinks", { drive: "dl1", rel: "sync", role: "edit" });
    const tv = tokenOf(v.body.link),
      te = tokenOf(ed.body.link);
    const e = await etagIn(te, ed.body.applink.id, "trip.json");
    assert.equal((await put(tv, v.body.applink.id, "trip.json", '{"v":5}', e)).status, 403);
    const r = await put(te, ed.body.applink.id, "trip.json", '{"v":5}', e);
    assert.equal(r.status, 200, r.text);
    assert.equal(fs.readFileSync(path.join(sync, "trip.json"), "utf8"), '{"v":5}');
    assert.equal(
      (await call("POST", "/api/drive/delete", { bearer: te, json: { items: ["trip.json"] } })).status,
      403,
      "still no other changes",
    );
  });
});
