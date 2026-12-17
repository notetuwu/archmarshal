// Colours (server/drive/store.ts and folder-colours.ts, through routes.ts): a drive's colour is a free one, kept as
// #rrggbb — a drive kept from before (its colour a number 0–5) reads as the old palette's colour for it, and the save
// from then on is hex. Folder colours: given, read (all of a drive's, or one), taken away; a bad colour or a path
// that could leave the drive is refused. Run: npx tsx --test tests/drive-colours.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

test("drive and folder colours", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "colours-data-")),
    root = fs.mkdtempSync(path.join(os.tmpdir(), "colours-root-")),
    root2 = fs.mkdtempSync(path.join(os.tmpdir(), "colours-root2-"));
  process.env.PORTAL_DATA = data;
  // A drive kept from before: its colour is the old palette's number (2 — green).
  fs.writeFileSync(
    path.join(data, "drive.json"),
    JSON.stringify({ drives: [{ id: "old1", name: "Old", path: root, color: 2 }], pinned: [] }),
  );
  fs.mkdirSync(path.join(root, "sub"));
  const { handleDrive } = await import("../server/drive/routes");
  const call = async (method: string, url: string, body: object = {}) => {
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
      const req: any = { method, url, headers: {} };
      void handleDrive(req, res, new URL(url, "http://localhost"), true, async () => body).then((hit) => {
        if (!hit) {
          status = 404;
          done();
        }
      });
    });
    return { status, text: sent.toString("utf8") };
  };

  // The old number reads as the old palette's green, and the page is given hex.
  const state = JSON.parse((await call("GET", "/api/drive/state")).text);
  assert.equal(state.drives.find((d: { id: string }) => d.id === "old1").color, "#3ba55d");
  // A free colour is kept as it comes (lower-cased); what isn't a hex is refused.
  assert.equal((await call("POST", "/api/drive/drives/color", { id: "old1", color: "#1A2B3C" })).status, 200);
  const kept = JSON.parse(fs.readFileSync(path.join(data, "drive.json"), "utf8"));
  assert.equal(kept.drives.find((d: { id: string }) => d.id === "old1").color, "#1a2b3c", "the save is hex");
  for (const bad of ["red", 3, "#12345", "#gggggg", "", null])
    assert.equal(
      (await call("POST", "/api/drive/drives/color", { id: "old1", color: bad })).status,
      400,
      `refused: ${JSON.stringify(bad)}`,
    );
  // A new drive wears a hex of its own.
  const added = JSON.parse((await call("POST", "/api/drive/drives", { name: "Two", path: root2 })).text);
  assert.match(added.color, /^#[0-9a-f]{6}$/i);

  // Folder colours: given, read (all of a drive's, or one), taken away — and kept apart per drive.
  assert.equal(
    (await call("PUT", "/api/drive/folder-colours", { drive: "old1", rel: "sub", color: "#abcdef" })).status,
    200,
  );
  assert.deepEqual(JSON.parse((await call("GET", `/api/drive/folder-colours?drive=old1`)).text).colours, {
    sub: "#abcdef",
  });
  assert.deepEqual(
    JSON.parse((await call("GET", `/api/drive/folder-colours?drive=old1&rel=sub`)).text).colour,
    "#abcdef",
  );
  assert.equal(JSON.parse((await call("GET", `/api/drive/folder-colours?drive=old1&rel=nothing`)).text).colour, null);
  assert.deepEqual(
    JSON.parse((await call("GET", `/api/drive/folder-colours?drive=${added.id}`)).text).colours,
    {},
    "another drive's folders",
  );
  assert.equal(
    (await call("PUT", "/api/drive/folder-colours", { drive: "old1", rel: "sub", color: "blue" })).status,
    400,
    "a colour that isn't hex",
  );
  assert.equal(
    (await call("PUT", "/api/drive/folder-colours", { drive: "old1", rel: "../x", color: "#abcdef" })).status,
    400,
    "no way out",
  );
  assert.equal((await call("DELETE", `/api/drive/folder-colours?drive=old1&rel=sub`)).status, 200);
  assert.deepEqual(JSON.parse((await call("GET", `/api/drive/folder-colours?drive=old1`)).text).colours, {});

  fs.rmSync(data, { recursive: true, force: true });
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(root2, { recursive: true, force: true });
});
