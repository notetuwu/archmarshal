// The models and settings tools (server/own/models/, settings.ts) and their table (shared/own-settings/), without
// a model and without Strata, Ollama or the network: what reaches them (reach.ts) is replaced by stubs that answer as
// the routes would and write down what was asked of them. Run: npx tsx tests/own-settings.test.ts
// Everything it writes is under a new folder in the system's temp folder (or OWN_TEST_DIR), removed again at the end.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const base = fs.mkdtempSync(path.join(process.env.OWN_TEST_DIR || os.tmpdir(), "own-settings-"));
const data = path.join(base, "data"),
  code = path.join(base, "code");
fs.mkdirSync(data);
fs.mkdirSync(code);
process.env.PORTAL_DATA = data;

let failed = 0;
const ok = (name: string, good: boolean, said = "") => {
  if (!good) {
    failed++;
    console.log(`WRONG ${name}${said ? `: ${said}` : ""}`);
  }
};

async function main() {
  const { SETTINGS, NEVER, LEFT_OUT, tableProblems, BROWSER_IDS } = await import("../shared/own-settings");
  const store = await import("../server/store");
  const projects = await import("../server/projects");
  const { reach } = await import("../server/own/reach");
  const { callOwn, TOOLS, ownTools } = await import("../server/own/tools");
  const { noteBrowser } = await import("../server/own/settings");

  // ---- The table ----
  ok("the table has no problems", tableProblems().length === 0, tableProblems().join("; "));
  const bad = tableProblems([
    ...SETTINGS,
    {
      id: "x.key",
      title: "x",
      place: "x",
      index: "x",
      where: "server",
      path: "ai.keys.openai",
      kind: "text",
      risk: "changes Archmarshal",
      about: "",
    },
    { ...SETTINGS[0], id: "keys" },
  ]);
  ok(
    "the guard sees an entry that reaches a key",
    bad.some((p) => /ai\.keys/.test(p)) && bad.some((p) => /keys: is one of NEVER/.test(p)),
    bad.join("; "),
  );
  ok(
    "the guard sees one that reaches an address",
    tableProblems([{ ...SETTINGS[0], id: "o", path: "ai.ollamaUrl" }]).length > 0,
  );
  ok(
    "the guard sees one that reaches the apps' grants",
    tableProblems([{ ...SETTINGS[0], id: "a", path: "apps" }]).length > 0,
  );
  // Settings' search: every entry of it is in the table, in NEVER, or left out with why.
  const src = fs.readFileSync(new URL("../src/Settings/search-index.ts", import.meta.url), "utf8");
  const index = [
    ...src
      .slice(src.indexOf("const INDEX"), src.indexOf("];", src.indexOf("const INDEX")))
      .matchAll(/title: "([^"]+)"/g),
  ].map((m) => m[1]);
  ok("Settings' search was read", index.length > 20, String(index.length));
  for (const t of index)
    ok(
      `Settings' "${t}" is accounted for`,
      SETTINGS.some((s) => s.index === t) || NEVER.some((n) => n.index === t) || LEFT_OUT.some((l) => l.index === t),
    );
  for (const s of SETTINGS) ok(`${s.id} belongs under an entry of Settings' search`, index.includes(s.index), s.index);
  ok("the browser ones are the ones the page reports", BROWSER_IDS.length === 20, BROWSER_IDS.join(","));

  // ---- Stubs in place of the rest ----
  const calls: { method: string; path: string; body?: any }[] = [],
    told: any[] = [];
  let page = true,
    ollamaUp: any[] | null = null,
    runs: any[] = [];
  const answers: Record<string, any> = {
    "GET /api/strata/now": { running: true, serving: ["Balanced"], busy: false, stopsAt: 0, managed: true, job: null },
    "GET /api/voice": {
      engine: "whisper",
      chosen: "whisper",
      available: true,
      voiceEngine: { installed: false, size: 100e6 },
      whisper: { installed: true, size: 150e6 },
      parakeet: { installed: false, size: 650e6 },
    },
    "GET /api/voice/speech": {
      installed: true,
      size: 400e6,
      voice: "F1",
      voiceDe: "F1",
      rate: 1,
      auto: false,
      kokoro: { installed: false, size: 350e6 },
      voiceEngine: { installed: true, size: 100e6 },
    },
    "GET /api/code/x/complete": { settings: { on: false, model: "", delay: 400, size: "lines", wake: false } },
    "GET /api/code/lsp": {
      servers: [
        { id: "typescript", name: "TypeScript and JavaScript", exts: ["ts", "js"], source: "download", ready: false },
        { id: "rust", name: "Rust", exts: ["rs"], source: "path", ready: false },
      ],
      npm: true,
    },
    "GET /api/update": {
      version: "0.1.5",
      packaged: false,
      mode: "manual",
      info: { current: "0.1.5", latest: "0.1.6", newer: true },
      error: "",
      auto: true,
    },
    "POST /api/strata/restart": { ok: true, model: "Balanced" },
  };
  reach.route = async (method: string, p: string, body?: unknown) => {
    calls.push({ method, path: p, body });
    const a = answers[`${method} ${p}`];
    return { status: method === "GET" && !a ? 404 : 200, body: a ?? { ok: true } };
  };
  reach.tellPage = (_chat: string, ev: any) => {
    if (page) told.push(ev);
    return page;
  };
  reach.ollamaLoaded = async () => ollamaUp;
  reach.strataContext = async () => 131072;
  reach.runs = () => runs;
  const info = (providerId: string, provider: string, id: string, name: string, more = {}) => ({
    id: `${providerId}::${id}`,
    name,
    provider,
    providerId,
    local: providerId === "strata" || providerId === "ollama",
    place: providerId === "strata" || providerId === "ollama" ? "here" : "online",
    ...more,
  });
  reach.models = async () =>
    ({
      models: [
        info("strata", "Strata", "Balanced", "Balanced", { running: true }),
        info("strata", "Strata", "Compact", "Compact", { starts: true }),
        info("ollama", "Ollama", "qwen3:8b", "qwen3:8b"),
        info("claude-code", "Claude Code", "haiku", "Claude Haiku 4.5"),
        info("claude-code", "Claude Code", "sonnet", "Claude Sonnet 4.5"),
        info("anthropic", "Anthropic", "claude-haiku-4-5", "Claude Haiku 4.5"),
      ],
      sources: [{ id: "gemini", name: "Google Gemini", group: "cloud", url: "", models: 0, note: "no key" }],
    }) as any;

  // Secrets on the server, which nothing may say back.
  store.writeSettings({
    ai: {
      keys: { openai: "sk-test-SECRET123" },
      servers: [{ id: "s1", name: "Box", baseUrl: "http://user:pw0rd@10.0.0.9:1234/v1", apiKey: "box-SECRET456" }],
      ollamaUrl: "http://127.0.0.1:11434",
      strataModel: "qwen4/Balanced",
    },
  });
  const chat = store.newChat();
  chat.title = "[TEST] own settings";
  store.writeChat(chat);
  const asked: string[] = [];
  const yes = async (q: string) => {
      asked.push(q);
      return true;
    },
    no = async (q: string) => {
      asked.push(q);
      return false;
    };
  const ctx = (kind: "chat" | "code" | "talk" = "chat", byPerson = true) => ({ chatId: chat.id, kind, byPerson });
  const refused = async (
    name: string,
    tool: string,
    args: object,
    expect: RegExp,
    kind: "chat" | "code" | "talk" = "chat",
  ) => {
    const before = calls.filter((c) => c.method !== "GET").length;
    try {
      const r = await callOwn(tool, args as any, ctx(kind), yes);
      ok(name, false, `answered: ${r.text}`);
    } catch (e) {
      ok(
        name,
        expect.test((e as Error).message) && calls.filter((c) => c.method !== "GET").length === before,
        (e as Error).message,
      );
    }
  };

  // ---- The tools are there, for every kind ----
  for (const n of [
    "models_list",
    "model_switch",
    "model_default",
    "strata_start",
    "strata_stop",
    "strata_restart",
    "ollama_start",
    "settings_read",
    "setting_change",
    "download_part",
  ]) {
    const t = TOOLS.find((x) => x.name === n);
    ok(`${n} is offered to every kind`, !!t && ["chat", "code", "talk"].every((k) => ownTools(k as any).includes(t!)));
  }
  ok(
    "downloads and starting a program change the computer",
    TOOLS.find((t) => t.name === "download_part")?.risk === "changes the computer" &&
      TOOLS.find((t) => t.name === "ollama_start")?.risk === "changes the computer",
  );
  ok(
    "Strata's model and settings change Archmarshal",
    ["strata_start", "strata_stop", "strata_restart", "setting_change", "model_switch", "model_default"].every(
      (n) => TOOLS.find((t) => t.name === n)?.risk === "changes Archmarshal",
    ),
  );
  ok(
    "reading reads",
    ["models_list", "settings_read"].every((n) => TOOLS.find((t) => t.name === n)?.risk === "reads"),
  );

  // ---- Never: every one refused, by id, by title and by words, read or changed, with where to do it ----
  for (const n of NEVER) {
    const where = new RegExp(`Settings → ${n.place.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
    await refused(`never change ${n.id} (by id)`, "setting_change", { setting: n.id, value: "x" }, where);
    await refused(`never change ${n.id} (by title)`, "setting_change", { setting: n.title, value: "x" }, where);
    await refused(
      `never change ${n.id} (by words)`,
      "setting_change",
      { setting: `the ${n.words[0]} please`, value: "x" },
      /never done by a chat/,
    );
    await refused(`never read ${n.id}`, "settings_read", { find: n.id }, where);
    await refused(`never read ${n.id} (by words)`, "settings_read", { find: n.words[0] }, /never done by a chat/);
    await refused(`never download ${n.id}`, "download_part", { part: n.id, action: "install" }, where);
    await refused(
      `never in conversation mode: ${n.id}`,
      "setting_change",
      { setting: n.id, value: "x" },
      where,
      "talk",
    );
  }
  await refused(
    "an API key by name",
    "setting_change",
    { setting: "openai api key", value: "sk-x" },
    /Online models → API keys/,
  );
  await refused(
    "Ollama's address",
    "setting_change",
    { setting: "ollama url", value: "http://evil:11434" },
    /never done/,
  );
  await refused("approvals", "setting_change", { setting: "approval mode", value: "all" }, /weakens the asking/);
  ok("nothing was asked for any of them", asked.length === 0, asked.join(" | "));
  const all = await callOwn("settings_read", {}, ctx());
  ok(
    "reading everything says no secret",
    !/SECRET|pw0rd|sk-test|box-/.test(all.text) && !/11434/.test(all.text),
    all.text.slice(0, 400),
  );
  ok(
    "reading everything lists them",
    SETTINGS.every((s) => all.text.includes(`- ${s.id}:`)),
    all.text.slice(0, 300),
  );
  ok("the settings file still has its secrets", store.readSettings().ai.keys.openai === "sk-test-SECRET123");

  // ---- Changing one kept on the server ----
  asked.length = 0;
  told.length = 0;
  const said = await callOwn("setting_change", { setting: "strata.thinking", value: "low" }, ctx(), no);
  ok(
    "asked with the title and both values",
    asked[0] === `Change "Strata's thinking" (Settings → Local models → Strata) from High to Low?`,
    asked[0],
  );
  ok("no: nothing changed", store.readSettings().ai.strataEffort === "high" && /said no/.test(said.text), said.text);
  await callOwn("setting_change", { setting: "Strata's thinking", value: "Low" }, ctx(), yes);
  ok("yes: changed", store.readSettings().ai.strataEffort === "low");
  ok(
    "the page is told to read the settings again",
    told.some((e) => e.type === "setting" && e.id === "strata.thinking" && e.server === true),
    JSON.stringify(told),
  );
  await refused(
    "a value that isn't one",
    "setting_change",
    { setting: "strata.thinking", value: "turbo" },
    /one of Off, Low, High, Max \(xhigh\)/,
  );
  await callOwn("setting_change", { setting: "strata.context", value: "256k" }, ctx(), yes);
  ok("a context in k", store.readSettings().ai.strataCtx === 262144, String(store.readSettings().ai.strataCtx));
  await refused(
    "a context too big",
    "setting_change",
    { setting: "strata.context", value: "99999k" },
    /4096 to 8388608/,
  );
  await callOwn("setting_change", { setting: "ollama.autostart", value: "off" }, ctx(), yes);
  ok(
    "one inside autoStart",
    store.readSettings().ai.autoStart.ollama === false && store.readSettings().ai.autoStart.strata === false,
  );
  asked.length = 0;
  const same = await callOwn("setting_change", { setting: "ollama.autostart", value: false }, ctx(), yes);
  ok("the same value: nothing asked", asked.length === 0 && /already/.test(same.text), same.text);
  await callOwn("setting_change", { setting: "chat.instructions", value: "Answer in German." }, ctx(), yes);
  ok("instructions", store.readSettings().ai.instructions === "Answer in German.");
  await callOwn("setting_change", { setting: "theme.preset", value: "Paper" }, ctx(), yes);
  const t = store.readSettings().theme;
  ok(
    "a preset: its look, the name kept",
    t.preset === "paper" && t.font === "serif" && t.scheme === "light" && t.brand === "Archmarshal",
    JSON.stringify(t).slice(0, 200),
  );
  await callOwn("setting_change", { setting: "theme.accent", value: "#FFCC00" }, ctx(), yes);
  ok(
    "an accent, with readable text on it",
    store.readSettings().theme.colors.accent === "#ffcc00" &&
      store.readSettings().theme.colors.accentInk === "#111111" &&
      store.readSettings().theme.preset === "",
  );
  const alpha = path.join(code, "alpha");
  fs.mkdirSync(alpha);
  const p = projects.makeProject(alpha, "Alpha");
  await callOwn("setting_change", { setting: "start", value: "project Alpha" }, ctx(), yes);
  ok(
    "when it opens: a project",
    store.readSettings().start.show === "project" && store.readSettings().start.project === p.id,
    JSON.stringify(store.readSettings().start),
  );
  await refused(
    "when it opens: no such project",
    "setting_change",
    { setting: "start", value: "project Nope" },
    /no project "Nope"/,
  );
  asked.length = 0;
  await callOwn("model_default", { model: "haiku" }, ctx(), yes);
  ok(
    "model_default: one name through two providers, the first",
    store.readSettings().ai.defaultModel === "claude-code::haiku" && /Model a new chat starts with/.test(asked[0]),
    `${store.readSettings().ai.defaultModel} ${asked[0]}`,
  );
  await refused("model_default: one that isn't there", "model_default", { model: "gpt-9" }, /No model called/);

  // ---- One kept by a route ----
  calls.length = 0;
  await callOwn("setting_change", { setting: "speech.voice", value: "Male voice 2" }, ctx(), yes);
  ok(
    "the reading voice, by its route",
    calls.some((c) => c.method === "PUT" && c.path === "/api/voice/speech" && c.body?.voice === "M2"),
    JSON.stringify(calls),
  );
  await callOwn("setting_change", { setting: "speech.voice", value: "George (Kokoro, British, male)" }, ctx(), yes);
  ok(
    "English's voice, a Kokoro one by its name",
    calls.some((c) => c.method === "PUT" && c.path === "/api/voice/speech" && c.body?.voice === "bm_george"),
    JSON.stringify(calls),
  );
  await callOwn("setting_change", { setting: "speech.voiceDe", value: "Female voice 2" }, ctx(), yes);
  ok(
    "German's voice, by its route",
    calls.some((c) => c.method === "PUT" && c.path === "/api/voice/speech" && c.body?.voiceDe === "F2"),
    JSON.stringify(calls),
  );
  asked.length = 0;
  await callOwn("download_part", { part: "speech.kokoro", action: "install" }, ctx(), yes);
  ok(
    "Kokoro's download, asked with its size",
    calls.some((c) => c.method === "POST" && c.path === "/api/voice/kokoro") && /about 350 MB/.test(asked[0] || ""),
    `${asked[0]} ${JSON.stringify(calls.at(-1))}`,
  );
  await callOwn("setting_change", { setting: "editor.suggest", value: "on" }, ctx(), yes);
  ok(
    "the editor's suggestions, by their route",
    calls.some((c) => c.method === "PUT" && c.path === "/api/code/x/complete" && c.body?.on === true),
  );
  await refused(
    "a voice-input model that isn't downloaded",
    "setting_change",
    { setting: "voice.input", value: "parakeet" },
    /Parakeet isn't downloaded/,
  );
  await refused("updates are only read", "setting_change", { setting: "updates", value: "x" }, /only be read/);
  const upd = await callOwn("settings_read", { find: "updates" }, ctx());
  ok("updates: what's out", /0\.1\.6 is out/.test(upd.text), upd.text);

  // ---- One kept in the browser ----
  noteBrowser(chat.id, { "chat.alerts": "app", "chat.suggestNext": true, evil: "x", "talk.model": { not: "plain" } });
  const alerts = await callOwn("settings_read", { find: "chat.alerts" }, ctx());
  ok("read as the page said", /In the window \[/.test(alerts.text), alerts.text);
  told.length = 0;
  asked.length = 0;
  await callOwn("setting_change", { setting: "chat.alerts", value: "off" }, ctx(), yes);
  ok(
    "asked in plain words",
    asked[0] === `Change "Tell me when a chat needs me" (Settings → Chat) from In the window to Not at all?`,
    asked[0],
  );
  ok(
    "the page is told to set it",
    told.some((e) => e.type === "setting" && e.id === "chat.alerts" && e.value === "off" && !e.server),
    JSON.stringify(told),
  );
  ok("and it reads as set", /Not at all/.test((await callOwn("settings_read", { find: "chat.alerts" }, ctx())).text));
  page = false;
  await refused(
    "no page to set it in",
    "setting_change",
    { setting: "editor.breadcrumbs", value: "off" },
    /No page of this chat/,
  );
  page = true;
  await callOwn("setting_change", { setting: "editor.saveDelay", value: "2.5 seconds" }, ctx(), yes);
  ok(
    "seconds, as the page takes them",
    told.some((e) => e.id === "editor.saveDelay" && e.value === 2.5),
    JSON.stringify(told.at(-1)),
  );

  // ---- The conversation's manner (kept in the browser) ----
  noteBrowser(chat.id, {
    "talk.manner": "Plain",
    "talk.callMe": "",
    "talk.mannerWords": "",
    "talk.ownManners": "Night owl; Crisp",
  });
  told.length = 0;
  asked.length = 0;
  await callOwn("setting_change", { setting: "talk.manner", value: "butler" }, ctx(), yes);
  ok(
    "a preset by its id, asked and set by its name",
    asked[0] === `Change "Manner" (Settings → Conversation mode) from "Plain" to "Butler"?` &&
      told.some((e) => e.id === "talk.manner" && e.value === "Butler"),
    `${asked[0]} ${JSON.stringify(told)}`,
  );
  await callOwn("setting_change", { setting: "talk.manner", value: "night owl" }, ctx(), yes);
  ok(
    "one of the person's own, by its name",
    told.some((e) => e.id === "talk.manner" && e.value === "Night owl"),
    JSON.stringify(told),
  );
  await refused(
    "a manner that isn't there",
    "setting_change",
    { setting: "talk.manner", value: "Pirate" },
    /one of Plain, Butler, Friendly, Terse, Teacher, Wry, or one of the user's own: Night owl, Crisp/,
  );
  await callOwn("setting_change", { setting: "How it addresses me", value: "Sam" }, ctx(), yes);
  ok(
    "what it calls the person",
    told.some((e) => e.id === "talk.callMe" && e.value === "Sam"),
    JSON.stringify(told),
  );
  await refused(
    "the list of their own is only read",
    "setting_change",
    { setting: "talk.ownManners", value: "x" },
    /only be read/,
  );
  await refused(
    "their own words are a few hundred characters at most",
    "setting_change",
    { setting: "talk.mannerWords", value: "x".repeat(520) },
    /at most 500 characters/,
  );
  const talkedManner = await callOwn("setting_change", { setting: "talk.manner", value: "Terse" }, ctx("talk"));
  ok(
    "by voice, a manner is asked aloud first",
    /Not done yet/.test(talkedManner.text) && !told.some((e) => e.id === "talk.manner" && e.value === "Terse"),
    talkedManner.text,
  );

  // ---- Downloads ----
  calls.length = 0;
  asked.length = 0;
  await callOwn("download_part", { part: "voice.parakeet", action: "install" }, ctx(), yes);
  ok(
    "a download says how big",
    /Download Parakeet, for voice input \(about 750 MB, the voice engine included\), from huggingface\.co/.test(
      asked[0],
    ),
    asked[0],
  );
  ok(
    "and starts it",
    calls.some((c) => c.method === "POST" && c.path === "/api/voice/parakeet"),
  );
  await callOwn("download_part", { part: "lsp", item: "typescript", action: "install" }, ctx(), yes);
  ok(
    "a language server",
    calls.some((c) => c.method === "POST" && c.path === "/api/code/lsp/typescript/install") &&
      /language server for TypeScript and JavaScript/.test(asked.at(-1)!),
    asked.at(-1),
  );
  await refused(
    "a language server of the person's own",
    "download_part",
    { part: "lsp", item: "rust", action: "install" },
    /program of the user's own/,
  );
  await refused(
    "a setting isn't a download",
    "download_part",
    { part: "strata.thinking", action: "install" },
    /isn't a download/,
  );
  await refused(
    "a download isn't a setting",
    "setting_change",
    { setting: "voice.parakeet", value: "install" },
    /download_part/,
  );
  const whisper = await callOwn("download_part", { part: "voice.whisper", action: "install" }, ctx(), yes);
  ok("one that's there already: nothing asked", /already/.test(whisper.text), whisper.text);

  // ---- Models ----
  ollamaUp = [{ name: "qwen3:8b", vram: 6e9, size: 6e9, context: 16384 }];
  const listed = await callOwn("models_list", {}, ctx());
  ok(
    "models_list: Strata's model and its context",
    /Strata: serving Balanced, started with a context of 128k tokens/.test(listed.text),
    listed.text,
  );
  ok(
    "models_list: what Ollama has loaded",
    /qwen3:8b \(6\.0 GB on the graphics card, context 16,384\)/.test(listed.text),
    listed.text,
  );
  ok(
    "models_list: over the internet",
    /Claude Code: Claude Haiku 4\.5/.test(listed.text) && /Google Gemini \(no key\)/.test(listed.text),
    listed.text,
  );
  told.length = 0;
  asked.length = 0;
  runs = [{ chatId: chat.id, state: "working", since: 1, model: "claude-code::haiku" }];
  await callOwn("model_switch", { model: "sonnet" }, ctx(), yes);
  ok(
    "model_switch asks from which to which",
    asked[0] ===
      "Switch this chat from Claude Haiku 4.5 (Claude Code) to Claude Sonnet 4.5 (Claude Code)? It answers with it from your next message on.",
    asked[0],
  );
  ok(
    "model_switch tells the page",
    told.some((e) => e.id === "chat.model" && e.value === "claude-code::sonnet"),
    JSON.stringify(told),
  );
  asked.length = 0;
  runs = [{ chatId: chat.id, state: "working", since: 1, model: "ollama::qwen3:8b" }];
  await callOwn("model_switch", { model: "Claude Haiku 4.5" }, ctx(), no);
  ok(
    "from a local model to one over the internet: said",
    /The conversation then goes to Claude Code\.$/.test(asked[0]),
    asked[0],
  );
  runs = [{ chatId: chat.id, state: "working", since: 1, model: "claude-code::haiku" }];
  const sameModel = await callOwn("model_switch", { model: "claude-code::haiku" }, ctx(), yes);
  ok("model_switch to the one it has", /already/.test(sameModel.text));
  runs = [];

  // Strata: started, stopped, started again; refused while a chat works with it.
  calls.length = 0;
  asked.length = 0;
  await callOwn("strata_start", { model: "Compact", context: "64k", thinking: "off" }, ctx(), yes);
  ok(
    "strata_start asks what it means for the card",
    /^Start Compact in Strata \(context 64k, thinking Off\)\? It loads into the graphics card's memory, in place of Balanced, which stops/.test(
      asked[0],
    ),
    asked[0],
  );
  ok(
    "strata_start starts it, and keeps the context",
    calls.some(
      (c) => c.method === "POST" && c.path === "/api/strata/use" && c.body?.id === "Compact" && c.body?.force === true,
    ) &&
      store.readSettings().ai.strataCtx === 65536 &&
      store.readSettings().ai.strataEffort === "off",
  );
  const already = await callOwn("strata_start", { model: "balanced" }, ctx(), yes);
  ok("strata_start: the one it serves, as it is", /serves Balanced already/.test(already.text), already.text);
  const busy = store.newChat();
  busy.title = "[TEST] busy";
  store.writeChat(busy);
  runs = [{ chatId: busy.id, state: "working", since: 1, model: "strata::Balanced" }];
  await refused(
    "strata_stop while a chat works with it",
    "strata_stop",
    {},
    /working with Strata's model right now \("\[TEST\] busy"\).*cut it off/,
  );
  await refused("strata_start while a chat works with it", "strata_start", { model: "Compact" }, /cut it off/);
  await refused("strata_restart while a chat works with it", "strata_restart", {}, /cut it off/);
  asked.length = 0;
  calls.length = 0;
  await callOwn("strata_stop", { even_if_working: true }, ctx(), yes);
  ok(
    "when the user said so: asked, saying who is cut off",
    /^Stop Balanced in Strata\? That frees the graphics card's memory.*"\[TEST\] busy" is working with it right now and would be cut off\.$/.test(
      asked[0],
    ),
    asked[0],
  );
  ok(
    "and stopped",
    calls.some((c) => c.method === "POST" && c.path === "/api/strata/stop"),
  );
  runs = [{ chatId: chat.id, state: "working", since: 1, model: "strata::Balanced" }];
  await refused("strata_stop cutting off this very chat", "strata_stop", {}, /this very chat/);
  runs = [];
  calls.length = 0;
  await callOwn("strata_restart", { context: "128k" }, ctx(), yes);
  ok(
    "strata_restart with a context",
    calls.some((c) => c.method === "POST" && c.path === "/api/strata/restart") &&
      store.readSettings().ai.strataCtx === 131072,
  );
  answers["GET /api/strata/now"] = {
    ...answers["GET /api/strata/now"],
    job: { model: "Compact", phase: "running", line: "Loading", error: "" },
  };
  await refused("strata_start while Strata starts one", "strata_start", { model: "Compact" }, /busy starting Compact/);
  answers["GET /api/strata/now"] = { ...answers["GET /api/strata/now"], job: null, managed: false };
  await refused("strata on another computer", "strata_start", { model: "Compact" }, /another computer/);
  ollamaUp = null;
  calls.length = 0;
  asked.length = 0;
  await callOwn("ollama_start", {}, ctx(), yes);
  ok(
    "ollama_start",
    /^Start Ollama/.test(asked[0]) && calls.some((c) => c.method === "POST" && c.path === "/api/ollama/start"),
  );

  // ---- The ways of asking: code without a way to ask, the conductor ----
  try {
    await callOwn("setting_change", { setting: "local.find", value: "off" }, ctx("code"));
    ok("code without asking refused", false);
  } catch (e) {
    ok(
      "code without asking refused",
      /can't be asked/.test((e as Error).message) && store.readSettings().ai.findLocal === true,
      (e as Error).message,
    );
  }
  const talked = await callOwn("setting_change", { setting: "local.find", value: "off" }, ctx("talk"));
  ok(
    "conductor: asks aloud first",
    /Not done yet/.test(talked.text) && store.readSettings().ai.findLocal === true,
    talked.text,
  );
  const c = store.readChat(chat.id)!;
  c.messages.push({ role: "user", text: "yes", at: Date.now() + 5 });
  store.writeChat(c);
  await callOwn("change_confirm", { allow: true }, ctx("talk"));
  ok("conductor: the person's yes makes it", store.readSettings().ai.findLocal === false);
}

main()
  .catch((e) => {
    failed++;
    console.log("FAILED", e);
  })
  .finally(() => {
    try {
      fs.rmSync(base, { recursive: true, force: true });
    } catch {
      /* left in temp */
    }
    console.log(failed ? `${failed} wrong` : "All right.");
    process.exit(failed ? 1 : 0);
  });
