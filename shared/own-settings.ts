// The settings a chat may read and change for the person (server/own/settings.ts: settings_read, setting_change,
// download_part), in one table: each one's id, its title as Settings shows it, where in Settings it is, where it's
// kept, what it may be, and how risky a change is. The page (src/ownSettings.ts) sets and reports the ones kept in the
// browser by the same ids. Settings' own search (INDEX in src/Settings.tsx) is checked against this table by
// tests/own-settings.test.ts: each of its entries is here, or in NEVER, or in LEFT_OUT with why.
//
// NEVER is the guard: what no model is offered, in any mode, whatever it asks (keys, sign-ins, accounts, addresses
// that carry keys or could send chats elsewhere, and everything that weakens the asking or the safety rules). A
// request for one is answered with where in Settings the person does it themselves. `tableProblems` says when an entry
// of SETTINGS reaches into one of those (the test runs it, and the server refuses to offer a table that has any).
import { ADDRESS_MOST, MANNERS, OWN_MOST } from "./manner";
import { LANGUAGES } from "./languages";

export type SettingWhere =
  /** settings.json (server/store.ts), by `path` into Settings. */
  | "server"
  /** a route of Archmarshal's own server (voice, reading aloud, suggestions in the editor, language servers, updates). */
  | "route"
  /** the browser's localStorage: the page reports it with each turn and sets it when the chat's turn says so. */
  | "browser";
export type SettingKind = "bool" | "choice" | "number" | "text" | "model" | "installed" | "info";

export interface SettingDef {
  id: string;
  /** In the person's words, as Settings shows it. */
  title: string;
  /** Where in Settings it is ("Chat", "Local models → Strata"). */
  place: string;
  /** The entry of Settings' search (INDEX in src/Settings.tsx) it belongs under. */
  index: string;
  where: SettingWhere;
  /** For "server": the path into Settings ("ai.strataCtx"). */
  path?: string;
  kind: SettingKind;
  /** For "choice": [value, its word in Settings]. */
  choices?: [string | number, string][];
  /** For "number": the least and most, and the unit it's said in. */
  min?: number;
  max?: number;
  unit?: string;
  /** For "text": the most characters. */
  most?: number;
  /** "changes the computer": a download, or something that starts or stops a program (download_part). */
  risk: "changes Archmarshal" | "changes the computer";
  /** Only to read (nothing to set: what's there, or a check). */
  readOnly?: true;
  /** What it does, in a sentence, for the model. */
  about: string;
  /** For a setting with several things of its kind (language servers): what `item` names. */
  item?: string;
}

const onOff = (): [string, string][] => [
  ["on", "On"],
  ["off", "Off"],
];

