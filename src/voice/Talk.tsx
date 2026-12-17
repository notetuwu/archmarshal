// Conversation mode: talking with a chat while it has the work done in the background. A switch in the message box
// (`AudioLines`, beside the microphone) or "Talk with this chat" in the palette turns it on for the chat. Then:
//   - "Listen all the time" (Settings → Conversation mode, on by default): the microphone stays open (listen.ts). It
//     hears when the person starts and stops talking, and what they said is sent when they've paused: sooner after a
//     whole sentence, later after a fragment or a trailing "and". More said before the answer has begun goes into the
//     same message (the turn is stopped and the message said again, longer). Off: push to talk, as for dictation
//     (click the microphone, or hold Ctrl+Space).
//   - The reply is the chat's answer as always, spoken sentence by sentence as it's written (talkSpeech.ts), and drawn
//     in step with the voice (pace.ts): its words show as they're said. A sentence written before a tool is said once.
//     Talking over it holds it at once, and once
//     the recogniser has words that aren't the reply's own, stops it, and stops the reply being written (the
//     conversation's turn only: its tasks go on). A cough or a knock only holds it for a moment. "Don't listen while it
//     speaks" is for open speakers that the echo canceller can't keep out: then it's stopped by Stop or Ctrl+Space.
//   - The chat's turns are answered by the conversation model (Settings; the chat's own by default), told to speak
//     briefly and to hand the work to background tasks run by the chat's model (server/talk.ts).
//   - When a task finishes, fails, asks something or wants an OK, the conversation is told at a quiet moment (not
//     while the person talks, nor while a reply is written or spoken), and says so.
// One conversation at a time holds the microphone and speaks (in this page, and across the page's tabs): turning it
// on in a second chat pauses the first, whose bar offers to take it back.
// A quiet bar over the message box says what it's doing, lists the tasks, has Stop, Mute and Leave.
// Out of sight the conversation goes on: the person goes to an app, Mail, a project or another chat, and it keeps
// listening, sending and speaking from where it is (its chat stays loaded behind the other views, App.tsx), shown in the
// island at the top (ChatIsland.tsx, from `useConversation`). It takes them places from there too (go_to, an app's
// tool that shows its page). When its chat can't stay (deleted, its tab closed), it ends, and the island says so.
import { askConfirm } from "../Ask";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  AudioLines,
  Check,
  ChevronDown,
  CircleHelp,
  LoaderCircle,
  Mic,
  MicOff,
  Plus,
  ShieldQuestion,
  Square,
  Trash2,
  TriangleAlert,
  Volume2,
  X,
} from "lucide-react";
import type { ChatMessage, ModelList } from "../../shared/types";
import {
  ADDRESS_MOST,
  MANNERS,
  NAME_MOST,
  OWN_COUNT,
  OWN_MOST,
  sampleOf,
  type MannerPreset,
  type MannerTurn,
} from "../../shared/manner";
import type { ChatRun } from "../../shared/projects";
import { api, post } from "../api";
import { shortModel } from "../modelName";
import { Projects } from "../projects/runs";
import { ModelPick } from "../code/settings/AiSettings";
import {
  isSpeaking,
  onSpeaking,
  pauseSpeaking,
  resumeSpeaking,
  speak,
  speakable,
  speakLines,
  stopSpeaking,
  voiceIsReal,
  voiceReady,
} from "./talkSpeech";
import { Pace, segsOf, type Seg } from "./pace";
import { languageOf } from "../../shared/sayable";
import { Listener, noWords, talkLog, type Hearing } from "./listen";
import { tidy } from "./tidy";
import { joinSaid } from "../../shared/voicetext";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import "../code/css/inlineai.css";

// ---- What the person chose (Settings → Conversation mode), kept in the browser -------------------------------------
export interface TalkPrefs {
  /** The model that talks; "" for the chat's own. */
  model: string;
  /** The microphone stays open while the mode is on (off: push to talk). */
  always: boolean;
  /** While a reply is spoken, nothing is listened to (open speakers the echo canceller can't keep out). */
  deaf: boolean;
  /** The manner it speaks in (shared/manner.ts): a preset's id, or "own:<id>" for one of the person's own. */
  manner: string;
  /** How it addresses the person ("sir", a name; "" for nothing). Every manner uses it. */
  address: string;
  /** The person's own manners. */
  own: OwnManner[];
  /** What's said is sent without its "um"s and words said twice (tidy.ts). */
  tidy: boolean;
  /** The model thinks before it answers (off: it's told not to, and what it thinks is left out of the chat). */
  think: boolean;
  /** How long a pause sends what was said. */
  wait: Wait;
  /** How much of the conversation the model keeps in mind, in thousands of tokens (0: as much as any chat). */
  keeps: number;
}
/** What there is to pick for it. */
export const KEEPS = [8, 16, 32, 0];
export interface OwnManner {
  id: string;
  name: string;
  text: string;
}
const KEY = "portal-talk";
const cleanOwn = (v: unknown): OwnManner[] =>
  (Array.isArray(v) ? v : [])
    .filter((m) => m && typeof m.id === "string" && typeof m.name === "string" && typeof m.text === "string")
    .slice(0, OWN_COUNT)
    .map((m) => ({ id: m.id.slice(0, 40), name: m.name.slice(0, NAME_MOST), text: m.text.slice(0, OWN_MOST) }));
export type Wait = "quick" | "normal" | "patient";
/** The waits: its name, what it means, and how far it stretches the listener's pauses (listen.ts, endAfter). */
export const WAITS: [Wait, string, string, number][] = [
  ["quick", "talkSettings.waitOptions.quick", "talkSettings.waitOptions.quickHint", 0.65],
  ["normal", "talkSettings.waitOptions.normal", "talkSettings.waitOptions.normalHint", 1],
  ["patient", "talkSettings.waitOptions.patient", "talkSettings.waitOptions.patientHint", 2],
];
const clean = (v: Partial<TalkPrefs> | null): TalkPrefs => {
  const own = cleanOwn(v?.own),
    m = typeof v?.manner === "string" ? v.manner : "";
  const manner = MANNERS.some((x) => x.id === m) || own.some((x) => `own:${x.id}` === m) ? m : "plain";
  return {
    model: typeof v?.model === "string" ? v.model : "",
    always: v?.always !== false,
    deaf: v?.deaf === true,
    tidy: v?.tidy !== false,
    think: v?.think !== false,
    keeps: KEEPS.includes(v?.keeps as number) ? v!.keeps! : 16,
    wait: WAITS.some((w) => w[0] === v?.wait) ? v!.wait! : "normal",
    manner,
    address: typeof v?.address === "string" ? v.address.slice(0, ADDRESS_MOST) : "",
    own,
  };
};
/** The person's own manner in use, if it's one of theirs. */
export const ownInUse = (p: TalkPrefs) => p.own.find((x) => `own:${x.id}` === p.manner);
/** The manner in use, by its name (a preset's, or the person's own). */
export const mannerName = (p: TalkPrefs) =>
  ownInUse(p)?.name || MANNERS.find((x) => x.id === p.manner)?.name || "Plain";
/** A preset's name, line and sample as the page shows them, by its id (shared/manner.ts keeps the English the model reads). */
const PRESET_KEYS: Record<string, { name: string; about: string; sample: string; sampleAddressed: string }> = {
  plain: {
    name: "manner.presets.plain.name",
    about: "manner.presets.plain.about",
    sample: "manner.presets.plain.sample",
    sampleAddressed: "manner.presets.plain.sampleAddressed",
  },
  butler: {
    name: "manner.presets.butler.name",
    about: "manner.presets.butler.about",
    sample: "manner.presets.butler.sample",
    sampleAddressed: "manner.presets.butler.sampleAddressed",
  },
  friendly: {
    name: "manner.presets.friendly.name",
    about: "manner.presets.friendly.about",
    sample: "manner.presets.friendly.sample",
    sampleAddressed: "manner.presets.friendly.sampleAddressed",
  },
  terse: {
    name: "manner.presets.terse.name",
    about: "manner.presets.terse.about",
    sample: "manner.presets.terse.sample",
    sampleAddressed: "manner.presets.terse.sampleAddressed",
  },
  teacher: {
    name: "manner.presets.teacher.name",
    about: "manner.presets.teacher.about",
    sample: "manner.presets.teacher.sample",
    sampleAddressed: "manner.presets.teacher.sampleAddressed",
  },
  wry: {
    name: "manner.presets.wry.name",
    about: "manner.presets.wry.about",
    sample: "manner.presets.wry.sample",
    sampleAddressed: "manner.presets.wry.sampleAddressed",
  },
};
const presetName = (m: MannerPreset) => (PRESET_KEYS[m.id] ? i18n.t(PRESET_KEYS[m.id].name, { ns: "voice" }) : m.name);
const presetAbout = (m: MannerPreset) =>
  PRESET_KEYS[m.id] ? i18n.t(PRESET_KEYS[m.id].about, { ns: "voice" }) : m.about;
