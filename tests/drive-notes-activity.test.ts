// The Drive's descriptions, its activity list and its "opened" events (server/drive/notes.ts, activity.ts,
// routes.ts), the events the sharing routes leave (server/share/api.ts: shared with, access removed, access
// changed), and a guest's upload as the guest's (server/share/guest.ts, over the share server). Throwaway folders
// and ports only; no mail is ever sent (the hook is a stand-in here). Run: npx tsx --test tests/drive-notes-activity.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { after, before, describe, it } from "node:test";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "drive-notes-data-"));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "drive-notes-root-"));
process.env.PORTAL_DATA = data; // the data folder, set before anything imports it
fs.mkdirSync(path.join(root, "sub"));
fs.writeFileSync(path.join(root, "a.txt"), "hi");
fs.writeFileSync(
  path.join(data, "drive.json"),
  JSON.stringify({ drives: [{ id: "dnotes1", name: "Notes", path: root, color: 0 }], pinned: [] }),
);

let R: typeof import("../server/drive/routes");
let A: typeof import("../server/drive/activity");
let N: typeof import("../server/drive/notes");
let S: typeof import("../server/share/server");
let SH: typeof import("../server/share/api");
let shareId = "",
  guestCookie = "",
  sharePort = 0;
const driveId = "dnotes1";

before(async () => {
  R = await import("../server/drive/routes");
  A = await import("../server/drive/activity");
  N = await import("../server/drive/notes");
  S = await import("../server/share/server");
  SH = await import("../server/share/api");
  S.setSendMail(() => {
    /* no mail goes anywhere here; the invite's link is still answered with */
  });
  sharePort = await S.startShareServer({ port: 0, here: true });
  // (A guest signed in through an invite link, to upload into the share as the guest.)
  const share = S.createShare({ drive: driveId, rel: "sub", email: "Guest@Example.com", role: "upload" });
  shareId = share.id;
  const inv = await S.sendInvite(share.id);
  const res = await fetch(`http://127.0.0.1:${sharePort}/inv/${inv!.token}`, { method: "POST", redirect: "manual" });
  guestCookie = /am_share=([^;]+)/.exec(res.headers.get("set-cookie") || "")?.[1] || "";
  assert.ok(guestCookie, "the guest is signed in");
});
after(async () => {
  await S.stopShareServer();
  for (const d of [data, root]) fs.rmSync(d, { recursive: true, force: true });
});

/** One call to a set of routes over a made-up request and response. `target` is what the routes take as their
 *  third argument: the URL (the Drive's routes) or the path (the sharing routes'). */
const call = async (
  fn: (req: any, res: any, target: any, local: boolean, body: () => Promise<any>) => Promise<boolean>,
  method: string,
  url: string,
  target: any,
  body: object = {},
  req?: any,
) => {
  let status = 0,
    sent = Buffer.alloc(0);
  const chunks: Buffer[] = [];
  await new Promise<void>((done) => {
    const res: any = {
      headersSent: false,
      writableEnded: false,
      writeHead(s: number) {
        status = s;
        this.headersSent = true;
        return this;
      },
      write(c: Buffer) {
        chunks.push(Buffer.from(c));
        return true;
      },
      end(c?: string | Buffer) {
        if (c) chunks.push(Buffer.from(c));
        sent = Buffer.concat(chunks);
        this.writableEnded = true;
        done();
      },
      on() {
        return this;
      },
      once() {
        return this;
      },
      emit() {
        return true;
      },
      removeListener() {
        return this;
      },
    };
    const r: any = req || { method, url, headers: {} };
    void fn(r, res, target, true, async () => body).then((hit) => {
      if (!hit) {
        status = 404;
        done();
      }
    });
  });
  return { status, text: sent.toString("utf8"), json: JSON.parse(sent.toString("utf8") || "{}") };
};
/** One call to the Drive's routes (server/drive/routes.ts). */
const driveCall = (method: string, url: string, body: object = {}, req?: any) =>
  call(R.handleDrive, method, url, new URL(url, "http://localhost"), body, req);
/** One call to the sharing routes (server/share/api.ts). */
const shareCall = (method: string, url: string, body: object = {}) =>
  call(SH.handleDriveShares, method, url, url.split("?")[0], body);

const eventsAt = async (rel: string, subtree = false) => {
  const r = await driveCall(
    "GET",
    `/api/drive/activity?drive=${driveId}&rel=${encodeURIComponent(rel)}&subtree=${subtree ? "1" : "0"}`,
  );
  assert.equal(r.status, 200);
  return r.json as {
    events: { at: number; drive: string; rel: string; who: string; what: string; detail: string }[];
    lastOpened: number;
  };
};

