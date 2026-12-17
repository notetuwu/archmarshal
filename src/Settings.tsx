// Settings: a window over the page, with its places down the left (models on this computer, models over the internet,
// usage, how the chat answers, web search, apps, accounts, the look). Shared by every app: one opened inside uses these
// models and keys instead of its own. Everything is saved as it's changed; there is no Save button to forget.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  AudioLines,
  BookOpen,
  Braces,
  Check,
  CodeXml,
  ChevronRight,
  Cloud,
  Cpu,
  DoorOpen,
  ExternalLink,
  Gauge,
  Globe,
  Keyboard,
  KeyRound,
  Languages,
  Map as MapIcon,
  Mic,
  LayoutGrid,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Share2,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import type { Theme } from "../shared/theme";
import {
  CLOUD_IDS,
  type AppInfo,
  type CloudId,
  type ModelList,
  type ServerView,
  type SettingsView,
  type Source,
} from "../shared/types";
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
import { GamesPanel } from "./GamesPanel";
import { NetworkPanel, onNetwork } from "./NetworkPanel";
import { keyInTheOpen } from "../shared/network";
import { SearxngPanel } from "./SearxngPanel";
import { SkillsTab } from "./SkillsTab";
import { ContextPlan, StrataPanel, kTokens } from "./StrataPanel";
import { useStrataNow } from "./StrataStart";
import { stateWords } from "./strataWords";
import { ThemePage } from "./ThemePage";
import { UpdatesPage } from "./UpdatesPage";
import { VoiceSettings } from "./VoiceSettings";
import { SpeechSettings } from "./SpeechSettings";
import { TalkSettings } from "./voice/Talk";
import { PhoneSettings } from "./PhoneSettings";
import { SharingSettings } from "./SharingSettings";
import { MapsSettings } from "./MapsSettings";
import { StartSetting } from "./StartSetting";
import { LanguageSetting } from "./LanguageSetting";
import { LANGUAGES } from "../shared/languages";
import { put } from "./api";
import { setSuggestOn, suggestOn } from "./Suggest";
import { setOverlays } from "./appViews";
import { i18n } from "./i18n";
import { formatList, formatNumber } from "./i18n/format";

export type Place =
  | "local"
  | "cloud"
  | "usage"
  | "chat"
  | "voice"
  | "talk"
  | "search"
  | "apps"
  | "skills"
  | "accounts"
  | "editor"
  | "keys"
  | "lsp"
  | "start"
  | "phone"
  | "sharing"
  | "maps"
  | "language"
  | "theme"
  | "updates";
type Local = "" | "ollama" | "strata" | "other" | "network" | "games";
/** Where the window opens: a place, and inside Local models one of its pages. */
export interface SettingsAt {
  place: Place;
  local?: Local;
}

/** `name` stays English: it's what a turn tells the model of where the person is (appViews.ts). `label`, `about` and
 *  `group` are the keys of what the person reads. */
const PLACES: { group: string; id: Place; name: string; label: string; about: string; icon: typeof Cpu }[] = [
  {
    group: "groups.models",
    id: "local",
    name: "Local models",
    label: "places.local.name",
    about: "places.local.about",
    icon: Cpu,
  },
  {
    group: "groups.models",
    id: "cloud",
    name: "Online models",
    label: "places.cloud.name",
    about: "places.cloud.about",
    icon: Cloud,
  },
  {
    group: "groups.models",
    id: "usage",
    name: "Usage and limits",
    label: "places.usage.name",
    about: "places.usage.about",
    icon: Gauge,
  },
  {
    group: "groups.models",
    id: "chat",
    name: "Chat",
    label: "places.chat.name",
    about: "places.chat.about",
    icon: SlidersHorizontal,
  },
  {
    group: "groups.models",
    id: "voice",
    name: "Voice",
    label: "places.voice.name",
    about: "places.voice.about",
    icon: Mic,
  },
  {
    group: "groups.models",
    id: "talk",
    name: "Conversation mode",
    label: "places.talk.name",
    about: "places.talk.about",
    icon: AudioLines,
  },
  {
    group: "groups.connections",
    id: "search",
    name: "Web search",
    label: "places.search.name",
    about: "places.search.about",
    icon: Globe,
  },
  {
    group: "groups.connections",
    id: "apps",
    name: "Apps",
    label: "places.apps.name",
    about: "places.apps.about",
    icon: LayoutGrid,
  },
  {
    group: "groups.connections",
    id: "skills",
    name: "Skills",
    label: "places.skills.name",
    about: "places.skills.about",
    icon: BookOpen,
  },
  {
    group: "groups.connections",
    id: "accounts",
    name: "Accounts",
    label: "places.accounts.name",
    about: "places.accounts.about",
    icon: KeyRound,
  },
  {
    group: "groups.code",
    id: "editor",
    name: "Code editor",
    label: "places.editor.name",
    about: "places.editor.about",
    icon: CodeXml,
  },
  {
    group: "groups.code",
    id: "keys",
    name: "Keyboard shortcuts",
    label: "places.keys.name",
    about: "places.keys.about",
    icon: Keyboard,
  },
  {
    group: "groups.code",
    id: "lsp",
    name: "Language servers",
    label: "places.lsp.name",
    about: "places.lsp.about",
    icon: Braces,
  },
  {
    group: "groups.general",
    id: "phone",
    name: "Phone",
    label: "places.phone.name",
    about: "places.phone.about",
    icon: Smartphone,
  },
  {
    group: "groups.general",
    id: "sharing",
    name: "Sharing",
    label: "places.sharing.name",
    about: "places.sharing.about",
    icon: Share2,
  },
  {
    group: "groups.general",
    id: "maps",
    name: "Map data",
    label: "places.maps.name",
    about: "places.maps.about",
    icon: MapIcon,
  },
  {
    group: "groups.general",
    id: "start",
    name: "Start page",
    label: "places.start.name",
    about: "places.start.about",
    icon: DoorOpen,
  },
  {
    group: "groups.general",
    id: "language",
    name: "Language",
    label: "places.language.name",
    about: "places.language.about",
    icon: Languages,
  },
  {
    group: "groups.look",
    id: "theme",
    name: "Theme",
    label: "places.theme.name",
    about: "places.theme.about",
    icon: Palette,
  },
  {
    group: "groups.about",
    id: "updates",
    name: "Updates",
    label: "places.updates.name",
    about: "places.updates.about",
    icon: RotateCw,
  },
];
// (With one language there is nothing to pick: the place shows once a second one is translated, shared/languages.ts.)
if (LANGUAGES.length < 2)
  PLACES.splice(
    PLACES.findIndex((p) => p.id === "language"),
    1,
  );
