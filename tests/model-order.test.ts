// The order of the model list (server/ai.ts): the person's own, Claude, the other services, Google.
// Run: npx tsx --test tests/model-order.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

test("own models, Claude, others, Google", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "order-"));
  process.env.PORTAL_DATA = data;
  process.env.STRATA_DATA_DIR = path.join(data, "no-strata");
  // (Nothing is asked over the internet: every list is answered here.)
  globalThis.fetch = (async (u: any) =>
    new Response(
      JSON.stringify(
        /api\/tags/.test(String(u))
          ? { models: [{ name: "llama" }] }
          : {
              data: [
                {
                  id: /anthropic/.test(String(u)) ? "claude-x" : /google/.test(String(u)) ? "gemini-x" : "gpt-5",
                  supported_parameters: ["tools"],
                },
              ],
            },
      ),
      { headers: { "Content-Type": "application/json" } },
    )) as typeof fetch;
  const { writeSettings } = await import("../server/store"),
    { listModels } = await import("../server/ai");
  writeSettings({
    ai: {
      findLocal: false,
      keys: { gemini: "k1", openai: "k2", anthropic: "k3" },
      servers: [{ id: "pi", name: "Pi", baseUrl: "http://192.168.1.50:8080/v1" }],
    },
    apps: [],
  });
  const ids = [...new Set((await listModels()).models.map((m) => m.providerId))].filter((id) => id !== "claude-code");
  assert.deepEqual(ids, ["ollama", "strata", "pi", "anthropic", "openai", "gemini"]);
  fs.rmSync(data, { recursive: true, force: true });
  setTimeout(() => process.exit(), 100).unref();
});
