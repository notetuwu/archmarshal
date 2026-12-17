// Sharing Drive folders, the main-server side (server/share/api/ and server/share/funnel/): Funnel set up over
// the stand-in Tailscale (tests/fixtures/fake-tailscale.mjs — the right funnel command with the share server's port,
// the pages that open on their own, the address checked and published), invites through the Gmail stand-in
// (MAIL_FAKE=1, tests/mail-fake.ts — sending only adds to an in-memory box, and every request is watched here: none
// may leave this computer, so no real mail and no real Tailscale is ever invoked), the invite shown when no mail is
// connected, several addresses shared at once (one share and one invite each, a bad one refusing the whole call),
// the list of the addresses invites have gone to, and the owner's routes — make, change the role, remove — with a
// removed share's guest refused on its very next request through the share server. Throwaway folders and ports only.
// Run: npx tsx --test tests/drive-share-mail.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "drive-share-mail-data-"));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "drive-share-mail-root-"));
process.env.PORTAL_DATA = data; // the data folder, set before anything imports it
process.env.MAIL_FAKE = "1"; // Gmail is the stand-in mailbox (tests/mail-fake.ts): google.ts never reaches Google
fs.mkdirSync(path.join(root, "sub"));
fs.writeFileSync(path.join(root, "a.txt"), "hi");

let S: typeof import("../server/share/server");
let A: typeof import("../server/share/api");
let F: typeof import("../server/share/funnel");
let fakeMail: typeof import("./mail-fake");
let port = 0;
// (Nothing may leave this computer while these run: every request is watched, and only this computer's own
// addresses are let through — the stand-ins make real mail and a real Tailscale impossible, and this makes that
// plain.)
const realFetch = globalThis.fetch;
let outside = 0;
globalThis.fetch = ((input: any, init?: any) => {
  const url = String(input?.url || input);
  if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(url)) outside++;
  return realFetch(input, init);
}) as typeof globalThis.fetch;

before(async () => {
  fs.writeFileSync(
    path.join(data, "drive.json"),
    JSON.stringify({ drives: [{ id: "dtest1", name: "Test", path: root, color: 0 }], pinned: [] }),
  );
  S = await import("../server/share/server");
  A = await import("../server/share/api");
  F = await import("../server/share/funnel");
  fakeMail = await import("./mail-fake");
  port = await S.startShareServer({ port: 0, here: true });
});
after(async () => {
  globalThis.fetch = realFetch;
  await S.stopShareServer();
  assert.equal(outside, 0, "no request left this computer — no real mail, no real Tailscale");
  for (const d of [data, root]) fs.rmSync(d, { recursive: true, force: true });
});

/** One call to the main server's routes (server/share/api/), as main.ts would hand it over. */
const call = async (method: string, p: string, body: object = {}, local = true) => {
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
    void A.handleDriveShares(req, res, p, local, async () => body).then((hit) => {
      if (!hit) {
        status = 404;
        done();
      }
    });
  });
  return { status, body: sent ? JSON.parse(sent) : null };
};
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** The source of a file of server/share/, or of each file of the folder it was split into (its imports then written
 *  as from server/share/ itself, so the same checks hold for them). */
function shareSources(f: string): string[] {
  const at = new URL(`../server/share/${f}`, import.meta.url);
  if (fs.existsSync(at)) return [fs.readFileSync(at, "utf8")];
  const dir = f.replace(/\.ts$/, ""),
    folder = new URL(`../server/share/${dir}/`, import.meta.url);
  return fs
    .readdirSync(folder)
    .filter((n) => n.endsWith(".ts"))
    .map((n) =>
      fs
        .readFileSync(new URL(n, folder), "utf8")
        .replace(
          /from "((?:\.\.\/)*)(\.\/)?/g,
          (_, ups: string, dot?: string) =>
            `from "${ups ? (ups.length > 3 ? ups.slice(3) : "./") : dot ? `./${dir}/` : ""}`,
        ),
    );
}