/** Strata's download speed limits offered as buttons, in MB a second (0: none); any other is typed beside them. */
const RATES = [0, 5, 25, 100];
/** Strata's context sizes offered as buttons; any other is typed beside them. */
const CTX_SIZES = [32768, 65536, 131072, 262144, 524288, 1048576];
/** What the search field finds: a setting's name, where it is, and other words for it (`label` and `words` are keys; the
 *  words are a string of keywords per language, and the English ones are searched too). `title` stays English and
 *  unchanged: shared/own-settings.ts names these entries by it (its `index`), as tests/own-settings.test.ts checks. */
const INDEX: { id: string; at: SettingsAt; title: string; label: string; words: string }[] = [
  {
    id: "ollama",
    at: { place: "local", local: "ollama" },
    label: "index.ollama.title",
    words: "index.ollama.words",
    title: "Ollama",
  },
  {
    id: "strataContext",
    at: { place: "local", local: "strata" },
    label: "index.strataContext.title",
    words: "index.strataContext.words",
    title: "Strata's context size",
  },
  {
    id: "strataKeep",
    at: { place: "local", local: "strata" },
    label: "index.strataKeep.title",
    words: "index.strataKeep.words",
    title: "Keep Strata's model loaded",
  },
  {
    id: "strataSpeed",
    at: { place: "local", local: "strata" },
    label: "index.strataSpeed.title",
    words: "index.strataSpeed.words",
    title: "Strata's download speed",
  },
  {
    id: "strata",
    at: { place: "local", local: "strata" },
    label: "index.strata.title",
    words: "index.strata.words",
    title: "Strata",
  },
  {
    id: "otherLocal",
    at: { place: "local", local: "other" },
    label: "index.otherLocal.title",
    words: "index.otherLocal.words",
    title: "Other local servers",
  },
  {
    id: "otherComputers",
    at: { place: "local", local: "network" },
    label: "index.otherComputers.title",
    words: "index.otherComputers.words",
    title: "Other computers",
  },
  {
    id: "games",
    at: { place: "local", local: "games" },
    label: "index.games.title",
    words: "index.games.words",
    title: "Game mode",
  },
  {
    id: "claudeCode",
    at: { place: "cloud" },
    label: "index.claudeCode.title",
    words: "index.claudeCode.words",
    title: "Claude Code",
  },
  {
    id: "apiKeys",
    at: { place: "cloud" },
    label: "index.apiKeys.title",
    words: "index.apiKeys.words",
    title: "API keys",
  },
  {
    id: "otherServers",
    at: { place: "cloud" },
    label: "index.otherServers.title",
    words: "index.otherServers.words",
    title: "Other servers",
  },
  {
    id: "usage",
    at: { place: "usage" },
    label: "index.usage.title",
    words: "index.usage.words",
    title: "Usage and limits",
  },
  {
    id: "defaultModel",
    at: { place: "chat" },
    label: "index.defaultModel.title",
    words: "index.defaultModel.words",
    title: "Model a new chat starts with",
  },
  {
    id: "ollamaContext",
    at: { place: "chat" },
    label: "index.ollamaContext.title",
    words: "index.ollamaContext.words",
    title: "Context for Ollama models",
  },
  {
    id: "suggest",
    at: { place: "chat" },
    label: "index.suggest.title",
    words: "index.suggest.words",
    title: "Suggest what I might write next",
  },
  {
    id: "instructions",
    at: { place: "chat" },
    label: "index.instructions.title",
    words: "index.instructions.words",
    title: "Anything it should always know or do",
  },
  {
    id: "alerts",
    at: { place: "chat" },
    label: "index.alerts.title",
    words: "index.alerts.words",
    title: "Tell me when a chat needs me",
  },
  {
    id: "voiceInput",
    at: { place: "voice" },
    label: "index.voiceInput.title",
    words: "index.voiceInput.words",
    title: "Voice input",
  },
  {
    id: "readAloud",
    at: { place: "voice" },
    label: "index.readAloud.title",
    words: "index.readAloud.words",
    title: "Reading aloud",
  },
  {
    id: "readVoice",
    at: { place: "voice" },
    label: "index.readVoice.title",
    words: "index.readVoice.words",
    title: "Reading voice and speed",
  },
  {
    id: "autoRead",
    at: { place: "voice" },
    label: "index.autoRead.title",
    words: "index.autoRead.words",
    title: "Read answers aloud by themselves",
  },
  {
    id: "talk",
    at: { place: "talk" },
    label: "index.talk.title",
    words: "index.talk.words",
    title: "Conversation mode",
  },
  {
    id: "manner",
    at: { place: "talk" },
    label: "index.manner.title",
    words: "index.manner.words",
    title: "Manner of the conversation",
  },
  {
    id: "searxng",
    at: { place: "search" },
    label: "index.searxng.title",
    words: "index.searxng.words",
    title: "SearXNG",
  },
  {
    id: "apps",
    at: { place: "apps" },
    label: "index.apps.title",
    words: "index.apps.words",
    title: "Apps the chat can use",
  },
  {
    id: "addApp",
    at: { place: "apps" },
    label: "index.addApp.title",
    words: "index.addApp.words",
    title: "Add or install an app",
  },
  { id: "skills", at: { place: "skills" }, label: "index.skills.title", words: "index.skills.words", title: "Skills" },
  {
    id: "google",
    at: { place: "accounts" },
    label: "index.google.title",
    words: "index.google.words",
    title: "Google account",
  },
  {
    id: "codeColours",
    at: { place: "editor" },
    label: "index.codeColours.title",
    words: "index.codeColours.words",
    title: "Code colours",
  },
  {
    id: "inlineAi",
    at: { place: "editor" },
    label: "index.inlineAi.title",
    words: "index.inlineAi.words",
    title: "Suggestions from a model as you type",
  },
  {
    id: "autoSave",
    at: { place: "editor" },
    label: "index.autoSave.title",
    words: "index.autoSave.words",
    title: "Saving files by themselves",
  },
  {
    id: "blame",
    at: { place: "editor" },
    label: "index.blame.title",
    words: "index.blame.words",
    title: "Blame and reviewing changes",
  },
  {
    id: "breadcrumbs",
    at: { place: "editor" },
    label: "index.breadcrumbs.title",
    words: "index.breadcrumbs.words",
    title: "Breadcrumbs",
  },
  {
    id: "snippets",
    at: { place: "editor" },
    label: "index.snippets.title",
    words: "index.snippets.words",
    title: "Snippets",
  },
  {
    id: "keys",
    at: { place: "keys" },
    label: "index.keys.title",
    words: "index.keys.words",
    title: "Keyboard shortcuts",
  },
  { id: "lsp", at: { place: "lsp" }, label: "index.lsp.title", words: "index.lsp.words", title: "Language servers" },
  { id: "phone", at: { place: "phone" }, label: "index.phone.title", words: "index.phone.words", title: "Phone" },
  {
    id: "sharing",
    at: { place: "sharing" },
    label: "index.sharing.title",
    words: "index.sharing.words",
    title: "Sharing",
  },
  { id: "maps", at: { place: "maps" }, label: "index.maps.title", words: "index.maps.words", title: "Map data" },
  {
    id: "start",
    at: { place: "start" },
    label: "index.start.title",
    words: "index.start.words",
    title: "When it opens, show",
  },
  {
    id: "language",
    at: { place: "language" },
    label: "index.language.title",
    words: "index.language.words",
    title: "Language",
  },
  {
    id: "colours",
    at: { place: "theme" },
    label: "index.colours.title",
    words: "index.colours.words",
    title: "Colours",
  },
  {
    id: "typeShape",
    at: { place: "theme" },
    label: "index.typeShape.title",
    words: "index.typeShape.words",
    title: "Font, text size, corners, spacing",
  },
  { id: "name", at: { place: "theme" }, label: "index.name.title", words: "index.name.words", title: "Name" },
  {
    id: "updates",
    at: { place: "updates" },
    label: "index.updates.title",
    words: "index.updates.words",
    title: "Updates",
  },
];
if (LANGUAGES.length < 2)
  INDEX.splice(
    INDEX.findIndex((x) => x.id === "language"),
    1,
  );