/** What "Play sample" says, with how it addresses the person. */
const presetSample = (m: MannerPreset, address: string) =>
  !PRESET_KEYS[m.id]
    ? sampleOf(m, address)
    : address.trim()
      ? i18n.t(PRESET_KEYS[m.id].sampleAddressed, { ns: "voice", address: address.trim() })
      : i18n.t(PRESET_KEYS[m.id].sample, { ns: "voice" });
/** The manner in use, by its name as the page shows it. */
const shownMannerName = (p: TalkPrefs) => {
  const preset = MANNERS.find((x) => x.id === p.manner);
  return ownInUse(p)?.name || (preset ? presetName(preset) : i18n.t("voice:manner.presets.plain.name"));
};
/** What a turn tells the server of the manner (none: Plain, nobody addressed). */
const mannerTurn = (p: TalkPrefs): MannerTurn | undefined => {
  const own = ownInUse(p),
    address = p.address.trim();
  if (!own && p.manner === "plain" && !address) return undefined;
  return own
    ? { preset: "plain", own: own.text, name: own.name, ...(address ? { address } : {}) }
    : { preset: p.manner, ...(address ? { address } : {}) };
};
const readPrefs = () => {
  try {
    return clean(JSON.parse(localStorage.getItem(KEY) || "null"));
  } catch {
    return clean(null);
  }
};
let prefs = readPrefs();
const subs = new Set<() => void>();
export const talkPrefs = () => prefs;
export function setTalkPrefs(next: Partial<TalkPrefs>) {
  prefs = clean({ ...prefs, ...next });
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* storage blocked: kept for this page */
  }
  for (const f of subs) f();
}
export const useTalkPrefs = () =>
  useSyncExternalStore((f) => {
    subs.add(f);
    return () => {
      subs.delete(f);
    };
  }, talkPrefs);

// ---- The person's own manners ----
/** A name not taken by a preset or another of theirs ("Butler (mine)", "Butler (mine 2)"). */
function freeName(want: string, but = ""): string {
  const taken = (n: string) =>
    MANNERS.some((m) => m.name.toLowerCase() === n.toLowerCase()) ||
    prefs.own.some((m) => m.id !== but && m.name.toLowerCase() === n.toLowerCase());
  const base = want.trim().slice(0, NAME_MOST - 4) || i18n.t("voice:manner.defaultName");
  if (!taken(base)) return base;
  for (let i = 2; ; i++) if (!taken(`${base} ${i}`)) return `${base} ${i}`;
}
/** A new manner of their own, starting from the words of the one in use (or `text`), and used. Undefined: there are as
 *  many as can be kept. */
export function newOwnManner(text?: string): OwnManner | undefined {
  if (prefs.own.length >= OWN_COUNT) return undefined;
  const own = ownInUse(prefs),
    preset = MANNERS.find((m) => m.id === prefs.manner);
  const m: OwnManner = {
    id: Math.random().toString(36).slice(2, 10),
    name: freeName(
      own
        ? i18n.t("voice:manner.copyName", { name: own.name })
        : preset && preset.id !== "plain"
          ? i18n.t("voice:manner.ownName", { name: presetName(preset) })
          : i18n.t("voice:manner.defaultName"),
    ),
    text: (text ?? own?.text ?? preset?.text ?? "").slice(0, OWN_MOST),
  };
  setTalkPrefs({ own: [...prefs.own, m], manner: `own:${m.id}` });
  return m;
}
/** Changes one of their own. */
export function changeOwnManner(id: string, patch: Partial<Pick<OwnManner, "name" | "text">>) {
  setTalkPrefs({
    own: prefs.own.map((m) =>
      m.id !== id
        ? m
        : {
            ...m,
            ...(patch.text !== undefined ? { text: patch.text.slice(0, OWN_MOST) } : {}),
            ...(patch.name !== undefined ? { name: patch.name.slice(0, NAME_MOST) } : {}),
          },
    ),
  });
}
/** Deletes one of their own; the conversation goes back to Plain if it was in use. */
export function deleteOwnManner(id: string) {
  setTalkPrefs({
    own: prefs.own.filter((m) => m.id !== id),
    ...(prefs.manner === `own:${id}` ? { manner: "plain" } : {}),
  });
}
/** Picks a manner by its name or a preset's id (a chat's setting_change). */
export function pickManner(name: string) {
  const low = name.trim().toLowerCase(),
    preset = MANNERS.find((m) => m.id === low || m.name.toLowerCase() === low),
    own = prefs.own.find((m) => m.name.toLowerCase() === low);
  if (preset || own) setTalkPrefs({ manner: preset ? preset.id : `own:${own!.id}` });
}
/** The words of their own manner in use; with a preset in use, a manner of their own is made of them. */
export function setOwnWords(text: string) {
  const own = ownInUse(prefs);
  if (own) changeOwnManner(own.id, { text });
  else newOwnManner(text);
}

