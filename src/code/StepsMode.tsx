// Code mode as the chat sees it (ChatView.tsx): the Code switch and the mode button in the message box, the row above
// the text that names the working folder, the line above the box that says what it's doing while an answer is written
// (with its to-do list), and the place the chat sits in while Code is on (CodeSpace: the folder and its files beside it).
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Check,
  ChevronDown,
  Folder,
  FolderOpen,
  Hand,
  ListChecks,
  LoaderCircle,
  Map as MapIcon,
  Repeat,
  ShieldCheck,
  ShieldOff,
  ShieldQuestion,
  SquareTerminal,
  TriangleAlert,
} from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { post } from "../api";
import { formatNumber } from "../i18n/format";
import type { CodeAllow, CodeInfo, CodeState, CodeStep } from "../../shared/code";
import type { ChatMessage, ModelInfo, Part } from "../../shared/types";
import { api } from "../api";
import { CodeSpace, type CodeSpaceProps } from "./CodeSpace";
import { useStepsAsk } from "./StepsAsk";
import { StepsChecklist } from "./StepsCode";
import { nameOf } from "./StepsDiff";
import { folderName } from "./files";
import { PickMenu } from "../PickMenu";
import { StepsHost, type StepsHostValue } from "./StepsHost";
import { usePhone } from "../phone/Phone";

const ALLOW = "portal-code-allow",
  ON = "portal-code";
/** The modes (how much it may do without asking), in the order Shift+Tab goes through them: Claude Code's own, by its
 *  names, in a menu like the trip planner's. */
/** `label` and `tip` are keys of the code namespace. */
const MODES: Record<CodeAllow, { label: string; icon: typeof Hand; tip: string }> = {
  ask: { label: "stepsMode.modes.ask.label", icon: Hand, tip: "stepsMode.modes.ask.tip" },
  edits: { label: "stepsMode.modes.edits.label", icon: ShieldCheck, tip: "stepsMode.modes.edits.tip" },
  plan: { label: "stepsMode.modes.plan.label", icon: MapIcon, tip: "stepsMode.modes.plan.tip" },
  all: { label: "stepsMode.modes.all.label", icon: ShieldOff, tip: "stepsMode.modes.all.tip" },
  loop: { label: "stepsMode.modes.loop.label", icon: Repeat, tip: "stepsMode.modes.loop.tip" },
};
const ORDER: CodeAllow[] = ["ask", "edits", "plan", "all"];
/** A new chat of a project can also be one that keeps going (loop/LoopStart.tsx). */
const ORDER_NEW: CodeAllow[] = [...ORDER, "loop"];
const isCode = (p: Part): p is CodeStep => p.type === "code";

/** Whether code mode can be used at all (Claude Code is on this computer): asked once for the page. */
let asked: Promise<CodeInfo> | null = null,
  known: CodeInfo | null = null;
const codeInfo = () =>
  (asked ||= api<CodeInfo>("/api/code").then(
    (i) => (known = i),
    (e) => {
      asked = null;
      throw e;
    },
  ));

type Shown = ChatMessage & { live?: boolean };
interface Args {
  /** The small chat beside something else: no code mode there. */
  side: boolean;
  picked?: ModelInfo;
  messages: Shown[];
  busy: boolean;
  chatId: string | null;
  text: string;
  setText: (t: string) => void;
  box: RefObject<HTMLTextAreaElement | null>;
  /** The conversation's scrolling part: it keeps its place when the chat moves into or out of the folder's place. */
  log: RefObject<HTMLDivElement | null>;
  /** Code was switched on (deep research goes off: the two exclude each other). */
  onOn: () => void;
  /** Stops the answer being written (Esc in the message box). */
  onStop: () => void;
  /** The chat is one of a project's (projects/ProjectView.tsx): Code is on, in this folder, for good, and the folder's
   *  place is the project's, shared by its chats: it's told what this chat does to a file, and which file to open. */
  embed?: {
    /** The project. */ id?: string;
    folder: string;
    /** The mode a new chat starts in. */ allow?: CodeAllow;
    /** A new chat that isn't made yet: it can be one that keeps going. */ loopable?: boolean;
    onActivity: (a: CodeSpaceProps["activity"]) => void;
    onOpen: (o: NonNullable<CodeSpaceProps["open"]>) => void;
  };
  /** Something more at the end of the folder's row (a chat that can become a project says so there). */
  rowEnd?: ReactNode | ((loop: boolean) => ReactNode);
}

