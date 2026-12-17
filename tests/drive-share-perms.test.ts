// Sharing Drive folders with other people, the UNION of a guest's shares: a folder shared whole and a folder under
// it shared apart to one address (the guest sees everything, uploads only where an "upload" share reaches), two
// addresses each seeing only their own, a share taken away leaving the shares under it working (and the one above
// it with it), nothing above a subfolder-only guest's share reachable, and the owner's covering-shares answer — the
// shares of a folder and of the folders above it, direct and inherited. Throwaway folders and ports only; no mail is
// ever sent (the hook is a stand-in here), and nothing reaches Tailscale (its binary is a path that isn't there).
// Run: npx tsx --test tests/drive-share-perms.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "drive-share-perms-data-"));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "drive-share-perms-root-"));
const outside = fs.mkdtempSync(path.join(os.tmpdir(), "drive-share-perms-out-"));
process.env.PORTAL_DATA = data; // the share server's data folder, set before anything imports it
fs.mkdirSync(path.join(root, "sub", "deep"), { recursive: true });
fs.writeFileSync(path.join(root, "a.txt"), "hi");
fs.writeFileSync(path.join(root, "sub", "b.txt"), "inside sub");
fs.writeFileSync(path.join(root, "sub", "deep", "c.txt"), "deep");
fs.writeFileSync(path.join(outside, "secret.txt"), "secret");

let S: typeof import("../server/share/server");
let A: typeof import("../server/share/api");
let F: typeof import("../server/share/funnel");
let T: typeof import("../server/share/tokens");
let port = 0;
const mails: { to: string; subject: string; text: string }[] = [];
// (The shares the tests make, so the covering-shares test can name them.)
const ids: Record<string, string> = {};

