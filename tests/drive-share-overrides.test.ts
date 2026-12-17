// Sharing Drive folders, the OVERRIDES over the shares (server/share/store.ts and guest.ts): one address's access
// at one path set apart from the shares — "view"/"upload" replace the union there and "none" refuses it — so an
// upload share with a view override is read-only under it, a view share with a none override is refused there while
// the rest still answers, the override taken away is back to the shares alone, and the override exactly at the path
// wins over one above it. And shares of a FILE: the guest reads that file and sees it in its folder, and nothing
// else is theirs. Throwaway folders and ports only; no mail is ever sent (the hook is a stand-in here).
// Run: npx tsx --test tests/drive-share-overrides.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "drive-share-ovr-data-"));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "drive-share-ovr-root-"));
process.env.PORTAL_DATA = data; // the share server's data folder, set before anything imports it
fs.mkdirSync(path.join(root, "sub", "deep"), { recursive: true });
fs.mkdirSync(path.join(root, "sub", "other"), { recursive: true });
fs.writeFileSync(path.join(root, "a.txt"), "hi");
fs.writeFileSync(path.join(root, "sub", "b.txt"), "inside sub");
fs.writeFileSync(path.join(root, "sub", "deep", "c.txt"), "deep");
fs.writeFileSync(path.join(root, "sub", "other", "e.txt"), "other");

let S: typeof import("../server/share/server");
let A: typeof import("../server/share/api");
let T: typeof import("../server/share/tokens");
let port = 0;
const mails: { to: string; subject: string; text: string }[] = [];

before(async () => {
  // The drive the shares name, as server/drive/store.ts would have it.
  fs.writeFileSync(
    path.join(data, "drive.json"),
    JSON.stringify({ drives: [{ id: "dtest1", name: "Test", path: root, color: 0 }], pinned: [] }),
  );
  S = await import("../server/share/server");
  A = await import("../server/share/api");
  T = await import("../server/share/tokens");
  S.setSendMail((mail) => {
    mails.push(mail);
  }); // the mail piece wires Gmail in later; here the mail is caught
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
      ...(o.raw !== undefined ? { "content-type": "text/plain" } : {}),
    },
    body: o.json !== undefined ? JSON.stringify(o.json) : o.raw,
  });
  const setCookie = res.headers.get("set-cookie") || "";
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, json, text, cookie: /am_share=([^;]+)/.exec(setCookie)?.[1] || "" };
};
const guest = (cookie: string) => ({ cookie: `am_share=${cookie}` });

/** The guest's requests, as their Drive makes them: `who` is the address' name (who@example.com), and the share asked is
 *  the topmost of theirs. */
const shareIdOf = (who: string) =>
  S.listShares()
    .filter((s) => s.email === `${who}@example.com`)
    .sort((a, b) => a.rel.length - b.rel.length)[0]?.id || "none";
const ls = (g: { cookie: string }, who: string, dir: string) =>
  call("GET", `/api/drive/list?drive=${shareIdOf(who)}&dir=${dir}`, g);
const read = (g: { cookie: string }, who: string, p: string) =>
  call("GET", `/api/drive/file?drive=${shareIdOf(who)}&path=${p}`, g);
const up = (g: { cookie: string }, who: string, name: string, dir: string, raw: string) =>
  call("POST", `/api/drive/upload?drive=${shareIdOf(who)}&dir=${dir}&name=${name}`, { ...g, raw });

/** Signs an address in the way a guest does first: through an invite link. */
const signIn = async (email: string) => {
  const inv = await S.sendInvite(S.listShares().find((s) => s.email === email)!.id);
  const ok = await call("POST", `/inv/${inv!.token}`);
  assert.equal(ok.status, 200);
  return ok.cookie;
};

/** One call to the main server's routes (server/share/api.ts), as main.ts would hand it over. */
const owner = async (method: string, url: string, body: object = {}) => {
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
    const req: any = { method, url, headers: { host: "localhost" } };
    void A.handleDriveShares(req, res, url.split("?")[0], true, async () => body).then((hit) => {
      if (!hit) {
        status = 404;
        done();
      }
    });
  });
  return { status, body: sent ? JSON.parse(sent) : null };
};