/** Supertonic's ten voices, for both reading voices. */
const SUPERTONIC: [string, string][] = [
  ["F1", "Female voice 1"],
  ["F2", "Female voice 2"],
  ["F3", "Female voice 3"],
  ["F4", "Female voice 4"],
  ["F5", "Female voice 5"],
  ["M1", "Male voice 1"],
  ["M2", "Male voice 2"],
  ["M3", "Male voice 3"],
  ["M4", "Male voice 4"],
  ["M5", "Male voice 5"],
];
export const SETTINGS: SettingDef[] = [
  // ---- Local models ----
  {
    id: "ollama.autostart",
    title: "Start Ollama by itself when it isn't running",
    place: "Local models → Ollama",
    index: "Ollama",
    where: "server",
    path: "ai.autoStart.ollama",
    kind: "bool",
    risk: "changes Archmarshal",
    about:
      "On: Ollama is started with Archmarshal (and when its settings are opened) whenever it's installed and not running.",
  },
  {
    id: "strata.autostart",
    title: "Start Strata's last model by itself",
    place: "Local models → Strata",
    index: "Strata",
    where: "server",
    path: "ai.autoStart.strata",
    kind: "bool",
    risk: "changes Archmarshal",
    about:
      "On: when Archmarshal starts and Strata serves nothing, the model it ran last is started (it then fills the graphics card until stopped).",
  },
  {
    id: "strata.context",
    title: "Strata's context size",
    place: "Local models → Strata",
    index: "Strata's context size",
    where: "server",
    path: "ai.strataCtx",
    kind: "number",
    min: 4096,
    max: 8388608,
    unit: "tokens",
    choices: [
      [32768, "32k"],
      [65536, "64k"],
      [131072, "128k"],
      [262144, "256k"],
      [524288, "512k"],
      [1048576, "1M"],
    ],
    risk: "changes Archmarshal",
    about:
      "How much Strata's model can read and write at once. Used when a model is next started (strata_restart applies it now). Bigger takes more memory.",
  },
  {
    id: "strata.thinking",
    title: "Strata's thinking",
    place: "Local models → Strata",
    index: "Strata",
    where: "server",
    path: "ai.strataEffort",
    kind: "choice",
    choices: [
      ["off", "Off"],
      ["low", "Low"],
      ["high", "High"],
      ["xhigh", "Max"],
    ],
    risk: "changes Archmarshal",
    about: "How much Strata's model thinks before each answer, in chats and apps. Counts from the next message.",
  },
  {
    id: "strata.codeThinking",
    title: "Strata's thinking in code chats",
    place: "Local models → Strata",
    index: "Strata",
    where: "server",
    path: "ai.codeEffort",
    kind: "choice",
    choices: [
      ["low", "Low"],
      ["high", "High"],
      ["xhigh", "Max"],
    ],
    risk: "changes Archmarshal",
    about: "How much Strata's model thinks before each step in code mode. Counts from the next message.",
  },
  {
    id: "strata.keepLoaded",
    title: "Keep Strata's model loaded",
    place: "Local models → Strata",
    index: "Keep Strata's model loaded",
    where: "server",
    path: "ai.strataIdle",
    kind: "choice",
    choices: [
      [15, "15 min"],
      [60, "1 h"],
      [240, "4 h"],
      [0, "Always"],
    ],
    risk: "changes Archmarshal",
    about:
      "Strata's model is stopped once nobody asked it anything for this long (Always: until it's stopped by hand).",
  },
  {
    id: "strata.downloadSpeed",
    title: "Strata's download speed",
    place: "Local models → Strata",
    index: "Strata's download speed",
    where: "server",
    path: "ai.strataRate",
    kind: "choice",
    choices: [
      [0, "No limit"],
      [5, "5 MB/s"],
      [10, "10 MB/s"],
      [25, "25 MB/s"],
      [50, "50 MB/s"],
      [100, "100 MB/s"],
    ],
    risk: "changes Archmarshal",
    about:
      "How fast Strata may download a model, so the rest of the network stays usable. Applies at once, also to a download under way.",
  },
  {
    id: "local.find",
    title: "Look for other local servers on their usual ports",
    place: "Local models → Other local servers",
    index: "Other local servers",
    where: "server",
    path: "ai.findLocal",
    kind: "bool",
    risk: "changes Archmarshal",
    about: "Also find LM Studio, llama.cpp, Jan and others on their usual ports, for the model menu.",
  },
  // ---- Chat ----
  {
    id: "chat.defaultModel",
    title: "Model a new chat starts with",
    place: "Chat",
    index: "Model a new chat starts with",
    where: "server",
    path: "ai.defaultModel",
    kind: "model",
    risk: "changes Archmarshal",
    about: "The model a new chat starts with (none: the first that can use tools).",
  },
  {
    id: "chat.helpers",
    title: "Helpers at once for a model on this computer",
    place: "Chat",
    index: "Model a new chat starts with",
    where: "server",
    path: "ai.localHelpers",
    kind: "choice",
    choices: [
      [1, "1: one after another"],
      [2, "2 at the same time"],
      [3, "3 at the same time"],
      [4, "4 at the same time"],
      [6, "6 at the same time"],
      [8, "8 at the same time"],
    ],
    risk: "changes Archmarshal",
    about:
      "How many helpers a local model may have at work at once in code mode (more needs the memory, and a server set to answer several).",
  },
  {
    id: "chat.ollamaContext",
    title: "Context for Ollama models",
    place: "Chat",
    index: "Context for Ollama models",
    where: "server",
    path: "ai.numCtx",
    kind: "choice",
    choices: [
      [4096, "4,096"],
      [8192, "8,192"],
      [16384, "16,384"],
      [32768, "32,768"],
      [65536, "65,536"],
      [131072, "131,072"],
    ],
    unit: "tokens",
    risk: "changes Archmarshal",
    about: "The context asked of Ollama for every chat with one of its models, in tokens.",
  },
  {
    id: "chat.suggestNext",
    title: "Suggest what I might write next",
    place: "Chat",
    index: "Suggest what I might write next",
    where: "browser",
    kind: "bool",
    risk: "changes Archmarshal",
    about:
      "After an answer, the empty message box shows what the person would likely write next (Tab takes it): one short extra request per answer.",
  },
  {
    id: "chat.instructions",
    title: "Anything it should always know or do",
    place: "Chat",
    index: "Anything it should always know or do",
    where: "server",
    path: "ai.instructions",
    kind: "text",
    most: 4000,
    risk: "changes Archmarshal",
    about:
      "What every chat is told about the person and how to answer (the person's standing instructions). Changing it replaces the whole text.",
  },
  {
    id: "chat.alerts",
    title: "Tell me when a chat needs me",
    place: "Chat",
    index: "Tell me when a chat needs me",
    where: "browser",
    kind: "choice",
    choices: [
      ["off", "Not at all"],
      ["app", "In the window"],
      ["desktop", "In the window and on the desktop"],
    ],
    risk: "changes Archmarshal",
    about:
      "How the person is told that a chat finished, asks something or wants an OK. Turning it off is theirs to choose; the asking in the chat itself stays.",
  },
  // ---- Voice ----
  {
    id: "voice.input",
    title: "Voice input model in use",
    place: "Voice → Voice input",
    index: "Voice input",
    where: "route",
    kind: "choice",
    choices: [
      ["whisper", "Whisper (base)"],
      ["parakeet", "Parakeet"],
      ["ultra", "Parakeet Ultra"],
    ],
    risk: "changes Archmarshal",
    about: "Which downloaded model turns speech into text.",
  },
  {
    id: "voice.whisper",
    title: "Whisper (base), for voice input",
    place: "Voice → Voice input",
    index: "Voice input",
    where: "route",
    kind: "installed",
    risk: "changes the computer",
    about:
      "OpenAI's Whisper, the small one: a download from huggingface.co into Archmarshal's data folder (the voice engine comes along with the first model).",
  },
  {
    id: "voice.parakeet",
    title: "Parakeet, for voice input",
    place: "Voice → Voice input",
    index: "Voice input",
    where: "route",
    kind: "installed",
    risk: "changes the computer",
    about:
      "NVIDIA's Parakeet TDT 0.6B: fewer mistakes than Whisper, with punctuation. A download from huggingface.co into Archmarshal's data folder.",
  },
  {
    id: "voice.ultra",
    title: "Parakeet Ultra, for voice input",
    place: "Voice → Voice input",
    index: "Voice input",
    where: "route",
    kind: "installed",
    risk: "changes the computer",
    about:
      "Parakeet trained further by Moondream: the same size and speed, fewer mistakes, most of all in German and accented English (the recommended one). A download from huggingface.co into Archmarshal's data folder.",
  },
  {
    id: "speech.voices",
    title: "Supertonic, for reading aloud",
    place: "Voice → Reading aloud",
    index: "Reading aloud",
    where: "route",
    kind: "installed",
    risk: "changes the computer",
    about:
      "Supertone's Supertonic 3, ten voices that read answers aloud in 31 languages, German among them: a download from huggingface.co into Archmarshal's data folder.",
  },
  {
    id: "speech.kokoro",
    title: "Kokoro, for reading aloud",
    place: "Voice → Reading aloud",
    index: "Reading aloud",
    where: "route",
    kind: "installed",
    risk: "changes the computer",
    about:
      "Kokoro, the more natural voice, English only, with British and American voices (George, a calm British man, reads English once it's here): a download from huggingface.co and github.com into Archmarshal's data folder.",
  },
  {
    id: "speech.voice",
    title: "Reading voice for English",
    place: "Voice → Reading aloud",
    index: "Reading voice and speed",
    where: "route",
    kind: "choice",
    choices: [
      ["bm_george", "George (Kokoro, British, male)"],
      ["bm_fable", "Fable (Kokoro, British, male)"],
      ["bm_lewis", "Lewis (Kokoro, British, male)"],
      ["bm_daniel", "Daniel (Kokoro, British, male)"],
      ["bf_emma", "Emma (Kokoro, British, female)"],
      ["bf_isabella", "Isabella (Kokoro, British, female)"],
      ["bf_alice", "Alice (Kokoro, British, female)"],
      ["bf_lily", "Lily (Kokoro, British, female)"],
      ["af_heart", "Heart (Kokoro, American, female)"],
      ["af_bella", "Bella (Kokoro, American, female)"],
      ["af_nicole", "Nicole (Kokoro, American, female)"],
      ["af_aoede", "Aoede (Kokoro, American, female)"],
      ["af_kore", "Kore (Kokoro, American, female)"],
      ["af_sarah", "Sarah (Kokoro, American, female)"],
      ["am_michael", "Michael (Kokoro, American, male)"],
      ["am_fenrir", "Fenrir (Kokoro, American, male)"],
      ["am_puck", "Puck (Kokoro, American, male)"],
      ...SUPERTONIC,
    ],
    risk: "changes Archmarshal",
    about: "The voice English sentences are read in (a Kokoro one needs Kokoro downloaded).",
  },
  {
    id: "speech.voiceDe",
    title: "Reading voice for German",
    place: "Voice → Reading aloud",
    index: "Reading voice and speed",
    where: "route",
    kind: "choice",
    choices: SUPERTONIC,
    risk: "changes Archmarshal",
    about: "The voice German sentences are read in: one of Supertonic's (Kokoro has no German).",
  },
  {
    id: "speech.rate",
    title: "Reading speed",
    place: "Voice → Reading aloud",
    index: "Reading voice and speed",
    where: "route",
    kind: "choice",
    choices: [
      [0.85, "Slower"],
      [1, "Normal"],
      [1.2, "Faster"],
      [1.4, "Fast"],
    ],
    risk: "changes Archmarshal",
    about: "How fast answers are read.",
  },
  {
    id: "speech.auto",
    title: "Read answers aloud by themselves",
    place: "Voice → Reading aloud",
    index: "Read answers aloud by themselves",
    where: "route",
    kind: "bool",
    risk: "changes Archmarshal",
    about: "On: every answer is read aloud as it comes.",
  },
  {
    id: "talk.model",
    title: "Model for conversation",
    place: "Conversation mode",
    index: "Conversation mode",
    where: "browser",
    kind: "model",
    risk: "changes Archmarshal",
    about: "The model the person talks with in conversation mode (none: the chat's own model).",
  },
  {
    id: "talk.listenAlways",
    title: "Listen all the time",
    place: "Conversation mode",
    index: "Conversation mode",
    where: "browser",
    kind: "bool",
    risk: "changes Archmarshal",
    about:
      "In conversation mode the microphone stays on and hears when the person starts and stops talking. Off: they hold a key or click to talk.",
  },
  {
    id: "talk.deafWhileSpeaking",
    title: "Don't listen while it speaks",
    place: "Conversation mode",
    index: "Conversation mode",
    where: "browser",
    kind: "bool",
    risk: "changes Archmarshal",
    about:
      "For open speakers: while a reply is spoken the microphone isn't listened to, so it can't hear itself; the person interrupts with a key or a click.",
  },
  {
    id: "talk.manner",
    title: "Manner",
    place: "Conversation mode",
    index: "Manner of the conversation",
    where: "browser",
    kind: "text",
    most: 40,
    risk: "changes Archmarshal",
    about: `How conversation mode sounds: its tone, wit and brevity, never what it may do. One of the presets (${MANNERS.map((m) => `${m.name}: ${m.about.replace(/\.$/, "")}`).join("; ")}) or one of the user's own by its name (talk.ownManners).`,
  },
  {
    id: "talk.callMe",
    title: "How it addresses me",
    place: "Conversation mode",
    index: "Manner of the conversation",
    where: "browser",
    kind: "text",
    most: ADDRESS_MOST,
    risk: "changes Archmarshal",
    about:
      'What conversation mode calls the user now and then, in every manner: a name, or a word like "sir" (empty: nothing).',
  },
  {
    id: "talk.mannerWords",
    title: "The words of my own manner",
    place: "Conversation mode",
    index: "Manner of the conversation",
    where: "browser",
    kind: "text",
    most: OWN_MOST,
    risk: "changes Archmarshal",
    about:
      "The instructions of the user's own manner in use: how it sounds (tone, how brief, how it confirms), in a few sentences; changing it replaces them. With a preset in use, a manner of the user's own is made from these words (named after the preset, \"mine\") and used.",
  },
  {
    id: "talk.ownManners",
    title: "My own manners",
    place: "Conversation mode",
    index: "Manner of the conversation",
    where: "browser",
    kind: "info",
    readOnly: true,
    risk: "changes Archmarshal",
    about:
      "The names of the user's own manners, separated by semicolons. They make, rename and delete them in Settings.",
  },
  {
    id: "talk.tidy",
    title: "Tidy what I say",
    place: "Conversation mode",
    index: "Conversation mode",
    where: "browser",
    kind: "bool",
    risk: "changes Archmarshal",
    about:
      'In conversation mode, "um", "uh", "äh" and a word said twice at once are left out of what\'s sent. Off: sent word for word. Dictation into the message box is always word for word.',
  },
  {
    id: "talk.wait",
    title: "Pause before it answers",
    place: "Conversation mode",
    index: "Conversation mode",
    where: "browser",
    kind: "choice",
    choices: [
      ["quick", "Quick"],
      ["normal", "Normal"],
      ["patient", "Patient"],
    ],
    risk: "changes Archmarshal",
    about:
      "How long a pause sends what the user said in conversation mode: Quick (about half a second after a sentence), Normal (about a second), Patient (about two, for thinking aloud). When it answers before they've finished, make it more patient.",
  },
  // ---- Code editor ----
  {
    id: "editor.save",
    title: "When files are saved",
    place: "Code editor → Saving",
    index: "Saving files by themselves",
    where: "browser",
    kind: "choice",
    choices: [
      ["off", "By hand"],
      ["delay", "After a pause"],
      ["leave", "When I leave the file"],
    ],
    risk: "changes Archmarshal",
    about: "When the code editor writes a file's changes to disk.",
  },
  {
    id: "editor.saveDelay",
    title: "Save after a pause of",
    place: "Code editor → Saving",
    index: "Saving files by themselves",
    where: "browser",
    kind: "number",
    min: 0.2,
    max: 60,
    unit: "seconds",
    risk: "changes Archmarshal",
    about: 'With "After a pause": how long after the last key a file is saved.',
  },
  {
    id: "editor.formatOnSave",
    title: "Format a file when it's saved",
    place: "Code editor → Saving",
    index: "Saving files by themselves",
    where: "browser",
    kind: "bool",
    risk: "changes Archmarshal",
    about: "Each save formats the file first (Prettier, or the language server).",
  },
  {
    id: "editor.breadcrumbs",
    title: "Show the breadcrumbs above the text",
    place: "Code editor → Breadcrumbs",
    index: "Breadcrumbs",
    where: "browser",
    kind: "bool",
    risk: "changes Archmarshal",
    about: "The folders, the file and the names the cursor is inside, above a file's text.",
  },
  {
    id: "editor.codeTheme",
    title: "Code colours",
    place: "Code editor → Code colours",
    index: "Code colours",
    where: "browser",
    kind: "choice",
    choices: [
      ["", "The app's own theme"],
      ["one-dark", "Atom One Dark"],
      ["one-light", "One Light"],
      ["github-dark", "GitHub Dark"],
      ["github-light", "GitHub Light"],
      ["dracula", "Dracula"],
      ["monokai", "Monokai"],
      ["nord", "Nord"],
      ["solarized-dark", "Solarized Dark"],
      ["solarized-light", "Solarized Light"],
      ["tokyo-night", "Tokyo Night"],
      ["catppuccin-mocha", "Catppuccin Mocha"],
      ["dark-plus", "VS Code Dark+"],
      ["light-plus", "VS Code Light+"],
    ],
    risk: "changes Archmarshal",
    about: "Which theme colours the code in the editor and in the chat's code blocks.",
  },
  {
    id: "editor.codeThemeBackground",
    title: "The theme's background comes with it",
    place: "Code editor → Code colours",
    index: "Code colours",
    where: "browser",
    kind: "bool",
    risk: "changes Archmarshal",
    about:
      "On: the code theme's background and the editor's other colours come with it; off: only the code's colours change.",
  },
  {
    id: "editor.suggest",
    title: "Suggestions from a model as you type",
    place: "Code editor → Suggestions as you type",
    index: "Suggestions from a model as you type",
    where: "route",
    kind: "bool",
    risk: "changes Archmarshal",
    about: "Suggestions come by themselves a moment after typing stops in the code editor.",
  },
  {
    id: "editor.suggestModel",
    title: "The model that suggests",
    place: "Code editor → Suggestions as you type",
    index: "Suggestions from a model as you type",
    where: "route",
    kind: "model",
    risk: "changes Archmarshal",
    about: "The model asked for suggestions as you type (the file around the cursor goes to it).",
  },
  {
    id: "editor.suggestDelay",
    title: "Suggest after a pause of",
    place: "Code editor → Suggestions as you type",
    index: "Suggestions from a model as you type",
    where: "route",
    kind: "number",
    min: 100,
    max: 3000,
    unit: "milliseconds",
    risk: "changes Archmarshal",
    about: "How long after the last key a suggestion is asked for.",
  },
  {
    id: "editor.suggestSize",
    title: "How much a suggestion may be",
    place: "Code editor → Suggestions as you type",
    index: "Suggestions from a model as you type",
    where: "route",
    kind: "choice",
    choices: [
      ["line", "The rest of the line"],
      ["lines", "A few lines"],
      ["block", "A whole block"],
    ],
    risk: "changes Archmarshal",
    about: "How long a suggestion may be.",
  },
  {
    id: "editor.suggestWake",
    title: "A suggestion may start the model",
    place: "Code editor → Suggestions as you type",
    index: "Suggestions from a model as you type",
    where: "route",
    kind: "bool",
    risk: "changes Archmarshal",
    about: "On: a suggestion may start (load) the model when it isn't running; off: none comes until it is.",
  },
  {
    id: "editor.blame",
    title: "Show who last changed the cursor's line (blame)",
    place: "Code editor → Source control",
    index: "Blame and reviewing changes",
    where: "browser",
    kind: "bool",
    risk: "changes Archmarshal",
    about: "A quiet note after the cursor's line: who changed it last, when, and the commit.",
  },
  {
    id: "editor.reviewModel",
    title: "Review changes with",
    place: "Code editor → Source control",
    index: "Blame and reviewing changes",
    where: "browser",
    kind: "model",
    risk: "changes Archmarshal",
    about:
      "The model that reviews the changes before a commit (none: the one a new chat starts with). The diff goes to it.",
  },
  {
    id: "lsp",
    title: "Language servers",
    place: "Language servers",
    index: "Language servers",
    where: "route",
    kind: "installed",
    risk: "changes the computer",
    item: "the language server's id (from settings_read)",
    about:
      "What makes the code editor understand a kind of file. Those Archmarshal downloads are installed with npm into its data folder; others are programs of the person's own.",
  },
  // ---- General, look, about ----
  {
    id: "app.language",
    title: "Language",
    place: "Language",
    index: "Language",
    where: "browser",
    kind: "choice",
    choices: LANGUAGES.map((l): [string, string] => [l.code, l.name]),
    risk: "changes Archmarshal",
    about:
      "The language Archmarshal's page shows its words, dates and numbers in, in this browser. It doesn't change what a chat answers in (that follows what the user writes).",
  },
  {
    id: "start",
    title: "When it opens, show",
    place: "Start page",
    index: "When it opens, show",
    where: "server",
    path: "start",
    kind: "text",
    most: 200,
    risk: "changes Archmarshal",
    about:
      'What shows when Archmarshal is opened on its bare address: "new" (a new chat), "last" (where this browser left off), "project <name or id>" or "app <id>".',
  },
  {
    id: "theme.preset",
    title: "Colours (a preset)",
    place: "Theme",
    index: "Colours",
    where: "server",
    path: "theme",
    kind: "choice",
    choices: [
      ["planner-dark", "Planner dark"],
      ["planner-light", "Planner light"],
      ["voyage", "Voyage"],
      ["fjord", "Fjord"],
      ["terminal", "Terminal"],
      ["paper", "Paper"],
      ["dusk", "Dusk"],
    ],
    risk: "changes Archmarshal",
    about:
      "One of the looks to start from: its colours, dark or light, font, corners and spacing (the name and the background picture stay).",
  },
  {
    id: "theme.accent",
    title: "Accent colour",
    place: "Theme",
    index: "Colours",
    where: "server",
    path: "theme.colors.accent",
    kind: "text",
    most: 7,
    risk: "changes Archmarshal",
    about: "The accent colour, as #rrggbb (the text on it is made black or white to stay readable).",
  },
  {
    id: "theme.font",
    title: "Font",
    place: "Theme",
    index: "Font, text size, corners, spacing",
    where: "server",
    path: "theme.font",
    kind: "choice",
    choices: [
      ["inter", "Inter"],
      ["system", "System"],
      ["mono", "Monospace"],
      ["serif", "Serif"],
      ["rounded", "Rounded"],
    ],
    risk: "changes Archmarshal",
    about: "The font of the whole page.",
  },
  {
    id: "theme.fontSize",
    title: "Text size",
    place: "Theme",
    index: "Font, text size, corners, spacing",
    where: "server",
    path: "theme.fontSize",
    kind: "number",
    min: 12,
    max: 18,
    unit: "px",
    risk: "changes Archmarshal",
    about: "The size of the page's text.",
  },
  {
    id: "theme.radius",
    title: "Corners",
    place: "Theme",
    index: "Font, text size, corners, spacing",
    where: "server",
    path: "theme.radius",
    kind: "number",
    min: 0,
    max: 20,
    unit: "px",
    risk: "changes Archmarshal",
    about: "How round the corners are.",
  },
  {
    id: "theme.density",
    title: "Spacing",
    place: "Theme",
    index: "Font, text size, corners, spacing",
    where: "server",
    path: "theme.density",
    kind: "choice",
    choices: [
      ["compact", "Compact"],
      ["cozy", "Cozy"],
      ["roomy", "Roomy"],
    ],
    risk: "changes Archmarshal",
    about: "How much room there is between things.",
  },
  {
    id: "theme.brand",
    title: "What it's called",
    place: "Theme",
    index: "Name",
    where: "server",
    path: "theme.brand",
    kind: "text",
    most: 30,
    risk: "changes Archmarshal",
    about: "The name in the left bar, on the start page and in the window's title.",
  },
  {
    id: "theme.tagline",
    title: "The line under it",
    place: "Theme",
    index: "Name",
    where: "server",
    path: "theme.tagline",
    kind: "text",
    most: 80,
    risk: "changes Archmarshal",
    about: "The line under the name on the start page.",
  },
  {
    id: "theme.wallpaperStrength",
    title: "How much of the background picture shows",
    place: "Theme → Background picture",
    index: "Colours",
    where: "server",
    path: "theme.wallpaper.strength",
    kind: "number",
    min: 0,
    max: 100,
    unit: "%",
    risk: "changes Archmarshal",
    about:
      "With a background picture set: how much of it shows through (the picture itself is the person's to pick, from a file).",
  },
  {
    id: "theme.wallpaperBlur",
    title: "Blur of the background picture",
    place: "Theme → Background picture",
    index: "Colours",
    where: "server",
    path: "theme.wallpaper.blur",
    kind: "number",
    min: 0,
    max: 24,
    unit: "px",
    risk: "changes Archmarshal",
    about: "Blur of the background picture, so text stays readable.",
  },
  {
    id: "updates",
    title: "Updates",
    place: "Updates",
    index: "Updates",
    where: "route",
    kind: "info",
    readOnly: true,
    risk: "changes Archmarshal",
    about:
      "The version that runs and whether there is a newer one (looked for on GitHub when read). Installing one is the person's: Settings → Updates.",
  },
  {
    id: "updates.auto",
    title: "Check automatically",
    place: "Updates",
    index: "Updates",
    where: "route",
    kind: "bool",
    risk: "changes Archmarshal",
    about:
      "The installed app looks for a newer version by itself every hour (a copy run from its folder doesn't update itself).",
  },
];

