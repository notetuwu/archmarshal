// Sharing Drive folders, the GUEST'S DRIVE (server/share/guest.ts's guestDrive): Archmarshal's own Drive page, served
// to someone a folder is shared with, its /api/drive routes answered for them alone. Their root shares are the drives;
// a folder a "none" override hides isn't listed, read, previewed or thumbnailed; uploads only where the share or an
// override allows; a file share holds its one file; nothing above a share's folder or of another share is reachable;
// every route that changes the folder is refused; without a session nothing answers. Throwaway folders and ports.
// Run: npx tsx --test tests/drive-share-guest-drive.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "drive-guest-data-"));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "drive-guest-root-"));
process.env.PORTAL_DATA = data;
for (const d of ["proj/alpha", "proj/beta", "pics"]) fs.mkdirSync(path.join(root, d), { recursive: true });
fs.writeFileSync(path.join(root, "secret.txt"), "not shared");
fs.writeFileSync(path.join(root, "proj", "notes.txt"), "notes\nline two\n");
fs.writeFileSync(path.join(root, "proj", "alpha", "a.txt"), "alpha");
fs.writeFileSync(path.join(root, "proj", "beta", "b.txt"), "beta");
fs.writeFileSync(path.join(root, "pics", "one.txt"), "one");
fs.writeFileSync(path.join(root, "pics", "two.txt"), "two");

