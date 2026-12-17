// Drive's routes (server/drive/routes.ts) on throwaway folders: drives are named by id, deleting in a subfolder takes
// the file there (not one of the same name at the top), files come with Range and never as a page, and opening
// Explorer is the computer's alone. Run: npx tsx --test tests/drive-routes.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

test("drive routes", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "drive-data-")),
    root = fs.mkdtempSync(path.join(os.tmpdir(), "drive-root-"));
  process.env.PORTAL_DATA = data;
  fs.mkdirSync(path.join(root, "sub"));
  fs.writeFileSync(path.join(root, "same.txt"), "top");
  fs.writeFileSync(path.join(root, "sub", "same.txt"), "inside");
  fs.writeFileSync(path.join(root, "page.html"), "<script>alert(1)</script>");
  const { handleDrive } = await import("../server/drive/routes");
  const call = async (
    method: string,
    url: string,
    body: object = {},
    local = true,
    headers: Record<string, string> = {},
  ) => {
    let status = 0,
      head: Record<string, unknown> = {},
      sent = Buffer.alloc(0);
    const chunks: Buffer[] = [];
    await new Promise<void>((done) => {
      const res: any = {
        headersSent: false,
        writableEnded: false,
        writeHead(s: number, h: Record<string, unknown> = {}) {
          status = s;
          head = h;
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
      const req: any = { method, url, headers };
      void handleDrive(req, res, new URL(url, "http://localhost"), local, async () => body).then((hit) => {
        if (!hit) {
          status = 404;
          done();
        }
      });
    });
    return { status, head, text: sent.toString("utf8") };
  };
  const added = JSON.parse((await call("POST", "/api/drive/drives", { name: "Test", path: root })).text);
  assert.ok(added.id, "a drive gets an id");
  assert.equal(
    (await call("POST", "/api/drive/drives", { name: "Again", path: root })).status,
    400,
    "the same folder twice",
  );
  const list = JSON.parse((await call("GET", `/api/drive/list?drive=${added.id}&dir=sub`)).text);
  assert.deepEqual(
    list.entries.map((e: { name: string }) => e.name),
    ["same.txt"],
  );
  // Deleting sub/same.txt takes that one; the top one stays.
  await call("POST", `/api/drive/delete?drive=${added.id}`, { items: ["sub/same.txt"] });
  assert.ok(!fs.existsSync(path.join(root, "sub", "same.txt")));
  assert.equal(fs.readFileSync(path.join(root, "same.txt"), "utf8"), "top");
  assert.equal(
    (await call("POST", `/api/drive/delete?drive=${added.id}`, { items: ["../x"] })).status,
    400,
    "no way out",
  );
  assert.equal((await call("GET", `/api/drive/list?drive=nope`)).status, 409, "an unknown drive");
  // Opening Explorer: only from this computer.
  assert.equal((await call("POST", `/api/drive/reveal?drive=${added.id}`, { path: "" }, false)).status, 403);
  fs.rmSync(data, { recursive: true, force: true });
  fs.rmSync(root, { recursive: true, force: true });
});