const CLOUD: Record<CloudId, { name: string; url: string; note: string }> = {
  gemini: { name: "Google Gemini", url: "https://aistudio.google.com/apikey", note: "cloud.keys.gemini" },
  anthropic: { name: "Anthropic", url: "https://console.anthropic.com/settings/keys", note: "cloud.keys.anthropic" },
  openai: { name: "OpenAI", url: "https://platform.openai.com/api-keys", note: "cloud.keys.openai" },
  openrouter: { name: "OpenRouter", url: "https://openrouter.ai/keys", note: "cloud.keys.openrouter" },
};

/** The states the server gives a source (server/ai.ts), as keys; any other note is the server's own message. */
const SOURCE_NOTES: Record<string, string> = {
  "not running": "status.notRunning",
  "no key": "status.noKey",
  "not found": "status.notFound",
  "not reachable": "status.notReachable",
  "not answering": "status.notAnswering",
  "the key was refused": "status.keyRefused",
  "running, no models yet": "status.noModels",
};
/** Strata's state in the list of local models: what it's doing, as its own page and the model menu say it (one look
 *  for all of them, useStrataNow), not how many models it has. */
function StrataLinkState() {
  const now = useStrataNow(true);
  if (!now) return <span className="state">{i18n.t("settings:status.notChecked")}</span>;
  const said = stateWords(now);
  return <span className={`state ${said.tone}`}>{said.text}</span>;
}

function Status({ s }: { s?: Source }) {
  const { t } = useTranslation("settings");
  if (!s) return <span className="state">{t("status.notChecked")}</span>;
  if (s.models) return <span className="state up">{t("status.models", { count: s.models })}</span>;
  const said = SOURCE_NOTES[s.note];
  return (
    <span className={`state${s.note === "not running" || s.note === "no key" ? "" : " down"}`}>
      {said ? t(said) : s.note || t("status.nothingFound")}
    </span>
  );
}

/** The note beside the title: saving, saved (these two as codes, so they follow the language), or what went wrong. */
const SAVING = "\u0001saving",
  SAVED = "\u0001saved";

