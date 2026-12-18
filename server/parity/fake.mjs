// A stand-in model server for the comparison: speaks Ollama's API and the OpenAI one on one port, always the same words.
//   node fake.mjs [port]
import http from "node:http";
const MODELS = ["qwen3:1.7b", "llava:7b"], SAID = ["Hello", " from", " the", " fake", " model", "."];
const read = async (q) => { let s = ""; for await (const c of q) s += c; try { return JSON.parse(s || "{}"); } catch { return {}; } };
http.createServer(async (q, r) => {
  const b = await read(q), p = q.url.split("?")[0], json = (v, s = 200) => r.writeHead(s, { "content-type": "application/json" }).end(JSON.stringify(v));
  if (p === "/api/version") return json({ version: "0.99.0" });
  if (p === "/api/tags") return json({ models: MODELS.map((name) => ({ name, model: name, size: 1_400_000_000, digest: "0".repeat(64), modified_at: "2026-01-01T00:00:00Z", details: { family: "qwen3", parameter_size: "1.7B", quantization_level: "Q4_K_M" } })) });
  if (p === "/api/ps") return json({ models: [] });
  if (p === "/api/show") return json({ capabilities: b.model?.startsWith("llava") || b.name?.startsWith("llava") ? ["completion", "vision"] : ["completion", "tools", "thinking"], details: { family: "qwen3" }, model_info: { "general.architecture": "qwen3", "qwen3.context_length": 40960 } });
  if (p === "/v1/models") return json({ object: "list", data: MODELS.map((id) => ({ id, object: "model" })) });
  if (p === "/api/chat") {
    if (b.stream === false) return json({ model: b.model, message: { role: "assistant", content: SAID.join("") }, done: true, done_reason: "stop" });
    r.writeHead(200, { "content-type": "application/x-ndjson" });
    for (const w of SAID) r.write(JSON.stringify({ model: b.model, message: { role: "assistant", content: w }, done: false }) + "\n");
    return r.end(JSON.stringify({ model: b.model, message: { role: "assistant", content: "" }, done: true, done_reason: "stop", prompt_eval_count: 12, eval_count: 6 }) + "\n");
  }
  if (p === "/api/generate") return json({ model: b.model, response: SAID.join(""), done: true });
  if (p === "/v1/chat/completions") {
    if (!b.stream) return json({ id: "c1", object: "chat.completion", model: b.model, choices: [{ index: 0, message: { role: "assistant", content: SAID.join("") }, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 6, total_tokens: 18 } });
    r.writeHead(200, { "content-type": "text/event-stream" });
    for (const w of SAID) r.write(`data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", model: b.model, choices: [{ index: 0, delta: { content: w }, finish_reason: null }] })}\n\n`);
    r.write(`data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", model: b.model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
    return r.end("data: [DONE]\n\n");
  }
  json({ error: "not found" }, 404);
}).listen(Number(process.argv[2]) || 19090, "127.0.0.1", function () { console.log(`fake models on http://127.0.0.1:${this.address().port}`); });