/** What no model is offered, in any mode: read or changed. `words` are what a request for it sounds like. */
export interface NeverDef {
  id: string;
  title: string;
  /** Its entry in Settings' search, when it has one. */ index?: string;
  place: string;
  why: string;
  words: string[];
}
export const NEVER: NeverDef[] = [
  {
    id: "keys",
    title: "API keys",
    index: "API keys",
    place: "Online models → API keys",
    why: "keys are secrets",
    words: [
      "api key",
      "apikey",
      "key",
      "keys",
      "token",
      "secret",
      "gemini key",
      "openai key",
      "anthropic key",
      "openrouter",
    ],
  },
  {
    id: "servers",
    title: "Other servers",
    index: "Other servers",
    place: "Online models → Other servers",
    why: "their addresses carry keys",
    words: ["other servers", "other server", "gateway", "base url", "baseurl", "server key"],
  },
  // (The models_list tool says which of them there are and whether they answer; their addresses and keys stay out.)
  {
    id: "machines",
    title: "Other computers",
    index: "Other computers",
    place: "Local models → Other computers",
    why: "their addresses and keys are the user's own network; the models list says which there are and whether they answer",
    words: ["other computers", "other computer", "raspberry pi", "network", "another machine", "remote ollama", "lan"],
  },
  {
    id: "claude",
    title: "Claude Code sign-in",
    index: "Claude Code",
    place: "Online models → Claude Code (and `claude` in a terminal)",
    why: "it's an account's sign-in",
    words: ["claude code", "sign in", "sign-in", "login", "log in", "plan", "subscription"],
  },
  {
    id: "ollama.address",
    title: "Ollama's address",
    index: "Ollama",
    place: "Local models → Ollama → Ollama somewhere else",
    why: "another address could send the chats to another computer",
    words: ["ollama address", "ollama url", "ollamaurl"],
  },
  {
    id: "strata.address",
    title: "Strata's address",
    index: "Strata",
    place: "Local models → Strata → Strata somewhere else",
    why: "another address could send the chats to another computer",
    words: ["strata address", "strata url", "strataurl"],
  },
  {
    id: "usage.geminiProject",
    title: "The Google Cloud project of the Gemini key",
    index: "Usage and limits",
    place: "Usage and limits",
    why: "it belongs to an account",
    words: ["gemini project", "google cloud project", "geminiproject"],
  },
  {
    id: "google",
    title: "Google account",
    index: "Google account",
    place: "Accounts",
    why: "accounts and sign-ins are the person's",
    words: [
      "google",
      "gmail",
      "drive",
      "account",
      "accounts",
      "client id",
      "client secret",
      "password",
      "signature",
      "signatures",
    ],
  },
  {
    id: "mail.cloud",
    title: "Mail for models over the internet",
    index: "Google account",
    place: "Accounts",
    why: "it decides which models may read mail",
    words: ["mail cloud", "mail to online", "mail for online models", "mail.cloud"],
  },
  {
    id: "apps.grants",
    title: "What each app may have",
    index: "Apps the chat can use",
    place: "Apps",
    why: "it decides what apps may use (keys, mail, Drive)",
    words: ["grant", "grants", "app permissions", "what apps may", "apps may use"],
  },
  {
    id: "skills",
    title: "Skills",
    index: "Skills",
    place: "Skills",
    why: "a skill is instructions every chat may follow, from the internet",
    words: ["skill", "skills"],
  },
  {
    id: "approvals",
    title: "How much a code chat may do without asking",
    place: "the message box of a code chat (Ask before edits, Auto, Plan mode, Bypass permissions)",
    why: "it weakens the asking itself",
    words: [
      "approval",
      "approvals",
      "approve",
      "permission",
      "permissions",
      "bypass",
      "allow all",
      "without asking",
      "ask mode",
    ],
  },
  {
    id: "phone",
    title: "Phone access",
    index: "Phone",
    place: "Phone",
    why: "it decides which devices get into Archmarshal from outside",
    words: ["phone", "phones", "mobile", "remote", "remote access", "tailscale", "pair", "paired"],
  },
  {
    id: "sharing",
    title: "Sharing",
    index: "Sharing",
    place: "Sharing",
    why: "it decides which people outside get into the person's folders",
    words: [
      "share",
      "sharing",
      "shared",
      "folder",
      "folders",
      "guest",
      "invite",
      "funnel",
      "tailscale",
      "public",
      "link",
    ],
  },
  {
    id: "kept",
    title: "What a project keeps from the model",
    place: "the project's settings (Private files)",
    why: "it is a safety rule",
    words: [
      "private files",
      "private file",
      "kept from the model",
      "keep from the model",
      "hidden files",
      "exclude",
      "excluded",
      "keptaway",
      "kept away",
    ],
  },
];

