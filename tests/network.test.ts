// Models on the person's other computers (shared/network.ts, server/ai/, server/machines.ts): which addresses are
// "on your network", loose addresses made whole, what a server speaks, a slow or silent computer not holding up the
// model list, such a computer never counted as online or started from here, and keys never leaving the server.
// Fake servers stand in for the other computer (tests/fake-models.ts), on this computer's network address.
// Run: npx tsx tests/network.test.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { baseFor, keyInTheOpen, looseAddress, placeOfServer, placeOfUrl } from "../shared/network";
import { fakeOllama, fakeOpenAi, lanAddress, SAID, type Fake } from "./fake-models";

let failed = 0;
const same = (name: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    failed++;
    console.log(`WRONG ${name}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
  }
};

// ---- Where an address is ----
const PLACES: [string, string][] = [
  ["http://127.0.0.1:11434", "here"],
  ["http://localhost:8080", "here"],
  ["http://[::1]:1234", "here"],
  ["http://127.5.0.1", "here"],
  ["http://192.168.1.50:11434", "network"],
  ["http://10.0.0.7", "network"],
  ["http://172.16.0.1", "network"],
  ["http://172.31.255.254", "network"],
  ["http://172.32.0.1", "online"],
  ["http://172.15.0.1", "online"],
  ["http://169.254.10.20", "network"],
  ["http://100.64.0.1", "network"],
  ["http://100.127.255.1", "network"],
  ["http://100.128.0.1", "online"],
  ["http://100.63.0.1", "online"],
  ["http://[fd12:3456::1]:11434", "network"],
  ["http://[fc00::5]", "network"],
  ["http://[fe80::1]", "network"],
  ["http://[2001:db8::1]", "online"],
  ["http://raspberrypi.local:11434", "network"],
  ["http://nas.lan", "network"],
  ["http://box.home.arpa", "network"],
  ["http://pi:8080", "network"],
  ["https://pi.tail1234.ts.net", "network"],
  ["https://api.openai.com/v1", "online"],
  ["http://8.8.8.8", "online"],
  ["https://example.com", "online"],
  ["not an address", "online"],
];
for (const [u, want] of PLACES) same(`place of ${u}`, placeOfUrl(u), want);

same(
  "the person says a public address is theirs",
  placeOfServer({ baseUrl: "https://my.example.org/v1", own: true }),
  "network",
);
same(
  "the person says a LAN address isn't theirs",
  placeOfServer({ baseUrl: "http://192.168.1.9/v1", own: false }),
  "online",
);
same("this computer stays this computer", placeOfServer({ baseUrl: "http://127.0.0.1:1234/v1", own: false }), "here");
same(
  "an old entry without a word decides by address",
  placeOfServer({ baseUrl: "http://192.168.1.9:1234/v1" }),
  "network",
);

// ---- Loose addresses ----
const LOOSE: [string, string, string][] = [
  ["raspberrypi.local", "http://raspberrypi.local", "http://raspberrypi.local/v1"],
  ["192.168.1.50:11434", "http://192.168.1.50:11434", "http://192.168.1.50:11434/v1"],
  ["http://192.168.1.50:8080/v1", "http://192.168.1.50:8080", "http://192.168.1.50:8080/v1"],
  ["http://pi:8080/v1/", "http://pi:8080", "http://pi:8080/v1"],
  ["  pi:1234/v1/models ", "http://pi:1234", "http://pi:1234/v1"],
  [
    "https://gw.example.com/api/openai/v1",
    "https://gw.example.com/api/openai/v1",
    "https://gw.example.com/api/openai/v1",
  ],
  ["HTTP://Pi.Local:11434/api/tags", "http://pi.local:11434", "http://pi.local:11434/v1"],
  ["[fd00::2]:11434", "http://[fd00::2]:11434", "http://[fd00::2]:11434/v1"],
];
for (const [typed, ollama, openai] of LOOSE) {
  const a = looseAddress(typed);
  same(`loose ${typed} (Ollama)`, a && baseFor("ollama", a), ollama);
  same(`loose ${typed} (OpenAI)`, a && baseFor("openai", a), openai);
}
same("nothing typed", looseAddress(""), null);
same("words aren't an address", looseAddress("my pi"), null);
same("ftp isn't an address", looseAddress("ftp://pi"), null);
same("a key over http to the internet is worth a warning", keyInTheOpen("http://8.8.8.8/v1", true), true);
same("a key over http on the network isn't", keyInTheOpen("http://192.168.1.2/v1", true), false);
same("a key over https isn't", keyInTheOpen("https://example.com/v1", true), false);

// ---- With fakes standing in for the other computer ----
const host = lanAddress();
if (!host) {
  console.log("No network address on this computer: the tests with fake servers are skipped.");
  console.log(failed ? `${failed} wrong` : "All right.");
  process.exit(failed ? 1 : 0);
}

const fakes: Fake[] = [];
// (A data folder of its own, set before anything of the server is loaded: never the repo's data/.)
const base = fs.mkdtempSync(path.join(os.tmpdir(), "network-test-"));
const data = path.join(base, "data");
fs.mkdirSync(data, { recursive: true });
process.env.PORTAL_DATA = data;
// (Claude Code isn't asked for its models here: a path that isn't there fails at once.)
process.env.CLAUDE_BIN = path.join(base, "no-claude.exe");
try {
  const ollama = await fakeOllama(host),
    openai = await fakeOpenAi(host),
    keyed = await fakeOpenAi(host, { key: "sk-secret-123456" });
  // (Never answers in time: a Raspberry Pi that's off the network, or busy.)
  const silent = await fakeOpenAi(host, { delay: 30_000 });
  fakes.push(ollama, openai, keyed, silent);

  const { testMachine } = await import("../server/machines");
  const o = await testMachine(ollama.url.replace(/^http:\/\//, ""), "auto");
  same("an Ollama is found to be Ollama", [o.ok, o.kind, o.baseUrl], [true, "ollama", ollama.url]);
  same(
    "its models, sizes and which is loaded",
    o.models.map((m) => [m.name, m.size, m.params, m.loaded]),
    [
      ["qwen3:1.7b", 1_400_000_000, "1.7B", true],
      ["gemma3:1b", 815_000_000, "1B", false],
    ],
  );
  const a = await testMachine(`${openai.url}/v1`, "auto");
  same(
    "llama.cpp's server is found to be OpenAI-compatible",
    [a.ok, a.kind, a.baseUrl, a.models.map((m) => m.name)],
    [true, "openai", `${openai.url}/v1`, ["llama-3.2-3b-instruct"]],
  );
  same("it says how fast", typeof a.ms === "number" && a.ms >= 0, true);
  same("Ollama asked for as OpenAI-compatible is that", (await testMachine(ollama.url, "openai")).kind, "openai");
  const refused = await testMachine(keyed.url, "auto", "wrong");
  same("a wrong key is said", [refused.ok, refused.error], [false, "the key was refused"]);
  same("the right key works", (await testMachine(keyed.url, "auto", "sk-secret-123456")).ok, true);
  const t0 = Date.now(),
    down = await testMachine(silent.url, "auto", undefined, 800);
  same(
    "a computer that doesn't answer is said so, in its time",
    [down.ok, down.error, Date.now() - t0 < 3000],
    [false, "not answering", true],
  );

  // Archmarshal's settings: Ollama and Strata pointed at fakes (never the real ones), the computers added.
  fs.writeFileSync(
    path.join(data, "settings.json"),
    JSON.stringify({
      ai: {
        ollamaUrl: ollama.url,
        strataUrl: openai.url,
        findLocal: false,
        autoStart: { ollama: true, strata: false },
        servers: [
          { id: "pi", name: "Raspberry Pi", baseUrl: ollama.url, kind: "ollama" },
          { id: "desk", name: "Desk PC", baseUrl: `${keyed.url}/v1`, kind: "openai", apiKey: "sk-secret-123456" },
          { id: "gone", name: "Old Pi", baseUrl: silent.url.replace(/^http:\/\//, ""), kind: "openai" },
          { id: "old", name: "Old entry", baseUrl: `${openai.url}/v1` },
          { id: "cloudy", name: "Gateway", baseUrl: "https://gateway.example.com/v1", apiKey: "sk-gw-999999" },
        ],
      },
    }),
  );
  const store = await import("../server/store");
  const ai = await import("../server/ai");
  same(
    "a loosely typed address is kept whole",
    store.readSettings().ai.servers.find((s) => s.id === "gone")?.baseUrl,
    `${silent.url}/v1`,
  );
  same(
    "an entry from before keeps its address",
    store.readSettings().ai.servers.find((s) => s.id === "old")?.baseUrl,
    `${openai.url}/v1`,
  );

  const ps = ai.providers();
  const by = (id: string) => ps.find((p) => p.id === id)!;
  same(
    "a computer on the network is neither here nor online",
    [by("pi").place, by("pi").local, by("pi").kind],
    ["network", false, "ollama"],
  );
  same("an old entry on the network counts as on the network", by("old").place, "network");
  same("a gateway on the internet is online", by("cloudy").place, "online");
  same(
    "Ollama pointed at another computer isn't on this one",
    [by("ollama").place, by("ollama").local],
    ["network", false],
  );

  // The model list: the silent computer doesn't hold up the others.
  const t1 = Date.now(),
    list = await ai.listModels(),
    took = Date.now() - t1;
  same("the list doesn't wait long for a computer that's down", took < ai.NETWORK_MENU_MS + 1500, true);
  const src = (id: string) => list.sources.find((s) => s.id === id);
  same(
    "the Pi's models are listed, as on the network",
    list.models.filter((m) => m.providerId === "pi").map((m) => [m.name, m.place, m.local]),
    [
      ["gemma3:1b", "network", false],
      ["qwen3:1.7b", "network", false],
    ],
  );
  same("the Pi is in the network group", src("pi")?.group, "network");
  same("the Desk PC answers with its key", src("desk")?.models, 1);
  same("the silent one isn't answering (not 'not running')", src("gone")?.note, "not answering");
  same("the gateway stays under online servers", src("cloudy")?.group, "server");
  same("Ollama elsewhere isn't 'not running'", src("ollama")?.models, 2);

  // A second time, the silent one is still quick to give up, and what answered before is marked from before when it
  // doesn't answer in time.
  const t2 = Date.now();
  await ai.listModels();
  same("asked again, still no long wait", Date.now() - t2 < ai.NETWORK_MENU_MS + 1500, true);

  // Chatting with the Pi: the fake answers.
  const found = ai.findModel("pi::qwen3:1.7b")!;
  let text = "";
  const answer = await ai.askModel({
    ...found,
    messages: [{ role: "user", content: "Hi" }],
    tools: [],
    signal: AbortSignal.timeout(5000),
    onText: (d) => {
      text += d;
    },
    onThinking: () => {},
  });
  same("the Pi answers a chat", answer.text.trim(), SAID);
  same("its words stream", text.trim(), SAID);
  const desk = ai.findModel("desk::llama-3.2-3b-instruct")!;
  same(
    "the Desk PC answers a chat, with its key",
    (
      await ai.askModel({
        ...desk,
        messages: [{ role: "user", content: "Hi" }],
        tools: [],
        signal: AbortSignal.timeout(5000),
        onText: () => {},
        onThinking: () => {},
      })
    ).text.trim(),
    SAID,
  );

  // Never started or installed from here: Ollama pointed at another computer.
  const { handleOllama } = await import("../server/ollama");
  const call = (method: string, p: string, body: any = null) =>
    new Promise<{ status: number; body: any }>((r) => {
      void handleOllama(method, p, new URLSearchParams(), body, (status, b) => r({ status, body: b }));
    });
  const info = await call("GET", "/api/ollama");
  same(
    "Ollama's page knows it's on another computer",
    [info.body.remote, info.body.running, info.body.gpu],
    [true, true, null],
  );
  same("it isn't started from here", (await call("POST", "/api/ollama/start", {})).status, 409);
  same("it isn't installed from here", (await call("POST", "/api/ollama/install", {})).status, 409);

  // Mail goes to a computer of the person's, never to one online without their word.
  const { mailApp } = await import("../server/apps/mail");
  const offered = mailApp().offeredTo!;
  same("mail may go to the Pi", offered(by("pi")), true);
  same("mail doesn't go to a gateway online", offered(by("cloudy")), false);

  // Keys never reach the page, nor what a chat may read.
  const view = JSON.stringify(store.settingsView());
  same(
    "no key in what the page gets",
    [view.includes("sk-secret-123456"), view.includes("sk-gw-999999")],
    [false, false],
  );
  same("only a hint of it", store.settingsView().ai.servers.find((s) => s.id === "desk")?.keyHint, "…3456");
  same("no key in the model list", JSON.stringify(list).includes("sk-secret"), false);
  const { handleMachines } = await import("../server/machines");
  const tested = await new Promise<any>((r) => {
    void handleMachines("POST", "/api/machines/test", { address: keyed.url, id: "desk" }, (_s, b) => r(b));
  });
  same("testing a saved computer uses its key on the server", tested.ok, true);
  same("and doesn't send it back", JSON.stringify(tested).includes("sk-secret"), false);
  const shown = await new Promise<any>((r) => {
    void handleMachines("GET", "/api/machines/pi", null, (_s, b) => r(b));
  });
  same("a saved computer's models", shown.models?.length, 2);
  const own = fs.readFileSync(path.join(process.cwd(), "shared", "own-settings", "checks.ts"), "utf8");
  same(
    "a chat may not read or change the servers, their addresses or keys",
    /\/\^ai\\\.servers\//.test(own) && /\/\^ai\\\.keys\//.test(own) && /\/\^ai\\\.ollamaUrl\//.test(own),
    true,
  );
} finally {
  await Promise.all(fakes.map((f) => f.close()));
  fs.rmSync(base, { recursive: true, force: true });
}

console.log(failed ? `${failed} wrong` : "All right.");
process.exit(failed ? 1 : 0);
