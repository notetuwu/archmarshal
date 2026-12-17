// Sharing Drive folders with other people (server/share/): the share server on its own port — invites once, codes,
// the shared folder as a guest's root with nothing above it reachable, "view" guests that can't change anything,
// removed shares failing at once, eight wrong tries a minute at most, and the list of the addresses invites have
// gone to (server/share/known.ts: it grows with every invite and never duplicates an address). Throwaway folders
// and ports only; no mail is ever sent (the hook is a stand-in here). Run: npx tsx --test tests/drive-share.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "drive-share-data-"));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "drive-share-root-"));
const outside = fs.mkdtempSync(path.join(os.tmpdir(), "drive-share-out-"));
process.env.PORTAL_DATA = data; // the share server's data folder, set before anything imports it
fs.mkdirSync(path.join(root, "sub"));
fs.writeFileSync(path.join(root, "a.txt"), "hi");
fs.writeFileSync(path.join(root, "sub", "b.txt"), "inside sub");
fs.writeFileSync(path.join(outside, "secret.txt"), "secret");

let S: typeof import("../server/share/server");
let T: typeof import("../server/share/tokens");
let port = 0;
let shareId = ""; // their share
let deviceCookie = ""; // …and what their device is known by
let guestCookie = ""; // the guest signed in through an invite link
const mails: { to: string; subject: string; text: string }[] = [];

before(async () => {
  // The drive the shares name, as server/drive/store.ts would have it.
  fs.writeFileSync(
    path.join(data, "drive.json"),
    JSON.stringify({ drives: [{ id: "dtest1", name: "Test", path: root, color: 0 }], pinned: [] }),
  );
  S = await import("../server/share/server");
  T = await import("../server/share/tokens");
  S.setSendMail((mail) => {
    mails.push(mail);
  }); // the mail piece wires Gmail in later; here the mail is caught
  // (An invite is only mailed when its link is public, so the funnel's address stands in here — as it would after setup.)
  S.setPublicBase("https://guests.example.test");
  port = await S.startShareServer({ port: 0, here: true });
});
after(async () => {
  await S.stopShareServer();
  for (const d of [data, root, outside]) fs.rmSync(d, { recursive: true, force: true });
});