/** Entries of Settings' search that are neither here nor NEVER, with why. */
export const LEFT_OUT: { index: string; place: string; why: string }[] = [
  {
    index: "Usage and limits",
    place: "Usage and limits",
    why: "only shows how much is left; nothing to set but the Gemini project (an account's, NEVER)",
  },
  {
    index: "Map data",
    place: "Map data",
    why: "downloads of hundreds of GB to a folder the person picks, started on its page",
  },
  { index: "SearXNG", place: "Web search", why: "web search is a group of its own (apps, terminals and web search)" },
  {
    index: "Apps the chat can use",
    place: "Apps",
    why: "the apps are a group of their own; what each may have is NEVER",
  },
  { index: "Add or install an app", place: "Apps", why: "the apps are a group of their own" },
  {
    index: "Game mode",
    place: "Local models → Game mode",
    why: "which programs count as games is a list edited in place, and it decides what may take the graphics card",
  },
  {
    index: "Snippets",
    place: "Code editor → Snippets",
    why: "the person's own snippets and packs are lists edited in place, not settings",
  },
  {
    index: "Keyboard shortcuts",
    place: "Keyboard shortcuts",
    why: "the keys are the person's to change; the commands and their keys live only in the page",
  },
  { index: "Claude Code", place: "Online models", why: "nothing to set; its sign-in is NEVER" },
];