export function useStepsMode({
  side,
  picked,
  messages,
  busy,
  chatId,
  text,
  setText,
  box,
  log,
  onOn,
  onStop,
  embed,
  rowEnd,
}: Args) {
  // (On a phone the chat is alone: no room for the folder and its files beside it.)
  const phone = usePhone();
  const { t } = useTranslation("code");
  const [info, setInfo] = useState<CodeInfo | null>(known);
  useEffect(() => {
    if (!side) codeInfo().then(setInfo, () => {});
  }, [side]);
  // A new chat starts with Code as it was left; a saved one has it when it worked in a folder (see adopt).
  const [want, setWant] = useState(() => !chatId && !side && localStorage.getItem(ON) === "on");
  // (A new chat starts without a folder: it's picked for it, the ones used lately being offered first. A project's chat
  // has the project's.)
  const [ownFolder, setFolderState] = useState<string | null>(null),
    folder = embed ? embed.folder : ownFolder;
  // (A project's new chat starts in the mode used last in that project, Keep going included.)
  const lastIn = embed?.id && !chatId ? localStorage.getItem(`${ALLOW}:${embed.id}`) : null,
    remembered = !!lastIn && (lastIn !== "loop" || !!embed?.loopable) && lastIn in MODES;
  const [allow, setAllowState] = useState<CodeAllow>(() => {
    if (remembered) return lastIn as CodeAllow;
    const a = embed?.allow || localStorage.getItem(ALLOW);
    return a === "ask" || a === "all" || a === "plan" ? a : "edits";
  });
  /** The chat has worked in its folder: it stays there. */
  const [ownLocked, setLocked] = useState(false),
    locked = embed ? true : ownLocked;
  // (Left on from last time, with a model picked since that can't do it: it's off until one that can is picked.)
  const available = !!info?.available && !side,
    can = !!picked?.code,
    on = embed ? !side : want && available && (can || locked);
  const setFolder = useCallback((f: string | null) => {
    setFolderState(f);
  }, []);
  // (Keep going is picked for one chat: the next new chat starts in the mode used before it.)
  // (A chat that exists keeps its mode on the server at once, not only with its next message: it opens in it again,
  // and a turn at work follows it where it can.)
  const setAllow = (a: CodeAllow) => {
    setAllowState(a);
    if (a !== "loop") localStorage.setItem(ALLOW, a);
    if (embed?.id) localStorage.setItem(`${ALLOW}:${embed.id}`, a);
    if (chatId && a !== "loop") post("/api/code/mode", { chatId, allow: a }).catch(() => {});
  };
  /** A new chat of a project may keep going; a chat that does stays in that mode (its loop decides what's asked). */
  const order = embed?.loopable && !chatId ? ORDER_NEW : ORDER,
    looping = allow === "loop" && !!chatId;
  /** A saved chat that worked in a folder opens with Code on, in that folder, with what it was allowed. */
  const adopt = useCallback((c?: CodeState) => {
    if (c) {
      setWant(true);
      setFolderState(c.folder);
      setAllowState(c.allow);
      setLocked(true);
    }
  }, []);
  // (A new chat of a project starts in the project's mode, once that's known.)
  const startIn = !chatId && !remembered ? embed?.allow : undefined;
  useEffect(() => {
    if (startIn) setAllowState(startIn);
  }, [startIn]);
  const told = useRef(embed);
  told.current = embed;
  /** The chat moves into, or out of, the folder's place: the conversation stays where it was scrolled to, and the
   *  cursor goes back into the box. */
  const move = (to: boolean) => {
    const at = log.current?.scrollTop;
    setWant(to);
    setTimeout(() => {
      if (at != null && log.current) log.current.scrollTop = at;
      box.current?.focus();
    }, 0);
  };
  const toggle = () => {
    if (!on && !can) return;
    if (!on) onOn();
    localStorage.setItem(ON, on ? "off" : "on");
    move(!on);
  };

  // The answer being written: what it's doing to a file right now (for follow mode), its to-do list, what it asks.
  const last = messages[messages.length - 1],
    live = busy && last?.role === "assistant" && !!last.live ? last : null;
  const steps = useMemo(() => (live?.parts || []).filter(isCode), [live?.parts]);
  const act = useRef<{ key: string; n: number; made: CodeSpaceProps["activity"] }>({ key: "", n: 0, made: null });
  const activity = useMemo(() => {
    const s = [...steps].reverse().find((x) => x.file);
    if (!s?.file) return null;
    const key = `${s.id}|${s.file}|${s.line || 0}`,
      isLive = s.status === "running" || s.status === "asking",
      was = act.current;
    if (key === was.key && was.made && was.made.live === isLive) return was.made;
    const n = key === was.key ? was.n : was.n + 1;
    act.current = {
      key,
      n,
      made: {
        n,
        file: s.file,
        line: s.line,
        kind: s.kind,
        live: isLive,
        ...((s as { root?: string }).root ? { root: (s as { root?: string }).root } : {}),
      },
    };
    return act.current.made;
  }, [steps]);
  const todos = useMemo(() => [...steps].reverse().find((s) => s.todos?.length)?.todos || null, [steps]);
  const waitsOk = steps.some((s) => s.status === "asking" && s.kind !== "question");
  const question = steps.find((s) => s.status === "asking" && s.kind === "question" && s.questions?.length) || null;
  const ask = useStepsAsk({ step: question, chatId, text, setText, box });
  // A plan that waits to be approved: what's sent from the message box meanwhile is "keep planning", with those words.
  const plan = steps.find((s) => s.status === "asking" && s.kind === "plan") || null;
  const textNow = useRef(text);
  textNow.current = text;
  const take = useCallback(() => {
    const said = textNow.current.trim();
    if (said) setText("");
    return said;
  }, [setText]);
  const submit = () => {
    if (ask.submit()) return true;
    if (!plan) return false;
    const say = take();
    if (say && chatId)
      post("/api/code/approve", { chatId, stepId: plan.id, allow: false, say }).catch(() => setText(say));
    return true;
  };
  // What it's doing right now, in a few words.
  const running = [...steps].reverse().find((s) => s.status === "running"),
    lastPart = live?.parts?.[live.parts.length - 1];
  /** How fast the model writes right now, and what its server says it is at (the harness says, once a second);
   *  forgotten when the answer is through. */
  const [tokS, setTokS] = useState(0),
    [serverSays, setServerSays] = useState(""),
    [slow, setSlow] = useState("");
  useEffect(() => {
    if (!busy) {
      setTokS(0);
      setServerSays("");
      setSlow("");
    }
  }, [busy]);
  const doing = running
    ? running.label
    : serverSays || (lastPart?.type === "text" ? t("stepsMode.doing.writing") : t("stepsMode.doing.thinking"));

  // A file's name clicked in a step: it opens beside the chat.
  const [open, setOpen] = useState<CodeSpaceProps["open"]>(null);
  const openFile = useCallback(
    (file: string, line?: number, diff?: boolean, root?: string) =>
      setOpen((o) => ({ n: (o?.n || 0) + 1, file, line, diff, ...(root ? { root } : {}) })),
    [],
  );
  useEffect(() => {
    told.current?.onActivity(activity);
  }, [activity]);
  useEffect(() => {
    if (open) told.current?.onOpen(open);
  }, [open]);
  // The pictures this chat's browser has taken, in the order they were taken (a click on one opens them all).
  const shots = useMemo(() => {
    const out: { name: string; of?: string }[] = [];
    for (const m of messages)
      for (const p of m.parts || []) if (isCode(p) && p.shot) out.push({ name: p.shot, of: p.label });
    return out;
  }, [messages]);
  const host = useMemo<StepsHostValue>(
    () => ({
      chatId,
      folder: on ? folder : null,
      open: on ? openFile : undefined,
      take,
      shots,
      onMode: (a) => {
        setAllowState(a);
        localStorage.setItem(ALLOW, a);
      },
    }),
    [chatId, on, folder, openFile, take, shots],
  );

  const name = folder ? folderName(folder) : "";
  // (A model on another computer behind an OpenAI-compatible server: said why, as Ollama there would do.)
  const cantWhy =
    picked?.place === "network"
      ? t("stepsMode.cantNetwork", { model: picked.name, machine: picked.provider })
      : picked?.name
        ? t("stepsMode.cantModel", { model: picked.name })
        : t("stepsMode.cant");
  const row = on && (
    <div className="steps-row">
      <FolderPick folder={folder} locked={locked} recent={info?.recent || []} onFolder={setFolder} />
      {!can && (
        <span className="steps-row-warn" title={cantWhy}>
          <TriangleAlert /> <span>{t("stepsMode.pickModel")}</span>
        </span>
      )}
      {typeof rowEnd === "function" ? rowEnd(allow === "loop" && !chatId && !!embed?.loopable) : rowEnd}
    </div>
  );

  return {
    /** Code is on for this chat; and whether a message can be sent with it (a folder is picked, the model can). */
    on,
    ready: !on || (!!folder && can),
    folder,
    name,
    row,
    /** Code can be picked for this chat (not in a project, whose chats always work in its folder), and why not now. */
    offered: available && !embed,
    cant: can || on ? "" : cantWhy,
    turn: (to: boolean) => {
      if (to !== on) toggle();
    },
    ask,
    submit,
    locked,
    /** Something waits that the message box answers (a question, a plan): Send is there for it, and what it says. */
    answering: ask.open || !!plan,
    canAnswer: ask.open ? ask.canSend : !!text.trim(),
    answerHint: ask.open ? t("stepsMode.answerPlaceholder") : t("stepsMode.planPlaceholder"),
    /** The mode button of the tools row (only while Code is on). */
    mode: on && <ModeMenu allow={allow} onAllow={setAllow} order={order} fixed={looping} />,
    /** Keep going is picked for the new chat this box starts. */
    loop: on && allow === "loop" && !chatId && !!embed?.loopable,
    /** Above the message box while an answer is written. */
    status:
      on && live ? (
        <StepsStatus
          doing={doing}
          since={live.at}
          todos={todos}
          asking={waitsOk}
          question={!!question}
          tokS={tokS}
          slow={slow}
        />
      ) : null,
    /** Keys of the message box that are code mode's: Shift+Tab goes to the next mode, Esc stops the answer. True: taken. */
    keys: (e: ReactKeyboardEvent) => {
      if (!on || e.nativeEvent.isComposing) return false;
      if (e.key === "Tab" && e.shiftKey) {
        e.preventDefault();
        if (!looping) setAllow(order[(order.indexOf(allow) + 1) % order.length]);
        return true;
      }
      if (e.key === "Escape" && busy) {
        e.preventDefault();
        onStop();
        return true;
      }
      return false;
    },
    /** What `streamChat` is sent as `code`. */
    body: on && folder ? { folder, allow } : undefined,
    /** The chat's mode right now, and a way to set it (not for a chat that keeps going: its mode is fixed). */
    allow,
    setMode: looping ? undefined : setAllow,
    why: !folder ? t("stepsMode.why.folder") : !can ? t("stepsMode.why.model") : "",
    /** The harness said how fast it writes. */
    rate: (n: number, says?: string, slowly?: string) => {
      setTokS(n);
      setServerSays(says || "");
      setSlow(slowly || "");
    },
    adopt,
    off: () => {
      if (on) {
        localStorage.setItem(ON, "off");
        move(false);
      }
    },
    /** A message went out with Code on: the chat's folder is settled. */
    sent: () => setLocked(true),
    /** The chat in its place: beside the folder and its files while Code is on (on a computer). */
    wrap: (chat: ReactNode, hidden: boolean) => (
      <StepsHost.Provider value={host}>
        {embed || phone ? (
          chat
        ) : on ? (
          <div className="steps-space" hidden={hidden}>
            <CodeSpace folder={folder} onFolder={setFolder} locked={locked} activity={activity} open={open} busy={busy}>
              {chat}
            </CodeSpace>
          </div>
        ) : (
          chat
        )}
      </StepsHost.Provider>
    ),
  };
}