describe("overrides over the shares", () => {
  it("holds under a share that isn't the drive's top: the guest's path is under the share, the override's the drive's", async () => {
    // (Hana has "sub", upload — so "deep" and "other" under it. Then "sub/deep" is taken back to view, and "sub/other"
    // away. Asked by the guest's own paths, "deep" and "other": what happened on 2026-12-15 was the override being
    // looked for at "deep" instead of "sub/deep", and never found.)
    S.createShare({ drive: "dtest1", rel: "sub", email: "Hana@Example.com", role: "upload" });
    S.setOverride({ drive: "dtest1", rel: "sub/deep", email: "hana@example.com", role: "view" });
    S.setOverride({ drive: "dtest1", rel: "sub/other", email: "hana@example.com", role: "none" });
    const hana = guest(await signIn("hana@example.com"));
    const top = await ls(hana, "hana", "");
    assert.equal(top.status, 200);
    assert.equal(top.json.upload, true, "uploads at the share's top");
    assert.ok(!top.json.entries.some((e: any) => e.name === "other"), "the closed folder isn't listed");
    const deep = await ls(hana, "hana", "deep");
    assert.equal(deep.status, 200);
    assert.equal(deep.json.upload, false, "view only under the view override");
    assert.equal((await up(hana, "hana", "h.txt", "deep", "h")).status, 403, "and refused there");
    assert.equal((await ls(hana, "hana", "other")).status, 404, "gone under the none override");
    assert.equal((await read(hana, "hana", "other/e.txt")).status, 404);
    assert.equal((await up(hana, "hana", "ok.txt", "", "ok")).status, 200);
    fs.rmSync(path.join(root, "sub", "ok.txt"), { force: true });
  });

  it("an upload share with a view override on a folder: read-only there, uploads elsewhere", async () => {
    // (Alice and Bob each have the whole drive, upload. Alice gets a view override at "sub".)
    S.createShare({ drive: "dtest1", rel: "", email: "Alice@Example.com", role: "upload" });
    S.createShare({ drive: "dtest1", rel: "", email: "Bob@Example.com", role: "upload" });
    const alice = guest(await signIn("alice@example.com"));
    const bob = guest(await signIn("bob@example.com"));
    const o = S.setOverride({ drive: "dtest1", rel: "sub", email: "alice@example.com", role: "view" });
    assert.ok(o, "the override is made");
    // "sub" and what's under it are read-only for her — with the share named and without it:
    assert.equal((await up(alice, "alice", "x.txt", "sub", "x")).status, 403);
    assert.equal((await up(alice, "alice", "y.txt", "sub/deep", "y")).status, 403);
    assert.ok(!fs.existsSync(path.join(root, "sub", "x.txt")), "nothing was written under the override");
    // She can still look there:
    assert.equal((await ls(alice, "alice", "sub")).status, 200);
    assert.equal((await read(alice, "alice", "sub/b.txt")).status, 200);
    // Above it, the upload still answers:
    assert.equal((await up(alice, "alice", "z.txt", "", "z")).status, 200);
    assert.equal(fs.readFileSync(path.join(root, "z.txt"), "utf8"), "z");
    // Bob has no override: he still uploads everywhere.
    assert.equal((await up(bob, "bob", "bobup.txt", "sub", "b")).status, 200);
    assert.equal(fs.readFileSync(path.join(root, "sub", "bobup.txt"), "utf8"), "b");
  });

  it("a view share with a none override: the folder is refused, the rest of the drive still answers", async () => {
    S.createShare({ drive: "dtest1", rel: "", email: "Carol@Example.com", role: "view" });
    const carol = guest(await signIn("carol@example.com"));
    assert.equal((await ls(carol, "carol", "sub")).status, 200, "before the override");
    S.setOverride({ drive: "dtest1", rel: "sub", email: "carol@example.com", role: "none" });
    // "sub" and what's under it are refused — listing, reading, and with the share named (the hint doesn't bypass
    // an override):
    assert.equal((await ls(carol, "carol", "sub")).status, 404);
    assert.equal((await read(carol, "carol", "sub/b.txt")).status, 404);
    assert.equal((await ls(carol, "carol", "sub/deep")).status, 404);
    assert.equal(
      (await call("GET", `/api/drive/list?drive=${S.listShares()[0].id}&dir=`, carol)).status,
      404,
      "and someone else's share isn't hers to name",
    );
    // The rest of the drive still answers:
    assert.equal((await ls(carol, "carol", "")).status, 200);
    assert.equal((await read(carol, "carol", "a.txt")).status, 200);
    // The override taken away: back to the shares alone.
    assert.equal(S.removeOverride("dtest1", "sub", "carol@example.com"), true);
    assert.equal((await ls(carol, "carol", "sub")).status, 200);
    assert.equal((await read(carol, "carol", "sub/b.txt")).status, 200);
  });

  it("the nearest override holds, but a closed folder closes everything in it", async () => {
    // (Gina: the whole drive, upload. Overrides: view at "sub", upload at "sub/deep"; then "sub" is closed.)
    S.createShare({ drive: "dtest1", rel: "", email: "Gina@Example.com", role: "upload" });
    const gina = guest(await signIn("gina@example.com"));
    S.setOverride({ drive: "dtest1", rel: "sub", email: "gina@example.com", role: "view" });
    S.setOverride({ drive: "dtest1", rel: "sub/deep", email: "gina@example.com", role: "upload" });
    assert.equal(
      (await up(gina, "gina", "g.txt", "sub/other", "g")).status,
      403,
      "only looked at, as the folder above",
    );
    assert.equal((await up(gina, "gina", "g.txt", "sub/deep", "g")).status, 200, "unless said otherwise there");
    fs.rmSync(path.join(root, "sub", "deep", "g.txt"));
    S.setOverride({ drive: "dtest1", rel: "sub", email: "gina@example.com", role: "none" });
    for (const d of ["sub", "sub/other", "sub/deep"]) assert.equal((await ls(gina, "gina", d)).status, 404, d);
    assert.equal((await read(gina, "gina", "sub/deep/c.txt")).status, 404);
    // Nothing in it can be opened, or shared with her, while it's closed; the owner is told which folder it is.
    const tried = await owner("PUT", "/api/drive-shares/overrides", {
      drive: "dtest1",
      rel: "sub/other",
      email: "gina@example.com",
      role: "view",
    });
    assert.equal(tried.status, 409);
    assert.match(tried.body.error, /"sub" is closed/);
    assert.throws(
      () => S.createShare({ drive: "dtest1", rel: "sub/deep", email: "gina@example.com" }),
      /"sub" is closed/,
    );
    const seen = await owner("GET", "/api/drive-shares?drive=dtest1&rel=sub/deep"),
      row = seen.body.shares.find((s: any) => s.email === "gina@example.com");
    assert.deepEqual([row.effective, row.closedBy], ["none", "sub"]);
    assert.equal(
      (await owner("GET", "/api/drive-shares?drive=dtest1&rel=sub")).body.shares.find(
        (s: any) => s.email === "gina@example.com",
      ).closedBy,
      undefined,
      "the closed one itself can be opened",
    );
    // Opened again: what was set further down holds as before.
    S.removeOverride("dtest1", "sub", "gina@example.com");
    assert.equal((await ls(gina, "gina", "sub/deep")).json.upload, true);
  });

  it("the override routes: set, change, take away — and the covering answer shows the state", async () => {
    // (Frank: the whole drive, view. An override at "sub" with upload — "change here only".)
    S.createShare({ drive: "dtest1", rel: "", email: "Frank@Example.com", role: "view" });
    const frank = guest(await signIn("frank@example.com"));
    assert.equal((await up(frank, "frank", "f.txt", "sub", "f")).status, 403, "a view share, no upload");
    const made = await owner("PUT", "/api/drive-shares/overrides", {
      drive: "dtest1",
      rel: "sub",
      email: "frank@example.com",
      role: "upload",
    });
    assert.equal(made.status, 200);
    assert.equal(made.body.override.role, "upload");
    // The upload now answers — the override replaces the union there:
    assert.equal((await up(frank, "frank", "f.txt", "sub", "f")).status, 200);
    assert.equal(fs.readFileSync(path.join(root, "sub", "f.txt"), "utf8"), "f");
    // Changed to view again (PATCH, the same one):
    const changed = await owner("PATCH", "/api/drive-shares/overrides", {
      drive: "dtest1",
      rel: "sub",
      email: "frank@example.com",
      role: "view",
    });
    assert.equal(changed.status, 200);
    assert.equal((await up(frank, "frank", "g.txt", "sub", "g")).status, 403);
    // The covering answer shows the override over the share, and the share's own state for the one without:
    const sub = await owner("GET", "/api/drive-shares?drive=dtest1&rel=sub");
    assert.equal(sub.status, 200);
    const byEmail: Record<string, any> = Object.fromEntries(sub.body.shares.map((s: any) => [s.email, s]));
    assert.equal(byEmail["frank@example.com"].overridden, true);
    assert.equal(byEmail["frank@example.com"].effective, "view");
    assert.equal(byEmail["alice@example.com"].overridden, true, "her view override at sub is there too");
    assert.equal(byEmail["alice@example.com"].effective, "view");
    assert.equal(byEmail["bob@example.com"].overridden, false);
    assert.equal(byEmail["bob@example.com"].effective, "upload", "the share's own role, with no override over it");
    // Taken away: back to the shares alone, and gone for good:
    assert.equal(
      (await owner("DELETE", "/api/drive-shares/overrides?drive=dtest1&rel=sub&email=frank@example.com")).status,
      200,
    );
    assert.equal(
      (await owner("DELETE", "/api/drive-shares/overrides?drive=dtest1&rel=sub&email=frank@example.com")).status,
      404,
      "gone",
    );
    assert.equal((await ls(frank, "frank", "sub")).status, 200, "the shares alone answer again");
    // (What it refuses: a role that isn't one, an address that isn't one.)
    assert.equal(
      (
        await owner("PUT", "/api/drive-shares/overrides", {
          drive: "dtest1",
          rel: "sub",
          email: "frank@example.com",
          role: "delete",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await owner("PUT", "/api/drive-shares/overrides", {
          drive: "dtest1",
          rel: "sub",
          email: "not an email",
          role: "view",
        })
      ).status,
      400,
    );
  });
});

describe("shares of a file", () => {
  it("a file share: the guest reads that file, sees it in its folder, and nothing else is theirs", async () => {
    // (Dave: the file sub/deep/c.txt — an upload role has no meaning on a file, so it stays a view.)
    const file = S.createShare({ drive: "dtest1", rel: "sub/deep/c.txt", email: "Dave@Example.com", role: "upload" });
    assert.equal(file.role, "view", "a file share is a view");
    const dave = guest(await signIn("dave@example.com"));
    const state = await call("GET", "/api/drive/state", dave);
    assert.equal(state.status, 200);
    assert.deepEqual(
      state.json.drives.map((d: any) => [d.id, d.name]),
      [[file.id, "c.txt"]],
      "the file's own name, and nothing of where it is",
    );
    assert.ok(!state.text.includes("sub"), "the folders above it aren't named");
    assert.equal((await read(dave, "dave", "c.txt")).text.trim(), "deep");
    // …and only it: a sibling in the same folder is not his, nor anything above.
    for (const other of ["nope.txt", "sub/b.txt", "a.txt", "sub/deep/c.txt"])
      assert.equal((await read(dave, "dave", other)).status, 404, other);
    const listed = await ls(dave, "dave", "");
    assert.deepEqual(
      listed.json.entries.map((e: any) => e.name),
      ["c.txt"],
      "the file alone, not what lies beside it",
    );
    // Uploading to it is refused — a file share is read, never written to — and it can't be made one for uploads:
    assert.equal((await up(dave, "dave", "x.txt", "", "x")).status, 403);
    assert.ok(!fs.existsSync(path.join(root, "sub", "deep", "x.txt")), "nothing was written");
    assert.equal((await owner("PATCH", `/api/drive-shares/${file.id}`, { role: "upload" })).status, 400);
    assert.equal(S.shareOf(file.id)!.role, "view");
    // A share of a path that isn't there is refused, as ever:
    assert.throws(
      () => S.createShare({ drive: "dtest1", rel: "sub/deep/nope.txt", email: "Dave@Example.com" }),
      /isn't there/,
    );
  });
});
