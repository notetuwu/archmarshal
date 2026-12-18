// A throwaway data folder with made-up chats and a project: node seed.mjs <folder> <project folder>
import fs from "node:fs"; import path from "node:path";
const [,, D, P] = process.argv; fs.mkdirSync(path.join(D, "chats"), { recursive: true }); fs.mkdirSync(path.join(D, "projects"), { recursive: true });
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`; const T = 1765900000000;
fs.writeFileSync(path.join(D, "settings.json"), JSON.stringify({ ai: { autoStart: { ollama: false, strata: false }, strataIdle: 0, findLocal: false, ollamaUrl: "http://127.0.0.1:9", strataUrl: "http://127.0.0.1:9", keys: { openai: "sk-test-1234" }, servers: [{ id: "s1", name: "Fake", baseUrl: "http://127.0.0.1:9/v1" }] } }, null, 2));
const lorem = "The quick brown fox jumps over the lazy dog, é ü 😀 and goes home. ";
const ids = [];
for (let i = 0; i < 300; i++) {
  const messages = [], history = [];
  for (let m = 0; m < 12; m++) {
    const at = T + i * 1e6 + m * 1000;
    if (m % 2 === 0) { messages.push({ role: "user", text: `Question ${m} of chat ${i}`, at }); history.push({ role: "user", content: `Question ${m} of chat ${i}` }); }
    else { messages.push({ role: "assistant", model: "ollama::test", at, parts: [{ type: "thinking", text: lorem.repeat(5) }, { type: "code", id: `s${i}-${m}`, tool: "Bash", kind: "run", label: "Ran npm test", status: "done", command: "npm test", output: lorem.repeat(i % 10 === 0 ? 2000 : 60), ms: 1200 }, { type: "text", text: `**Answer** ${m}\n\n${lorem.repeat(8)}` }] }); history.push({ role: "assistant", content: lorem.repeat(8) }); }
  }
  const inProject = i % 5 === 0; if (inProject) ids.push(uid(i));
  fs.writeFileSync(path.join(D, "chats", `${uid(i)}.json`), JSON.stringify({ id: uid(i), title: `Chat number ${i}`, createdAt: T + i * 1e6, updatedAt: T + i * 1e6 + 11000, messages, history, ...(inProject ? { project: uid(9000), place: { kind: "folder", path: P }, color: i % 8, code: { folder: P, allow: "ask" } } : {}) }));
}
fs.writeFileSync(path.join(D, "projects", `${uid(9000)}.json`), JSON.stringify({ id: uid(9000), name: "Sample", folder: P, createdAt: T, updatedAt: T, chats: ids.reverse(), defaults: { model: "", allow: "ask" } }));