/** Closes something that floats on a click anywhere else, or Escape. */
function useAway(open: boolean, wrap: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}

const CHAT_ALLOW = "portal-chat-allow",
  ORDER_CHAT: CodeAllow[] = ["ask", "edits", "all"];
/** A plain chat's mode (Agent on, or a conversation): what it may do in the terminals without asking. Kept in the
 *  browser, apart from code mode's. `now` reads it when a message is sent. */
export function useChatMode() {
  const [allow, set] = useState<CodeAllow>(() => {
    const a = localStorage.getItem(CHAT_ALLOW) as CodeAllow;
    return ORDER_CHAT.includes(a) ? a : "ask";
  });
  return {
    allow,
    button: (
      <ModeMenu
        small
        allow={allow}
        order={ORDER_CHAT}
        onAllow={(a) => {
          set(a);
          localStorage.setItem(CHAT_ALLOW, a);
        }}
      />
    ),
  };
}

/** The mode button (icon and name) with its menu (PickMenu.tsx): each mode with its icon, name and what it does. */
function ModeMenu({
  allow,
  onAllow,
  order,
  fixed,
  small,
}: {
  allow: CodeAllow;
  onAllow: (a: CodeAllow) => void;
  order: CodeAllow[];
  /** A plain chat's (ChatMode): the icon alone, and what the modes mean for its terminals. */ small?: boolean;
  /** The mode can't be changed (a chat that keeps going). */ fixed?: boolean;
}) {
  const { t } = useTranslation("code");
  const m = MODES[allow],
    Icon = m.icon;
  const words = (k: CodeAllow, what: "label" | "tip") =>
    t(small ? `stepsMode.chatModes.${k as "ask" | "edits" | "all"}.${what}` : MODES[k][what]);
  if (fixed)
    return (
      <span className="cp-tool cp-mode steps-mode fixed" data-mode={allow} title={t("stepsMode.fixedTip")}>
        <Icon />
        <span className="cp-label">{t(m.label)}</span>
      </span>
    );
  return (
    <PickMenu
      className="steps-mode"
      small={small}
      value={allow}
      onPick={onAllow}
      head={t(small ? "stepsMode.chatModes.head" : "stepsMode.modeHead")}
      headMore={small ? undefined : t("stepsMode.modeHeadKey")}
      title={small ? `${words(allow, "label")}: ${words(allow, "tip")}` : t("stepsMode.modeTip")}
      choices={order.map((k) => ({ id: k, icon: MODES[k].icon, label: words(k, "label"), tip: words(k, "tip") }))}
    />
  );
}