describe("funnel setup", () => {
  it("sets Tailscale Funnel up from one button", async () => {
    process.env.FAKE_TS = path.join(data, "fake-ts.json");
    const fake = path.join(import.meta.dirname, "fixtures", "fake-tailscale.mjs"),
      opened: string[] = [],
      reached: string[] = [];
    const state = () => JSON.parse(fs.readFileSync(process.env.FAKE_TS!, "utf8"));
    F.useFunnelTools({
      tailscale: [process.execPath, fake, "tailscale"],
      winget: [process.execPath, fake, "winget"],
      open: (u: string) => {
        opened.push(u);
      },
      reaches: async (origin: string) => {
        reached.push(origin);
        await sleep(500);
        return !!state().reaches;
      },
      patience: 3000,
    });
    const made = await call("POST", "/api/drive-shares/setup");
    assert.equal(made.status, 200);
    assert.ok(made.body.funnel.setup, "answers with its state at once, while it goes on");
    const seen = new Set<string>();
    let r: any;
    for (let i = 0; i < 200; i++) {
      r = await call("GET", "/api/drive-shares");
      seen.add(r.body.funnel.setup?.step);
      if (r.body.funnel.setup?.step === "done" || r.body.funnel.setup?.step === "failed") break;
      await sleep(200);
    }
    assert.equal(r.body.funnel.setup.step, "done", r.body.funnel.setup.error);
    assert.ok(seen.has("install") && seen.has("signin") && seen.has("enable") && seen.has("verify"), [...seen].join());
    assert.deepEqual(
      opened,
      ["https://login.tailscale.com/a/fake1", "https://login.tailscale.com/f/funnel?node=fake2"],
      "the sign-in page, then Tailscale's own page that allows Funnel",
    );
    // (The funnel command: the share server's port, over HTTPS — the stand-in kept what it was given.)
    assert.ok(state().funnel, "funnel is on");
    assert.match(state().funnelCmd, /--https=8443/);
    assert.ok(state().funnelCmd.includes(`http://127.0.0.1:${port}`), state().funnelCmd);
    assert.ok(
      reached.includes("https://pc.tail1.ts.net:8443"),
      "the address really answered, through the funnel's own port",
    );
    assert.equal(r.body.funnel.address, "https://pc.tail1.ts.net:8443");
    assert.equal(r.body.funnel.port, port);
    assert.equal(r.body.funnel.running, true);
    assert.equal(
      S.baseFor(),
      "https://pc.tail1.ts.net:8443",
      "invite links and the Origin allow-list use it from here on",
    );
  });

  it("switches Funnel on even when the phone's serve is on 443 already, and leaves that serve alone", async () => {
    // (What happened on 2026-12-15: the phone's serve on 443 passed for Funnel, the setup skipped switching it on, the
    // phone's Archmarshal answered the bare address, and invite links went to its "Pair this phone" page.)
    await F.teardownFunnel();
    process.env.FAKE_TS = path.join(data, "fake-ts-phone.json");
    fs.writeFileSync(
      process.env.FAKE_TS,
      JSON.stringify({ installed: true, state: "Running", https: true, serving: true, servePort: 5180 }),
    );
    const fake = path.join(import.meta.dirname, "fixtures", "fake-tailscale.mjs"),
      reached: string[] = [];
    const state = () => JSON.parse(fs.readFileSync(process.env.FAKE_TS!, "utf8"));
    // (Only the share server's own port, through Funnel, counts as answering.)
    F.useFunnelTools({
      tailscale: [process.execPath, fake, "tailscale"],
      winget: [process.execPath, fake, "winget"],
      open: () => {},
      reaches: async (o: string) => {
        reached.push(o);
        return state().funnel && state().funnelPort === port && o.endsWith(":8443");
      },
      patience: 3000,
    });
    assert.equal((await F.tailscaleStatus()).funnel, false, "the phone's serve isn't Funnel");
    await call("POST", "/api/drive-shares/setup");
    let r: any;
    for (let i = 0; i < 100; i++) {
      r = await call("GET", "/api/drive-shares");
      if (r.body.funnel.setup?.step === "done" || r.body.funnel.setup?.step === "failed") break;
      await sleep(100);
    }
    assert.equal(r.body.funnel.setup.step, "done", r.body.funnel.setup.error);
    assert.ok(state().funnel && state().funnelPort === port, "Funnel switched on for the share server");
    assert.equal(r.body.funnel.address, "https://pc.tail1.ts.net:8443");
    assert.deepEqual(reached, ["https://pc.tail1.ts.net:8443"]);
    // Taking it down ends only Funnel's port: the phone's serve stays.
    await F.teardownFunnel();
    assert.equal(state().funnel, false);
    assert.equal(state().serving, true, "the phone's serve on 443 is untouched");
  });

  it("comes back after a restart only where sharing was on, and leaves another copy's Funnel alone", async () => {
    const St = await import("../server/share/state");
    process.env.FAKE_TS = path.join(data, "fake-ts-restore.json");
    const ts = (o: object) =>
      fs.writeFileSync(process.env.FAKE_TS!, JSON.stringify({ installed: true, state: "Running", https: true, ...o }));
    const state = () => JSON.parse(fs.readFileSync(process.env.FAKE_TS!, "utf8"));
    const fake = path.join(import.meta.dirname, "fixtures", "fake-tailscale.mjs");
    F.useFunnelTools({ tailscale: [process.execPath, fake, "tailscale"] });
    ts({ funnel: false });
    St.setSharingState({ on: false, paused: false });
    await F.restoreFunnel();
    assert.equal(F.funnelState().address, "", "never set up: nothing is opened");
    St.setSharingState({ on: true });
    await F.restoreFunnel();
    assert.equal(F.funnelState().address, "https://pc.tail1.ts.net:8443");
    assert.equal(S.baseFor(), "https://pc.tail1.ts.net:8443");
    assert.equal(state().funnelPort, port, "Funnel switched on again for it");
    await F.closeFunnel();
    assert.equal(state().funnel, false, "and off when Archmarshal quits");
    // (A share server of another copy answers there.)
    const http = await import("node:http");
    const other = http.createServer((_q, r) => {
      r.setHeader(S.SHARE_MARK, "1");
      r.end();
    });
    await new Promise<void>((ok) => other.listen(0, "127.0.0.1", ok));
    const at = (other.address() as { port: number }).port;
    await F.teardownFunnel();
    ts({ funnel: true, funnelPort: at });
    await F.restoreFunnel();
    assert.equal(F.funnelState().address, "", "another copy's Funnel isn't taken over");
    assert.equal(state().funnelPort, at, "nor pointed elsewhere");
    await new Promise((ok) => other.close(ok));
    await F.teardownFunnel();
  });

  it("pauses: nobody gets in until it's resumed, over a restart too; and stops for good", async () => {
    const St = await import("../server/share/state");
    process.env.FAKE_TS = path.join(data, "fake-ts-pause.json");
    fs.writeFileSync(
      process.env.FAKE_TS,
      JSON.stringify({ installed: true, state: "Running", https: true, serving: true, servePort: 5180 }),
    );
    const state = () => JSON.parse(fs.readFileSync(process.env.FAKE_TS!, "utf8"));
    const fake = path.join(import.meta.dirname, "fixtures", "fake-tailscale.mjs");
    F.useFunnelTools({
      tailscale: [process.execPath, fake, "tailscale"],
      open: () => {},
      reaches: async () => state().funnel === true,
      patience: 3000,
    });
    const setUp = async () => {
      assert.equal((await call("POST", "/api/drive-shares/setup")).status, 200);
      for (let i = 0; i < 100; i++) {
        const st = F.funnelState().setup?.step;
        if (st === "done" || st === "failed") break;
        await sleep(50);
      }
      assert.equal(F.funnelState().setup?.step, "done", F.funnelState().setup?.error);
    };
    await setUp();
    const share = S.createShare({ drive: "dtest1", rel: "sub", email: "pia@example.org", role: "view" });
    const inv = await S.sendInvite(share.id);
    const cookie = (
      await fetch(`http://127.0.0.1:${S.ports.share}/inv/${inv!.token}`, { method: "POST", redirect: "manual" })
    ).headers
      .get("set-cookie")!
      .split(";")[0];
    const was = S.ports.share;
    const paused = await call("POST", "/api/drive-shares/pause", {}, false); // (From a paired phone too.)
    assert.equal(paused.status, 200);
    assert.equal(paused.body.funnel.paused, true);
    assert.equal(paused.body.funnel.closing, false, "Tailscale says it's gone");
    assert.equal(paused.body.funnel.address, "");
    assert.equal(state().funnel, false);
    assert.equal(state().serving, true, "the phone's own address stays");
    await assert.rejects(fetch(`http://127.0.0.1:${was}/`), "the share server is down");
    await assert.rejects(S.startShareServer(), /paused/, "and nothing starts it");
    assert.equal(
      (await call("POST", "/api/drive-shares", { drive: "dtest1", rel: "", email: "new@example.org" })).status,
      409,
      "nobody is invited meanwhile",
    );
    await F.restoreFunnel();
    assert.equal(S.ports.share, 0, "a restart doesn't bring it back");
    assert.equal(state().funnel, false);
    // Resumed: the same guest is still in.
    await setUp();
    assert.equal((await fetch(`http://127.0.0.1:${S.ports.share}/api/me`, { headers: { cookie } })).status, 200);
    // A pause while it's being set up wins over it.
    await call("POST", "/api/drive-shares/pause");
    await call("POST", "/api/drive-shares/setup");
    await call("POST", "/api/drive-shares/pause");
    await sleep(1500);
    assert.equal(state().funnel, false, "the setup under way opened nothing after the pause");
    assert.equal(S.ports.share, 0);
    assert.equal(F.funnelState().paused, true);
    // Stopped: everything shared is gone.
    const before = S.listShares();
    assert.ok(before.length > 0);
    const stopped = await call("POST", "/api/drive-shares/stop");
    assert.equal(stopped.status, 200);
    assert.deepEqual([stopped.body.funnel.on, stopped.body.funnel.paused], [false, false]);
    assert.equal(S.listShares().length, 0);
    assert.equal(state().funnel, false);
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(data, "drive-share-sessions.json"), "utf8")).length,
      0,
      "no sign-in left",
    );
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(data, "drive-share-invites.json"), "utf8")).length,
      0,
      "no link left",
    );
    assert.ok(fs.existsSync(path.join(root, "a.txt")), "the files stay");
    assert.equal(St.sharingState().on, false);
    port = await S.startShareServer({ port: 0, here: true }); // (for the tests after this one)
  });

  it("stays closed when what it keeps can't be read", async () => {
    const St = await import("../server/share/state"),
      file = path.join(data, "drive-sharing.json"),
      kept = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, "{ half");
    assert.equal(St.sharingState().paused, true);
    fs.writeFileSync(file, kept);
  });

  it("reports Tailscale missing without breaking, and tears down cleanly", async () => {
    process.env.FAKE_TS = path.join(data, "fake-ts-missing.json");
    const missing = path.join(data, "no-tailscale.exe");
    F.useFunnelTools({
      tailscale: [missing],
      winget: [missing],
      open: () => {},
      reaches: async () => false,
      patience: 300,
    });
    const made = await call("POST", "/api/drive-shares/setup");
    assert.equal(made.status, 200);
    let r: any;
    for (let i = 0; i < 100; i++) {
      r = await call("GET", "/api/drive-shares");
      if (r.body.funnel.setup?.step === "done" || r.body.funnel.setup?.step === "failed") break;
      await sleep(100);
    }
    assert.equal(r.body.funnel.setup.step, "failed");
    assert.match(r.body.funnel.setup.error, /install Tailscale/i, "it says what's missing");
    assert.equal(r.body.funnel.running, true, "the share server still answers this computer");
    assert.equal(r.body.tailscale.installed, false);
    // (Tearing down without Tailscale there: the reset can't run, and that doesn't break it.)
    await F.teardownFunnel();
    assert.equal(F.funnelState().setup, null, "back to not set up");
    assert.equal(F.funnelState().address, "");
    assert.equal(S.baseFor(), `http://127.0.0.1:${port}`, "invite links fall back to this computer's address");
  });
});