type Draft = ServerView & { apiKey?: string };
interface Props {
  at: SettingsAt;
  settings: SettingsView;
  models: ModelList;
  apps: AppInfo[];
  onSaved: (s: SettingsView) => void;
  onModels: () => void;
  onRestarted: (id: string) => void;
  onTheme: (t: Theme) => void;
  onClose: () => void;
}

export function Settings({ at, settings, models, apps, onSaved, onModels, onRestarted, onTheme, onClose }: Props) {
  const { t } = useTranslation("settings");
  const dialog = useRef<HTMLDialogElement>(null);
  const [place, setPlace] = useState<Place>(at.place);
  const [local, setLocal] = useState<Local>(at.local || "");
  // (Which page is open, for what a turn tells the model of where the person is: appViews.ts.)
  useEffect(() => {
    setOverlays({ settings: PLACES.find((p) => p.id === place)?.name || place });
  }, [place]);
  useEffect(() => () => setOverlays({ settings: "" }), []);
  const [find, setFind] = useState("");
  /** Saving, saved, or what went wrong: beside the title. */
  const [note, setNoteRaw] = useState("");
  /** The places' own notes: "Saved" and "Saving…" (as they say it, or in the language shown) become the codes. */
  const setNote = useCallback(
    (s: string) =>
      setNoteRaw(
        s === "Saved" || s === i18n.t("common:actions.saved")
          ? SAVED
          : s === "Saving…" || s === i18n.t("settings:head.saving")
            ? SAVING
            : s,
      ),
    [],
  );
  const brand = settings.theme.brand;
  const source = (id: string) => models.sources.find((s) => s.id === id);
  const body = useRef<HTMLDivElement>(null);
  const go = (to: SettingsAt) => {
    setPlace(to.place);
    setLocal(to.local || "");
    setFind("");
    body.current?.scrollTo(0, 0);
  };

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  // ---- Saving: each change goes out by itself, typed text a moment after the last key. ----
  const [ai, setAi] = useState({
    ollamaUrl: settings.ai.ollamaUrl,
    strataUrl: settings.ai.strataUrl,
    autoStart: settings.ai.autoStart,
    strataCtx: settings.ai.strataCtx,
    strataEffort: settings.ai.strataEffort,
    codeEffort: settings.ai.codeEffort,
    strataIdle: settings.ai.strataIdle,
    strataRate: settings.ai.strataRate,
    findLocal: settings.ai.findLocal,
    defaultModel: settings.ai.defaultModel,
    numCtx: settings.ai.numCtx,
    localHelpers: settings.ai.localHelpers,
    instructions: settings.ai.instructions,
  });
  const [suggesting, setSuggesting] = useState(suggestOn);
  const waiting = useRef<Record<string, unknown>>({}),
    timer = useRef(0),
    saved = useRef(onSaved);
  saved.current = onSaved;
  const send = useCallback(async (patch: Record<string, unknown>) => {
    setNoteRaw(SAVING);
    try {
      const s = await put<SettingsView>("/api/settings", { ai: patch });
      saved.current(s);
      setNoteRaw(SAVED);
      return s;
    } catch (e) {
      setNoteRaw((e as Error).message);
      return null;
    }
  }, []);
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const patch = waiting.current;
    waiting.current = {};
    if (Object.keys(patch).length) void send(patch);
  }, [send]);
  /** A setting changed: shown at once, saved now (a switch, a menu) or shortly (typing). */
  // (A context that isn't one of the buttons was typed: it shows in the field.)
  const [ownCtx, setOwnCtx] = useState(() =>
    CTX_SIZES.includes(settings.ai.strataCtx) ? "" : String(Math.round(settings.ai.strataCtx / 1024)),
  );
  // (A speed limit that isn't one of the buttons was typed: it shows in the field.)
  const [ownRate, setOwnRate] = useState(() =>
    RATES.includes(settings.ai.strataRate) ? "" : String(settings.ai.strataRate),
  );
  const change = (patch: Partial<typeof ai>, typing = false) => {
    setAi((a) => ({ ...a, ...patch }));
    Object.assign(waiting.current, patch);
    clearTimeout(timer.current);
    if (typing) timer.current = window.setTimeout(flush, 600);
    else flush();
  };
  // (Closing with something typed and not yet sent: it's sent then.)
  useEffect(() => flush, [flush]);
  useEffect(() => {
    if (note !== SAVED) return;
    const t = setTimeout(() => setNoteRaw(""), 2500);
    return () => clearTimeout(t);
  }, [note]);

  // ---- Keys and servers ----
  const [keys, setKeys] = useState<Partial<Record<CloudId, string>>>({});
  const saveKey = async (id: CloudId, value: string) => {
    if (await send({ keys: { [id]: value } })) setKeys(({ [id]: _gone, ...rest }) => rest);
  };
  /** The server being written or changed (null: none); a new one has no saved twin yet. */
  const [draft, setDraft] = useState<Draft | null>(null);
  const servers = settings.ai.servers;
  const saveServers = async (list: Draft[]) => {
    if (await send({ servers: list })) setDraft(null);
  };

  const found = models.sources.filter((s) => s.group === "local" && s.id !== "ollama" && s.id !== "strata");
  const placeName = (id: Place) => t(PLACES.find((p) => p.id === id)!.label);
  const hits = useMemo(() => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return null;
    const en = i18n.getFixedT("en", "settings");
    return INDEX.filter((x) => {
      const place = PLACES.find((p) => p.id === x.at.place)!;
      const text =
        `${t(x.label)} ${t(x.words)} ${t(place.label)} ${en(x.label)} ${en(x.words)} ${en(place.label)}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [find, t]);
  const here = PLACES.find((p) => p.id === place)!;
  const LOCAL_NAMES: Record<Exclude<Local, "">, string> = {
    ollama: "Ollama",
    strata: "Strata",
    other: t("local.other.name"),
    network: t("network.name"),
    games: t("gameMode.name"),
  };
  const machines = servers.filter(onNetwork),
    answering = machines.filter((m) => source(m.id)?.models);
  const noteText = note === SAVED ? t("common:actions.saved") : note === SAVING ? t("head.saving") : note;
  const strataModel = settings.ai.strataModel ? settings.ai.strataModel.split("/")[1] : "";

  return (
    <dialog
      ref={dialog}
      className="dialog settings"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current?.close();
      }}
    >
      <div className="set-win">
        <nav className="app-nav set-nav">
          <label className="set-find">
            <Search />
            <input
              value={find}
              onChange={(e) => setFind(e.target.value)}
              placeholder={t("find.placeholder")}
              aria-label={t("find.placeholder")}
            />
          </label>
          {hits ? (
            <>
              {hits.map((x) => (
                <button key={x.id} className="app-place set-hit" onClick={() => go(x.at)}>
                  <span>
                    <b>{t(x.label)}</b>
                    <small>{placeName(x.at.place)}</small>
                  </span>
                </button>
              ))}
              {!hits.length && <span className="set-none">{t("find.empty")}</span>}
            </>
          ) : (
            PLACES.map((p, i) => (
              <span key={p.id} style={{ display: "contents" }}>
                {(i === 0 || PLACES[i - 1].group !== p.group) && <span className="menu-head">{t(p.group)}</span>}
                <button
                  className={`app-place${place === p.id ? " on" : ""}`}
                  title={t(p.about, { brand })}
                  onClick={() => go({ place: p.id })}
                >
                  <p.icon />
                  <span>{t(p.label)}</span>
                </button>
              </span>
            ))
          )}
        </nav>
        <div className="set-main">
          <div className="dialog-head set-head">
            {place === "local" && local ? (
              <h3>
                <button className="icon-btn" title={t("common:actions.back")} onClick={() => go({ place: "local" })}>
                  <ArrowLeft />
                </button>
                <button className="set-crumb" onClick={() => go({ place: "local" })}>
                  {placeName("local")}
                </button>
                <ChevronRight className="set-sep" />
                {LOCAL_NAMES[local]}
              </h3>
            ) : (
              <h3>{t(here.label)}</h3>
            )}
            {note && (
              <span className={`set-note${note === SAVED || note === SAVING ? "" : " warn"}`}>
                {note === SAVED && <Check />}
                {noteText}
              </span>
            )}
            {place === "local" && (
              <button className="icon-btn" title={t("head.refreshModels")} onClick={onModels}>
                <RefreshCw />
              </button>
            )}
            <button
              className="icon-btn"
              title={t("common:actions.closeEscTip")}
              onClick={() => dialog.current?.close()}
            >
              <X />
            </button>
          </div>
          <div className="set-body" ref={body}>
            {place === "local" && !local && (
              <>
                <p className="lead">{t("local.lead")}</p>
                <div className="box links">
                  <button className="set-link" onClick={() => go({ place: "local", local: "ollama" })}>
                    <b>Ollama</b>
                    <Status s={source("ollama")} />
                    <small>{t("local.ollama.about")}</small>
                    <ChevronRight />
                  </button>
                  <button className="set-link" onClick={() => go({ place: "local", local: "strata" })}>
                    <b>Strata</b>
                    <StrataLinkState />
                    <small>{t("local.strata.about")}</small>
                    <ChevronRight />
                  </button>
                  <button className="set-link" onClick={() => go({ place: "local", local: "other" })}>
                    <b>{t("local.other.name")}</b>
                    <span className="state">
                      {ai.findLocal
                        ? t("local.other.found", { count: found.filter((s) => s.models).length })
                        : t("local.other.off")}
                    </span>
                    <small>{t("local.other.about")}</small>
                    <ChevronRight />
                  </button>
                  <button className="set-link" onClick={() => go({ place: "local", local: "network" })}>
                    <b>{t("network.name")}</b>
                    <span className={`state${machines.length && answering.length === machines.length ? " up" : ""}`}>
                      {machines.length
                        ? t("network.answering", { count: machines.length, n: formatNumber(answering.length) })
                        : t("network.noneYet")}
                    </span>
                    <small>{t("network.about")}</small>
                    <ChevronRight />
                  </button>
                  <button className="set-link" onClick={() => go({ place: "local", local: "games" })}>
                    <b>{t("gameMode.name")}</b>
                    <span className={`state${settings.games.on ? " up" : ""}`}>
                      {settings.games.on ? t("gameMode.isOn") : t("gameMode.isOff")}
                    </span>
                    <small>{t("gameMode.about")}</small>
                    <ChevronRight />
                  </button>
                </div>
              </>
            )}

            {place === "local" && local === "ollama" && (
              <OllamaPanel onChanged={onModels}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={ai.autoStart.ollama}
                    onChange={(e) => change({ autoStart: { ...ai.autoStart, ollama: e.target.checked } })}
                  />{" "}
                  {t("local.ollama.autoStart")}
                </label>
                <details className="fold">
                  <summary>{t("local.customAddress")}</summary>
                  <label className="field">
                    {t("local.ollama.address")}
                    <input
                      value={ai.ollamaUrl}
                      onChange={(e) => change({ ollamaUrl: e.target.value }, true)}
                      placeholder="http://127.0.0.1:11434"
                      spellCheck={false}
                    />
                  </label>
                </details>
              </OllamaPanel>
            )}

            {place === "local" && local === "strata" && (
              <StrataPanel onChanged={onModels} idle={ai.strataIdle}>
                {/* Each row: what it is (its explanation in the tooltip) and the choice. */}
                <div
                  className="set-row"
                  title={
                    strataModel
                      ? t("local.strata.autoStartModelHint", { model: strataModel })
                      : t("local.strata.autoStartHint")
                  }
                >
                  <span>{t("local.strata.autoStart")}</span>
                  <input
                    type="checkbox"
                    aria-label={t("local.strata.autoStart")}
                    checked={ai.autoStart.strata}
                    onChange={(e) => change({ autoStart: { ...ai.autoStart, strata: e.target.checked } })}
                  />
                </div>
                <div className="set-row">
                  <span title={`${t("local.strata.contextTip")} ${t("local.strata.nextStart")}`}>
                    {t("local.strata.context")}
                  </span>
                  <span className="set-pick">
                    <div className="seg">
                      {CTX_SIZES.map((n) => (
                        <button
                          key={n}
                          className={ai.strataCtx === n && !ownCtx ? "on" : ""}
                          onClick={() => {
                            setOwnCtx("");
                            change({ strataCtx: n });
                          }}
                        >
                          {kTokens(n)}
                        </button>
                      ))}
                    </div>
                    <label className={`set-own${ownCtx ? " on" : ""}`} title={t("local.strata.ownContextTip")}>
                      <input
                        value={ownCtx}
                        inputMode="numeric"
                        placeholder={t("local.strata.ownContextPlaceholder")}
                        aria-label={t("local.strata.ownContextAria")}
                        onChange={(e) => {
                          const v = e.target.value.replace(/[^\d]/g, "").slice(0, 4);
                          setOwnCtx(v);
                          const k = Number(v);
                          if (k >= 4 && k <= 8192) change({ strataCtx: k * 1024 }, true);
                        }}
                      />
                      k
                    </label>
                  </span>
                </div>
                <ContextPlan context={ai.strataCtx} />
                <div className="set-row">
                  <span title={`${t("local.strata.thinkingTip")} ${t("local.strata.thinkingNow")}`}>
                    {t("local.strata.thinking")}
                  </span>
                  <div className="seg">
                    {(
                      [
                        ["off", "local.strata.thinkingOptions.off"],
                        ["low", "local.strata.thinkingOptions.low"],
                        ["high", "local.strata.thinkingOptions.high"],
                        ["xhigh", "local.strata.thinkingOptions.xhigh"],
                      ] as const
                    ).map(([v, label]) => (
                      <button
                        key={v}
                        className={ai.strataEffort === v ? "on" : ""}
                        onClick={() => change({ strataEffort: v })}
                      >
                        {t(label)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="set-row">
                  <span title={t("local.strata.thinkingNow")}>{t("local.strata.thinkingCode")}</span>
                  <div className="seg">
                    {(
                      [
                        ["low", "local.strata.thinkingOptions.low"],
                        ["high", "local.strata.thinkingOptions.high"],
                        ["xhigh", "local.strata.thinkingOptions.xhigh"],
                      ] as const
                    ).map(([v, label]) => (
                      <button
                        key={v}
                        className={ai.codeEffort === v ? "on" : ""}
                        onClick={() => change({ codeEffort: v })}
                      >
                        {t(label)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="set-row">
                  <span
                    title={`${t("local.strata.keepTip")} ${ai.strataIdle ? t("local.strata.keepIdle") : t("local.strata.keepAlways")}`}
                  >
                    {t("local.strata.keep")}
                  </span>
                  <div className="seg">
                    {(
                      [
                        [15, "local.strata.keepOptions.min15"],
                        [60, "local.strata.keepOptions.h1"],
                        [240, "local.strata.keepOptions.h4"],
                        [0, "local.strata.keepOptions.always"],
                      ] as const
                    ).map(([n, label]) => (
                      <button
                        key={n}
                        className={ai.strataIdle === n ? "on" : ""}
                        onClick={() => change({ strataIdle: n })}
                      >
                        {t(label)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="set-row">
                  <span title={`${t("local.strata.speedTip")} ${t("local.strata.speedNow")}`}>
                    {t("local.strata.speed")}
                  </span>
                  <span className="set-pick">
                    <div className="seg">
                      {RATES.map((n) => (
                        <button
                          key={n}
                          className={ai.strataRate === n && !ownRate ? "on" : ""}
                          onClick={() => {
                            setOwnRate("");
                            change({ strataRate: n });
                          }}
                        >
                          {n ? `${formatNumber(n)} MB/s` : t("local.strata.speedOptions.none")}
                        </button>
                      ))}
                    </div>
                    <label className={`set-own${ownRate ? " on" : ""}`} title={t("local.strata.speedOwnTip")}>
                      <input
                        value={ownRate}
                        inputMode="decimal"
                        placeholder={t("local.strata.ownContextPlaceholder")}
                        aria-label={t("local.strata.speedOwnAria")}
                        onChange={(e) => {
                          const v = e.target.value
                            .replace(/[^\d.,]/g, "")
                            .replace(",", ".")
                            .slice(0, 6);
                          setOwnRate(v);
                          const n = Number(v);
                          if (n >= 0.1 && n <= 10000) change({ strataRate: n }, true);
                        }}
                      />
                      MB/s
                    </label>
                  </span>
                </div>
                <details className="fold set-more">
                  <summary>{t("local.strata.advanced")}</summary>
                  <label className="field">
                    {t("local.strata.address")}
                    <input
                      value={ai.strataUrl}
                      onChange={(e) => change({ strataUrl: e.target.value }, true)}
                      placeholder="http://127.0.0.1:8080"
                      spellCheck={false}
                    />
                  </label>
                </details>
              </StrataPanel>
            )}

            {place === "local" && local === "network" && (
              <NetworkPanel
                servers={servers}
                sources={models.sources}
                save={async (list) => {
                  const ok = !!(await send({ servers: list }));
                  if (ok) onModels();
                  return ok;
                }}
              />
            )}

            {place === "local" && local === "games" && (
              <GamesPanel games={settings.games} onSaved={onSaved} onNote={setNote} />
            )}

            {place === "local" && local === "other" && (
              <>
                <p className="lead">{t("local.other.lead")}</p>
                <div className="box">
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={ai.findLocal}
                      onChange={(e) => change({ findLocal: e.target.checked })}
                    />{" "}
                    {t("local.other.look")}
                  </label>
                  {ai.findLocal && (
                    <div className="rows">
                      {found
                        .filter((s) => s.note !== "not running")
                        .map((s) => (
                          <div className="src" key={s.id}>
                            <b>{s.name}</b>
                            <Status s={s} />
                            <small>{s.url.replace(/\/v1$/, "")}</small>
                          </div>
                        ))}
                      {!found.some((s) => s.note !== "not running") && (
                        <div className="src">
                          <span className="muted">{t("local.other.none")}</span>
                        </div>
                      )}
                    </div>
                  )}
                  {ai.findLocal && found.some((s) => s.note === "not running") && (
                    <span className="muted small">
                      {t("local.other.notRunning", {
                        names: formatList(found.filter((s) => s.note === "not running").map((s) => s.name)),
                      })}
                    </span>
                  )}
                </div>
              </>
            )}

            {place === "cloud" && (
              <>
                <h2>Claude Code</h2>
                <div className="box">
                  <div className="box-head">
                    <b>{t("cloud.plan")}</b>
                    <Status
                      s={
                        source("claude-code") || {
                          id: "claude-code",
                          name: "Claude Code",
                          group: "cloud",
                          url: "",
                          models: 0,
                          note: "not found",
                        }
                      }
                    />
                  </div>
                  <span className="muted">{source("claude-code") ? t("cloud.planFound") : t("cloud.planMissing")}</span>
                </div>

                <h2>{t("cloud.keys.title")}</h2>
                <div className="box">
                  <div className="rows">
                    {CLOUD_IDS.map((id) => {
                      const c = CLOUD[id],
                        has = settings.ai.keys[id]?.set,
                        typed = keys[id] ?? "";
                      return (
                        <div className="key-row" key={id}>
                          <div>
                            <b>{c.name}</b>{" "}
                            <a className="link-btn" href={c.url} target="_blank" rel="noreferrer">
                              {t("cloud.keys.get")} <ExternalLink />
                            </a>
                            <small>{t(c.note)}</small>
                          </div>
                          <input
                            type="password"
                            autoComplete="off"
                            value={typed}
                            onChange={(e) => setKeys({ ...keys, [id]: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && typed.trim()) saveKey(id, typed.trim());
                            }}
                            placeholder={
                              has
                                ? t("cloud.keys.savedPlaceholder", { hint: settings.ai.keys[id].hint.slice(1) })
                                : t("cloud.keys.pastePlaceholder")
                            }
                            aria-label={t("cloud.keys.aria", { name: c.name })}
                          />
                          <span className="row end">
                            {typed.trim() ? (
                              <button className="btn primary small" onClick={() => saveKey(id, typed.trim())}>
                                {t("common:actions.save")}
                              </button>
                            ) : (
                              <Status
                                s={
                                  has
                                    ? source(id)
                                    : { id, name: c.name, group: "cloud", url: "", models: 0, note: "no key" }
                                }
                              />
                            )}
                            {has && !typed.trim() && (
                              <button
                                className="icon-btn"
                                title={t("cloud.keys.removeTip", { name: c.name })}
                                onClick={() => saveKey(id, "")}
                              >
                                <Trash2 />
                              </button>
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <span className="muted small">{t("cloud.keys.hint")}</span>
                </div>

                <h2>{t("cloud.servers.title")}</h2>
                <div className="box">
                  <span className="muted">{t("cloud.servers.about")}</span>
                  {servers.some((p) => !onNetwork(p)) && (
                    <div className="rows">
                      {servers
                        .filter((p) => !onNetwork(p))
                        .map((p) =>
                          draft?.id === p.id ? null : (
                            <div className="src" key={p.id}>
                              <b>{p.name || p.baseUrl}</b>
                              <span className="row">
                                <Status s={source(p.id)} />
                                <button
                                  className="icon-btn"
                                  title={
                                    p.name
                                      ? t("cloud.servers.editTip", { name: p.name })
                                      : t("cloud.servers.editServerTip")
                                  }
                                  onClick={() => setDraft({ ...p })}
                                >
                                  <Pencil />
                                </button>
                                <button
                                  className="icon-btn"
                                  title={
                                    p.name
                                      ? t("cloud.servers.removeTip", { name: p.name })
                                      : t("cloud.servers.removeServerTip")
                                  }
                                  onClick={() => saveServers(servers.filter((x) => x.id !== p.id))}
                                >
                                  <Trash2 />
                                </button>
                              </span>
                              <small>
                                {p.keyHint
                                  ? t("cloud.servers.withKey", { url: p.baseUrl, hint: p.keyHint })
                                  : p.baseUrl}
                              </small>
                            </div>
                          ),
                        )}
                    </div>
                  )}
                  {draft ? (
                    <form
                      className="box inset"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (draft.baseUrl.trim())
                          saveServers(
                            servers.some((x) => x.id === draft.id)
                              ? servers.map((x) => (x.id === draft.id ? draft : x))
                              : [...servers, draft],
                          );
                      }}
                    >
                      <div className="grid3">
                        <label className="field">
                          {t("cloud.servers.name")}
                          <input
                            autoFocus
                            value={draft.name}
                            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                          />
                        </label>
                        <label className="field">
                          {t("cloud.servers.key")}
                          <input
                            type="password"
                            autoComplete="off"
                            value={draft.apiKey ?? ""}
                            onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                            placeholder={
                              draft.keyHint
                                ? t("cloud.servers.keySavedPlaceholder", { hint: draft.keyHint })
                                : t("cloud.servers.keyPlaceholder")
                            }
                          />
                        </label>
                        <label className="field">
                          {t("cloud.servers.address")}
                          <input
                            value={draft.baseUrl}
                            onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                            placeholder="https://gateway.example.com/v1"
                            spellCheck={false}
                          />
                        </label>
                      </div>
                      {keyInTheOpen(draft.baseUrl, !!(draft.apiKey?.trim() || draft.keyHint)) && (
                        <span className="warn small">
                          <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {t("network.keyInTheOpen")}
                        </span>
                      )}
                      <div className="row">
                        <button className="btn primary small" disabled={!draft.baseUrl.trim()}>
                          {t("common:actions.save")}
                        </button>
                        <button type="button" className="btn small" onClick={() => setDraft(null)}>
                          {t("common:actions.cancel")}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="row">
                      <button
                        className="btn small"
                        onClick={() =>
                          setDraft({ id: `s${Date.now().toString(36)}`, name: "", baseUrl: "", keyHint: "" })
                        }
                      >
                        <Plus /> {t("cloud.servers.add")}
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}

            {place === "usage" && (
              <>
                <p className="lead">{t("places.usage.about")}</p>
                <div className="box">
                  <LimitsPanel brand={brand} />
                </div>
              </>
            )}

            {place === "chat" && (
              <>
                <p className="lead">{t("chat.lead", { brand })}</p>
                <div className="box">
                  <div className="grid2">
                    <label className="field">
                      {t("chat.defaultModel")}
                      <select value={ai.defaultModel} onChange={(e) => change({ defaultModel: e.target.value })}>
                        <option value="">{t("chat.firstWithTools")}</option>
                        {models.models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.provider})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field" title={t("chat.helpersTip")}>
                      {t("chat.helpers")}
                      <select
                        value={ai.localHelpers}
                        onChange={(e) => change({ localHelpers: Number(e.target.value) })}
                      >
                        {[1, 2, 3, 4, 6, 8].map((n) => (
                          <option key={n} value={n}>
                            {n === 1 ? t("chat.isDefault", { value: formatNumber(1) }) : formatNumber(n)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      {t("chat.ollamaContext")}
                      <select value={ai.numCtx} onChange={(e) => change({ numCtx: Number(e.target.value) })}>
                        {[4096, 8192, 16384, 32768, 65536, 131072].map((n) => (
                          <option key={n} value={n}>
                            {n === 16384 ? t("chat.isDefault", { value: formatNumber(n) }) : formatNumber(n)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={suggesting}
                      onChange={(e) => {
                        setSuggestOn(e.target.checked);
                        setSuggesting(e.target.checked);
                      }}
                    />
                    <span>
                      {t("chat.suggest")} <span className="muted">{t("chat.suggestHint")}</span>
                    </span>
                  </label>
                  <label className="field">
                    {t("chat.instructions")}
                    <textarea
                      rows={5}
                      value={ai.instructions}
                      onChange={(e) => change({ instructions: e.target.value }, true)}
                      placeholder={t("chat.instructionsPlaceholder")}
                    />
                  </label>
                  <ChatAlertsSetting onNote={setNote} />
                </div>
              </>
            )}

            {place === "search" && (
              <>
                <p className="lead">{t("search.lead")}</p>
                <div className="box">
                  <SearxngPanel brand={brand} />
                  <details className="fold">
                    <summary>{t("search.what")}</summary>
                    <span className="muted">{t("search.whatText", { brand })}</span>
                  </details>
                </div>
              </>
            )}

            {place === "voice" && (
              <>
                <h2>{t("voice.input")}</h2>
                <VoiceSettings brand={brand} />
                <h2>{t("voice.readAloud")}</h2>
                <SpeechSettings />
              </>
            )}
            {place === "talk" && <TalkSettings onNote={setNote} />}

            {place === "apps" && (
              <AppsTab brand={brand} apps={apps} entries={settings.apps} onSaved={onSaved} onRestarted={onRestarted} />
            )}
            {place === "skills" && <SkillsTab brand={brand} onChanged={() => saved.current(settings)} />}
            {place === "accounts" && <AccountsTab brand={brand} apps={apps} />}
            {place === "editor" && (
              <>
                <p className="lead">{t("places.editor.about")}</p>
                <h2>{t("editor.saving")}</h2>
                <SaveSettings />
                <h2>{t("editor.breadcrumbs")}</h2>
                <BreadcrumbsSetting />
                <h2>{t("editor.colours")}</h2>
                <CodeThemeSettings />
                <h2>{t("editor.suggestions")}</h2>
                <AiSettings />
                <h2>{t("editor.sourceControl")}</h2>
                <GitSettings defaultModel={settings.ai.defaultModel} />
                <h2>{t("editor.snippets")}</h2>
                <SnippetSettings />
              </>
            )}
            {place === "keys" && <KeysTab />}
            {place === "lsp" && <LspTab />}
            {place === "phone" && <PhoneSettings onNote={setNote} />}
            {place === "sharing" && <SharingSettings onNote={setNote} />}
            {place === "maps" && <MapsSettings />}
            {place === "start" && (
              <StartSetting brand={brand} start={settings.start} apps={apps} onSaved={onSaved} onNote={setNote} />
            )}
            {place === "language" && <LanguageSetting />}
            {place === "theme" && <ThemePage theme={settings.theme} onChange={onTheme} />}
            {place === "updates" && <UpdatesPage brand={brand} />}
          </div>
        </div>
      </div>
    </dialog>
  );
}