const call = async (
  method: string,
  url: string,
  o: { cookie?: string; json?: unknown; raw?: string; headers?: Record<string, string> } = {},
) => {
  const res = await fetch(`http://127.0.0.1:${port}${url}`, {
    method,
    redirect: "manual",
    headers: {
      ...(o.cookie ? { cookie: o.cookie } : {}),
      ...(o.json !== undefined ? { "content-type": "application/json" } : {}),
      ...(o.raw !== undefined ? { "content-type": "text/plain" } : {}),
      ...o.headers,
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
  return { status: res.status, json, text, setCookie, cookie: /am_share=([^;]+)/.exec(setCookie)?.[1] || "" };
};
const guest = (cookie: string) => ({ cookie: `am_share=${cookie}` });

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

describe("the share server", () => {
  it("answers with the guest's page", async () => {
    const r = await call("GET", "/");
    assert.equal(r.status, 200);
    assert.match(r.text, /<title>[^<]*Archmarshal/);
  });

  it("an invite link signs a guest in, once, and keeps only a hash", async () => {
    T.resetTries();
    const share = S.createShare({ drive: "dtest1", rel: "", email: "Guest@Example.com", role: "view" });
    assert.equal(share.email, "guest@example.com", "the address is kept as one address");
    const inv = await S.sendInvite(share.id);
    assert.ok(inv && inv.sent && inv.link.includes(`/inv/${inv.token}`), "the invite went to the mail hook");
    assert.equal(mails.at(-1)?.to, "guest@example.com");
    const r = await call("POST", `/inv/${inv.token}`);
    assert.equal(r.status, 200);
    assert.equal(r.setCookie.split(";")[0], `am_share=${r.cookie}`);
    assert.match(r.setCookie, /HttpOnly; Secure; SameSite=Strict; Max-Age=1209600/, "the cookie's flags");
    guestCookie = r.cookie;
    deviceCookie = /am_share_device=[^;]+/.exec(r.setCookie)![0];
    assert.equal((await call("POST", `/inv/${inv.token}`)).status, 403, "one use");
    const kept =
      fs.readFileSync(path.join(data, "drive-share-invites.json"), "utf8") +
      fs.readFileSync(path.join(data, "drive-share-sessions.json"), "utf8");
    assert.ok(!kept.includes(inv.token) && !kept.includes(r.cookie), "only hashes are kept");
    const state = await call("GET", "/api/drive/state", guest(guestCookie));
    assert.deepEqual(
      state.json.drives.map((d: any) => d.id),
      [share.id],
    );
    assert.ok(
      !state.text.includes(JSON.stringify(root).slice(1, -1)),
      "the folder's path on this computer is not shown",
    );
    shareId = share.id;
    // (The address an invite went out for is on the list of known addresses — the way shares keep it, one address.)
    const known = JSON.parse(fs.readFileSync(path.join(data, "drive-share-known.json"), "utf8")) as { email: string }[];
    assert.equal(
      known.filter((k) => k.email === "guest@example.com").length,
      1,
      "the list holds the address invites went to, once",
    );
  });

  it("a code signs a guest in", async () => {
    T.resetTries();
    const known = { cookie: deviceCookie };
    assert.equal(
      (await call("GET", "/api/known", known)).json.email,
      "guest@example.com",
      "a device that had access is known",
    );
    const asked = await call("POST", "/request-code", known);
    assert.equal(asked.status, 200);
    const code = /\b(\d{6})\b/.exec(mails.at(-1)?.text || "")?.[1];
    assert.ok(code, "the code went to the mail hook");
    // Someone who never had access can ask for nothing, for anyone.
    const before = mails.length;
    for (const o of [{}, { cookie: "am_share_device=made-up" }]) {
      assert.equal((await call("GET", "/api/known", o)).json.email, null);
      for (const email of ["guest@example.com", "nobody@example.com"]) {
        assert.equal((await call("POST", "/request-code", { ...o, json: { email } })).status, 403);
        assert.equal(
          (await call("POST", "/verify-code", { ...o, json: { email, code } })).status,
          403,
          "not even with the right code",
        );
      }
    }
    assert.equal(
      (await call("GET", "/api/drive/state", known)).status,
      401,
      "and being known lets a device in nowhere",
    );
    assert.equal(mails.length, before, "no mail goes out");
    assert.equal(
      (await call("POST", "/verify-code", { ...known, json: { code: code === "000000" ? "1" : "000000" } })).status,
      403,
      "a wrong code",
    );
    const ok = await call("POST", "/verify-code", { ...known, json: { code } });
    assert.equal(ok.status, 200);
    assert.match(ok.setCookie, /HttpOnly; Secure; SameSite=Strict/);
    assert.equal((await call("POST", "/verify-code", { ...known, json: { code } })).status, 403, "one use");
    const list = await call("GET", `/api/drive/list?drive=${shareId}`, guest(ok.cookie));
    assert.equal(list.status, 200);
    assert.deepEqual(list.json.entries.map((e: { name: string }) => e.name).sort(), ["a.txt", "sub"]);
  });

  it("refuses more than eight wrong tries a minute", async () => {
    T.resetTries();
    for (let i = 0; i < 8; i++)
      assert.equal(
        (await call("POST", "/verify-code", { cookie: deviceCookie, json: { code: "111111" } })).status,
        403,
        `try ${i + 1}`,
      );
    assert.equal(
      (await call("POST", "/verify-code", { cookie: deviceCookie, json: { code: "111111" } })).status,
      429,
      "the ninth",
    );
    assert.equal((await call("POST", "/inv/not-a-token")).status, 429, "invite links count the same");
    T.resetTries();
  });

  it("keeps a guest inside the shared folder", async () => {
    const g = guest(guestCookie);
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
      assert.equal((await call("GET", `/api/drive/list?drive=${shareId}&dir=${bad}`, g)).status, 400, `listing ${bad}`);
    }
    assert.equal(
      (await call("GET", `/api/drive/file?drive=${shareId}&path=${encodeURIComponent("../outside/secret.txt")}`, g))
        .status,
      400,
      "reading out",
    );
    // A junction inside the folder pointing out: refused like any link (server/drive/safe.ts).
    const link = path.join(root, "link");
    let made = true;
    try {
      fs.symlinkSync(outside, link, process.platform === "win32" ? "junction" : "dir");
    } catch {
      made = false;
    }
    if (made) {
      try {
        assert.equal(
          (await call("GET", `/api/drive/list?drive=${shareId}&dir=link`, g)).status,
          400,
          "the junction itself",
        );
        assert.equal(
          (await call("GET", `/api/drive/file?drive=${shareId}&path=link/secret.txt`, g)).status,
          400,
          "through the junction",
        );
      } finally {
        fs.rmSync(link, { force: true });
      }
    }
    assert.equal((await call("GET", `/api/drive/list?drive=${shareId}&dir=sub`, g)).status, 200, "inside is fine");
    assert.equal(
      (await call("GET", `/api/drive/file?drive=${shareId}&path=a.txt`, g)).status,
      200,
      "and reading a file is fine",
    );
    assert.ok(!fs.existsSync(path.join(outside, "nope")), "nothing outside was written");
  });

  it("lets a view guest look, and nothing else", async () => {
    const g = guest(guestCookie);
    assert.equal(
      (await call("POST", `/api/drive/upload?drive=${shareId}&dir=&name=x.txt`, { ...g, raw: "data" })).status,
      403,
      "a view guest can't upload",
    );
    assert.ok(!fs.existsSync(path.join(root, "x.txt")));
    for (const p of ["rename", "delete", "move", "mkdir", "write"].map((x) => `/api/drive/${x}?drive=${shareId}`)) {
      assert.equal((await call("POST", p, { ...g, json: {} })).status, 403, `${p} is not a guest's`);
    }
  });

  it("lets an upload guest add files, and no file past 2 GB", async () => {
    const sub = S.createShare({ drive: "dtest1", rel: "sub", email: "guest@example.com", role: "upload" });
    const g = guest(guestCookie);
    const up = await call("POST", `/api/drive/upload?drive=${sub.id}&dir=&name=up.txt`, { ...g, raw: "hello" });
    assert.equal(up.status, 200);
    assert.equal(up.json.name, "up.txt");
    assert.equal(up.json.size, 5);
    assert.equal(fs.readFileSync(path.join(root, "sub", "up.txt"), "utf8"), "hello");
    const again = await call("POST", `/api/drive/upload?drive=${sub.id}&dir=&name=up.txt`, { ...g, raw: "hello" });
    assert.equal(again.json.name, "up (2).txt", "a taken name gets another");
    assert.equal(
      (await call("POST", `/api/drive/upload?drive=${sub.id}&dir=&name=..%2fescape.txt`, { ...g, raw: "x" })).status,
      400,
      "the name goes through safe.ts",
    );
    assert.equal(
      (await call("POST", `/api/drive/upload?drive=${shareId}&dir=&name=z.txt`, { ...g, raw: "x" })).status,
      403,
      "the view share still can't",
    );
    // Over the limit, refused before the file goes: the server answers on the Content-Length alone.
    const status = await new Promise<number>((done) => {
      let settled = false;
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          method: "POST",
          path: `/api/drive/upload?drive=${sub.id}&dir=&name=big.bin`,
          headers: { "content-length": String(S.MAX_UPLOAD + 1), cookie: `am_share=${guestCookie}` },
        },
        (res) => {
          res.resume();
          if (!settled) {
            settled = true;
            done(res.statusCode || 0);
          }
        },
      );
      req.on("error", () => {
        if (!settled) {
          settled = true;
          done(0);
        }
      });
      req.write("x");
      req.end();
    });
    assert.equal(status, 413, "past 2 GB");
  });

  it("makes a removed share fail on the very next request", async () => {
    T.resetTries();
    const other = S.createShare({ drive: "dtest1", rel: "", email: "other@example.com", role: "view" });
    const inv = await S.sendInvite(other.id);
    const signed = await call("POST", `/inv/${inv!.token}`);
    const g = guest(signed.cookie);
    assert.equal((await call("GET", "/api/drive/state", g)).status, 200, "signed in");
    assert.equal(S.removeShare(other.id), true);
    assert.equal((await call("GET", "/api/drive/state", g)).status, 401, "the share is gone at once");
    assert.equal((await call("GET", `/api/drive/list?drive=${other.id}`, g)).status, 401);
    assert.equal(
      (await call("GET", `/api/drive/list?drive=${other.id}`, guest(guestCookie))).status,
      404,
      "and not anyone else's to ask for",
    );
  });

  it("keeps the addresses invites went to, one each, most recent first", async () => {
    T.resetTries();
    const file = path.join(data, "drive-share-known.json");
    const known = () => JSON.parse(fs.readFileSync(file, "utf8")) as { email: string; invited: number }[];
    const a = S.createShare({ drive: "dtest1", rel: "", email: "Known@Example.com", role: "view" });
    await S.sendInvite(a.id);
    assert.equal(
      known()[0].email,
      "known@example.com",
      "an invite puts its address on the list, the way shares keep it",
    );
    await S.sendInvite(a.id); // a second invite for the same share
    assert.equal(
      known().filter((k) => k.email === "known@example.com").length,
      1,
      "an address is never on the list twice",
    );
    const b = S.createShare({ drive: "dtest1", rel: "sub", email: "Second@Example.com", role: "view" });
    await S.sendInvite(b.id);
    const list = known();
    assert.deepEqual(
      list.slice(0, 2).map((k) => k.email),
      ["second@example.com", "known@example.com"],
      "most recent first",
    );
    assert.ok(list[0].invited >= list[1].invited, "with when each was invited");
    // (Removing the share takes its record away — the address stays on the list.)
    assert.equal(S.removeShare(a.id), true);
    assert.deepEqual(
      known()
        .slice(0, 2)
        .map((k) => k.email),
      ["second@example.com", "known@example.com"],
      "the list outlives the share",
    );
  });

  it("refuses another site's page", async () => {
    const g = guest(guestCookie);
    assert.equal(
      (await call("GET", "/api/drive/state", { ...g, headers: { origin: "https://evil.example" } })).status,
      403,
      "cross-site",
    );
    assert.equal(
      (await call("GET", "/api/drive/state", { ...g, headers: { origin: "null" } })).status,
      403,
      "a sandboxed frame",
    );
    assert.equal(
      (await call("GET", "/api/drive/state", { ...g, headers: { origin: `http://127.0.0.1:${port}` } })).status,
      200,
      "its own address",
    );
  });

  it("has no route to anything but shares", async () => {
    const g = guest(guestCookie);
    for (const p of [
      "/api/chats",
      "/api/settings",
      "/api/remote",
      "/api/term",
      "/api/drive/list?drive=dtest1",
      "/api/drive/file?drive=dtest1&path=a.txt",
      "/api/models",
      "/api/ollama",
    ]) {
      assert.equal((await call("GET", p, g)).status, 404, `${p} isn't here`);
    }
    assert.equal(
      (await call("POST", "/api/drive/upload?drive=dtest1", { ...g, raw: "x" })).status,
      404,
      "nor is the main server's drive upload",
    );
    // (Drive's routes here are the guest's own: their shares stand in as the drives, never the owner's.)
    const state = await call("GET", "/api/drive/state", g);
    assert.ok(
      state.json.drives.every((d: any) => d.id !== "dtest1" && d.path === ""),
      "the guest's shares, not the owner's drives",
    );
    // And structurally: nothing here reaches the chats, the settings, the terminals, the models or the drive's routes.
    for (const f of [
      "server.ts",
      "guest.ts",
      "listen.ts",
      "front.ts",
      "front-child.ts",
      "front-start.ts",
      "desk.ts",
      "access.ts",
      "app-visitor.ts",
      "uploads.ts",
      "upload-usage.ts",
      "store.ts",
      "tokens.ts",
      "tries.ts",
      "mail.ts",
      "page.ts",
      "log.ts",
      "limits.ts",
      "state.ts",
      "upload-names.ts",
    ])
      for (const src of shareSources(f)) {
        assert.ok(
          !/from "\.\.\/(chat|term|ai|strata|ollama|remote|games|projects|office|mail-ai|google|searxng|limits|usage|update|desktop|claude|live|loop|place|suggest|runs|talk|voice|subscriptions|proxy|web|apps|code|mcp)(\/|")/.test(
            src,
          ),
          `${f} imports none of those`,
        );
        assert.ok(!/drive\/routes/.test(src), `${f} doesn't import the drive's routes`);
        assert.ok(
          !/readSettings|writeSettings|chatInfos|readChat|handleRemote|deviceOf|listModels/.test(src),
          `${f} touches none of those`,
        );
      }
  });

  it("logs every guest access", async () => {
    const log = fs.readFileSync(path.join(data, "drive-shares.log"), "utf8");
    assert.match(log, /guest@example\.com\tGET \/api\/drive\/list/, "who, what");
    const visitors = fs.readFileSync(path.join(data, "drive-shares-visitors.log"), "utf8");
    assert.match(
      visitors,
      /—\tPOST \/inv\/…\t/,
      "and the invites tried before anyone is signed in, without their token",
    );
    assert.ok(log.split("\n").length > 5, "every access, not just some");
  });
});