describe("descriptions (server/drive/notes.ts)", () => {
  it("saves and reads one item's description, and keeps items apart", async () => {
    const put = await driveCall("PUT", "/api/drive/notes", { drive: driveId, rel: "a.txt", text: "The first file" });
    assert.equal(put.status, 200);
    assert.ok(put.json.ok);
    const got = await driveCall("GET", `/api/drive/notes?drive=${driveId}&rel=${encodeURIComponent("a.txt")}`);
    assert.equal(got.status, 200);
    assert.equal(got.json.text, "The first file");
    assert.ok(got.json.updated > 0, "when it was saved");
    assert.equal(N.getNote(driveId, "a.txt").text, "The first file");
    assert.equal(N.getNote(driveId, "sub").text, "", "another item has none");
    assert.equal(N.getNote("other", "a.txt").text, "", "another drive has none");
    // (And the save is an event of its own.)
    const acts = await eventsAt("a.txt");
    assert.ok(
      acts.events.some((e) => e.what === "desc" && e.who === "me"),
      "a description left an event",
    );
  });
  it("refuses a path that isn't plain, text that isn't text, and a drive that isn't set up", async () => {
    for (const rel of ["../x", "sub/../../x", "%2e%2e/x"]) {
      assert.equal(
        (await driveCall("PUT", "/api/drive/notes", { drive: driveId, rel, text: "x" })).status,
        400,
        `refuses ${rel}`,
      );
      assert.equal(
        (await driveCall("GET", `/api/drive/notes?drive=${driveId}&rel=${encodeURIComponent(rel)}`)).status,
        400,
        `reads ${rel}`,
      );
    }
    assert.equal(
      (await driveCall("PUT", "/api/drive/notes", { drive: driveId, rel: "a.txt", text: 42 })).status,
      400,
      "text that isn't text",
    );
    assert.equal(
      (await driveCall("PUT", "/api/drive/notes", { drive: driveId, rel: "a.txt", text: "x".repeat(2001) })).status,
      400,
      "too long",
    );
    assert.equal(
      (await driveCall("PUT", "/api/drive/notes", { drive: "nope", rel: "a.txt", text: "x" })).status,
      409,
      "an unknown drive",
    );
    assert.equal(
      (await driveCall("GET", `/api/drive/notes?drive=nope&rel=a.txt`)).status,
      409,
      "an unknown drive, read",
    );
    assert.equal(N.getNote(driveId, "a.txt").text, "The first file", "a refused save changed nothing");
  });
});