let S: typeof import("../server/share/server");
let port = 0;
const mails: { text: string }[] = [];
before(async () => {
  fs.writeFileSync(
    path.join(data, "drive.json"),
    JSON.stringify({ drives: [{ id: "dg1", name: "Test", path: root, color: "#d64545" }], pinned: [] }),
  );
  S = await import("../server/share/server");
  S.setSendMail((m) => {
    mails.push(m);
  });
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
/** Signs an address in the way a guest does first: through an invite link. */
const signIn = async (email: string) => {
  const inv = await S.sendInvite(S.listShares().find((s) => s.email === email)!.id);
  const ok = await call("POST", `/inv/${inv!.token}`);
  assert.equal(ok.status, 200);
  return `am_share=${ok.cookie}`;
};

describe("the guest's Drive", () => {
  let cookie = "",
    proj = "",
    pic = "";
  before(async () => {
    proj = S.createShare({ drive: "dg1", rel: "proj", email: "Gus@Example.org", role: "upload" }).id;
    pic = S.createShare({ drive: "dg1", rel: "pics/one.txt", email: "gus@example.org", role: "view" }).id;
    S.setOverride({ drive: "dg1", rel: "proj/beta", email: "gus@example.org", role: "none" });
    S.setOverride({ drive: "dg1", rel: "proj/alpha", email: "gus@example.org", role: "view" });
    cookie = await signIn("gus@example.org");
  });

  it("answers nothing without a session", async () => {
    assert.equal((await call("GET", "/api/drive/state")).status, 401);
    assert.equal((await call("GET", `/api/drive/list?drive=${proj}`)).status, 401);
  });

  it("has the guest's shares as the drives, and their address", async () => {
    const r = await call("GET", "/api/drive/state", { cookie });
    assert.deepEqual(
      r.json.drives.map((d: any) => [d.id, d.name]),
      [
        [proj, "proj"],
        [pic, "one.txt"],
      ],
    );
    assert.deepEqual(r.json.pinned, []);
    assert.equal((await call("GET", "/api/me", { cookie })).json.email, "gus@example.org");
  });

  it("lists a folder without what a none override hides, and says where uploads go", async () => {
    const top = await call("GET", `/api/drive/list?drive=${proj}`, { cookie });
    assert.deepEqual(top.json.entries.map((e: any) => e.name).sort(), ["alpha", "notes.txt"]);
    assert.equal(top.json.upload, true);
    const alpha = await call("GET", `/api/drive/list?drive=${proj}&dir=alpha`, { cookie });
    assert.equal(alpha.json.upload, false, "view override");
    assert.equal((await call("GET", `/api/drive/list?drive=${proj}&dir=beta`, { cookie })).status, 404);
    assert.deepEqual(
      (await call("GET", `/api/drive/children?drive=${proj}`, { cookie })).json.children.map((e: any) => e.name),
      ["alpha"],
    );
  });

  it("reads, previews and downloads what's theirs, and nothing else", async () => {
    const f = await call("GET", `/api/drive/file?drive=${proj}&path=notes.txt`, { cookie });
    assert.equal(f.status, 200);
    assert.equal(f.text, "notes\nline two\n");
    const part = await fetch(`http://127.0.0.1:${port}/api/drive/file?drive=${proj}&path=notes.txt`, {
      headers: { cookie, range: "bytes=0-4" },
    });
    assert.equal(part.status, 206);
    assert.equal(await part.text(), "notes");
    assert.equal((await call("GET", `/api/drive/preview?drive=${proj}&path=notes.txt`, { cookie })).json.kind, "text");
    assert.equal(
      (await call("GET", `/api/drive/file?drive=${proj}&path=beta/b.txt`, { cookie })).status,
      404,
      "hidden by the override",
    );
    assert.equal((await call("GET", `/api/drive/preview?drive=${proj}&path=beta/b.txt`, { cookie })).status, 404);
    assert.notEqual(
      (await call("GET", `/api/drive/file?drive=${proj}&path=../secret.txt`, { cookie })).status,
      200,
      "nothing above the share",
    );
    assert.notEqual((await call("GET", `/api/drive/file?drive=${proj}&path=..%2Fsecret.txt`, { cookie })).status, 200);
    assert.equal(
      (await call("GET", `/api/drive/file?drive=nope&path=secret.txt`, { cookie })).status,
      404,
      "a share that isn't theirs",
    );
  });

  it("holds a file share's one file, and not the folder around it", async () => {
    const l = await call("GET", `/api/drive/list?drive=${pic}`, { cookie });
    assert.deepEqual(
      l.json.entries.map((e: any) => e.name),
      ["one.txt"],
    );
    assert.equal(l.json.upload, false);
    assert.equal((await call("GET", `/api/drive/file?drive=${pic}&path=one.txt`, { cookie })).text, "one");
    assert.notEqual((await call("GET", `/api/drive/file?drive=${pic}&path=two.txt`, { cookie })).status, 200);
    assert.equal(
      (await call("POST", `/api/drive/upload?drive=${pic}&dir=&name=x.txt`, { cookie, raw: "x" })).status,
      403,
    );
  });

  it("uploads only where allowed, and refuses every change", async () => {
    assert.equal(
      (await call("POST", `/api/drive/upload?drive=${proj}&dir=&name=up.txt`, { cookie, raw: "up" })).status,
      200,
    );
    assert.ok(fs.existsSync(path.join(root, "proj", "up.txt")));
    assert.equal(
      (await call("POST", `/api/drive/upload?drive=${proj}&dir=alpha&name=no.txt`, { cookie, raw: "no" })).status,
      403,
      "view override",
    );
    assert.equal(
      (await call("POST", `/api/drive/upload?drive=${proj}&dir=beta&name=no.txt`, { cookie, raw: "no" })).status,
      404,
      "none override",
    );
    for (const r of ["rename", "delete", "move", "mkdir", "write", "drives", "pin", "reveal"]) {
      assert.equal(
        (
          await call("POST", `/api/drive/${r}?drive=${proj}`, {
            cookie,
            json: { dir: "", from: "notes.txt", to: "x", items: ["notes.txt"], name: "n" },
          })
        ).status,
        403,
        r,
      );
    }
    assert.ok(fs.existsSync(path.join(root, "proj", "notes.txt")), "nothing changed");
  });

  it("serves the owner's look and no file outside the built page", async () => {
    const P = await import("../server/share/page");
    P.setThemeSource(
      () =>
        ({
          scheme: "dark",
          brand: "Lena's",
          tagline: "t",
          wallpaper: { dark: "/api/wallpaper/dark.png", light: "" },
        }) as never,
    );
    const out = (await call("GET", "/api/theme")).json.theme,
      inside = (await call("GET", "/api/theme", { cookie })).json.theme;
    assert.equal(out.scheme, "dark", "the theme the owner's side hands over");
    assert.ok(
      !out.brand && !inside.brand && !out.wallpaper.dark,
      "without the owner's own words, nor the background picture before signing in",
    );
    assert.equal(inside.wallpaper.dark, "/api/wallpaper/dark.png");
    assert.equal((await call("GET", "/api/wallpaper/dark.png")).status, 401);
    assert.notEqual((await call("GET", "/assets/../../package.json")).status, 200);
    assert.notEqual((await call("GET", "/src/main.tsx")).status, 200);
    assert.notEqual((await call("GET", "/assets/..%2F..%2Fpackage.json")).status, 200);
  });
});

describe("hardening", () => {
  let cookie = "",
    share = "";
  before(async () => {
    fs.mkdirSync(path.join(root, "hard", "Hidden Folder"), { recursive: true });
    fs.writeFileSync(path.join(root, "hard", "Hidden Folder", "x.txt"), "hidden");
    fs.writeFileSync(path.join(root, "hard", "open.txt"), "open");
    share = S.createShare({ drive: "dg1", rel: "hard", email: "hana@example.org", role: "upload" }).id;
    S.setOverride({ drive: "dg1", rel: "hard/Hidden Folder", email: "hana@example.org", role: "none" });
    cookie = await signIn("hana@example.org");
  });
  const T = () => import("../server/share/tokens");

  it("can't get past an override by another spelling of the same folder", async () => {
    const tries = [
      "Hidden Folder",
      "HIDDEN FOLDER",
      "hidden folder",
      "Hidden Folder.",
      "Hidden Folder ",
      "Hidden Folder./x.txt",
    ];
    for (const t of tries) {
      const l = await call("GET", `/api/drive/list?drive=${share}&dir=${encodeURIComponent(t)}`, { cookie });
      assert.notEqual(l.status, 200, `list ${JSON.stringify(t)}`);
      const r = await call(
        "GET",
        `/api/drive/file?drive=${share}&path=${encodeURIComponent(t.replace(/\/x\.txt$/, "") + "/x.txt")}`,
        { cookie },
      );
      assert.notEqual(r.status, 200, `read ${JSON.stringify(t)}`);
    }
    if (process.platform === "win32") {
      // (The short 8.3 name, when the disk keeps them.)
      const { execFileSync } = await import("node:child_process");
      let short = "";
      try {
        short =
          execFileSync("cmd", ["/c", "dir", "/x", path.join(root, "hard")], { encoding: "utf8" })
            .split("\n")
            .find((l) => /Hidden Folder/.test(l))
            ?.trim()
            .split(/\s+/)
            .find((w) => /~\d/.test(w)) || "";
      } catch {
        /* none */
      }
      if (short)
        assert.notEqual(
          (await call("GET", `/api/drive/list?drive=${share}&dir=${encodeURIComponent(short)}`, { cookie })).status,
          200,
          `short name ${short}`,
        );
    }
    assert.equal(
      (await call("GET", `/api/drive/file?drive=${share}&path=open.txt`, { cookie })).text,
      "open",
      "the rest still answers",
    );
  });

  it("spends a code after five wrong tries, and limits codes per address", async () => {
    (await T()).resetTries();
    const cookie = `am_share_device=${(await T()).rememberDevice("hana@example.org")}`;
    assert.equal((await call("POST", "/request-code", { cookie })).status, 200);
    const code = /\b(\d{6})\b/.exec(mails.at(-1)?.text || "")?.[1]!;
    assert.equal((await call("POST", "/request-code", { cookie })).status, 429, "one a minute per address");
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++)
      assert.equal((await call("POST", "/verify-code", { cookie, json: { code: wrong } })).status, 403);
    (await T()).resetTries(); // (the per-visitor limit aside: the code itself is spent now)
    assert.equal((await call("POST", "/verify-code", { cookie, json: { code } })).status, 403, "even the right one");
  });

  it("refuses an upload without its size, past its size, or under a device name", async () => {
    (await T()).resetTries();
    const raw = (headers: Record<string, string>, body: string) =>
      fetch(`http://127.0.0.1:${port}/api/drive/upload?drive=${share}&dir=&name=a.txt`, {
        method: "POST",
        headers: { cookie, ...headers },
        body,
        duplex: "half",
      } as RequestInit);
    // (A streamed body has no Content-Length.)
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode("abc"));
        c.close();
      },
    });
    const r1 = await fetch(`http://127.0.0.1:${port}/api/drive/upload?drive=${share}&dir=&name=s.txt`, {
      method: "POST",
      headers: { cookie },
      body: stream,
      duplex: "half",
    } as RequestInit);
    assert.equal(r1.status, 411);
    assert.equal((await raw({}, "hello")).status, 200);
    for (const bad of ["CON.txt", "nul", "x.txt.", "a:b.txt", "../x.txt", "sub/x.txt"]) {
      const r = await fetch(
        `http://127.0.0.1:${port}/api/drive/upload?drive=${share}&dir=&name=${encodeURIComponent(bad)}`,
        { method: "POST", headers: { cookie }, body: "x" },
      );
      assert.notEqual(r.status, 200, bad);
    }
  });

  it("answers only its own host, never another site's request, with its headers", async () => {
    // (fetch won't send another Host: a plain request does.)
    const http = await import("node:http");
    const status = await new Promise<number>((ok) =>
      http
        .request(
          { host: "127.0.0.1", port, path: "/api/drive/state", headers: { cookie, host: "evil.example.com" } },
          (r) => {
            r.resume();
            ok(r.statusCode || 0);
          },
        )
        .end(),
    );
    assert.equal(status, 421, "a foreign Host (DNS rebinding)");
    assert.equal(
      (await fetch(`http://127.0.0.1:${port}/api/drive/state`, { headers: { cookie, "sec-fetch-site": "cross-site" } }))
        .status,
      403,
    );
    const ok = await fetch(`http://127.0.0.1:${port}/api/drive/state`, { headers: { cookie } });
    for (const h of [
      "x-content-type-options",
      "referrer-policy",
      "x-frame-options",
      "content-security-policy",
      "cross-origin-opener-policy",
    ])
      assert.ok(ok.headers.get(h), h);
    const page = await fetch(`http://127.0.0.1:${port}/`);
    assert.match(page.headers.get("content-security-policy") || "", /frame-ancestors 'none'/);
    assert.match(page.headers.get("content-security-policy") || "", /script-src ('self'|'nonce-)/);
    const file = await fetch(`http://127.0.0.1:${port}/api/drive/file?drive=${share}&path=open.txt`, {
      headers: { cookie },
    });
    assert.match(file.headers.get("content-security-policy") || "", /sandbox/);
  });

  it("counts a guest's uploads for the day, and the owner can reset them", async () => {
    (await T()).resetTries();
    const before = S.uploadUsage()["hana@example.org"]?.files || 0;
    const r = await fetch(`http://127.0.0.1:${port}/api/drive/upload?drive=${share}&dir=&name=count.txt`, {
      method: "POST",
      headers: { cookie },
      body: "12345",
    });
    assert.equal(r.status, 200);
    const now = S.uploadUsage()["hana@example.org"];
    assert.equal(now.files, before + 1);
    assert.ok(now.bytes >= 5);
    S.resetUploads("hana@example.org");
    assert.equal(S.uploadUsage()["hana@example.org"], undefined, "a full day's worth again");
  });

  it("previews a crafted document quickly", async () => {
    const { makeZip } = await import("./fixtures/zip");
    const evil = "<w:document><w:body>" + "<w:p>".repeat(100_000) + "</w:body></w:document>";
    const p = path.join(root, "hard", "evil.docx");
    fs.writeFileSync(p, makeZip({ "word/document.xml": evil }));
    const began = Date.now();
    const r = await call("GET", `/api/drive/preview?drive=${share}&path=evil.docx`, { cookie });
    assert.equal(r.status, 200);
    assert.ok(Date.now() - began < 2000, `took ${Date.now() - began} ms`);
  });
});