/** Settings → Conversation mode. */
export function TalkSettings({ onNote }: { onNote: (note: string) => void }) {
  const { t } = useTranslation("voice");
  const p = useTalkPrefs();
  const [models, setModels] = useState<ModelList | null>(null),
    [failed, setFailed] = useState("");
  useEffect(() => {
    api<ModelList>("/api/models").then(setModels, (e) => setFailed((e as Error).message));
  }, []);
  const picked = models?.models.find((m) => m.id === p.model);
  return (
    <>
      <p className="lead">{t("talkSettings.lead")}</p>
      <div className="box ai-set">
        <div className="ai-set-rows">
          <div className="ai-set-row">
            <span>{t("talkSettings.model")}</span>
            <ModelPick
              models={models}
              failed={failed}
              value={p.model}
              onChange={(model) => {
                setTalkPrefs({ model });
                onNote(t("common:actions.saved"));
              }}
              none={t("talkSettings.modelNone")}
              aria={(model) => (model ? t("talkSettings.modelAria", { model }) : t("talkSettings.modelAriaNone"))}
              about={t("talkSettings.modelAbout")}
            />
          </div>
        </div>
        {p.model && models && !picked && (
          <span className="ai-set-warn">
            <TriangleAlert />
            {t("talkSettings.modelGone")}
          </span>
        )}
        {picked?.starts && (
          <span className="ai-set-warn">
            <TriangleAlert />
            {t("talkSettings.modelStarts", { model: picked.name })}
          </span>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={p.always}
            onChange={(e) => {
              setTalkPrefs({ always: e.target.checked });
              onNote(t("common:actions.saved"));
            }}
          />{" "}
          {t("talkSettings.always")}
        </label>
        <span className="muted small">{t("talkSettings.alwaysHint")}</span>
        {p.always && (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={p.deaf}
                onChange={(e) => {
                  setTalkPrefs({ deaf: e.target.checked });
                  onNote(t("common:actions.saved"));
                }}
              />{" "}
              {t("talkSettings.deaf")}
            </label>
            <span className="muted small">{t("talkSettings.deafHint")}</span>
          </>
        )}
        {p.always && (
          <div className="ai-set-rows">
            <div className="ai-set-row">
              <span>{t("talkSettings.wait")}</span>
              <div className="seg" role="group" aria-label={t("talkSettings.wait")}>
                {WAITS.map(([w, n, about]) => (
                  <button
                    type="button"
                    key={w}
                    className={p.wait === w ? "on" : ""}
                    aria-pressed={p.wait === w}
                    title={t(about)}
                    onClick={() => {
                      setTalkPrefs({ wait: w });
                      onNote(t("common:actions.saved"));
                    }}
                  >
                    {t(n)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
        {p.always && (
          <span className="muted small">
            {t(WAITS.find((w) => w[0] === p.wait)?.[2] || "talkSettings.waitOptions.normalHint")}
          </span>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={p.tidy}
            onChange={(e) => {
              setTalkPrefs({ tidy: e.target.checked });
              onNote(t("common:actions.saved"));
            }}
          />{" "}
          {t("talkSettings.tidy")}
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={p.think}
            onChange={(e) => {
              setTalkPrefs({ think: e.target.checked });
              onNote(t("common:actions.saved"));
            }}
          />{" "}
          {t("talkSettings.think")}
        </label>
        <span className="muted small">{t("talkSettings.thinkHint")}</span>
        <div className="ai-set-rows">
          <div className="ai-set-row">
            <span>{t("talkSettings.keeps")}</span>
            <div className="seg" role="group" aria-label={t("talkSettings.keeps")}>
              {KEEPS.map((k) => (
                <button
                  type="button"
                  key={k}
                  className={p.keeps === k ? "on" : ""}
                  aria-pressed={p.keeps === k}
                  onClick={() => {
                    setTalkPrefs({ keeps: k });
                    onNote(t("common:actions.saved"));
                  }}
                >
                  {k ? t("talkSettings.keepsSize", { size: k }) : t("talkSettings.keepsAll")}
                </button>
              ))}
            </div>
          </div>
        </div>
        <span className="muted small">{t("talkSettings.keepsHint")}</span>
      </div>
      <h2>{t("manner.heading")}</h2>
      <MannerSettings onNote={onNote} />
    </>
  );
}

/** Settings → Conversation mode → Manner: how it speaks (a preset or one of the person's own), what it calls them, and
 *  their own manners' words. Saved as they're changed; typing shows "Saved" a moment after the last key. */
function MannerSettings({ onNote }: { onNote: (note: string) => void }) {
  const { t } = useTranslation("voice");
  const p = useTalkPrefs(),
    own = ownInUse(p),
    preset = MANNERS.find((m) => m.id === p.manner);
  const [voice, setVoice] = useState(false),
    [hearing, setHearing] = useState(false);
  useEffect(() => {
    void voiceReady().then(setVoice);
    return onSpeaking((on) => {
      if (!on) setHearing(false);
    });
  }, []);
  const typed = useRef(0);
  const saved = (now = false) => {
    window.clearTimeout(typed.current);
    if (now) onNote(t("common:actions.saved"));
    else typed.current = window.setTimeout(() => onNote(t("common:actions.saved")), 700);
  };
  const hear = (m: MannerPreset) => {
    if (hearing) {
      stopSpeaking();
      setHearing(false);
      return;
    }
    setHearing(true);
    void speak(presetSample(m, p.address), { interrupt: true }).finally(() => setHearing(false));
  };
  const name = own?.name.trim().toLowerCase();
  const taken =
    !!own &&
    (!name ||
      MANNERS.some((m) => m.name.toLowerCase() === name) ||
      p.own.some((m) => m.id !== own.id && m.name.trim().toLowerCase() === name));
  return (
    <div className="box ai-set">
      <span className="muted small">{t("manner.lead")}</span>
      <div className="ai-set-rows">
        <div className="ai-set-row">
          <span>{t("manner.label")}</span>
          <MannerPick
            p={p}
            voice={voice}
            onPick={(manner) => {
              setTalkPrefs({ manner });
              saved(true);
            }}
            onNew={() => {
              newOwnManner();
              saved(true);
            }}
          />
        </div>
        <div className="ai-set-row">
          <span>{t("manner.address")}</span>
          <input
            className="talk-callme"
            value={p.address}
            maxLength={ADDRESS_MOST}
            placeholder={t("manner.addressPlaceholder")}
            aria-label={t("manner.address")}
            onChange={(e) => {
              setTalkPrefs({ address: e.target.value });
              saved();
            }}
          />
        </div>
      </div>
      {!own && preset && (
        <div className="row">
          <span className="muted small grow">{presetAbout(preset)}</span>
          {voice && (
            <button type="button" className="link-btn" onClick={() => hear(preset)}>
              {hearing ? t("common:actions.stop") : t("manner.playSample")}
            </button>
          )}
          {p.own.length < OWN_COUNT && (
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                newOwnManner();
                saved(true);
              }}
            >
              {t("manner.customize")}
            </button>
          )}
        </div>
      )}
      {own && (
        <>
          <label className="field">
            {t("manner.name")}
            <input
              value={own.name}
              maxLength={NAME_MOST}
              onChange={(e) => {
                changeOwnManner(own.id, { name: e.target.value });
                saved();
              }}
            />
          </label>
          {taken && (
            <span className="ai-set-warn">
              <TriangleAlert />
              {own.name.trim() ? t("manner.nameTaken") : t("manner.nameEmpty")}
            </span>
          )}
          <label className="field">
            {t("manner.text")}
            <textarea
              rows={4}
              value={own.text}
              maxLength={OWN_MOST}
              placeholder={t("manner.textPlaceholder")}
              onChange={(e) => {
                changeOwnManner(own.id, { text: e.target.value });
                saved();
              }}
            />
          </label>
          <div className="row">
            <span className="muted small grow">{t("manner.charCount", { count: own.text.length, max: OWN_MOST })}</span>
            <button
              type="button"
              className="icon-btn"
              title={t("manner.deleteTip", { name: own.name })}
              onClick={async () => {
                if (
                  await askConfirm({
                    ask: t("manner.deleteConfirm", { name: own.name }),
                    ok: t("common:actions.delete"),
                    danger: true,
                  })
                ) {
                  deleteOwnManner(own.id);
                  saved(true);
                }
              }}
            >
              <Trash2 />
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** The manner, as the voices' menu is: the presets (each with Hear it), the person's own, and "Write your own". */
function MannerPick({
  p,
  voice,
  onPick,
  onNew,
}: {
  p: TalkPrefs;
  voice: boolean;
  onPick: (manner: string) => void;
  onNew: () => void;
}) {
  const { t } = useTranslation("voice");
  const [open, setOpen] = useState(false),
    [up, setUp] = useState(false),
    [hearing, setHearing] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      onSpeaking((on) => {
        if (!on) setHearing(null);
      }),
    [],
  );
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    // (Escape closes the menu, not the settings window it's in.)
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        setOpen(false);
        wrap.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !wrap.current) return;
    const menu = wrap.current.querySelector<HTMLElement>(".menu");
    if (!menu) return;
    const r = wrap.current.getBoundingClientRect(),
      box = (wrap.current.closest(".set-body") || document.documentElement).getBoundingClientRect();
    const above = r.top - box.top,
      below = box.bottom - r.bottom,
      upward = above > below;
    setUp(upward);
    menu.style.setProperty("--menu-room", `${Math.max((upward ? above : below) - 8, 120)}px`);
  }, [open]);
  const hear = (m: MannerPreset) => {
    if (hearing === m.id) {
      stopSpeaking();
      return;
    }
    setHearing(m.id);
    void speak(presetSample(m, p.address), { interrupt: true }).finally(() =>
      setHearing((h) => (h === m.id ? null : h)),
    );
  };
  const choose = (manner: string) => {
    onPick(manner);
    setOpen(false);
    wrap.current?.querySelector("button")?.focus();
  };
  const arrows = (e: ReactKeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [...(wrap.current?.querySelectorAll<HTMLElement>(".speech-voice-pick, .menu-item.foot") || [])];
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + items.length) % items.length].focus();
  };
  const item = (id: string, name: string, about: string, preset?: MannerPreset) => (
    <div key={id} className={`menu-item speech-voice${p.manner === id ? " on" : ""}`}>
      <button
        type="button"
        role="option"
        aria-selected={p.manner === id}
        className="speech-voice-pick"
        title={about}
        onClick={() => choose(id)}
      >
        <span className="grow">{name}</span>
        {p.manner === id ? <Check className="tick" /> : <span className="tick" />}
      </button>
      {preset && voice && (
        <button
          type="button"
          className="icon-btn"
          onClick={() => hear(preset)}
          title={hearing === id ? t("common:actions.stop") : t("manner.playSample")}
        >
          {hearing === id ? <Square /> : <Volume2 />}
        </button>
      )}
    </div>
  );
  return (
    <div className="menu-wrap ai-model-wrap" ref={wrap} onKeyDown={arrows}>
      <button
        type="button"
        className={`btn ai-model${open ? " open" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span>{shownMannerName(p)}</span>
        <ChevronDown />
      </button>
      {open && (
        <div className={`menu ${up ? "up" : "down"}`} role="listbox">
          <div className="menu-list">
            <div className="menu-head">
              <span>{t("manner.presetsHead")}</span>
            </div>
            {MANNERS.map((m) => item(m.id, presetName(m), presetAbout(m), m))}
            {p.own.length > 0 && (
              <div className="menu-head">
                <span>{t("manner.yoursHead")}</span>
              </div>
            )}
            {p.own.map((m) => item(`own:${m.id}`, m.name, m.text || t("manner.empty")))}
          </div>
          {p.own.length < OWN_COUNT && (
            <button
              type="button"
              className="menu-item foot"
              onClick={() => {
                onNew();
                setOpen(false);
              }}
            >
              <Plus />
              <span className="grow">{t("manner.newFrom", { name: shownMannerName(p) })}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ---- Who holds the microphone ---------------------------------------------------------------------------------------
/** The one conversation (a view of a chat) that listens and speaks; null: none. */
let holder: symbol | null = null;
const holders = new Set<() => void>();
/** Every view in conversation mode, and its chat (a chat shown twice hands over to its other view when one goes). */
const views = new Map<symbol, string | null>();
const tab = Math.random().toString(36).slice(2);
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("archmarshal-talk") : null;
function hold(me: symbol | null, tell = true) {
  if (holder === me) return;
  holder = me;
  for (const f of holders) f();
  // (Another tab's conversation lets go.)
  if (me && tell) channel?.postMessage({ claim: tab });
}
if (channel)
  channel.onmessage = (e) => {
    if (e.data?.claim && e.data.claim !== tab) hold(null, false);
  };
const useHolder = () =>
  useSyncExternalStore(
    (f) => {
      holders.add(f);
      return () => {
        holders.delete(f);
      };
    },
    () => holder,
  );

// ---- The conversation as the rest of the page sees it ---------------------------------------------------------------
/** The chats it's on in, for this page: a chat shown again (in a project's tile, after the Overview made it; back from
 *  another view) is still in it. */
const onIn = new Set<string>();
/** What the island shows of the conversation that holds the microphone (ChatIsland.tsx). */
export interface Conversation {
  chatId: string | null;
  /** The model talked with, by name. */
  talker: string;
  kind:
    "opening" | "listening" | "hearing" | "getting" | "thinking" | "speaking" | "muted" | "warn" | "push" | "paused";
  /** What the bar says ("Listening", "Hearing you: …"). */
  words: string;
  /** What's being heard so far. */
  heard: string;
  tasks: Task[];
  muted: boolean;
  /** It listens all the time (so it can be muted). */
  always: boolean;
  /** A reply is being written or said (so it can be stopped). */
  replying: boolean;
}
let version = 0,
  shown: Conversation | null = null,
  shownBy: symbol | null = null;
/** How it ended, when it couldn't go on (its chat was closed): said in the island for a while. */
let ended: { text: string; at: number } | null = null;
const fans = new Set<() => void>();
const changed = () => {
  version++;
  for (const f of fans) f();
};
const useVersion = () =>
  useSyncExternalStore(
    (f) => {
      fans.add(f);
      return () => {
        fans.delete(f);
      };
    },
    () => version,
  );
/** What the holder does when the island's buttons are pressed. */
const acts = { stop: () => {}, mute: () => {} };
/** The microphone's level, for the island's meter. */
const levelFans = new Set<(v: number) => void>();
export const onTalkLevel = (f: (v: number) => void) => {
  levelFans.add(f);
  return () => {
    levelFans.delete(f);
  };
};
/** What was handed to the voice and isn't said yet (the first is being said), and the last thing handed. */
const saying: { text: string }[] = [];
let lastSaid = "";
function sayAloud(text: string) {
  const e = { text };
  saying.push(e);
  lastSaid = text;
  changed();
  void speak(text).finally(() => {
    const i = saying.indexOf(e);
    if (i >= 0) saying.splice(i, 1);
    changed();
  });
}
/** Over once what was handed to the voice is said, or after `most` ms: a conversation says where it takes the person
 *  before the view changes. (A line just arrived is handed to the voice a moment later, so it looks after a beat.) */
export const whenSaid = (most = 5000) =>
  new Promise<void>((done) => {
    const t0 = Date.now();
    const look = () => {
      if (!saying.length || Date.now() - t0 >= most) done();
      else setTimeout(look, 80);
    };
    setTimeout(look, 300);
  });
/** Pieces of a reply (pace.ts) said by a real voice, and drawn as they're said: `at` is where the first of them is
 *  among the reply's pieces. A short piece goes with the next one, as speak.ts joins short sentences. */
function sayPaced(pace: Pace, at: number, segs: Seg[]) {
  const lines: { first: number; last: number; text: string }[] = [];
  let held: { first: number; last: number; text: string } | null = null;
  segs.forEach((s, i) => {
    const k = at + i;
    if (!s.say) {
      if (held) {
        lines.push(held);
        held = null;
      }
      return;
    }
    const l = held ? { first: held.first, last: k, text: `${held.text} ${s.say}` } : { first: k, last: k, text: s.say };
    held = null;
    if (l.text.length < 24 && i < segs.length - 1) held = l;
    else lines.push(l);
  });
  if (held) lines.push(held);
  if (!lines.length) return;
  const text = lines.map((l) => l.text).join(" "),
    e = { text },
    last = lines[lines.length - 1].last;
  saying.push(e);
  lastSaid = text;
  changed();
  // (The reply's language so far: a line that is mostly a number and a currency is said in it.)
  const lang = languageOf(pace.segs.map((s) => s.say).join(" "));
  // (The log has when each line's sound starts, how long it lasts, and when it's over: what the drawing keeps to.)
  void speakLines(
    lines.map((l) => ({
      text: l.text,
      begin: (t) => {
        talkLog("line-on", `${t.dur.toFixed(2)}s ${l.text}`);
        pace.begin(l.first, l.last, l.text, t);
      },
      end: () => {
        talkLog("line-off", l.text);
        pace.end(l.last);
      },
    })),
    { lang },
  )
    // (Said, or stopped: what was handed to the voice shows whole either way.)
    .finally(() => {
      pace.end(last);
      const i = saying.indexOf(e);
      if (i >= 0) saying.splice(i, 1);
      changed();
    });
}
/** The chats in conversation mode (App.tsx keeps them loaded when another view takes their place). */
export function useTalking(): ReadonlySet<string> {
  useVersion();
  return onIn;
}
export const talkingChats = (): ReadonlySet<string> => onIn;
/** The conversation that holds the microphone, as the island shows it (null: none). */
export const conversationNow = () => shown;
/** The conversation that holds the microphone, the line being said (or the last one said), how one ended, and the
 *  island's buttons. */
export function useConversation() {
  useVersion();
  const now = shown;
  return {
    now,
    line: saying[0]?.text || lastSaid,
    ended,
    stop: () => acts.stop(),
    mute: () => acts.mute(),
    seen: () => {
      if (ended) {
        ended = null;
        changed();
      }
    },
  };
}

// ---- The mode, in a chat --------------------------------------------------------------------------------------------
/** What a task the conversation started is doing (GET /api/talk/:chat/tasks). */
interface Task {
  chatId: string;
  title: string;
  state: ChatRun["state"];
  doing: string;
}
/** What the microphone part (voice/Voice.tsx) gives. */
interface VoiceLike {
  state: string;
  start: (held?: boolean) => void;
  stop: () => void;
  cancel: () => void;
}
/** A turn about a task's news: which task, and its title (the message is shown as coming from it). */
export interface News {
  taskId: string;
  title: string;
}

/** A task's news waits this long once everything is quiet, so it doesn't cut in the moment a reply has ended. */
const SETTLE_MS = 800;
/** After a reply has been spoken, it's still strict (or deaf) this long: the room's echo of the last word. */
const AFTER_MS = 400;

const wordsOf = (s: string) => s.toLowerCase().match(/\p{L}{3,}/gu) || [];
const sameLine = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
/** An answer that has begun: any text, or a tool or step. */
const begun = (m?: ChatMessage) =>
  !!m &&
  m.role === "assistant" &&
  (m.parts || []).some((p) => (p.type === "text" ? !!p.text.trim() : p.type !== "thinking"));

export function useTalk({
  agent,
  chatId,
  paceKey,
  model,
  models,
  busy,
  messages,
  voice,
  send,
  redo,
  stopReply,
  onOpenSettings,
}: {
  /** It may use tools and start tasks (the Agent switch); off: it only talks. */
  agent: boolean;
  chatId: string | null;
  model: string;
  models: ModelList;
  busy: boolean;
  messages: (ChatMessage & { live?: boolean; error?: string; says?: string })[];
  voice: VoiceLike;
  /** What the view knows its answers by: the answer at `i` is drawn paced under `${paceKey}:${i}` (pace.ts). */
  paceKey: string;
  /** Sends it; why not, when it can't be sent now (no model picked, or still answering). */
  send: (text: string, news?: News) => "noModel" | "busy" | void;
  /** Says the message at `at` again, as `text` (what follows it goes): false when that can't be done now. */
  redo: (at: number, text: string) => boolean;
  /** Stops the turn being written (this chat's only). */
  stopReply: () => void;
  onOpenSettings: () => void;
}) {
  const { t, t: tr } = useTranslation("voice");
  const p = useTalkPrefs();
  const [on, setOn] = useState(() => !!chatId && onIn.has(chatId));
  const talker = p.model && models.models.some((m) => m.id === p.model) ? p.model : model;
  const [speaking, setSpeaking] = useState(isSpeaking());
  const spokeAt = useRef(0);
  useEffect(
    () =>
      onSpeaking((s) => {
        if (!s) spokeAt.current = Date.now();
        setSpeaking(s);
      }),
    [],
  );
  // (In the log, for the times from what was heard to the first word spoken and to the end of the turn.)
  useEffect(() => {
    if (on && active) talkLog(speaking ? "voice-on" : "voice-off", "", lis.current?.at);
  }, [speaking]); // eslint-disable-line react-hooks/exhaustive-deps
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (wasBusy.current && !busy && on && active) talkLog("turn-end", "", lis.current?.at);
    wasBusy.current = busy;
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps
  /** No voice to speak with: the replies are text, said once in the bar. */
  const [textOnly, setTextOnly] = useState(false);
  /** The microphone closed by the person, the mode still on. */
  const [muted, setMuted] = useState(false);
  /** The answers from this one on are spoken (those before the mode was on aren't). A chat shown again in the mode
   *  starts with the answer being written when it's loaded, if one is. */
  const from = useRef(on ? -1 : 0);
  if (from.current < 0 && messages.length) {
    const last = messages[messages.length - 1];
    from.current = last.role === "assistant" && (last.live || last.writing) ? messages.length - 1 : messages.length;
  }
  const me = useRef(Symbol("talk")).current;
  const held = useHolder();
  const active = on && held === me;
  // While it's on, this view is one of the chat's; shown last, it takes the microphone from another view of the same chat.
  useEffect(() => {
    if (!on) return;
    if (chatId && !onIn.has(chatId)) {
      onIn.add(chatId);
      changed();
    }
    views.set(me, chatId);
    if (!holder || (chatId && views.get(holder) === chatId)) hold(me);
    return () => {
      views.delete(me);
      if (holder === me) {
        const other = [...views].find(([, c]) => c === chatId)?.[0];
        hold(other || null, false);
      }
    };
  }, [on, chatId, me]);

  // ---- What it says, and holding or stopping it ----
  /** The answer being followed: where it is, how many of its pieces were handed to the voice (pace.ts), its sentences
   *  said, all of it as said (to know the reply's own words when they come back through the microphone), whether it
   *  was stopped, and how it's drawn (null: not paced, there's no real voice). */
  const follow = useRef<{
    at: number;
    n: number;
    lines: Set<string>;
    all: string;
    hushed: boolean;
    pace: Pace | null;
  } | null>(null);
  /** The rest of the answer isn't said, and all of it shows. */
  const silence = () => {
    const f = follow.current;
    if (f) {
      f.hushed = true;
      f.pace?.reveal();
    }
  };
  /** Said recently (this reply and the one before), for telling an echo from the person. */
  const recentSaid = useRef("");
  /** It holds what it says because someone may be starting to talk. */
  const paused = useRef(false);
  /** A sound alone only holds the voice; the reply is dropped once words were made out. (Seen on 2026-12-13 in the
   *  person's own log: of 88 turns, a dozen replies were dropped before a word of them was said, by a sound in which
   *  the recogniser then heard nothing, "60 loud, 11 voiced", and the conversation fell silent.) After this long with
   *  no words, the voice goes on. */
  const HOLD_MS = 3500;
  const holdTimer = useRef(0);
  /** Things being said that aren't text yet, and what was said just before one of them began (it goes with it). */
  const under = useRef(0),
    carry = useRef("");
  const goOn = (why: string) => {
    window.clearTimeout(holdTimer.current);
    if (paused.current) {
      paused.current = false;
      resumeSpeaking();
      talkLog("resume", why, lis.current?.at);
    }
  };
  /** Stops what's being said, and the rest of this answer isn't said. */
  const hush = () => {
    silence();
    paused.current = false;
    stopSpeaking();
    talkLog("hush", "", lis.current?.at);
  };
  const recently = (ms: number) => isSpeaking() || Date.now() - spokeAt.current < ms;
  const echo = (text: string) => {
    if (!recently(2000)) return false;
    const w = wordsOf(text);
    if (!w.length) return false;
    const known = new Set(wordsOf(recentSaid.current));
    return w.filter((x) => known.has(x)).length / w.length >= 0.7;
  };

  // ---- Sending what was said ----
  /** The person's last message sent by talking: where it is and what it says (more said before the answer begins goes
   *  into it). */
  const lastSent = useRef<{ at: number; text: string } | null>(null);
  /** It'll be said again with what's being said now. */
  const merge = useRef<{ at: number; text: string } | null>(null);
  /** The person is talking over the reply (or into the turn before it answered): what's said is stopped. */
  const cutIn = () => {
    const n = now.current;
    if (paused.current || isSpeaking()) hush();
    if (!n.busy) return;
    const ls = lastSent.current,
      last = n.messages[n.messages.length - 1];
    // (Nothing of the answer yet: what they say now belongs to what they said.)
    if (ls && !begun(last) && ls.at === n.messages.length - 2) merge.current = ls;
    talkLog(merge.current ? "merge" : "stop-reply", "", lis.current?.at);
    silence();
    n.stopReply();
  };
  const idle = async (ms: number) => {
    for (let t = 0; t < ms && now.current.busy; t += 50) await new Promise((r) => setTimeout(r, 50));
  };
  /** The answer from `answerAt` on is followed afresh, also when it takes the place of the one that was stopped. */
  const fresh = (answerAt: number) => {
    if (follow.current) {
      recentSaid.current = `${recentSaid.current.slice(-2000)} ${follow.current.all}`;
      follow.current.pace?.reveal();
    }
    follow.current = null;
    from.current = answerAt;
  };
  /** What was said, sent: into the message it adds to, or as a new one. */
  const deliver = async (text: string) => {
    const t = talkPrefs().tidy ? tidy(text) : text.trim();
    talkLog(
      "deliver",
      `${t}${t !== text.trim() ? ` (heard: ${text.trim()})` : ""} | busy=${now.current.busy} on=${now.current.on} merge=${!!merge.current}`,
      lis.current?.at,
    );
    if (!t) return;
    setNote("");
    const m = merge.current;
    merge.current = null;
    if (m) {
      // (Said in two goes with a pause between: one message, joined where it plainly went on.)
      const all = joinSaid(m.text, t);
      for (let i = 0; i < 60; i++) {
        if (now.current.redo(m.at, all)) {
          fresh(m.at + 1);
          lastSent.current = { at: m.at, text: all };
          talkLog("redo", all, lis.current?.at);
          return;
        }
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    await idle(3000);
    const n = now.current;
    lastSent.current = n.busy ? null : { at: n.messages.length, text: t };
    talkLog("send", t, lis.current?.at);
    fresh(n.messages.length + 1);
    const why = n.send(t);
    if (why) {
      talkLog("not-sent", why, lis.current?.at);
      setNote(
        why === "busy"
          ? i18n.t("voice:talk.notSentBusy", { said: t })
          : i18n.t("voice:talk.notSentNoModel", { said: t }),
      );
    }
  };
  /** Something to say in the bar (a recording that heard nothing, say). */
  const [note, setNote] = useState("");

  const now = useRef({ on, busy, voice, speaking, chatId, send, redo, stopReply, messages, active, deaf: p.deaf });
  now.current = { on, busy, voice, speaking, chatId, send, redo, stopReply, messages, active, deaf: p.deaf };

  const toggle = (want = !on) => {
    if (want === on) {
      if (want && !active) {
        stopSpeaking();
        hold(me);
      }
      return;
    }
    if (want) {
      follow.current?.pace?.reveal();
      from.current = messages.length;
      follow.current = null;
      seen.current = null;
      setMuted(false);
      setNote("");
      void voiceReady(true).then((ok) => setTextOnly(!ok));
      stopSpeaking();
      hold(me);
    } else {
      if (chatId) {
        onIn.delete(chatId);
        changed();
      }
      if (holder === me) {
        stopSpeaking();
        hold(null, false);
      }
      if (voice.state === "recording" || voice.state === "asking") voice.cancel();
      setNews([]);
    }
    setOn(want);
  };

  // ---- Listening all the time ----
  const [hear, setHear] = useState<{ s: Hearing; note?: string; fix?: "settings" | "retry" } | null>(null);
  /** Something is being heard ("maybe" until it's sure it's talk), and what of it so far. */
  const [phase, setPhase] = useState<"" | "maybe" | "sure">("");
  const [heardText, setHeardText] = useState("");
  const [wrapping, setWrapping] = useState(false);
  const [retry, setRetry] = useState(0);
  const lis = useRef<Listener | null>(null);
  const barEl = useRef<HTMLDivElement>(null),
    micEl = useRef<HTMLButtonElement>(null);
  const level = (v: number) => {
    const s = v.toFixed(3);
    barEl.current?.style.setProperty("--level", s);
    micEl.current?.style.setProperty("--level", s);
    if (shownBy === me) for (const f of levelFans) f(v);
  };
  const listening = active && p.always && !muted;
  useEffect(() => {
    if (!listening) {
      setHear(null);
      setPhase("");
      setHeardText("");
      setWrapping(false);
      level(0);
      return;
    }
    const l: Listener = new Listener(
      {
        state: (s, n, fix) => {
          talkLog("state", `${s}${n ? `: ${n}` : ""}`, l.at);
          if (lis.current === l) setHear({ s, note: n, fix });
        },
        level: (v) => {
          if (lis.current === l) level(v);
        },
        start: () => {
          if (lis.current !== l) return;
          under.current++;
          setPhase("maybe");
          if (isSpeaking()) {
            paused.current = true;
            pauseSpeaking();
            talkLog("pause", "", l.at);
            window.clearTimeout(holdTimer.current);
            holdTimer.current = window.setTimeout(() => goOn("no words were made out"), HOLD_MS);
          }
        },
        // (Sure it's a voice, by its sound: the reply is cut off only when there are words too.)
        sure: (t) => {
          if (lis.current !== l) return;
          setPhase("sure");
          if (t && !noWords(t) && !echo(t)) {
            window.clearTimeout(holdTimer.current);
            cutIn();
          }
        },
        text: (t) => {
          if (lis.current !== l) return;
          setHeardText(t);
          if (t && !noWords(t) && !echo(t) && (paused.current || now.current.busy)) {
            window.clearTimeout(holdTimer.current);
            cutIn();
          }
        },
        nothing: () => {
          talkLog("nothing", "", l.at);
          if (lis.current !== l) return;
          under.current = Math.max(0, under.current - 1);
          setPhase("");
          setHeardText("");
          goOn("nothing was said");
          // (What was kept for more that didn't come goes now.)
          if (carry.current && !under.current) {
            const kept = carry.current;
            carry.current = "";
            void deliver(kept);
            return;
          }
          // (The turn was stopped for more that then didn't come: what they had said is asked again.)
          const m = merge.current;
          if (m) {
            merge.current = null;
            void (async () => {
              for (let i = 0; i < 60; i++) {
                if (now.current.redo(m.at, m.text)) {
                  fresh(m.at + 1);
                  return;
                }
                await new Promise((r) => setTimeout(r, 50));
              }
            })();
          }
        },
        wrapping: (w) => {
          if (lis.current !== l) return;
          setWrapping(w);
          if (w) {
            setPhase("");
            setHeardText("");
          }
        },
        said: (t) => {
          talkLog("said", `${t}${lis.current !== l ? " (not the listener in use: dropped)" : ""}`, l.at);
          if (lis.current !== l) return;
          under.current = Math.max(0, under.current - 1);
          if (!under.current) {
            setPhase("");
            setHeardText("");
          }
          // (A sound that came to no words: the voice goes on where it was held.)
          if (noWords(t)) {
            goOn("it came to no words");
            if (carry.current && !under.current) {
              const kept = carry.current;
              carry.current = "";
              void deliver(kept);
            }
            return;
          }
          window.clearTimeout(holdTimer.current);
          if (paused.current) cutIn();
          const all = carry.current ? joinSaid(carry.current, t) : t;
          carry.current = "";
          // (They're talking again already: it isn't sent in two halves, it goes with what comes.)
          if (under.current) {
            carry.current = all;
            talkLog("carry", all, l.at);
            return;
          }
          void deliver(all);
        },
      },
      {
        strict: () => recently(AFTER_MS),
        patience: () => WAITS.find((w) => w[0] === talkPrefs().wait)?.[3] ?? 1,
        deaf: () => now.current.deaf && recently(AFTER_MS),
        echo,
      },
    );
    lis.current = l;
    under.current = 0;
    carry.current = "";
    void l.open();
    return () => {
      l.close();
      if (lis.current === l) lis.current = null;
      if (paused.current) {
        paused.current = false;
        resumeSpeaking();
      }
    };
  }, [listening, retry]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Push to talk ----
  // Talking cuts off what's being said and what's being written (the key, or the microphone's button).
  const pushing = on && (voice.state === "asking" || voice.state === "recording");
  useEffect(() => {
    if (pushing && active) {
      setNote("");
      cutIn();
    }
  }, [pushing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl+Space anywhere on the page, while it listens all the time: stops the reply (and unmutes a muted microphone).
  const stopAll = () => {
    hush();
    if (now.current.busy) {
      silence();
      now.current.stopReply();
    }
  };
  const keys = (e: ReactKeyboardEvent | KeyboardEvent): boolean => {
    if (!on || !active || !p.always || e.code !== "Space" || !e.ctrlKey || e.altKey || e.metaKey) return false;
    e.preventDefault();
    if (e.repeat) return true;
    if (muted) setMuted(false);
    else stopAll();
    return true;
  };
  useEffect(() => {
    if (!on || !active || !p.always) return;
    const down = (e: KeyboardEvent) => {
      if (e.code === "Space" && e.ctrlKey && !e.defaultPrevented) keys(e);
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }); // (every render: `keys` sees the state of now)

  // ---- The replies, spoken as they're written, and drawn as they're said ----
  useEffect(() => {
    if (!on || !active) return;
    const at = messages.length - 1,
      last = messages[at];
    if (from.current < 0 || at < from.current || last?.role !== "assistant") return;
    let f = follow.current;
    if (!f || f.at !== at) {
      if (f) {
        recentSaid.current = f.all;
        f.pace?.reveal();
      }
      f = follow.current = {
        at,
        n: 0,
        lines: new Set(),
        all: "",
        hushed: false,
        pace: voiceIsReal() ? new Pace() : null,
      };
    }
    if (f.hushed) return;
    f.pace?.attach(`${paceKey}:${at}`);
    const done = !last.live && !last.writing;
    // Its pieces as they'd be said (pace.ts): a text part followed by a tool is whole; the last one only up to its last
    // whole sentence. A tool the model called without a word first has a line of its own ("Opening Finance.",
    // server/chat.ts), so the person never waits in silence while it works.
    const segs = segsOf(last.parts || [], done, speakable);
    if (segs.length > f.n) {
      const at0 = f.n,
        fresh = segs.slice(at0);
      f.n = segs.length;
      // (A sentence it wrote before a tool and again after it is said once: the second time it shows, unsaid.)
      for (const s of fresh) {
        const unsaid = s.say
          .split(/(?<=[.!?…])\s+|\n+/)
          .map((x) => x.trim())
          .filter((x) => x && !f.lines.has(sameLine(x)));
        for (const x of unsaid) f.lines.add(sameLine(x));
        s.say = unsaid.join(" ");
      }
      f.pace?.add(at0, fresh);
      const say = fresh
        .map((s) => s.say)
        .filter(Boolean)
        .join(" ");
      if (say) {
        f.all += ` ${say}`;
        recentSaid.current = `${recentSaid.current.slice(-2000)} ${say}`;
        talkLog("speak", say, lis.current?.at);
        if (f.pace) sayPaced(f.pace, at0, fresh);
        else sayAloud(say);
      }
    }
    if (done && !f.all && last.error && !f.lines.has("error")) {
      f.lines.add("error");
      f.pace?.reveal();
      sayAloud(t("talk.failedSay"));
    }
  }, [on, active, messages]); // eslint-disable-line react-hooks/exhaustive-deps
  // (Another conversation took the microphone, or the mode was left: the rest of this one's answer isn't said, and shows.)
  useEffect(() => {
    if (on && !active && held && follow.current) silence();
  }, [on, active, held]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!on || !active) follow.current?.pace?.reveal();
  }, [on, active]);
  useEffect(() => () => follow.current?.pace?.reveal(), []);

  // ---- What the tasks do ----
  const { runs, openChat } = useContext(Projects);
  const ours = chatId ? Object.values(runs).filter((r) => r?.startedBy === chatId) : [];
  const mineKey = ours
    .map((r) => `${r.chatId}:${r.state}:${r.doing || ""}`)
    .sort()
    .join("|");
  const [tasks, setTasks] = useState<Task[]>([]);
  /** Tasks that changed while the mode was on (finished ones stay listed). */
  const touched = useRef(new Set<string>());
  useEffect(() => {
    if (!on || !chatId) return;
    const t = window.setTimeout(
      () =>
        api<Task[]>(`/api/talk/${chatId}/tasks`)
          .then((l) => {
            if (Array.isArray(l)) setTasks(l);
          })
          .catch(() => {}),
      250,
    );
    return () => window.clearTimeout(t);
  }, [on, chatId, mineKey]);
  // A change worth telling: finished, failed, or waiting for the person (each new thing it waits for). What they
  // were doing when the mode came on isn't news.
  const seen = useRef<Map<string, string> | null>(null);
  const [news, setNews] = useState<string[]>([]);
  useEffect(() => {
    if (!on) return;
    const first = !seen.current,
      was = seen.current || new Map<string, string>(),
      add: string[] = [];
    for (const r of ours) {
      const key = r.state === "waiting" ? `waiting\n${r.doing || ""}` : r.state,
        before = was.get(r.chatId);
      was.set(r.chatId, key);
      if (first || key === before) continue;
      touched.current.add(r.chatId);
      if (
        r.state === "waiting" ||
        r.state === "error" ||
        (r.state === "idle" && before !== undefined && before !== "idle")
      )
        add.push(r.chatId);
    }
    seen.current = was;
    if (add.length) setNews((n) => [...n.filter((x) => !add.includes(x)), ...add]);
  }, [on, mineKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Told at a quiet moment: nothing being said, heard, written or spoken, for a little while.
  const quiet = on && active && !busy && voice.state === "idle" && !speaking && !phase && !wrapping;
  useEffect(() => {
    if (!quiet || !news.length || !chatId) return;
    const t = window.setTimeout(async () => {
      const n = now.current;
      if (!n.on || n.busy || n.voice.state !== "idle" || isSpeaking() || n.chatId !== chatId) return;
      const task = news[0];
      setNews((l) => l.filter((x) => x !== task));
      const said = await api<{ text: string; title: string }>(`/api/talk/${chatId}/news/${task}`).catch(() => null);
      if (said?.text && now.current.on && !now.current.busy) {
        lastSent.current = null;
        now.current.send(said.text, { taskId: task, title: said.title });
      }
    }, SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [quiet, news, chatId]);

  // ---- What a turn is sent with ----
  /** The part of a message's body that makes it a turn of the conversation. */
  const turn = (n?: News) => {
    const m = mannerTurn(p);
    return {
      model: talker,
      tools: agent,
      research: false,
      talk: {
        work: model,
        think: p.think,
        ...(p.keeps ? { most: p.keeps * 1000 } : {}),
        ...(n ? { news: n.taskId } : {}),
        ...(m ? { manner: m } : {}),
      },
    };
  };
  // While nobody talks, a model on this computer reads the conversation in already, so the next answer needn't wait for
  // it (server/chat.ts, readAhead: it does nothing when it's read, or anything else needs the model).
  const warm = useRef(() => {});
  warm.current = () => {
    if (!now.current.busy && talker) void post("/api/talk/warm", { chatId, ...turn() }).catch(() => {});
  };
  useEffect(() => {
    if (!on || !active || busy) return;
    warm.current();
    const every = window.setInterval(() => warm.current(), 8000);
    return () => window.clearInterval(every);
  }, [on, active, busy, chatId, talker, agent]);
  /** What was said by push to talk (voice/Voice.tsx), or `talk:heard` for a test: sent as the person's message. */
  const heard = (text: string) => {
    talkLog("heard", `${text}${noWords(text) ? " (no words: dropped)" : ""}`);
    if (!noWords(text)) void deliver(text);
  };
  useEffect(() => {
    if (!on) return;
    const h = (e: Event) => {
      const t = (e as CustomEvent<{ chatId?: string; text: string }>).detail;
      if (t?.text && (!t.chatId || t.chatId === now.current.chatId)) heard(t.text);
    };
    window.addEventListener("talk:heard", h);
    return () => window.removeEventListener("talk:heard", h);
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- What shows ----
  const button = (
    <button
      type="button"
      className={`cp-tool cp-mode cp-talk${on ? " on" : ""}`}
      aria-pressed={on}
      onClick={() => toggle()}
      title={on ? t("talk.leaveTip") : t("talk.tip")}
    >
      <AudioLines />
      <span className="cp-label">{t("talk.label")}</span>
    </button>
  );
  const meter = (
    <span className="cp-voice-meter" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
  /** The message box's microphone while it listens all the time: shows it's open and how loud, and mutes it. */
  const mic =
    on && active && p.always ? (
      <button
        type="button"
        ref={micEl}
        className={`cp-tool cp-voice${listening && hear?.s !== "error" ? " rec" : ""}`}
        aria-pressed={!muted}
        onClick={() => setMuted((m) => !m)}
        title={muted ? t("talk.unmute") : t("talk.mute")}
      >
        {muted ? <MicOff /> : <Mic />}
        {listening && hear?.s === "listening" && meter}
      </button>
    ) : null;
  const ptt = voice.state === "recording" || voice.state === "asking";
  const err = hear?.s === "error";
  const says = messages.at(-1)?.live ? messages.at(-1)?.says : "";
  type Shown = [typeof Mic, string, boolean, Conversation["kind"]];
  const [Icon, words, metered, kind]: Shown = !active
    ? [AudioLines, t("talk.status.paused"), false, "paused"]
    : p.always
      ? err
        ? [TriangleAlert, hear!.note || t("talk.status.micError"), false, "warn"]
        : muted
          ? [MicOff, t("talk.status.muted"), false, "muted"]
          : !hear || hear.s === "opening"
            ? [LoaderCircle, t("talk.status.opening"), false, "opening"]
            : wrapping && !phase
              ? [LoaderCircle, t("talk.status.getting"), false, "getting"]
              : phase
                ? [
                    Mic,
                    heardText ? t("talk.status.hearingText", { heard: heardText }) : t("talk.status.hearing"),
                    true,
                    "hearing",
                  ]
                : speaking
                  ? [Volume2, t("talk.status.speaking"), false, "speaking"]
                  : busy
                    ? [LoaderCircle, says || t("talk.status.thinking"), false, "thinking"]
                    : note
                      ? [TriangleAlert, note, false, "warn"]
                      : [Mic, t("talk.status.listening"), true, "listening"]
      : ptt
        ? [Mic, voice.state === "asking" ? t("talk.status.opening") : t("talk.status.recording"), true, "hearing"]
        : voice.state === "wrapping"
          ? [LoaderCircle, t("talk.status.getting"), false, "getting"]
          : busy
            ? [LoaderCircle, says || t("talk.status.thinking"), false, "thinking"]
            : speaking
              ? [Volume2, t("talk.status.speaking"), false, "speaking"]
              : note
                ? [TriangleAlert, note, false, "warn"]
                : [AudioLines, t("talk.status.push"), false, "push"];
  const nameOf = (id: string) =>
    shortModel(
      models.models.find((m) => m.id === id)?.name || id.slice(id.indexOf("::") + 2),
      models.models.map((m) => m.name),
    ) || t("talk.noModel");
  const shownTasks = tasks.filter((t) => t.state !== "idle" || touched.current.has(t.chatId)).slice(-4);
  const device = lis.current?.device;
  // The model that talks, said in the bar and picked there: it's easy to take the chat's own model (in the message box,
  // which does the tasks) for the one that's talked with.
  const [pick, setPick] = useState(false);
  const withEl = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!pick) return;
    const out = (e: Event) => {
      if (!withEl.current?.contains(e.target as Node)) setPick(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPick(false);
    };
    document.addEventListener("pointerdown", out, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", out, true);
      document.removeEventListener("keydown", esc, true);
    };
  }, [pick]);
  // (The menu stays in the window: moved left when the button sits far right, and no taller than the room above it.)
  useLayoutEffect(() => {
    const m = pick ? withEl.current?.querySelector<HTMLElement>(".menu") : null;
    if (!m || !withEl.current) return;
    m.style.setProperty("--menu-room", `${Math.max(withEl.current.getBoundingClientRect().top - 16, 160)}px`);
    const over = m.getBoundingClientRect().right - (window.innerWidth - 8);
    if (over > 0) m.style.setProperty("--menu-left", `${-over}px`);
  }, [pick]);
  const bar = on && (
    <div className="talk-bar" ref={barEl} role="status" aria-live="polite">
      <span
        className={`talk-now${metered || phase ? " rec" : ""}${err || Icon === TriangleAlert ? " warn" : ""}`}
        title={`${t("talk.withTip", { talker: nameOf(talker), model: nameOf(model) })}${device ? `\n${t("talk.deviceTip", { device })}` : ""}`}
      >
        <Icon className={Icon === LoaderCircle ? "spin" : undefined} />
        {metered && meter} <span className="talk-words">{words}</span>
      </span>
      {active && (
        <span className="talk-with" ref={withEl}>
          <button
            type="button"
            className="link-btn"
            aria-haspopup="menu"
            aria-expanded={pick}
            onClick={() => setPick(!pick)}
            title={t("talk.pickTip")}
          >
            {p.manner !== "plain"
              ? t("talk.withManner", { model: nameOf(talker), manner: shownMannerName(p) })
              : t("talk.with", { model: nameOf(talker) })}
          </button>
          {pick && (
            <div className="menu up" role="menu">
              {/* (Its manner first, a short list, from the next reply on: Settings → Conversation mode has the rest.) */}
              <div className="menu-head">
                <span>{t("talk.mannerHead")}</span>
              </div>
              {[
                ...MANNERS.map((m) => [m.id, presetName(m), presetAbout(m)]),
                ...p.own.map((m) => [`own:${m.id}`, m.name, t("talk.ownManner")]),
              ].map(([id, name, about]) => (
                <button
                  key={id}
                  type="button"
                  role="menuitem"
                  title={about}
                  className={`menu-item${p.manner === id ? " on" : ""}`}
                  onClick={() => {
                    setTalkPrefs({ manner: id });
                    setPick(false);
                  }}
                >
                  <span className="grow">{name}</span>
                </button>
              ))}
              <div className="menu-head">
                <span>{t("talk.modelHead")}</span>
              </div>
              <button
                type="button"
                role="menuitem"
                className={`menu-item${!p.model ? " on" : ""}`}
                onClick={() => {
                  setTalkPrefs({ model: "" });
                  setPick(false);
                }}
              >
                <span className="grow">{t("talk.chatModel", { model: nameOf(model) })}</span>
              </button>
              {models.models.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="menuitem"
                  className={`menu-item${p.model === m.id ? " on" : ""}`}
                  onClick={() => {
                    setTalkPrefs({ model: m.id });
                    setPick(false);
                  }}
                >
                  <span className="grow">{m.name}</span>
                </button>
              ))}
            </div>
          )}
        </span>
      )}
      {!active && (
        <button
          type="button"
          className="link-btn"
          onClick={() => {
            stopSpeaking();
            hold(me);
          }}
        >
          {t("talk.talkHere")}
        </button>
      )}
      {active &&
        ((err && hear?.fix === "settings") || (!err && Icon === TriangleAlert && note === t("input.notInstalled"))) && (
          <button type="button" className="link-btn" onClick={onOpenSettings}>
            {t("talk.openSettings")}
          </button>
        )}
      {active && err && hear?.fix === "retry" && (
        <button type="button" className="link-btn" onClick={() => setRetry((n) => n + 1)}>
          {t("common:actions.tryAgain")}
        </button>
      )}
      {shownTasks.length > 0 && (
        <span className="talk-tasks">
          {shownTasks.map((t) => {
            const T =
              t.state === "working"
                ? LoaderCircle
                : t.state === "waiting"
                  ? /your answer/i.test(t.doing)
                    ? CircleHelp
                    : ShieldQuestion
                  : t.state === "error"
                    ? TriangleAlert
                    : Check;
            const o = { title: t.title, doing: t.doing, error: t.doing };
            const state =
              t.state === "working"
                ? t.doing
                  ? tr("talk.task.workingOn", o)
                  : tr("talk.task.working", o)
                : t.state === "waiting"
                  ? t.doing
                    ? tr("talk.task.waitingOn", o)
                    : tr("talk.task.waiting", o)
                  : t.state === "error"
                    ? tr("talk.task.failed", o)
                    : tr("talk.task.done", o);
            return (
              <button
                key={t.chatId}
                type="button"
                className={`talk-task ${t.state}`}
                title={state}
                onClick={() => openChat(t.chatId)}
              >
                <T className={t.state === "working" ? "spin" : undefined} /> <span>{t.title}</span>
              </button>
            );
          })}
        </span>
      )}
      {textOnly && (
        <button
          type="button"
          className="link-btn talk-mute"
          title={t("talk.installVoiceTip")}
          onClick={() => {
            setTextOnly(false);
            onOpenSettings();
          }}
        >
          {t("talk.installVoice")}
        </button>
      )}
      <span className="fill" />
      {active && (speaking || busy) && (
        <button
          type="button"
          className="icon-btn"
          title={p.always ? t("talk.stopKeyTip") : t("talk.stopTip")}
          onClick={stopAll}
        >
          <Square />
        </button>
      )}
      {active && p.always && !err && (
        <button
          type="button"
          className={`icon-btn${muted ? " on" : ""}`}
          aria-pressed={muted}
          title={muted ? t("talk.unmute") : t("talk.mute")}
          onClick={() => setMuted((m) => !m)}
        >
          {muted ? <MicOff /> : <Mic />}
        </button>
      )}
      <button type="button" className="btn small" title={t("talk.leaveTip")} onClick={() => toggle(false)}>
        <X /> {t("talk.leave")}
      </button>
    </div>
  );
  // ---- What the island shows, while this one holds the microphone ----
  const pub: Conversation | null =
    on && active
      ? {
          chatId,
          talker: nameOf(talker),
          kind,
          words,
          heard: heardText,
          tasks: shownTasks,
          muted,
          always: p.always,
          replying: speaking || busy,
        }
      : null;
  const pubKey = JSON.stringify(pub);
  const actsNow = useRef({ stopAll, setMuted });
  actsNow.current = { stopAll, setMuted };
  useEffect(() => {
    if (pub) {
      shown = pub;
      shownBy = me;
      ended = null;
      acts.stop = () => actsNow.current.stopAll();
      acts.mute = () => actsNow.current.setMuted((m) => !m);
      changed();
    } else if (shownBy === me) {
      shown = null;
      shownBy = null;
      changed();
    }
  }, [pubKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Its chat's view goes (a new chat or another chat took its place and it couldn't be kept, its tab was closed, it was
  // deleted): unless the chat is shown again in a moment (moved into a project's tile), the conversation ends, said in
  // the island.
  const was = useRef({ on, chatId, talker: nameOf(talker) });
  was.current = { on, chatId, talker: nameOf(talker) };
  useEffect(
    () => () => {
      if (shownBy === me) {
        shown = null;
        shownBy = null;
        changed();
      }
      const w = was.current;
      if (!w.on) return;
      window.setTimeout(() => {
        if (w.chatId && [...views.values()].includes(w.chatId)) return;
        if (w.chatId) onIn.delete(w.chatId);
        if (!holder) stopSpeaking();
        ended = { text: i18n.t("voice:talk.ended"), at: Date.now() };
        changed();
      }, 2000);
    },
    [],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    on,
    by: models.models.find((m) => m.id === talker),
    thinking: { on: p.think, set: (think: boolean) => setTalkPrefs({ think }) },
    leads: on && active,
    toggle,
    button,
    bar,
    turn,
    heard,
    level,
    whole: on,
    mic,
    keys,
    note: (n: string) => setNote(n),
  };
}