describe("the activity list", () => {
  it("records the owner's rename, move, upload and delete", async () => {
    assert.equal(
      (await driveCall("POST", `/api/drive/rename?drive=${driveId}`, { dir: "", from: "a.txt", to: "renamed.txt" }))
        .status,
      200,
    );
    assert.equal(
      (await driveCall("POST", `/api/drive/move?drive=${driveId}`, { from: "", to: "sub", items: ["renamed.txt"] }))
        .status,
      200,
    );
    // (An upload comes as the request's body, streamed — as the route takes it.)
    const up = await driveCall(
      "POST",
      `/api/drive/upload?drive=${driveId}&dir=&name=up.txt`,
      {},
      Object.assign(Readable.from([Buffer.from("data")]), {
        method: "POST",
        url: `/api/drive/upload?drive=${driveId}`,
        headers: {},
      }),
    );
    assert.equal(up.status, 200);
    assert.equal(up.json.name, "up.txt");
    assert.equal((await driveCall("POST", `/api/drive/delete?drive=${driveId}`, { items: ["up.txt"] })).status, 200);
    const renamed = await eventsAt("renamed.txt");
    assert.ok(
      renamed.events.some((e) => e.what === "rename" && e.detail === "a.txt" && e.who === "me"),
      "the rename stays with the thing under its new name",
    );
    const moved = await eventsAt("sub/renamed.txt");
    assert.ok(
      moved.events.some((e) => e.what === "move" && e.detail === ""),
      "the move, at the path it landed at",
    );
    const deleted = await eventsAt("up.txt");
    assert.ok(
      deleted.events.some((e) => e.what === "upload"),
      "the upload",
    );
    assert.ok(
      deleted.events.some((e) => e.what === "delete"),
      "the delete",
    );
  });
  it("records a guest's upload as the guest, at the path inside the drive", async () => {
    const res = await fetch(`http://127.0.0.1:${sharePort}/api/drive/upload?drive=${shareId}&dir=&name=guest.txt`, {
      method: "POST",
      headers: { cookie: `am_share=${guestCookie}` },
      body: "from the guest",
    });
    assert.equal(res.status, 200);
    const out = (await res.json()) as { name: string };
    assert.equal(out.name, "guest.txt");
    assert.ok(fs.existsSync(path.join(root, "sub", "guest.txt")), "the file is in the shared folder");
    const acts = await eventsAt("sub", true);
    const ev = acts.events.find((e) => e.what === "upload" && e.who === "guest:guest@example.com");
    assert.ok(ev, "the guest's upload is an event of its own");
    assert.equal(ev!.rel, "sub/guest.txt", "at the path inside the drive, not inside the share");
  });
  it("records sharing: shared with, access removed, access changed", async () => {
    const made = await shareCall("POST", "/api/drive-shares", {
      drive: driveId,
      rel: "sub",
      emails: ["Friend@Example.com"],
      role: "view",
    });
    assert.equal(made.status, 200);
    const id = made.json.share.id as string;
    const changed = await shareCall("PATCH", `/api/drive-shares/${id}`, { role: "upload" });
    assert.equal(changed.status, 200);
    const removed = await shareCall("DELETE", `/api/drive-shares/${id}`);
    assert.equal(removed.status, 200);
    const ovr = await shareCall("PUT", "/api/drive-shares/overrides", {
      drive: driveId,
      rel: "sub",
      email: "friend@example.com",
      role: "none",
    });
    assert.equal(ovr.status, 200);
    const acts = await eventsAt("sub");
    assert.ok(
      acts.events.some((e) => e.what === "share" && e.detail === "friend@example.com" && e.who === "me"),
      "shared with",
    );
    assert.ok(
      acts.events.some((e) => e.what === "override" && e.detail === "friend@example.com: upload"),
      "the role change",
    );
    assert.ok(
      acts.events.some((e) => e.what === "unshare" && e.detail === "friend@example.com"),
      "access removed",
    );
    assert.ok(
      acts.events.some((e) => e.what === "override" && e.detail === "friend@example.com: none"),
      "the override",
    );
  });
  it("records opens, and answers when the thing was last opened", async () => {
    assert.equal(
      (await driveCall("POST", "/api/drive/opened", { drive: driveId, rel: "sub/renamed.txt" })).status,
      200,
    );
    const acts = await eventsAt("sub/renamed.txt");
    assert.ok(
      acts.events.some((e) => e.what === "open" && e.who === "me"),
      "the opening",
    );
    assert.ok(acts.lastOpened > 0, "last opened");
    const never = await eventsAt("a.txt");
    assert.equal(never.lastOpened, 0, "a thing never opened says so");
    assert.equal(
      (await driveCall("POST", "/api/drive/opened", { drive: driveId, rel: "../x" })).status,
      400,
      "no way out",
    );
    assert.equal(
      (await driveCall("POST", "/api/drive/opened", { drive: "nope", rel: "a.txt" })).status,
      409,
      "an unknown drive",
    );
  });
  it("answers newest first and capped, and a folder's subtree only when asked", async () => {
    // (The cap on a drive of its own, so the burst does not weigh on the lists above.)
    for (let i = 0; i < 250; i++) A.recordActivity({ drive: "dcap", rel: "f.txt", what: "open", detail: String(i) });
    const capped = A.activityFor("dcap", "f.txt", false);
    assert.equal(capped.length, 200, "capped");
    assert.equal(capped[0].detail, "249", "the newest first, even in one millisecond");
    assert.equal(capped[199].detail, "50", "the oldest of the capped");
    // (A folder's own events and its children's: the children's come with the subtree.)
    A.recordActivity({ drive: driveId, rel: "deep", what: "open" });
    A.recordActivity({ drive: driveId, rel: "deep/one.txt", what: "open" });
    const all = await eventsAt("deep", true);
    assert.ok(
      all.events.some((e) => e.rel === "deep/one.txt"),
      "the child's event with the subtree",
    );
    assert.ok(
      all.events.some((e) => e.rel === "deep"),
      "the folder's own",
    );
    const own = await eventsAt("deep", false);
    assert.ok(!own.events.some((e) => e.rel === "deep/one.txt"), "the child's event without it");
    assert.ok(
      own.events.some((e) => e.rel === "deep"),
      "the folder's own all the same",
    );
  });
});
