// Settings: a window over the page, with its places down the left (models on this computer, models over the internet,
// usage, how the chat answers, web search, apps, accounts, the look). Shared by every app: one opened inside uses these
// models and keys instead of its own. Everything is saved as it's changed; there is no Save button to forget.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, AudioLines, BookOpen, Braces, Check, CodeXml, ChevronRight, Cloud, Cpu, DoorOpen, ExternalLink, Gauge, Globe, Keyboard, KeyRound, Mic, LayoutGrid, Palette, Pencil, Plus, RefreshCw, RotateCw, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import type { Theme } from "../shared/theme";
import { CLOUD_IDS, type AppInfo, type CloudId, type ModelList, type ServerView, type SettingsView, type Source } from "../shared/types";
import { AccountsTab } from "./AccountsTab";
import { AppsTab } from "./AppsTab";
import { ChatAlertsSetting } from "./ChatIsland";
import { KeysTab } from "./KeysTab";
import { AiSettings } from "./code/settings/AiSettings";
import { GitSettings } from "./code/settings/GitSettings";
import { CodeThemeSettings } from "./code/settings/CodeThemeSettings";
import { SnippetSettings } from "./code/settings/SnippetSettings";
import { SaveSettings } from "./code/settings/SaveSettings";
import { BreadcrumbsSetting } from "./code/Breadcrumbs";
import { LspTab } from "./LspTab";
import { LimitsPanel } from "./LimitsPanel";
import { OllamaPanel } from "./OllamaPanel";
import { SearxngPanel } from "./SearxngPanel";
import { SkillsTab } from "./SkillsTab";
import { ContextPlan, StrataPanel, kTokens } from "./StrataPanel";
import { ThemePage } from "./ThemePage";
import { UpdatesPage } from "./UpdatesPage";
import { VoiceSettings } from "./VoiceSettings";
import { SpeechSettings } from "./SpeechSettings";
import { TalkSettings } from "./voice/Talk";
import { StartSetting } from "./StartSetting";
import { put } from "./api";
import { setSuggestOn, suggestOn } from "./Suggest";
import { setOverlays } from "./appViews";

export type Place = "local" | "cloud" | "usage" | "chat" | "voice" | "talk" | "search" | "apps" | "skills" | "accounts" | "editor" | "keys" | "lsp" | "start" | "theme" | "updates";
type Local = "" | "ollama" | "strata" | "other";
/** Where the window opens: a place, and inside Local models one of its pages. */
export interface SettingsAt { place: Place; local?: Local }