/** Where a forbidden thing is done by the person, said to the model. */
export const neverAnswer = (n: NeverDef) =>
  `That is never done by a chat (${n.why}). The user can do it themselves in Settings → ${n.place}.`;

/** What in Settings (by path) a table entry must never touch: keys, servers, addresses, accounts, mail, apps. */
const FORBIDDEN_PATHS = [
  /^ai\.keys/,
  /^ai\.servers/,
  /^ai\.ollamaUrl/,
  /^ai\.strataUrl/,
  /^ai\.geminiProject/,
  /^ai\.strataModel/,
  /^mail/,
  /^apps/,
];

/** What's wrong with the table (empty: nothing): an entry that reaches into what NEVER keeps, two with one id. */
export function tableProblems(table: SettingDef[] = SETTINGS): string[] {
  const out: string[] = [],
    seen = new Set<string>();
  for (const s of table) {
    if (seen.has(s.id)) out.push(`${s.id}: twice`);
    seen.add(s.id);
    if (NEVER.some((n) => n.id === s.id)) out.push(`${s.id}: is one of NEVER`);
    if (s.path && FORBIDDEN_PATHS.some((r) => r.test(s.path!)))
      out.push(`${s.id}: reaches ${s.path}, which no model may`);
    if (/key|token|secret|password|sign.?in|account|address|url|grant|approv|kept/i.test(`${s.id} ${s.path || ""}`))
      out.push(`${s.id}: sounds like something no model may`);
    if (s.where === "server" && !s.path) out.push(`${s.id}: kept on the server, but says nowhere`);
    if (s.kind === "choice" && !s.choices?.length) out.push(`${s.id}: a choice of nothing`);
  }
  return out;
}

/** The value as Settings says it ("128k", "On", "Female voice 1"). */
export function sayValue(s: SettingDef, v: unknown): string {
  if (v === undefined || v === null) return "not known";
  if (s.kind === "bool") return v === true ? "On" : v === false ? "Off" : String(v);
  if (s.kind === "installed") return v === true ? "installed" : v === false ? "not installed" : String(v);
  const c = s.choices?.find(([x]) => x === v);
  if (c) return c[1];
  if (s.kind === "text") return v === "" ? "(empty)" : `"${String(v)}"`;
  if (s.kind === "model") return v === "" ? "none picked" : String(v);
  if (s.kind === "number" && typeof v === "number") return `${v.toLocaleString("en")}${s.unit ? ` ${s.unit}` : ""}`;
  return typeof v === "string" ? v : JSON.stringify(v);
}

/** The browser-kept ones' ids (what the page reports with each turn). */
export const BROWSER_IDS = SETTINGS.filter((s) => s.where === "browser").map((s) => s.id);