before(async () => {
  // The drive the shares name, as server/drive/store.ts would have it.
  fs.writeFileSync(
    path.join(data, "drive.json"),
    JSON.stringify({ drives: [{ id: "dtest1", name: "Test", path: root, color: 0 }], pinned: [] }),
  );
  S = await import("../server/share/server");
  A = await import("../server/share/api");
  F = await import("../server/share/funnel");
  T = await import("../server/share/tokens");
  S.setSendMail((mail) => {
    mails.push(mail);
  }); // the mail piece wires Gmail in later; here the mail is caught
  // (The owner's list asks Tailscale its state; a binary that isn't there keeps this off the real one.)
  F.useFunnelTools({ tailscale: [path.join(data, "no-tailscale.exe")] });
  port = await S.startShareServer({ port: 0, here: true });
});
after(async () => {
  await S.stopShareServer();
  for (const d of [data, root, outside]) fs.rmSync(d, { recursive: true, force: true });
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

describe("the union of a guest's shares", () => {
  let alice = "",
    bob = "";

  it("shares a folder whole and a folder under it apart", async () => {
    ids.top = S.createShare({ drive: "dtest1", rel: "", email: "Alice@Example.com", role: "view" }).id;
    ids.sub = S.createShare({ drive: "dtest1", rel: "sub", email: "alice@example.com", role: "upload" }).id;
    ids.bobSub = S.createShare({ drive: "dtest1", rel: "sub", email: "Bob@Example.com", role: "upload" }).id;
    alice = await signIn("alice@example.com");
    bob = await signIn("bob@example.com");
    const hers = await call("GET", "/api/drive/state", guest(alice));
    assert.equal(hers.status, 200);
    assert.deepEqual(
      hers.json.drives.map((d: any) => d.id),
      [ids.top],
      "the whole folder; the share of the folder under it is merged into it",
    );
    assert.ok(!hers.text.includes(JSON.stringify(root).slice(1, -1)), "no path on this computer is shown");
    const his = await call("GET", "/api/drive/state", guest(bob));
    assert.deepEqual(
      his.json.drives.map((d: any) => d.id),
      [ids.bobSub],
      "bob has the one share, on its own",
    );
  });

  it("answers the covering shares of a folder: direct, and inherited from above", async () => {
    // (At this point the shares are exactly these three: alice's two and bob's one.)
    const all = await owner("GET", "/api/drive-shares");
    assert.equal(all.status, 200);
    assert.equal(all.body.shares.length, 3, "the plain list still answers every share");
    const sub = await owner("GET", "/api/drive-shares?drive=dtest1&rel=sub");
    assert.equal(sub.status, 200);
    assert.equal(sub.body.shares.length, 3, "the two shares of the folder itself, and the one above it");
    const byId: Record<string, any> = Object.fromEntries(sub.body.shares.map((s: any) => [s.id, s]));
    assert.equal(byId[ids.sub].inherited, false, "her share of the folder itself is direct");
    assert.equal(byId[ids.bobSub].inherited, false, "bob's share of it too");
    assert.equal(byId[ids.top].inherited, true, "the share of the folder above reaches into it");
    assert.equal(byId[ids.top].ancestor, path.basename(root), "…and is shown with the ancestor's name");
    const deep = await owner("GET", `/api/drive-shares?drive=dtest1&rel=${encodeURIComponent("sub/deep")}`);
    assert.equal(deep.status, 200);
    assert.equal(deep.body.shares.length, 3, "all three shares reach into what's under the subfolder");
    assert.ok(
      deep.body.shares.every((s: any) => s.inherited),
      "none of them is this folder's own",
    );
    const top = await owner("GET", "/api/drive-shares?drive=dtest1&rel=");
    assert.equal(top.status, 200);
    assert.deepEqual(
      top.body.shares.map((s: any) => s.id),
      [ids.top],
      "the top folder is shared whole, and nothing is above it",
    );
    assert.equal(top.body.shares[0].inherited, false);
    // (What it refuses: a path that would leave the drive, and a folder asked for without its drive.)
    assert.equal(
      (await owner("GET", "/api/drive-shares?drive=dtest1&rel=../outside")).status,
      400,
      "a path that leaves the drive",
    );
    assert.equal(
      (await owner("GET", "/api/drive-shares?rel=sub")).status,
      400,
      "a drive and a path together, or neither",
    );
  });

  it("a view share and a subfolder upload share: sees everything, uploads only under the subfolder", async () => {
    const g = guest(alice);
    // Everything, from the top down: the top folder, the subfolder, what's deep under it, and the files in them.
    assert.deepEqual((await ls(g, "alice", "")).json.entries.map((e: any) => e.name).sort(), ["a.txt", "sub"]);
    assert.deepEqual((await ls(g, "alice", "sub")).json.entries.map((e: any) => e.name).sort(), ["b.txt", "deep"]);
    assert.equal((await ls(g, "alice", "sub/deep")).status, 200);
    assert.equal((await read(g, "alice", "a.txt")).text.trim(), "hi");
    assert.equal((await read(g, "alice", "sub/deep/c.txt")).text.trim(), "deep");
    // Uploading into the subfolder: through its own share, and through the folder above (the union of the two).
    assert.equal(
      (await call("POST", `/api/drive/upload?drive=${ids.sub}&dir=&name=up.txt`, { ...g, raw: "hello" })).status,
      200,
    );
    assert.equal(fs.readFileSync(path.join(root, "sub", "up.txt"), "utf8"), "hello");
    assert.equal(
      (await call("GET", "/api/drive/list?dir=sub&drive=" + ids.top, g)).json.upload,
      true,
      "the page is told so",
    );
    assert.equal((await up(g, "alice", "up2.txt", "sub", "again")).status, 200);
    assert.equal(fs.readFileSync(path.join(root, "sub", "up2.txt"), "utf8"), "again");
    assert.equal((await up(g, "alice", "c2.txt", "sub/deep", "deeper")).status, 200, "and under the subfolder");
    // …and nowhere else: the top folder is view for her.
    assert.equal((await up(g, "alice", "no.txt", "", "x")).status, 403, "the view share refuses");
    assert.equal((await up(g, "alice", "no.txt", "nope", "x")).status, 400, "a folder that isn't there");
    assert.ok(
      !fs.existsSync(path.join(root, "no.txt")) && !fs.existsSync(path.join(root, "nope")),
      "nothing was written",
    );
    // The name still goes through safe.ts.
    assert.equal(
      (await call("POST", `/api/drive/upload?drive=${ids.sub}&dir=&name=..%2fescape.txt`, { ...g, raw: "x" })).status,
      400,
    );
  });

  it("a guest with only the subfolder's share reaches nothing above it", async () => {
    const g = guest(bob);
    // His share is the folder's root: what's in it, and what's under it.
    const names = (await ls(g, "bob", "")).json.entries.map((e: any) => e.name);
    assert.ok(names.includes("b.txt") && names.includes("deep"), "his own folder and what's under it");
    assert.ok(!names.includes("a.txt"), "the top folder's files are not his");
    // Above it: nothing. The top folder's files, the subfolder by its path from the top, and every way out refuse.
    assert.equal((await read(g, "bob", "a.txt")).status, 404, "a file of the top folder");
    assert.equal((await read(g, "bob", "sub/b.txt")).status, 404, "the subfolder by its path from the top");
    assert.equal((await ls(g, "bob", "sub")).status, 400, "nor the subfolder from above");
    for (const bad of [
      "../outside",
      "..%2Foutside",
      "%2e%2e/outside",
      "%252e%252e/outside",
      "..\\outside",
      "sub/../../outside",
      encodeURIComponent("C:\\windows"),
      "/etc",
      "\\\\server\\share",
    ]) {
      assert.equal((await ls(g, "bob", bad)).status, 400, `listing ${bad}`);
    }
    assert.equal((await read(g, "bob", "../outside/secret.txt")).status, 400, "reading out");
    assert.equal((await read(g, "bob", "%2Fetc%2Fpasswd")).status, 400, "an absolute path");
    // His uploads go into his folder only.
    const put = await up(g, "bob", "bob.txt", "", "bob");
    assert.equal(put.status, 200);
    assert.equal(fs.readFileSync(path.join(root, "sub", "bob.txt"), "utf8"), "bob");
    assert.equal((await up(g, "bob", "bob.txt", "nope", "x")).status, 400, "a path that isn't under his share");
    // Each address sees only its own shares: her top folder is not his to ask for.
    assert.equal(
      (await call("GET", `/api/drive/list?drive=${ids.top}`, g)).status,
      404,
      "her share is not his to ask for",
    );
  });

  it("a share taken away leaves the shares under it working, and the one above with it", async () => {
    // (dave and erin each have the pair — the top folder view, the subfolder upload — and each loses one of them.)
    const daveTop = S.createShare({ drive: "dtest1", rel: "", email: "Dave@Example.com", role: "view" }).id;
    const daveSub = S.createShare({ drive: "dtest1", rel: "sub", email: "dave@example.com", role: "upload" }).id;
    const dave = guest(await signIn("dave@example.com"));
    assert.equal((await ls(dave, "dave", "")).status, 200, "he sees the top while both are there");
    // The subfolder's share goes: the top folder still answers — as view, and nothing more.
    assert.equal(S.removeShare(daveSub), true);
    assert.equal((await ls(dave, "dave", "")).status, 200, "the top folder still answers");
    assert.equal((await read(dave, "dave", "a.txt")).status, 200);
    assert.equal(
      (await up(dave, "dave", "x.txt", "", "x")).status,
      403,
      "…but with no upload share, nothing can be added",
    );
    assert.equal(
      (await call("GET", `/api/drive/list?drive=${daveSub}`, dave)).status,
      404,
      "and the taken share is not there to name",
    );
    // The other way round: erin loses the top folder's share, and the subfolder's share answers on its own.
    const erinTop = S.createShare({ drive: "dtest1", rel: "", email: "Erin@Example.com", role: "view" }).id;
    const erinSub = S.createShare({ drive: "dtest1", rel: "sub", email: "erin@example.com", role: "upload" }).id;
    const erin = guest(await signIn("erin@example.com"));
    assert.equal((await ls(erin, "erin", "")).status, 200, "she sees the top while both are there");
    assert.equal(S.removeShare(erinTop), true);
    assert.equal((await ls(erin, "erin", "")).status, 200, "the subfolder is her root now");
    const names = (await ls(erin, "erin", "")).json.entries.map((e: any) => e.name);
    assert.ok(names.includes("b.txt") && names.includes("deep"), "the subfolder's own contents");
    assert.equal((await read(erin, "erin", "a.txt")).status, 404, "the top folder's files are gone with its share");
    const put = await up(erin, "erin", "erin.txt", "", "erin");
    assert.equal(put.status, 200, "the upload share still answers on its own");
    assert.equal(fs.readFileSync(path.join(root, "sub", "erin.txt"), "utf8"), "erin");
  });
});