const PLACES: { group: string; id: Place; name: string; icon: typeof Cpu; about: string }[] = [
  { group: "Models", id: "local", name: "Local models", icon: Cpu, about: "Models that run on this computer: free and private." },
  { group: "Models", id: "cloud", name: "Online models", icon: Cloud, about: "Models over the internet: your Claude plan, API keys, other servers." },
  { group: "Models", id: "usage", name: "Usage and limits", icon: Gauge, about: "How much of each connected AI is left." },
  { group: "Models", id: "chat", name: "How it answers", icon: SlidersHorizontal, about: "The model a chat starts with, what it should always know, and how you're told when a chat needs you." },
  { group: "Models", id: "voice", name: "Voice", icon: Mic, about: "Speaking instead of typing (Whisper or Parakeet), and answers read aloud (Supertonic): each a download." },
  { group: "Models", id: "talk", name: "Conversation mode", icon: AudioLines, about: "Talking with a chat while it has the work done in the background: the model you talk with, and listening on by itself." },
  { group: "Connections", id: "search", name: "Web search", icon: Globe, about: "A search engine on this computer, for the chat and the apps." },
  { group: "Connections", id: "apps", name: "Apps", icon: LayoutGrid, about: "The apps the chat can use, and what each may have." },
  { group: "Connections", id: "skills", name: "Skills", icon: BookOpen, about: "Instructions for particular kinds of task, which the chat reads when a request fits." },
  { group: "Connections", id: "accounts", name: "Accounts", icon: KeyRound, about: "Google, for mail and Drive." },
  { group: "Code", id: "editor", name: "Code editor", icon: CodeXml, about: "When files are saved, the code's colours, suggestions from a model as you type, and snippets." },
  { group: "Code", id: "keys", name: "Keyboard shortcuts", icon: Keyboard, about: "The keys of every command, in the code editor and everywhere else." },
  { group: "Code", id: "lsp", name: "Language servers", icon: Braces, about: "What makes the code editor understand a kind of file: completion, problems, go to definition." },
  { group: "General", id: "start", name: "When it opens", icon: DoorOpen, about: "What shows when it's opened in a new tab or window: a new chat, where you left off, a project or an app." },
  { group: "Look", id: "theme", name: "Theme", icon: Palette, about: "Colours, font, corners and spacing, carried into the apps." },
  { group: "About", id: "updates", name: "Updates", icon: RotateCw, about: "The version that runs, a newer one, and what changed in each." },
];
/** What the search field finds: a setting's name, where it is, and other words for it. */
/** Strata's context sizes offered as buttons; any other is typed beside them. */
const CTX_SIZES = [32768, 65536, 131072, 262144, 524288, 1048576];
const INDEX: { at: SettingsAt; title: string; words: string }[] = [
  { at: { place: "local", local: "ollama" }, title: "Ollama", words: "install models download library recommended graphics card start by itself address" },
  { at: { place: "local", local: "strata" }, title: "Strata's context size", words: "context tokens 32k 64k 128k 256k 512k 1M memory" },
  { at: { place: "local", local: "strata" }, title: "Keep Strata's model loaded", words: "idle unload stop unused minutes hours graphics memory free keep alive" },
  { at: { place: "local", local: "strata" }, title: "Strata", words: "qwen4 install run stop model download start by itself address" },
  { at: { place: "local", local: "other" }, title: "Other local servers", words: "lm studio llama.cpp jan koboldcpp vllm look for ports" },
  { at: { place: "cloud" }, title: "Claude Code", words: "claude plan pro max team subscription" },
  { at: { place: "cloud" }, title: "API keys", words: "gemini google anthropic openai openrouter key" },
  { at: { place: "cloud" }, title: "Other servers", words: "openai compatible gateway another computer address /v1" },
  { at: { place: "usage" }, title: "Usage and limits", words: "plan credit quota left gemini project" },
  { at: { place: "chat" }, title: "Model a new chat starts with", words: "default model" },
  { at: { place: "chat" }, title: "Context for Ollama models", words: "tokens num_ctx memory" },
  { at: { place: "chat" }, title: "Suggest what I might write next", words: "suggestion next prompt tab predict placeholder ghost" },
  { at: { place: "chat" }, title: "Anything it should always know or do", words: "instructions system prompt language" },
  { at: { place: "chat" }, title: "Tell me when a chat needs me", words: "notifications notify alerts island desktop finished done approval ok question failed" },
  { at: { place: "voice" }, title: "Voice input", words: "speech dictation microphone whisper parakeet transcription download" },
  { at: { place: "voice" }, title: "Reading aloud", words: "read aloud text to speech tts speak voices supertonic download listen" },
  { at: { place: "voice" }, title: "Reading voice and speed", words: "voice female male hear it speed rate faster slower" },
  { at: { place: "voice" }, title: "Read answers aloud by themselves", words: "auto read automatically speak answers tts" },
  { at: { place: "talk" }, title: "Conversation mode", words: "talk voice conversation jarvis speak spoken replies background tasks model for conversation keep listening hands-free" },
  { at: { place: "search" }, title: "SearXNG", words: "web search docker deep research" },
  { at: { place: "apps" }, title: "Apps the chat can use", words: "trip planner finance grants tools start restart remove" },
  { at: { place: "apps" }, title: "Add or install an app", words: "address catalog github look for running" },
  { at: { place: "skills" }, title: "Skills", words: "install download browse search directory ratings github skill.md instructions agent skills coding pdf docx" },
  { at: { place: "accounts" }, title: "Google account", words: "gmail mail drive sign-in client id" },
  { at: { place: "editor" }, title: "Code colours", words: "syntax highlighting theme atom one dark monokai dracula" },
  { at: { place: "editor" }, title: "Suggestions from a model as you type", words: "inline ai completion copilot ghost text autocomplete" },
  { at: { place: "editor" }, title: "Saving files by themselves", words: "auto save autosave delay focus ctrl s" },
  { at: { place: "editor" }, title: "Blame and reviewing changes", words: "git blame gitlens author who changed line review commit model source control" },
  { at: { place: "editor" }, title: "Breadcrumbs", words: "path above the text folders symbols navigation bar" },
  { at: { place: "editor" }, title: "Snippets", words: "templates shortcuts tab stops" },
  { at: { place: "keys" }, title: "Keyboard shortcuts", words: "keys keybindings hotkeys command palette ctrl shift" },
  { at: { place: "lsp" }, title: "Language servers", words: "lsp typescript python pyright rust gopls clangd completion intellisense errors definition rename" },
  { at: { place: "start" }, title: "When it opens, show", words: "start startup open opening initial first page home landing new chat last place where i left off restore resume project app launch" },
  { at: { place: "theme" }, title: "Colours", words: "dark light preset accent" },
  { at: { place: "theme" }, title: "Font, text size, corners, spacing", words: "density compact roomy radius" },
  { at: { place: "theme" }, title: "Name", words: "brand tagline called" },
  { at: { place: "updates" }, title: "Updates", words: "version new install changelog what's new release github" },
];