describe("the owner's routes", () => {
  it("makes a share and sends its invite through Gmail", async () => {
    A.wireShareMail(); // (as server/main.ts does at start; the hook checks the accounts when the mail is handed over)
    S.setPublicBase("https://pc.tail1.ts.net"); // (as the funnel setup does once the address answers)
    const sentBefore = fakeMail.sentLog.length;
    const made = await call("POST", "/api/drive-shares", {
      drive: "dtest1",
      rel: "",
      email: "Friend@Example.org",
      role: "view",
    });
    assert.equal(made.status, 200);
    const { share, invite } = made.body;
    assert.ok(share.id);
    assert.equal(share.email, "friend@example.org", "one address");
    assert.equal(share.name, path.basename(root), "the folder's name");
    assert.equal(share.problem, "");
    assert.equal(invite.sent, true, "Gmail took it");
    assert.ok(invite.link.startsWith("https://pc.tail1.ts.net/inv/"), invite.link);
    const sent = fakeMail.sentLog.at(-1);
    assert.ok(sent);
    assert.equal(sent.to, "friend@example.org");
    assert.equal(sent.subject, "A folder was shared with you");
    assert.ok(sent.text.includes(invite.link), "the mail carries the link");
    assert.equal(fakeMail.sentLog.length, sentBefore + 1, "one mail, one invite");
    S.setPublicBase(""); // (back to not set up, as the test before left it)
  });

  it("does not mail an invite whose link is only this computer's", async () => {
    A.wireShareMail();
    const sentBefore = fakeMail.sentLog.length;
    const made = await call("POST", "/api/drive-shares", { drive: "dtest1", rel: "sub", email: "Local@Example.org" });
    assert.equal(made.status, 200);
    // (Sharing not set up: the link would be 127.0.0.1, useless to them — so nothing goes to the mailbox.)
    assert.equal(made.body.invite.sent, false);
    assert.equal(fakeMail.sentLog.length, sentBefore, "nothing went to the mailbox");
    assert.ok(
      made.body.invite.link.startsWith(`http://127.0.0.1:${port}/inv/`),
      "the local link is still there to copy",
    );
  });

  it("shows the invite's link when no mail is connected", async () => {
    S.setSendMail(null); // (as when no Gmail account is connected: nothing to deliver through)
    const sentBefore = fakeMail.sentLog.length;
    const made = await call("POST", "/api/drive-shares", { drive: "dtest1", rel: "sub", email: "Other@Example.org" });
    assert.equal(made.status, 200);
    assert.equal(made.body.share.name, "sub");
    assert.equal(made.body.invite.sent, false);
    assert.ok(made.body.invite.link.includes(`/inv/${made.body.invite.token}`), "the link is there to copy");
    assert.equal(fakeMail.sentLog.length, sentBefore, "nothing went to the mailbox");
  });

  it("shares with several addresses at once — one share and one invite each", async () => {
    A.wireShareMail();
    S.setPublicBase("https://pc.tail1.ts.net");
    const sentBefore = fakeMail.sentLog.length;
    const made = await call("POST", "/api/drive-shares", {
      drive: "dtest1",
      rel: "",
      emails: ["Ann@Example.org", "bob@example.org"],
    });
    assert.equal(made.status, 200);
    // (The old shape still answers: share/invite are the first of the batch.)
    assert.equal(made.body.share.email, "ann@example.org");
    assert.ok(made.body.invite.sent);
    assert.equal(made.body.shares.length, 2);
    assert.deepEqual(
      made.body.shares.map((s: any) => s.email),
      ["ann@example.org", "bob@example.org"],
      "one share per address, each kept as one address",
    );
    assert.equal(made.body.invites.length, 2);
    assert.ok(
      made.body.invites.every((i: any) => i.sent),
      "an invite went by mail for each",
    );
    assert.equal(fakeMail.sentLog.length, sentBefore + 2, "one mail each");
    assert.deepEqual(
      fakeMail.sentLog.slice(sentBefore).map((m: any) => m.to),
      ["ann@example.org", "bob@example.org"],
    );
    // (Each address is on the list of addresses invites went to.)
    const got = await call("GET", "/api/drive-shares");
    const known = got.body.known.map((k: any) => k.email);
    assert.ok(known.includes("ann@example.org") && known.includes("bob@example.org"));
    S.setPublicBase("");
  });

  it("refuses a whole batch when one address isn't one", async () => {
    const sentBefore = fakeMail.sentLog.length;
    const sharesBefore = (await call("GET", "/api/drive-shares")).body.shares.length;
    const made = await call("POST", "/api/drive-shares", {
      drive: "dtest1",
      rel: "",
      emails: ["Good@Example.org", "not an email"],
    });
    assert.equal(made.status, 400);
    assert.equal(fakeMail.sentLog.length, sentBefore, "no mail went out");
    assert.equal((await call("GET", "/api/drive-shares")).body.shares.length, sharesBefore, "no share was made");
  });

  it("changes a share's role, and removes it — its guest refused on the next request", async () => {
    const made = await call("POST", "/api/drive-shares", { drive: "dtest1", rel: "", email: "Friend2@Example.org" });
    assert.equal(made.status, 200);
    const id: string = made.body.share.id;
    // (The guest signs in through the invite link, on the share server itself.)
    const inv = await fetch(`http://127.0.0.1:${port}/inv/${made.body.invite.token}`, {
      method: "POST",
      redirect: "manual",
    });
    assert.equal(inv.status, 200);
    const cookie = inv.headers.get("set-cookie") || "";
    const guest = { cookie };
    const list = async () =>
      (await fetch(`http://127.0.0.1:${port}/api/drive/list?drive=${id}`, { headers: guest })).json();
    assert.equal((await list()).upload, false);
    assert.equal(
      (await fetch(`http://127.0.0.1:${port}/inv/${made.body.invite.token}`, { method: "POST", redirect: "manual" }))
        .status,
      403,
      "the link works once",
    );
    // (The role changes, and the guest sees it.)
    const patched = await call("PATCH", `/api/drive-shares/${id}`, { role: "upload" });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.share.role, "upload");
    assert.equal((await list()).upload, true);
    assert.equal((await call("PATCH", `/api/drive-shares/${id}`, { role: "delete" })).status, 400, "no other role");
    assert.equal((await call("PATCH", "/api/drive-shares/nope", { role: "view" })).status, 404);
    // (The share goes, and its guest is refused on its very next request.)
    assert.equal((await call("DELETE", `/api/drive-shares/${id}`)).status, 200);
    assert.equal((await call("DELETE", `/api/drive-shares/${id}`)).status, 404, "gone");
    assert.equal(
      (await fetch(`http://127.0.0.1:${port}/api/drive/state`, { headers: guest })).status,
      401,
      "refused at once",
    );
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/drive/list?drive=${id}`, { headers: guest })).status, 401);
  });

  it("lists the shares with the funnel's state, and refuses what it must", async () => {
    const got = await call("GET", "/api/drive-shares");
    assert.equal(got.status, 200);
    assert.ok(Array.isArray(got.body.shares) && got.body.shares.length >= 1);
    assert.ok(
      got.body.shares.every(
        (s: any) => s.id && s.email && s.role && typeof s.name === "string" && typeof s.problem === "string",
      ),
    );
    assert.ok(
      Array.isArray(got.body.known) &&
        got.body.known.every((k: any) => typeof k.email === "string" && typeof k.invited === "number"),
      "the addresses invites went to, for the dialog to complete with",
    );
    assert.ok(
      got.body.funnel && typeof got.body.funnel.running === "boolean" && typeof got.body.funnel.port === "number",
    );
    assert.ok(got.body.tailscale && typeof got.body.tailscale.installed === "boolean");
    assert.equal(got.body.mail.connected, true, "the stand-in account can send");
    // (What it refuses: an address that isn't one, a drive and a folder that aren't there, and the setup from
    // anywhere but this computer.)
    assert.equal(
      (await call("POST", "/api/drive-shares", { drive: "dtest1", rel: "", email: "not an email" })).status,
      400,
    );
    assert.equal(
      (await call("POST", "/api/drive-shares", { drive: "nosuchdrive", rel: "", email: "a@b.c" })).status,
      409,
    );
    assert.equal(
      (await call("POST", "/api/drive-shares", { drive: "dtest1", rel: "nosuchfolder", email: "a@b.c" })).status,
      409,
    );
    assert.equal(
      (await call("POST", "/api/drive-shares/setup", {}, false)).status,
      403,
      "the setup is this computer's alone",
    );
    assert.equal((await call("GET", "/api/drive-shares/nope")).status, 404);
    // (And structurally: the share server's own files still reach nothing of the main server's, api.ts and
    // funnel.ts excepted — they are the main server's side.)
    for (const f of [
      "server.ts",
      "guest.ts",
      "desk.ts",
      "front.ts",
      "front-start.ts",
      "store.ts",
      "tokens.ts",
      "tries.ts",
      "mail.ts",
    ])
      for (const src of shareSources(f))
        assert.ok(!/from "\.\.\/(api|funnel)(\/|")/.test(src), `${f} knows nothing of the main server's side`);
  });
});