/** The working folder in the message box: its name, and (until the chat has worked in it) a menu to change it. */
function FolderPick({
  folder,
  locked,
  recent,
  onFolder,
}: {
  folder: string | null;
  locked: boolean;
  recent: string[];
  onFolder: (f: string | null) => void;
}) {
  const { t } = useTranslation("code");
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(recent);
  const wrap = useRef<HTMLDivElement>(null);
  useAway(open, wrap, () => setOpen(false));
  // (The folders used lately, as they are now.)
  useEffect(() => {
    if (open)
      api<CodeInfo>("/api/code").then(
        (i) => setList(i.recent),
        () => {},
      );
  }, [open]);
  if (!folder)
    return (
      <span className="steps-folder none" title={t("stepsMode.folder.noneTip")}>
        <Folder /> <b>{t("stepsMode.folder.none")}</b>
      </span>
    );
  if (locked)
    return (
      <span className="steps-folder" title={folder}>
        <FolderOpen /> <b>{folderName(folder)}</b>
      </span>
    );
  const others = [...new Set([folder, ...list])];
  return (
    <div className="menu-wrap steps-folder-wrap" ref={wrap}>
      <button
        type="button"
        className={`steps-folder can${open ? " open" : ""}`}
        title={`${folder}\n${t("codeSpace.folder.changeTip")}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <FolderOpen /> <b>{folderName(folder)}</b>
        <ChevronDown />
      </button>
      {open && (
        <div className="menu up" role="listbox">
          <div className="menu-head">
            <span>{t("stepsMode.folder.head")}</span>
          </div>
          <div className="menu-list">
            {others.map((f) => (
              <button
                type="button"
                key={f}
                role="option"
                aria-selected={f === folder}
                className={`menu-item${f === folder ? " on" : ""}`}
                title={f}
                onClick={() => {
                  onFolder(f);
                  setOpen(false);
                }}
              >
                <span className="grow">
                  {nameOf(f)} <small className="steps-path">{f}</small>
                </span>
                {f === folder ? <Check className="tick" /> : <span className="tick" />}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="menu-item foot"
            onClick={() => {
              onFolder(null);
              setOpen(false);
            }}
          >
            <Folder /> <span className="grow">{t("stepsMode.folder.other")}</span>
          </button>
        </div>
      )}
    </div>
  );
}

/** Strata crawls (another program took some of the card's memory after it started): says so, and offers to start the
 *  model again, which lays it out anew on the memory that's free now. The turn that was waiting on it fails; it's
 *  sent again from the box. */
function StrataStuck({ why }: { why: string }) {
  const { t } = useTranslation("code");
  const [state, setState] = useState<"" | "busy" | "done" | "error">(""),
    [note, setNote] = useState("");
  const restart = async () => {
    setState("busy");
    try {
      await post("/api/strata/restart", {});
      setState("done");
    } catch (e) {
      setState("error");
      setNote((e as Error).message);
    }
  };
  return (
    <div className="steps-stuck" role="alert">
      <TriangleAlert />
      <span>
        <b>{t("stepsMode.stuck.title")}</b> {why} {t("stepsMode.stuck.text")}
        {state === "error" && (
          <>
            {" "}
            <em>{note}</em>
          </>
        )}
      </span>
      <button type="button" className="btn small" disabled={state === "busy" || state === "done"} onClick={restart}>
        {state === "busy"
          ? t("stepsMode.stuck.busy")
          : state === "done"
            ? t("stepsMode.stuck.done")
            : t("stepsMode.stuck.restart")}
      </button>
    </div>
  );
}

/** "12s", "2m 5s" (as the language writes them). */
const unit = (n: number, u: string) => formatNumber(n, { style: "unit", unit: u, unitDisplay: "narrow" });
const elapsed = (s: number) =>
  s < 60 ? unit(s, "second") : `${unit(Math.floor(s / 60), "minute")} ${unit(s % 60, "second")}`;

/** Above the message box while an answer is written: a slim line that says what it's doing now, for how long, and how
 *  to stop it; when a step higher up waits to be allowed, it says that instead. The harness's to-do list, when it keeps
 *  one, unfolds above the line (and folds by itself once everything is done). */
function StepsStatus({
  doing,
  since,
  todos,
  asking,
  question,
  tokS,
  slow,
}: {
  doing: string;
  since: number;
  todos: CodeStep["todos"] | null;
  asking: boolean;
  question: boolean;
  tokS: number;
  /** Strata crawls: why. */ slow: string;
}) {
  const { t } = useTranslation("code");
  const [secs, setSecs] = useState(() => Math.max(0, Math.round((Date.now() - since) / 1000)));
  useEffect(() => {
    const timer = setInterval(() => setSecs(Math.max(0, Math.round((Date.now() - since) / 1000))), 1000);
    return () => clearInterval(timer);
  }, [since]);
  const [open, setOpen] = useState(true);
  const n = todos?.length || 0,
    done = todos?.filter((x) => x.status === "completed").length || 0,
    allDone = n > 0 && done === n;
  useEffect(() => {
    if (allDone) setOpen(false);
  }, [allDone]);
  return (
    <div className="steps-status">
      {slow && !asking && !question && <StrataStuck why={slow} />}
      {todos && n > 0 && open && (
        <div className="steps-status-todo">
          <StepsChecklist todos={todos} live />
        </div>
      )}
      <div className="steps-status-line" role="status">
        {asking ? (
          <button
            type="button"
            className="steps-status-ask"
            title={t("stepsMode.status.askingTip")}
            onClick={() =>
              document.querySelector(".steps-step.asking")?.scrollIntoView({ block: "center", behavior: "smooth" })
            }
          >
            <ShieldQuestion /> <span>{t("stepsMode.status.asking")}</span>
          </button>
        ) : question ? (
          <span className="steps-status-now">
            <ShieldQuestion /> <span>{t("stepsMode.status.question")}</span>
          </span>
        ) : (
          <span className="steps-status-now">
            <LoaderCircle className="spin" /> <span className="dots">{doing}</span>
          </span>
        )}
        <span className="steps-status-time">{elapsed(secs)}</span>
        {tokS > 0 && !asking && !question && (
          <span className="steps-status-rate" title={t("stepsMode.status.rateTip")}>
            {t("stepsMode.status.rate", { rate: formatNumber(tokS) })}
          </span>
        )}
        <span className="steps-status-esc">
          <Trans t={t} i18nKey="stepsMode.status.stop" components={{ kbd: <kbd /> }} />
        </span>
        <span className="steps-fill" />
        {todos && n > 0 && (
          <button
            type="button"
            className="steps-status-count"
            aria-expanded={open}
            title={open ? t("stepsMode.status.todoHideTip") : t("stepsMode.status.todoShowTip")}
            onClick={() => setOpen((o) => !o)}
          >
            <ListChecks />{" "}
            <span className="steps-pin-bar" aria-hidden="true">
              <i style={{ width: `${(done / n) * 100}%` }} />
            </span>{" "}
            {allDone ? t("stepsMode.status.allDone", { count: n }) : t("stepsMode.status.progress", { done, count: n })}{" "}
            <ChevronDown className={open ? "open" : ""} />
          </button>
        )}
      </div>
    </div>
  );
}