const CLOUD: Record<CloudId, { name: string; url: string; note: string }> = {
  gemini: { name: "Google Gemini", url: "https://aistudio.google.com/apikey", note: "Free key with daily limits, or pay per use." },
  anthropic: { name: "Anthropic", url: "https://console.anthropic.com/settings/keys", note: "Claude models, pay per use." },
  openai: { name: "OpenAI", url: "https://platform.openai.com/api-keys", note: "GPT models, pay per use." },
  openrouter: { name: "OpenRouter", url: "https://openrouter.ai/keys", note: "Many labs' models with one key, pay per use." },
};

function Status({ s }: { s?: Source }) {
  if (!s) return <span className="state">not looked yet</span>;
  if (s.models) return <span className="state up">{s.models} model{s.models === 1 ? "" : "s"}</span>;
  return <span className={`state${s.note === "not running" || s.note === "no key" ? "" : " down"}`}>{s.note || "nothing found"}</span>;
}

type Draft = ServerView & { apiKey?: string };
interface Props {
  at: SettingsAt; settings: SettingsView; models: ModelList; apps: AppInfo[];
  onSaved: (s: SettingsView) => void; onModels: () => void; onRestarted: (id: string) => void; onTheme: (t: Theme) => void; onClose: () => void;
}

export function Settings({ at, settings, models, apps, onSaved, onModels, onRestarted, onTheme, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [place, setPlace] = useState<Place>(at.place);
  const [local, setLocal] = useState<Local>(at.local || "");
  // (Which page is open, for what a turn tells the model of where the person is: appViews.ts.)
  useEffect(() => { setOverlays({ settings: PLACES.find((p) => p.id === place)?.name || place }); }, [place]);
  useEffect(() => () => setOverlays({ settings: "" }), []);
  const [find, setFind] = useState("");
  /** "Saving…", "Saved", or what went wrong: beside the title. */
  const [note, setNote] = useState("");
  const brand = settings.theme.brand;
  const source = (id: string) => models.sources.find((s) => s.id === id);
  const body = useRef<HTMLDivElement>(null);
  const go = (to: SettingsAt) => { setPlace(to.place); setLocal(to.local || ""); setFind(""); body.current?.scrollTo(0, 0); };

  useEffect(() => { const d = dialog.current; if (d && !d.open) d.showModal(); }, []);

  // ---- Saving: each change goes out by itself, typed text a moment after the last key. ----
  const [ai, setAi] = useState({ ollamaUrl: settings.ai.ollamaUrl, strataUrl: settings.ai.strataUrl, autoStart: settings.ai.autoStart, strataCtx: settings.ai.strataCtx, strataEffort: settings.ai.strataEffort, strataIdle: settings.ai.strataIdle, findLocal: settings.ai.findLocal, defaultModel: settings.ai.defaultModel, numCtx: settings.ai.numCtx, localHelpers: settings.ai.localHelpers, instructions: settings.ai.instructions });
  const [suggesting, setSuggesting] = useState(suggestOn);
  const waiting = useRef<Record<string, unknown>>({}), timer = useRef(0), saved = useRef(onSaved);
  saved.current = onSaved;
  const send = useCallback(async (patch: Record<string, unknown>) => {
    setNote("Saving…");
    try { const s = await put<SettingsView>("/api/settings", { ai: patch }); saved.current(s); setNote("Saved"); return s; }
    catch (e) { setNote((e as Error).message); return null; }
  }, []);
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const patch = waiting.current;
    waiting.current = {};
    if (Object.keys(patch).length) void send(patch);
  }, [send]);
  /** A setting changed: shown at once, saved now (a switch, a menu) or shortly (typing). */
  // (A context that isn't one of the buttons was typed: it shows in the field.)
  const [ownCtx, setOwnCtx] = useState(() => (CTX_SIZES.includes(settings.ai.strataCtx) ? "" : String(Math.round(settings.ai.strataCtx / 1024))));
  const change = (patch: Partial<typeof ai>, typing = false) => {
    setAi((a) => ({ ...a, ...patch }));
    Object.assign(waiting.current, patch);
    clearTimeout(timer.current);
    if (typing) timer.current = window.setTimeout(flush, 600); else flush();
  };
  // (Closing with something typed and not yet sent: it's sent then.)
  useEffect(() => flush, [flush]);
  useEffect(() => { if (note !== "Saved") return; const t = setTimeout(() => setNote(""), 2500); return () => clearTimeout(t); }, [note]);

  // ---- Keys and servers ----
  const [keys, setKeys] = useState<Partial<Record<CloudId, string>>>({});
  const saveKey = async (id: CloudId, value: string) => { if (await send({ keys: { [id]: value } })) setKeys(({ [id]: _gone, ...rest }) => rest); };
  /** The server being written or changed (null: none); a new one has no saved twin yet. */
  const [draft, setDraft] = useState<Draft | null>(null);
  const servers = settings.ai.servers;
  const saveServers = async (list: Draft[]) => { if (await send({ servers: list })) setDraft(null); };

  const found = models.sources.filter((s) => s.group === "local" && s.id !== "ollama" && s.id !== "strata");
  const hits = useMemo(() => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? INDEX.filter((x) => words.every((w) => `${x.title} ${x.words} ${PLACES.find((p) => p.id === x.at.place)!.name}`.toLowerCase().includes(w))) : null;
  }, [find]);
  const here = PLACES.find((p) => p.id === place)!;
  const LOCAL_NAMES: Record<Exclude<Local, "">, string> = { ollama: "Ollama", strata: "Strata", other: "Other local servers" };

  return (
    <dialog ref={dialog} className="dialog settings" onClose={onClose} onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}>
      <div className="set-win">
        <nav className="app-nav set-nav">
          <label className="set-find"><Search /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a setting" aria-label="Find a setting" /></label>
          {hits ? <>
            {hits.map((x) => (
              <button key={x.title} className="app-place set-hit" onClick={() => go(x.at)}>
                <span><b>{x.title}</b><small>{PLACES.find((p) => p.id === x.at.place)!.name}</small></span>
              </button>
            ))}
            {!hits.length && <span className="set-none">Nothing by that name.</span>}
          </> : PLACES.map((p, i) => (
            <span key={p.id} style={{ display: "contents" }}>
              {(i === 0 || PLACES[i - 1].group !== p.group) && <span className="menu-head">{p.group}</span>}
              <button className={`app-place${place === p.id ? " on" : ""}`} title={p.about} onClick={() => go({ place: p.id })}><p.icon /><span>{p.name}</span></button>
            </span>
          ))}
        </nav>
        <div className="set-main">
          <div className="dialog-head set-head">
            {place === "local" && local
              ? <h3><button className="icon-btn" title="Back to Local models" onClick={() => go({ place: "local" })}><ArrowLeft /></button><button className="set-crumb" onClick={() => go({ place: "local" })}>Local models</button><ChevronRight className="set-sep" />{LOCAL_NAMES[local]}</h3>
              : <h3>{here.name}</h3>}
            {note && <span className={`set-note${note === "Saved" || note === "Saving…" ? "" : " warn"}`}>{note === "Saved" && <Check />}{note}</span>}
            {place === "local" && <button className="icon-btn" title="Look for models again" onClick={onModels}><RefreshCw /></button>}
            <button className="icon-btn" title="Close the settings (Esc)" onClick={() => dialog.current?.close()}><X /></button>
          </div>
          <div className="set-body" ref={body}>
            {place === "local" && !local && <>
              <p className="lead">{here.about} Whatever is running is found by itself and shows in the model menu.</p>
              <div className="box links">
                <button className="set-link" onClick={() => go({ place: "local", local: "ollama" })}><b>Ollama</b><Status s={source("ollama")} /><small>Many models, one loaded when it's asked. Install it, add and remove models.</small><ChevronRight /></button>
                <button className="set-link" onClick={() => go({ place: "local", local: "strata" })}><b>Strata</b><Status s={source("strata")} /><small>Runs Qwen4. One model at a time, which stays loaded until you stop it.</small><ChevronRight /></button>
                <button className="set-link" onClick={() => go({ place: "local", local: "other" })}><b>Other local servers</b>
                  <span className="state">{ai.findLocal ? `${found.filter((s) => s.models).length} found` : "not looked for"}</span><small>LM Studio, llama.cpp and others, found on their usual ports.</small><ChevronRight /></button>
              </div>
            </>}

            {place === "local" && local === "ollama" && <OllamaPanel onChanged={onModels}>
              <label className="check" title="When it's installed and not running, it is started with this app and whenever you open these settings. Off: it only runs when you start it."><input type="checkbox" checked={ai.autoStart.ollama} onChange={(e) => change({ autoStart: { ...ai.autoStart, ollama: e.target.checked } })} /> Start Ollama by itself when it isn't running</label>
              <details className="fold">
                <summary>Ollama somewhere else</summary>
                <label className="field">Ollama's address (another computer, or another port)
                  <input value={ai.ollamaUrl} onChange={(e) => change({ ollamaUrl: e.target.value }, true)} placeholder="http://127.0.0.1:11434" spellCheck={false} /></label>
              </details>
            </OllamaPanel>}

            {place === "local" && local === "strata" && <StrataPanel onChanged={onModels} idle={ai.strataIdle}>
              <label className="check" title="When this app starts and Strata serves nothing, it starts the model it ran last. That model then fills the graphics memory until you stop it, so models from Ollama have less room. Off: a model only runs when you press Run."><input type="checkbox" checked={ai.autoStart.strata} onChange={(e) => change({ autoStart: { ...ai.autoStart, strata: e.target.checked } })} /> Start Strata's last model by itself{settings.ai.strataModel ? ` (${settings.ai.strataModel.split("/")[1]})` : ""}</label>
              <div className="row">
                <span title="How much the model can read and write at once: the conversation, files, tool results and its answer together. Bigger takes more memory and makes a long conversation slower to read. Qwen4's own description says it's made for up to 1M; Strata treats 256k as its limit and stretches it past that, and people report vaguer answers there. Any other size can be typed, in thousands of tokens.">Context</span>
                <div className="seg">
                  {CTX_SIZES.map((n) => <button key={n} className={ai.strataCtx === n ? "on" : ""} onClick={() => { setOwnCtx(""); change({ strataCtx: n }); }}>{kTokens(n)}</button>)}
                </div>
                <label className="row ctx-own" title="Another size, in thousands of tokens (4 to 8192)">or <input value={ownCtx} inputMode="numeric" placeholder="other" aria-label="Another context size, in thousands of tokens" onChange={(e) => { const t = e.target.value.replace(/[^\d]/g, "").slice(0, 4); setOwnCtx(t); const k = Number(t); if (k >= 4 && k <= 8192) change({ strataCtx: k * 1024 }, true); }} /> k</label>
                <span className="muted small">Used when a model is next started.</span>
              </div>
              <ContextPlan context={ai.strataCtx} />
              <div className="row">
                <span title="How long Qwen4 thinks before each answer and each step. Less thinking goes quicker and keeps a code chat from going round in circles; more can help a hard question. Off answers at once. For every chat that uses Strata.">Thinking</span>
                <div className="seg">
                  {([["off", "Off"], ["low", "Low"], ["high", "High"], ["xhigh", "Most"]] as const).map(([v, label]) => <button key={v} className={ai.strataEffort === v ? "on" : ""} onClick={() => change({ strataEffort: v })}>{label}</button>)}
                </div>
                <span className="muted small">Used when a model is next started.</span>
              </div>
              <div className="row">
                <span title="A loaded model fills the graphics memory, so other models and programs have less of it. With a time set, Strata's model is stopped once nothing has asked it anything for that long (this app, code mode and the trip planner all count), and started again when a chat needs it, which takes about 20 seconds.">Keep the model loaded</span>
                <div className="seg">
                  {([[15, "15 min"], [60, "1 h"], [240, "4 h"], [0, "Always"]] as const).map(([n, label]) => <button key={n} className={ai.strataIdle === n ? "on" : ""} onClick={() => change({ strataIdle: n })}>{label}</button>)}
                </div>
                <span className="muted small">{ai.strataIdle ? "after it was last used." : "until you stop it."}</span>
              </div>
              <details className="fold">
                <summary>Strata somewhere else</summary>
                <label className="field">Strata's address (another computer, or another port)
                  <input value={ai.strataUrl} onChange={(e) => change({ strataUrl: e.target.value }, true)} placeholder="http://127.0.0.1:8080" spellCheck={false} /></label>
              </details>
            </StrataPanel>}

            {place === "local" && local === "other" && <>
              <p className="lead">Other programs that run models on this computer are found on their usual ports while they're running. One on an unusual port, or on another computer, goes under Online models → Other servers.</p>
              <div className="box">
                <label className="check"><input type="checkbox" checked={ai.findLocal} onChange={(e) => change({ findLocal: e.target.checked })} /> Look for other local servers on their usual ports</label>
                {ai.findLocal && <div className="rows">
                  {found.filter((s) => s.note !== "not running").map((s) => <div className="src" key={s.id}><b>{s.name}</b><Status s={s} /><small>{s.url.replace(/\/v1$/, "")}</small></div>)}
                  {!found.some((s) => s.note !== "not running") && <div className="src"><span className="muted">None is running right now.</span></div>}
                </div>}
                {ai.findLocal && found.some((s) => s.note === "not running") && <span className="muted small">Looked for and not running: {found.filter((s) => s.note === "not running").map((s) => s.name).join(", ")}.</span>}
              </div>
            </>}

            {place === "cloud" && <>
              <h2>Claude Code</h2>
              <div className="box">
                <div className="box-head"><b>Your Claude plan</b><Status s={source("claude-code") || { id: "claude-code", name: "Claude Code", group: "cloud", url: "", models: 0, note: "not found" }} /></div>
                <span className="muted">{source("claude-code")
                  ? `${brand} asks the Claude Code program on this computer, signed in as you: Claude through your plan (Pro, Max, Team), with no API key.`
                  : "Claude through your plan (Pro, Max, Team), with no API key. Claude Code wasn't found: install it and sign in once (run claude in a terminal), then look again."}</span>
              </div>

              <h2>API keys</h2>
              <div className="box">
                <div className="rows">
                  {CLOUD_IDS.map((id) => {
                    const c = CLOUD[id], has = settings.ai.keys[id]?.set, typed = keys[id] ?? "";
                    return (
                      <div className="key-row" key={id}>
                        <div><b>{c.name}</b> <a className="link-btn" href={c.url} target="_blank" rel="noreferrer">get a key <ExternalLink /></a><small>{c.note}</small></div>
                        <input type="password" autoComplete="off" value={typed} onChange={(e) => setKeys({ ...keys, [id]: e.target.value })}
                          onKeyDown={(e) => { if (e.key === "Enter" && typed.trim()) saveKey(id, typed.trim()); }}
                          placeholder={has ? `Saved (ends in ${settings.ai.keys[id].hint.slice(1)})` : "Paste a key"} aria-label={`${c.name} API key`} />
                        <span className="row end">
                          {typed.trim() ? <button className="btn primary small" onClick={() => saveKey(id, typed.trim())}>Save</button>
                            : <Status s={has ? source(id) : { id, name: c.name, group: "cloud", url: "", models: 0, note: "no key" }} />}
                          {has && !typed.trim() && <button className="icon-btn" title={`Remove the ${c.name} key`} onClick={() => saveKey(id, "")}><Trash2 /></button>}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <span className="muted small">A key stays on this computer and is only ever sent to its own service.</span>
              </div>

              <h2>Other servers</h2>
              <div className="box">
                <span className="muted">Anything that speaks the OpenAI API: a model server on another computer or an unusual port, a gateway.</span>
                {servers.length > 0 && <div className="rows">
                  {servers.map((p) => (draft?.id === p.id ? null : (
                    <div className="src" key={p.id}>
                      <b>{p.name || p.baseUrl}</b>
                      <span className="row"><Status s={source(p.id)} />
                        <button className="icon-btn" title={`Change ${p.name || "this server"}`} onClick={() => setDraft({ ...p })}><Pencil /></button>
                        <button className="icon-btn" title={`Remove ${p.name || "this server"}`} onClick={() => saveServers(servers.filter((x) => x.id !== p.id))}><Trash2 /></button></span>
                      <small>{p.baseUrl}{p.keyHint ? ` · key ${p.keyHint}` : ""}</small>
                    </div>
                  )))}
                </div>}
                {draft ? (
                  <form className="box inset" onSubmit={(e) => { e.preventDefault(); if (draft.baseUrl.trim()) saveServers(servers.some((x) => x.id === draft.id) ? servers.map((x) => (x.id === draft.id ? draft : x)) : [...servers, draft]); }}>
                    <div className="grid3">
                      <label className="field">Name<input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
                      <label className="field">API key<input type="password" autoComplete="off" value={draft.apiKey ?? ""} onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })} placeholder={draft.keyHint ? `Saved (${draft.keyHint})` : "If it needs one"} /></label>
                      <label className="field">Address (ends in /v1)<input value={draft.baseUrl} onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })} placeholder="http://192.168.1.20:1234/v1" spellCheck={false} /></label>
                    </div>
                    <div className="row"><button className="btn primary small" disabled={!draft.baseUrl.trim()}>Save</button><button type="button" className="btn small" onClick={() => setDraft(null)}>Cancel</button></div>
                  </form>
                ) : <div className="row"><button className="btn small" onClick={() => setDraft({ id: `s${Date.now().toString(36)}`, name: "", baseUrl: "", keyHint: "" })}><Plus /> Add a server</button></div>}
              </div>
            </>}

            {place === "usage" && <>
              <p className="lead">{here.about} Models on this computer are never limited.</p>
              <div className="box"><LimitsPanel brand={brand} /></div>
            </>}

            {place === "chat" && <>
              <p className="lead">Used by the chat, and by the apps opened inside {brand} in place of their own model settings.</p>
              <div className="box">
                <div className="grid2">
                  <label className="field">Model a new chat starts with
                    <select value={ai.defaultModel} onChange={(e) => change({ defaultModel: e.target.value })}>
                      <option value="">The first that can use tools</option>
                      {models.models.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.provider})</option>)}
                    </select>
                  </label>
                  <label className="field" title="In code mode a model can hand pieces of the work to helpers. A model on this computer answers one request at a time unless its server is set up for more (Ollama: OLLAMA_NUM_PARALLEL) and there is the memory for it. With 1 it works through the pieces one after another.">Helpers at once for a model on this computer
                    <select value={ai.localHelpers} onChange={(e) => change({ localHelpers: Number(e.target.value) })}>
                      {[1, 2, 3, 4, 6, 8].map((n) => <option key={n} value={n}>{n === 1 ? "1: one after another (default)" : `${n} at the same time`}</option>)}
                    </select>
                  </label>
                  <label className="field">Context for Ollama models (tokens)
                    <select value={ai.numCtx} onChange={(e) => change({ numCtx: Number(e.target.value) })}>
                      {[4096, 8192, 16384, 32768, 65536, 131072].map((n) => <option key={n} value={n}>{n.toLocaleString()}{n === 16384 ? " (default)" : ""}</option>)}
                    </select>
                  </label>
                </div>
                <label className="check" title="After an answer, the chat's model is asked what you'd most likely write next, and the empty message box shows it in faded letters: Tab puts it in the box. It is one short extra request per answer (with a Claude plan it counts against the plan a little). Kept in this browser."><input type="checkbox" checked={suggesting} onChange={(e) => { setSuggestOn(e.target.checked); setSuggesting(e.target.checked); }} /> Suggest what I might write next (Tab takes it)</label>
                <label className="field">Anything it should always know or do
                  <textarea rows={5} value={ai.instructions} onChange={(e) => change({ instructions: e.target.value }, true)} placeholder="e.g. Answer in German. I live in Dresden, so trips start there unless I say otherwise." />
                </label>
                <ChatAlertsSetting onNote={setNote} />
              </div>
            </>}

            {place === "search" && <>
              <p className="lead">A model can't search the web by itself. With SearXNG set up, the chat looks things up when it isn't sure (in Agent mode) and researches a topic in depth, and the apps opened inside {brand} search through it too.</p>
              <div className="box">
                <SearxngPanel brand={brand} />
                <details className="fold">
                  <summary>What SearXNG is</summary>
                  <span className="muted">A free search engine that asks Google, Bing, DuckDuckGo and others at once and combines their results, with no account or key. It runs in Docker, only reachable from this computer, and {brand} starts Docker and it whenever they're needed.</span>
                </details>
              </div>
            </>}

            {place === "voice" && <>
              <h2>Voice input</h2>
              <VoiceSettings brand={brand} />
              <h2>Reading aloud</h2>
              <SpeechSettings />
            </>}
            {place === "talk" && <TalkSettings onNote={setNote} />}

            {place === "apps" && <AppsTab brand={brand} apps={apps} entries={settings.apps} onSaved={onSaved} onRestarted={onRestarted} />}
            {place === "skills" && <SkillsTab brand={brand} onChanged={() => saved.current(settings)} />}
            {place === "accounts" && <AccountsTab brand={brand} apps={apps} />}
            {place === "editor" && <>
              <p className="lead">{here.about}</p>
              <h2>Saving</h2>
              <SaveSettings />
              <h2>Breadcrumbs</h2>
              <BreadcrumbsSetting />
              <h2>Code colours</h2>
              <CodeThemeSettings />
              <h2>Suggestions as you type</h2>
              <AiSettings />
              <h2>Source control</h2>
              <GitSettings defaultModel={settings.ai.defaultModel} />
              <h2>Snippets</h2>
              <SnippetSettings />
            </>}
            {place === "keys" && <KeysTab />}
            {place === "lsp" && <LspTab />}
            {place === "start" && <StartSetting brand={brand} start={settings.start} apps={apps} onSaved={onSaved} onNote={setNote} />}
            {place === "theme" && <ThemePage theme={settings.theme} onChange={onTheme} />}
            {place === "updates" && <UpdatesPage brand={brand} />}
          </div>
        </div>
      </div>
    </dialog>
  );
}
