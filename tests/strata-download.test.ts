// What a start of Strata's says it's downloading (server/strata.ts, downloadNow): never what another, cancelled download
// left behind. Run: npx tsx --test tests/strata-download.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

test("a cancelled download's leftovers aren't this start's download", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "strata-dl-"));
  process.env.PORTAL_DATA = data;
  process.env.STRATA_DATA_DIR = path.join(data, "no-strata");
  const { downloadNow } = await import("../server/strata");
  const dir = path.join(data, "models", "q"),
    file = path.join(dir, "Balanced.strata.part.chunks");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ total: 1000, chunk: 100, done: [[0, 3]] }));
  const t = Date.now();
  fs.utimesSync(file, new Date(t - 10_000), new Date(t - 10_000));
  assert.equal(downloadNow(path.join(data, "models"), t - 5000), null, "touched before this start");
  assert.equal(
    downloadNow(path.join(data, "models"), t - 20_000)?.done,
    300,
    "its own download shows, resumed ones too",
  );
  fs.rmSync(data, { recursive: true, force: true });
  setTimeout(() => process.exit(), 100).unref();
});
