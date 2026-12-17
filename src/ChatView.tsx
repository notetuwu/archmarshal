// The chat: the conversation, and the message box under it (or, in a new chat, in the middle of the page).
import type { SettingsAt } from "./Settings";
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowUp,
  Bot,
  Check,
  Copy,
  Files,
  FileText,
  Folder,
  FolderKanban,
  FolderOpen,
  LoaderCircle,
  MessageCircle,
  Paperclip,
  Pencil,
  RotateCcw,
  Shrink,
  Split,
  Square,
  Sparkles,
  Telescope,
  SquareTerminal,
  TriangleAlert,
  VolumeX,
  X,
} from "lucide-react";
import Markdown from "react-markdown";
import { Trans, useTranslation } from "react-i18next";
import remarkGfm from "remark-gfm";
import type { Theme } from "../shared/theme";
import type {
  AppInfo,
  Chat,
  ChatEvent,
  ChatMessage,
  ContextUse,
  Focus,
  GoPlace,
  ModelList,
  Part,
  Picture,
  Research,
  WebSource,
} from "../shared/types";
import { api, post, streamChat } from "./api";
import {
  ARTIFACT_WIDE,
  Artifacts,
  Fence,
  fileKey,
  FilePanel,
  isPage,
  projectOf,
  type ArtifactHost,
  type OpenHow,
  type PanelShow,
} from "./Artifact";
import { act, CardView, type CardHost } from "./cards";
import { AppIcon } from "./icons";
import { isSkillNotice, noticeDone, noticesDone, SkillNotice } from "./SkillNotice";
import { linesIn, sizeOf, TextReader } from "./TextReader";
import { isStep, Trail, type Step } from "./Trail";
import { StepsFiles } from "./code/StepsCode";
import { PickMenu } from "./PickMenu";
import { PlusMenu } from "./phone/Plus";
import { usePhone } from "./phone/Phone";
import type { Ring } from "./phone/Meter";
import { ThinkingPick } from "./Thinking";
import { useChatMode, useStepsMode } from "./code/StepsMode";
import type { CodeSpaceProps } from "./code/CodeSpace";
import type { ChatRun } from "../shared/projects";
import type { CodeAllow } from "../shared/code";
import { followRun, Projects, runsLive } from "./projects/runs";
import { queueDrop, queueSend, QueueStack } from "./projects/Queue";
import { TestsLine } from "./projects/tests";
import { useVoice } from "./voice/Voice";
import { answerText, ReadAloudButton, useReadAlong, useReadAloudShown } from "./voice/ReadAloud";
import { useTalk, whenSaid, type News } from "./voice/Talk";
import { usePaced } from "./voice/pace";
import { leaving, screenNow } from "./appViews";
import type { Queued } from "../shared/projects";
import { ModelMenu } from "./ModelMenu";
import { StrataStart } from "./StrataStart";
import { UsageBanner } from "./UsageBanner";
import { ContextRing } from "./ContextRing";
import { HelperMapHost, HelpersPill, helpersOf, ofHelper, useHelperMap } from "./code/Helpers";
import { useSlash, type SlashCommand } from "./slash";
import { run as runCommand, useCommands } from "./commands";
import {
  askAlerts,
  CATCH_UP,
  judgeOf,
  loopOpen,
  loopOpts,
  loopSay,
  loopStart,
  roundOf,
  roundTitle,
  setLoop,
  useLoop,
  useLoud,
} from "./loop/loop";
import { RoundMark } from "./loop/LoopParts";
import { LoopCant, LoopStartRow } from "./loop/LoopStart";
import { sharpenUsed, useSharpen } from "./loop/Sharpen";
import { useSuggest } from "./Suggest";
import { browserSettings, settingFromChat } from "./ownSettings";
import { Mark } from "./Mark";
import { openPictures } from "./PictureView";
import { MadeCard, OwnAsk } from "./Made";
import { formatList, formatNumber } from "./i18n/format";
import { SentRefs, splitRefs, useChatRefs } from "./code/chatRef";

interface Props {
  hidden: boolean;
  chatId: string | null;
  theme: Theme;
  models: ModelList;
  model: string;
  apps: AppInfo[];
  onModel: (id: string) => void;
  onChat: (id: string) => void;
  onChanged: () => void;
  onOpenApp: (id: string, target?: unknown) => void;
  onOpenSettings: (at?: SettingsAt) => void;
  onAppChanged: (id: string) => void;
  /** Something picked elsewhere in the portal to talk about (an email in Mail): pinned above the message box. */
  ask?: { focus: Focus; n: number } | null;
  /** As a panel beside something else (the conversation open in Mail): a new chat that starts out about `focus`, with
   *  a few things to ask in place of the welcome. It stays the same chat as `focus` changes (another email opened):
   *  only what it's about moves along. `say`: a message to send now (Mail's search bar asks the chat to find mail);
   *  it goes with the tools on, as finding needs them. */
  side?: { focus: Focus | null; hints: string[]; say?: { text: string; n: number } };
  /** As one of a project's chats (projects/ProjectView.tsx): it works in `folder` for good, and the folder's place
   *  (the files, the editor) is the project's, told what this chat does to a file and which file it wants shown. */
  project?: {
    id: string;
    name: string;
    folder: string;
    onActivity: (a: CodeSpaceProps["activity"]) => void;
    onOpen: (o: NonNullable<CodeSpaceProps["open"]>) => void;
    /** A new chat that isn't made yet (it is with its first message): makes it, in the project's folder or in a
     *  separate copy of it, and says which chat it is. `apart`: start out in a separate copy (another chat of the
     *  project is working). */
    create?: (place: "folder" | "worktree", model: string, allow?: CodeAllow) => Promise<string>;
    apart?: boolean;
    /** The new chat was made elsewhere (Keep going makes its own, in a separate copy): which chat it is. */
    started?: (chatId: string) => void;
    /** The mode a new chat starts in (the project's). */
    allow?: CodeAllow;
    /** What the box starts out with (an example that was clicked). */
    text?: string;
    /** The project's home: what's shown under the message box (the project's chats), and under the project's name
     *  (its folders, what's kept from the model). */
    below?: ReactNode;
    under?: ReactNode;
  };
  /** What the server says this chat is doing: a turn that runs there without this page having started it (the page
   *  was loaded again, another chat sent it a message) is joined and followed. */
  run?: ChatRun;
  /** This chat became a project's first chat ("Make it a project"). */
  onProject?: (projectId: string) => void;
  /** Whether this chat could become a project (it works in a folder and isn't in one): its id, or null. */
  onCanBeProject?: (chatId: string | null) => void;
  /** How full the context is, and summarizing it: for the phone's top bar (phone/Meter.tsx), which shows it there. */
  onRing?: (r: Ring | null) => void;
}
type Shown = ChatMessage & {
  error?: string;
  live?: boolean;
  /** What the model's server says it's at before it writes ("Reading the conversation (40%)"). */ says?: string;
};
/** Something attached to the message being written: a picture (made small enough to send), or a text file's contents
 *  (`pasted`: a long text that was pasted into the box, kept out of it as a file). */
type Does = "chat" | "agent" | "code" | "research";
type Attached = { name: string } & ({ picture: Picture } | { text: string; pasted?: boolean });
/** A picture as the data URL an `<img>` takes. */
const picSrc = (p: Picture) => `data:${p.type};base64,${p.data}`;

/** An answer that got nothing of it: no text and no steps, ended with an error, cut off by the server stopping, or
 *  stopped part way. The message it belongs to gets a Retry button (see `retry`). */
const noAnswer = (m?: Shown) =>
  !!m &&
  m.role === "assistant" &&
  !m.live &&
  (!!m.cut ||
    !!m.error ||
    !(m.parts || []).some((p) => p.type === "text" || isStep(p)) ||
    (m.parts || []).some(
      (p) => isStep(p) && "note" in p && (p.note === "Stopped" || p.note === "Cancelled" || p.note === "Cut off"),
    ));

const TEXT_FILE = /\.(txt|md|markdown|csv|tsv|json|ya?ml|xml|html?|ics|log|ini|toml|js|ts|tsx|jsx|py|css|sql|sh)$/i;
/** A text file goes into the message as a named block; the bubble shows it as a chip (see `split`). */
const fileBlock = (name: string, text: string) => `\n\n[File: ${name}]\n\`\`\`\n${text.replace(/```/g, "'''")}\n\`\`\``;
const FILE_BLOCK = /\n*\[File: ([^\]\n]+)\]\n```\n([\s\S]*?)\n```/g;
/** (And the references to files and lines that went along: code/chatRef.tsx.) */
const split = (text: string) => {
  const { said, refs } = splitRefs(text.replace(FILE_BLOCK, ""));
  return { said: said.trim(), files: [...text.matchAll(FILE_BLOCK)].map((m) => ({ name: m[1], text: m[2] })), refs };
};
/** What a sent message holds after the words typed (its text files, its references to code), as it was sent: kept
 *  when the words are changed (Edit). */
const restOf = (text: string) => {
  const { said } = split(text),
    at = said ? text.indexOf(said) : 0;
  return at >= 0 ? text.slice(at + said.length) : "";
};
/** A pasted text this long becomes an attachment instead of filling the box: more than 2,000 characters, or more than
 *  40 lines. */
/** A chat's title as the name of a file (the zip of the chat's files): without what a file name can't have. */
const zipNameOf = (title: string) =>
  title
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60) || "files";
const longPaste = (t: string) => t.length > 2000 || t.split("\n").length > 40;
const MOST_FILES = 8,
  MOST_TEXT = 300_000,
  MOST_TYPED = 20_000;

/** A chat's unsent words, kept in the browser by chat (a new chat by where it's written); an empty box keeps nothing. */
const draftOf = (key: string) => {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
};
function keepDraft(key: string, text: string) {
  try {
    if (text.trim()) localStorage.setItem(key, text.slice(0, MOST_TYPED));
    else localStorage.removeItem(key);
  } catch {
    /* full: not kept */
  }
}

/** A picture as JPEG, at most 1568 px on its longer side: what vision models take, and small enough to keep. */
async function shrink(file: File): Promise<Picture> {
  const img = await createImageBitmap(file),
    scale = Math.min(1, 1568 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { type: "image/jpeg", data: canvas.toDataURL("image/jpeg", 0.85).split(",")[1] };
}

export function ChatView({
  hidden,
  chatId,
  theme,
  models,
  model,
  apps,
  onModel,
  onChat,
  onChanged,
  onOpenApp,
  onOpenSettings,
  onAppChanged,
  ask,
  side,
  project: inProject,
  run: runSaid,
  onProject,
  onCanBeProject,
  onRing,
}: Props) {
  const { t } = useTranslation("chat");
  const [messages, setMessages] = useState<Shown[]>([]);
  // What's typed and not sent stays with the chat (kept in the browser): going to another chat or place and back finds
  // it as it was, so a prompt can be carried between chats. A new chat keeps its own, the main one apart from a side
  // chat's and a project's.
  // (Once a new chat is made by its first message, what's typed after is that chat's.)
  const newKey = `chat-draft:${inProject ? `new-${inProject.id}` : side ? "new-side" : "new"}`;
  const keyNow = () => (id.current ? `chat-draft:${id.current}` : newKey);
  const [text, setText] = useState(() => inProject?.text || draftOf(chatId ? `chat-draft:${chatId}` : newKey));
  const textNow = useRef(text);
  textNow.current = text;
  const keptAt = useRef("");
  const keep = () => {
    const key = keyNow();
    if (keptAt.current && keptAt.current !== key) keepDraft(keptAt.current, "");
    keptAt.current = key;
    keepDraft(key, textNow.current);
  };
  useEffect(() => {
    const t = window.setTimeout(keep, 300);
    return () => window.clearTimeout(t);
  }, [text]);
  useEffect(() => () => keep(), []);
  const [attached, setAttached] = useState<Attached[]>([]);
  const [fileNote, setFileNote] = useState("");
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  /** How full the model's context is with this chat (the ring in the message box), and whether it's being summarized. */
  const [context, setContext] = useState<ContextUse | null>(null);
  const [squeezing, setSqueezing] = useState(false);
  /** The same of a chat in code mode, as Claude Code counts it itself; the ring's box is open; why summarizing failed. */
  const [codeContext, setCodeContext] = useState<ContextUse | null>(null);
  const [ringOpen, setRingOpen] = useState(false);
  /** What the chat is about for now ("Ask about this trip" on a trip in the list): the trip tools take it as the one meant. */
  const [focus, setFocus] = useState<Focus | null>(side?.focus || null);
  const [agent, setAgent] = useState(() => localStorage.getItem("portal-agent") !== "off");
  /** Deep research, for the next message only: it's researched on the web and answered with a report and its sources. */
  const [deep, setDeep] = useState(false);
  const id = useRef(chatId);
  /** The turn being written runs on the server by itself (it's watched, not streamed); nothing more can be sent
   *  meanwhile; the chat's saved messages are here; the project it belongs to ("": none). */
  const viaRun = useRef(false),
    busyNow = useRef(false),
    lockedNow = useRef(false);
  /** The turn whose events this page follows right now: when it started (0: started here, not said yet), the loop's
   *  round it belongs to, and the way to let go of it. */
  const following = useRef<{ since: number; round: number; ctrl: AbortController } | null>(null);
  /** Lets go of the turn that's followed (its stream is taken for dead, or for an older turn's): once it has ended
   *  here, the chat is looked at anew, whatever the runs' watch last said. */
  const letGo = useRef(false);
  const drop = () => {
    const f = following.current;
    if (f) {
      letGo.current = true;
      f.ctrl.abort();
    }
  };
  const [loaded, setLoaded] = useState(!chatId);
  const [ofProject, setOfProject] = useState(inProject?.id || "");
  const allRuns = useContext(Projects).runs;
  const stop = useRef<AbortController | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const formEl = useRef<HTMLFormElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  /** The artifact (a big code block of an answer) open in the panel beside the conversation, and the panel's element.
   *  The small chat has no room for one: there, code stays in the text. */
  const [art, setArt] = useState<string | null>(null);
  const [artPanel, setArtPanel] = useState<HTMLElement | null>(null);
  /** For the answer being written: the artifacts the panel opened on by itself, and whether the person closed it. */
  const artAuto = useRef({ opened: new Set<string>(), closed: false });
  /** What the panel is asked to show of the file besides the file itself (the preview, the lines an edit changed);
   *  the page last looked at in the preview; and the chat's name, for the download of all its files. */
  const [artShow, setArtShow] = useState<PanelShow | null>(null);
  const shows = useRef(0),
    lastPage = useRef(""),
    title = useRef("");
  /** Code is on (code/StepsMode.tsx): the files are beside the chat already, so no artifact opens by itself. */
  const coding = useRef(false);
  const sawPage = useCallback((fileId: string) => {
    lastPage.current = fileId;
  }, []);
  /** By itself (an artifact started to be written): once each in an answer, only in a wide window, and not after the
   *  person closed the panel during this answer. An edit that starts opens the page it changes, in the preview: the
   *  edited file if it is a page, else the page last looked at. A click on an edit shows the lines it changed. */
  const openArt = useCallback((key: string, byItself?: boolean, how?: OpenHow) => {
    const auto = artAuto.current;
    let to = key,
      show: PanelShow | null = null;
    if (byItself) {
      if (coding.current || auto.closed || auto.opened.has(key) || window.innerWidth <= ARTIFACT_WIDE) return;
      auto.opened.add(key);
      if (how?.edit) {
        const files = projectNow.current.files,
          own = files.find((f) => fileKey(f.id) === key);
        const page = own && isPage(own) ? own : files.find((f) => f.id === lastPage.current);
        if (page) {
          to = fileKey(page.id);
          show = { preview: true, n: ++shows.current };
        }
      }
    } else if (how?.marks?.length) show = { preview: false, marks: how.marks, n: ++shows.current };
    setArtShow(show);
    setArt(to);
  }, []);
  const closeArt = useCallback(() => {
    artAuto.current.closed = true;
    setArt(null);
  }, []);
  /** The chat's project: the code blocks the answers gave a file name, by name (the latest block of a name is the
   *  file). The panel goes from file to file, and a page's preview takes its styles, scripts and links from them. */
  const scanned = useRef<Parameters<typeof projectOf>[1]>(new Map());
  const project = useMemo(() => projectOf(side ? [] : messages, scanned.current), [side, messages]);
  const projectNow = useRef(project);
  projectNow.current = project;
  const openFile = useCallback((fileId: string) => setArt(fileKey(fileId)), []);
  const artFile = art ? project.files.find((f) => fileKey(f.id) === art) : undefined;
  const arts = useMemo(
    () => (side ? null : { ...project, shown: art, panel: artPanel, open: openArt, close: closeArt }),
    [side, project, art, artPanel, openArt, closeArt],
  );
  /** The suggestions of a skill (the notice above the message box) that were dismissed or acted on. */
  const [noticed, setNoticed] = useState(noticesDone);
  /** Keep going (loop/*): this chat's loop when it has one; for a new chat in that mode, the limits chosen, why the
   *  project can't have one, and that it's being started. Quiet: what it says between its steps is folded away, unless
   *  the person wants to see everything in this chat. */
  const loop = useLoop(id.current);
  const [loopOpt, setLoopOpt] = useState(loopOpts);
  const [cant, setCant] = useState<string | null>(null),
    [starting, setStarting] = useState(false);
  const [quietChat, setQuietChat] = useState(false),
    [loud, toggleLoud] = useLoud(id.current);
  const hush = (quietChat || !!loop?.quiet) && !loud;

  // Opened on a saved chat: its messages. (A new chat gets its id while its first answer streams; nothing to load.)
  useEffect(() => {
    if (chatId)
      api<Chat & { context?: ContextUse }>(`/api/chats/${chatId}?model=${encodeURIComponent(model)}`)
        .then((c) => {
          title.current = c.title || "";
          setMessages(c.messages);
          setContext(c.context || null);
          setCodeContext(c.code?.context || null);
          setFocus(c.focus || null);
          code.adopt(c.code);
          setOfProject(c.project || "");
          setLoop(chatId, c.loop);
          setQuietChat(!!c.quiet);
          setLoaded(true);
        })
        .catch(() => setLoaded(true));
    return () => stop.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!hidden) box.current?.focus();
  }, [hidden]);
  /** (Whether this chat is in sight: only then does its going somewhere move the page, see onEvent.) */
  const inSightNow = useRef(!hidden);
  inSightNow.current = !hidden;
  const asked = useRef(ask?.n || 0);
  useEffect(() => {
    if (ask && ask.n !== asked.current) {
      asked.current = ask.n;
      setFocus(ask.focus);
    }
  }, [ask]);
  // (Beside Mail: what it's about follows the email that's open, in the same conversation.)
  const sideFocus = side ? JSON.stringify([side.focus?.label, side.focus?.value]) : "";
  const sideFocusWas = useRef(sideFocus);
  useEffect(() => {
    if (side && sideFocus !== sideFocusWas.current) {
      sideFocusWas.current = sideFocus;
      setFocus(side.focus);
    }
  }, [sideFocus]); // eslint-disable-line react-hooks/exhaustive-deps
  const said = useRef(0),
    toolsOnce = useRef(false);
  useEffect(() => {
    const say = side?.say;
    if (!say || say.n === said.current || !model) return;
    said.current = say.n;
    toolsOnce.current = true;
    void send(say.text, []);
  }, [side?.say?.n, model]); // eslint-disable-line react-hooks/exhaustive-deps
  // The box grows with what's typed, up to its limit.
  const fitBox = useCallback(() => {
    const el = box.current;
    if (el?.clientWidth) {
      el.style.height = "26px";
      el.style.height = `${Math.min(200, el.scrollHeight)}px`;
    }
  }, []);
  useLayoutEffect(fitBox, [fitBox, text, hidden]);
  // (And when it comes into sight or gets another width: a project's chat is drawn before its column is on the page,
  // where there's nothing to measure.)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let width = 0;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== width) {
        width = el.clientWidth;
        fitBox();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitBox]);
  // The log follows the answer as it grows, unless they scrolled up to read.
  useLayoutEffect(() => {
    const el = log.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);
  /** Keeps the end in sight as an answer grows by itself (drawn as it's said), when the person was at the end. */
  const toEnd = useCallback(() => {
    const el = log.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, []);

  const usable = apps.filter((a) => a.enabled && a.running);
  const picked = models.models.find((m) => m.id === model);
  /** Code mode: the switch, the row with the folder, the folder's place around the chat (code/StepsMode.tsx). */
  /** Stop: a turn that runs on the server is told to stop there; one this page streams itself ends with the stream. */
  const stopTurn = () => {
    if (id.current) post(`/api/runs/${id.current}/stop`, {}).catch(() => stop.current?.abort());
    else stop.current?.abort();
  };
  /** A new chat of a project: in the project's folder, or in a separate copy of it (so it can't disturb the others). */
  const [apart, setApart] = useState(!!inProject?.apart);
  /** A code chat that has worked in its folder and isn't in a project yet can become one: its first chat. */
  const [making, setMaking] = useState(false);
  const makeProject = async () => {
    if (!id.current || making) return;
    setMaking(true);
    try {
      const p = await post<{ id: string }>("/api/projects", { fromChat: id.current, folder: code.folder });
      setOfProject(p.id);
      onProject?.(p.id);
    } catch (e) {
      setFileNote(t("project.makeError", { error: (e as Error).message }));
    }
    setMaking(false);
  };
  const run = runSaid || (id.current ? allRuns[id.current] : undefined);
  const runNow = useRef(run);
  runNow.current = run;
  /** Reading aloud (voice/ReadAloud.tsx): answers are known by this view and their place in it; with "by themselves"
   *  on, the answer being written is read as it comes. */
  const [readKey] = useState(() => Math.random().toString(36).slice(2));
  /** Conversation mode (voice/Talk.tsx): what was said is sent as it is, once it has all been heard. */
  const talkNow = useRef<ReturnType<typeof useTalk> | null>(null);
  // (Not while conversation mode is on: it speaks the reply itself, and the two would say it twice.)
  useReadAlong(messages, readKey, hidden || !!talkNow.current?.on);
  /** Voice input (voice/Voice.tsx): what was said goes into the box where the cursor is, with a space after it. */
  // (In conversation mode what the microphone has to say shows in the mode's bar, where the person is looking.)
  const voice = useVoice({
    box,
    onNote: (n) => {
      if (talkNow.current?.on) talkNow.current.note(n);
      else setFileNote(n);
    },
    whole: !!talkNow.current?.on,
    onLevel: (v) => talkNow.current?.level(v),
    onText: (said, { from, to }) => {
      if (talkNow.current?.on) return talkNow.current.heard(said);
      let caret = 0;
      setText((now) => {
        const before = now.slice(0, Math.min(from, now.length)),
          after = now.slice(Math.min(to, now.length));
        const put = `${before && !/\s$/.test(before) ? " " : ""}${said} `;
        caret = before.length + put.length;
        return (before + put + after).slice(0, MOST_TYPED);
      });
      requestAnimationFrame(() => {
        box.current?.focus();
        box.current?.setSelectionRange(caret, caret);
      });
    },
  });
  // (With Code on there is no Agent switch: the conversation has its tools and tasks.)
  const codeOn = useRef(!!inProject);
  const talk = useTalk({
    agent: agent || codeOn.current,
    chatId: id.current,
    paceKey: readKey,
    model,
    models,
    busy,
    messages,
    voice,
    onOpenSettings,
    send: (said, news) => {
      const why = !model
        ? ("noModel" as const)
        : busy && (!viaRun.current || !id.current)
          ? ("busy" as const)
          : undefined;
      if (!why) void send(said, [], undefined, undefined, news);
      return why;
    },
    redo: (at, said) => {
      if (!canEdit(at)) return false;
      void send(said, [], at, true);
      return true;
    },
    stopReply: () => stopTurn(),
  });
  talkNow.current = talk;
  useCommands(side ? null : formEl, side ? {} : { "chat.talk": () => talk.toggle() });
  /** The file or lines open in the editor beside this chat, and those added on purpose, as references (code/chatRef.tsx).
   *  In code mode they sit on the folder's row, after the folder; otherwise with the attachments. */
  const refs = useChatRefs({ form: formEl, box, on: !side, onNote: setFileNote });
  const chatMode = useChatMode();
  const code = useStepsMode({
    side: !!side,
    picked,
    messages,
    busy,
    chatId: id.current,
    text,
    setText,
    box,
    log,
    onOn: () => {},
    onStop: stopTurn,
    embed: inProject ? { ...inProject, loopable: !!inProject.create && !!inProject.started && !id.current } : undefined,
    rowEnd: (looping) => (
      <>
        {looping ? (
          <span className="steps-place on fixed" title={t("place.loopTip")}>
            <Files /> <span>{t("place.separate")}</span>
          </span>
        ) : inProject?.create && !id.current ? (
          <button
            type="button"
            className={`steps-place${apart ? " on" : ""}`}
            aria-pressed={apart}
            onClick={() => setApart((a) => !a)}
            title={
              apart ? (inProject.apart ? t("place.separateBusyTip") : t("place.separateTip")) : t("place.folderTip")
            }
          >
            {apart ? (
              <>
                <Files /> <span>{t("place.separate")}</span>
              </>
            ) : (
              <>
                <Folder /> <span>{t("place.folder")}</span>
              </>
            )}
          </button>
        ) : (
          !inProject &&
          !ofProject &&
          onProject &&
          id.current &&
          lockedNow.current && (
            <button
              type="button"
              className="steps-to-project"
              disabled={making}
              title={t("project.makeTip")}
              onClick={makeProject}
            >
              {making ? <LoaderCircle className="spin" /> : <FolderKanban />} <span>{t("project.make")}</span>
            </button>
          )
        )}
        {refs.chips}
      </>
    ),
  });
  useEffect(() => {
    codeOn.current = code.on;
  });
  const sharp = useSharpen({
    text,
    setText,
    model,
    folder: code.on ? code.folder : undefined,
    project: inProject?.id || ofProject || undefined,
    box,
    onNote: setFileNote,
    most: MOST_TYPED,
  });
  // (The mode changed: what was said about Keep going no longer stands.)
  useEffect(() => {
    if (!code.loop) setCant(null);
  }, [code.loop]);
  // Between two rounds nothing is being written, and the loop goes on all the same. Whenever it says it moved on (a
  // new round, another step of one) while this page follows no turn, the chat is read again and, when a turn runs,
  // that turn is joined: the loop's own word is a second way to learn of a new round, beside the run's state. And when
  // it says it's a round further than the turn this page still follows, that turn is over: it's let go of, and the
  // one that runs is joined.
  const loopAt = loop ? `${loop.status}|${loop.rounds.length}` : "",
    loopRound = loop ? roundOf(loop) : 0;
  const roundNow = useRef(loopRound);
  roundNow.current = loopRound;
  useEffect(() => {
    if (!loopAt || !loaded || !id.current) return;
    const f = following.current;
    if (!busyNow.current) void catchUp();
    else if (f && loopRound > f.round) drop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loopAt]);
  lockedNow.current = code.locked;
  const could = !inProject && !ofProject && code.on && code.locked && id.current ? id.current : null;
  useEffect(() => {
    onCanBeProject?.(could);
  }, [could]); // eslint-disable-line react-hooks/exhaustive-deps
  coding.current = code.on;
  /** What the chat does: only talks, uses the apps and tools, or works in a folder. And deep research, for the next message. */
  const does: Does = code.on ? "code" : agent ? "agent" : "chat";
  const pickDoes = (d: Does) => {
    if (d === "research") {
      if (web) setDeep((on) => !on);
      else onOpenSettings({ place: "search" });
      return;
    }
    code.turn(d === "code");
    if (d !== "code") {
      localStorage.setItem("portal-agent", d === "agent" ? "on" : "off");
      setAgent(d === "agent");
    }
  };
  /** Web search is set up (Settings → Web search): what deep research, and looking things up, go through. */
  const web = !!apps.find((a) => a.id === "web" && a.builtIn)?.running;

  /** Pictures and text files, picked, pasted or dropped. Anything else is said, not sent. */
  async function attach(list: Iterable<File>) {
    const add: Attached[] = [],
      skipped: string[] = [];
    for (const f of list) {
      try {
        if (f.type.startsWith("image/")) add.push({ name: f.name || "picture", picture: await shrink(f) });
        else if ((f.type.startsWith("text/") || TEXT_FILE.test(f.name)) && f.size <= 300_000)
          add.push({ name: f.name, text: await f.text() });
        else skipped.push(f.name);
      } catch {
        skipped.push(f.name);
      }
    }
    setAttached((now) => [...now, ...add].slice(0, MOST_FILES));
    setFileNote(skipped.length ? t("attach.skipped", { files: formatList(skipped) }) : "");
  }
  /** A long text pasted into the box: attached as a text file ("Pasted text", "Pasted text 2"…) instead. Says so when
   *  it can't be, and then nothing is pasted (the box would cut it off without a word). */
  function attachPaste(pasted: string) {
    const whole = pasted.replace(/\r\n?/g, "\n");
    if (whole.length > MOST_TEXT) return setFileNote(t("attach.pasteTooLong", { max: formatNumber(MOST_TEXT) }));
    setAttached((now) => {
      const full = now.length >= MOST_FILES,
        names = new Set(now.map((f) => f.name));
      setFileNote(full ? t("attach.tooMany", { count: MOST_FILES }) : "");
      if (full) return now;
      let n = 1;
      while (names.has(n === 1 ? "Pasted text" : `Pasted text ${n}`)) n++;
      return [...now, { name: n === 1 ? "Pasted text" : `Pasted text ${n}`, text: whole, pasted: true }];
    });
  }
  /** The attachment being read (its place in `attached`), in the reader. */
  const [reading, setReading] = useState<number | null>(null);
  const read = reading === null ? null : attached[reading];
  /** Back into the box as typed text, at the end of what's there, and the chip goes. */
  function unattach(i: number) {
    const f = attached[i];
    if (!f || !("text" in f)) return;
    setText((now) => (now && !now.endsWith("\n") ? `${now}\n` : now) + f.text);
    setAttached((now) => now.filter((_, n) => n !== i));
    setReading(null);
    box.current?.focus();
  }

  /** Changes the answer being written (always the last message). */
  const edit = (fn: (m: Shown) => Shown) => setMessages((all) => [...all.slice(0, -1), fn(all[all.length - 1])]);
  const addDelta = (type: "text" | "thinking", delta: string) =>
    edit((m) => {
      const parts = [...(m.parts || [])],
        last = parts[parts.length - 1];
      if (last?.type === type) parts[parts.length - 1] = { ...last, text: last.text + delta };
      else parts.push({ type, text: delta });
      return { ...m, parts };
    });

  /** Counts the answers finished here: the usage warning in the message box is asked for again after each. */
  const [answered, setAnswered] = useState(0);
  /** Sends what's in the box; or, with `retryAt`, the message at that place again (the Retry button): the same text
   *  and pictures as a new turn, and the empty or failed answer after it is replaced by the new one, not added to.
   *  With `redo` too (Edit): `what` takes the place of that message, and everything after it goes. */
  async function send(what = text, files = attached, retryAt?: number, redo?: boolean, news?: News) {
    // While it asks a question, what's sent is the answer to it, not a new message. (A retry never is.)
    if (retryAt == null && what === text && code.submit()) return;
    // One of the chat's own commands ("/compact", "/context"): done here, nothing is sent.
    if (retryAt == null && what === text && slash.done(what)) return;
    // A retry: only when nothing is being written and the answer it replaces is still the one that never came.
    if (
      retryAt != null &&
      (!id.current || busy || busyNow.current || (redo ? !canEdit(retryAt) : !noAnswer(messages[retryAt + 1])))
    )
      return;
    const images = files.flatMap((f) => ("picture" in f ? [f.picture] : []));
    const plain = what.trim() + files.map((f) => ("text" in f ? fileBlock(f.name, f.text) : "")).join("");
    // (The references go along only with what's sent from the box, not with a retry or a suggestion that was clicked.)
    const fromBox = retryAt == null && what === text && files === attached,
      refText = fromBox && !slash.forHarness(what) ? refs.text(!!code.body) : "";
    if (!plain && !images.length && !(fromBox && refs.pinned)) return;
    const q = plain + (plain ? refText : refText.replace(/^\n+/, ""));
    // While it works, what's sent waits in the chat's queue, and is picked up when the model is ready for it.
    if (busy) {
      const chat = id.current;
      if (!viaRun.current || !chat) return;
      setText("");
      setAttached([]);
      if (fromBox) refs.clear();
      setReading(null);
      setFileNote("");
      queueSend(chat, q, images).catch((e) => {
        setText((now) => now || what);
        setFileNote(t("queue.error", { error: (e as Error).message }));
      });
      return;
    }
    // (In conversation mode the conversation model answers and never works in the folder: code mode needn't be ready.)
    if (!model || (!code.ready && !talk.on)) return;
    // Keep going: the server makes the chat (in a separate copy) and works on the ask by itself from here.
    if (code.loop && inProject && !id.current) {
      if (!what.trim() || busyNow.current) return;
      busyNow.current = true;
      setStarting(true);
      setCant(null);
      setFileNote("");
      void askAlerts(); // (asked the first time one is started: it tells them when it's done or needs them)
      try {
        const r = await loopStart({
          project: inProject.id,
          text: q,
          model,
          ...(images.length ? { images } : {}),
          ...(loopOpt.maxRounds ? { maxRounds: loopOpt.maxRounds } : {}),
          maxMinutes: loopOpt.maxMinutes,
          judge: "",
          finalJudge: judgeOf(loopOpt, models, model),
          quiet: loopOpt.quiet,
        });
        if ("cant" in r) setCant(r.cant);
        else {
          id.current = r.chatId;
          viaRun.current = true;
          stick.current = true;
          setText("");
          setAttached([]);
          if (fromBox) refs.clear();
          setReading(null);
          setMessages([{ role: "user", text: q, ...(images.length ? { images } : {}), at: Date.now() }]);
          inProject.started?.(r.chatId);
        }
      } catch (e) {
        setFileNote(t("loop.startError", { error: (e as Error).message }));
      }
      busyNow.current = false;
      setStarting(false);
      return;
    }
    // A chat that keeps going, between two rounds: what's said is a note for its next round, not a turn of its own.
    // (A retry is a turn of its own, though: it replaces the answer that never came.)
    if (retryAt == null && loopOpen(loop) && id.current) {
      if (!what.trim()) return;
      setText("");
      setAttached([]);
      if (fromBox) refs.clear();
      setReading(null);
      loopSay(id.current, q).then(
        () => setFileNote(t("loop.told")),
        (e) => {
          setText((now) => now || what);
          setFileNote(t("loop.tellError", { error: (e as Error).message }));
        },
      );
      return;
    }
    const research = deep && web && !talk.on;
    if (code.on && !talk.on) code.sent();
    busyNow.current = true;
    // (The first message of a new chat of a project: the chat is made now, where it was said to work.)
    if (inProject?.create && !id.current) {
      try {
        id.current = await inProject.create(apart ? "worktree" : "folder", model, code.body?.allow);
      } catch (e) {
        busyNow.current = false;
        setFileNote(t("chatStartError", { error: (e as Error).message }));
        return;
      }
    }
    if (retryAt == null) {
      setText("");
      setAttached([]);
      if (fromBox) refs.clear();
      setReading(null);
      setFileNote("");
    }
    setBusy(true);
    setDeep(false);
    stick.current = true;
    artAuto.current = { opened: new Set(), closed: false };
    // (A retry: the message stands as it is; its empty or failed answer becomes the one being written.)
    setMessages((all) =>
      retryAt != null && !redo
        ? [...all.slice(0, retryAt + 1), { role: "assistant", parts: [], model, at: Date.now(), live: true }]
        : [
            ...(redo ? all.slice(0, retryAt) : all),
            {
              role: "user",
              text: q,
              ...(images.length ? { images } : {}),
              ...(news ? { from: { chatId: news.taskId, title: news.title } } : {}),
              at: Date.now(),
            },
            { role: "assistant", parts: [], model, at: Date.now(), live: true },
          ],
    );
    const ctrl = (stop.current = new AbortController());
    viaRun.current = false;
    following.current = { since: 0, round: roundNow.current, ctrl };
    let whole = true;
    // (In conversation mode the conversation model answers, and the chat's own model does the tasks: talk.turn.)
    const body = {
      chatId: id.current,
      text: q,
      images,
      model,
      tools: agent || toolsOnce.current,
      ...(code.on ? {} : { allow: chatMode.allow }),
      focus,
      research,
      ...(code.body && !talk.on ? { code: code.body } : {}),
      ...(retryAt != null ? (redo ? { redo: retryAt } : { retry: true }) : {}),
      ...(talk.on ? talk.turn(news) : {}),
      browser: browserSettings(),
      screen: screenNow(),
    };
    try {
      // Where turns run on the server by themselves, this one is started there and watched; else it's streamed here.
      if (await runsLive()) {
        const r = await post<{ chatId: string }>("/api/runs", body);
        viaRun.current = true;
        if (!id.current) {
          id.current = r.chatId;
          onChat(r.chatId);
        }
        whole = await followRun(r.chatId, onEvent, ctrl.signal);
      } else await streamChat(body, onEvent, ctrl.signal);
    } catch (e) {
      if (!ctrl.signal.aborted) edit((m) => ({ ...m, error: (e as Error).message }));
    }
    ended();
    // (The stream broke off: what the server kept of the turn is what there is.)
    if (!whole && !ctrl.signal.aborted && id.current)
      api<Chat>(`/api/chats/${id.current}`)
        .then((now) => {
          if (!busyNow.current) setMessages(now.messages);
        })
        .catch(() => {});
  }
  /** The Retry button under a message whose answer never came: sends that message again (the same text and pictures),
   *  and the empty or failed answer is replaced by the new one. */
  const retry = (at: number) => {
    const m = messages[at];
    if (!m || m.role !== "user" || m.from || at !== messages.length - 2 || !noAnswer(messages[at + 1])) return;
    void send(
      m.text || "",
      (m.images || []).map((p) => ({ name: "picture", picture: p })),
      at,
    );
  };
  /** Whether a message gets its Retry button: its answer never came, nothing is loading or being written, and it is the
   *  last thing asked (a turn replaces the answer after the last message; an older failed answer stands with the chat
   *  that moved on past it). */
  const canRetry = (i: number) =>
    i === messages.length - 2 &&
    loaded &&
    !busy &&
    !(run && (run.state === "working" || run.state === "waiting")) &&
    !messages[i]?.from &&
    noAnswer(messages[i + 1]);
  /** The actions on a message (Edit on theirs, "Continue in a new chat from here" on an answer): only in a saved chat
   *  that is through, and never in one that keeps going (its rounds are its own). */
  const still =
    loaded &&
    !busy &&
    !starting &&
    !!id.current &&
    !loop &&
    !(run && (run.state === "working" || run.state === "waiting"));
  const canEdit = (i: number) => still && !!model && messages[i]?.role === "user" && !messages[i].from;
  const canFork = (i: number) =>
    still && !side && messages[i]?.role === "assistant" && !messages[i].live && !noAnswer(messages[i]);
  /** The message of theirs being changed in place (Edit), by its place in the chat. */
  const [editing, setEditing] = useState<number | null>(null);
  /** Edit's Send: the changed text takes the place of that message (with its pictures, files and references), what came
   *  after it goes, and it's answered anew. */
  const resend = (at: number, said: string) => {
    const m = messages[at],
      rest = restOf(m?.text || "");
    if (!m || !canEdit(at) || (!said.trim() && !rest.trim() && !m.images?.length)) return;
    setEditing(null);
    void send(
      said.trim() + rest,
      (m.images || []).map((p) => ({ name: "picture", picture: p })),
      at,
      true,
    );
  };
  /** "Continue in a new chat from here": the chat up to and including this answer becomes a new chat (in the project,
   *  when this one is in one), which is opened. */
  const projectsHere = useContext(Projects),
    projectsNow = useRef(projectsHere);
  projectsNow.current = projectsHere;
  const [forking, setForking] = useState(false);
  const forkAt = async (at: number) => {
    if (!canFork(at) || forking) return;
    setForking(true);
    try {
      const r = await post<{ chatId: string; project?: string }>(`/api/chats/${id.current}/fork`, { at });
      onChanged();
      // (A chat of a project is shown in its project, once the page's list of projects has it.)
      if (r.project) {
        projectsNow.current.refresh();
        for (let i = 0; i < 40 && !projectsNow.current.byChat.has(r.chatId); i++)
          await new Promise((ok) => setTimeout(ok, 150));
      }
      projectsNow.current.openChat(r.chatId);
    } catch (e) {
      setFileNote(t("fork.error", { error: (e as Error).message }));
    }
    setForking(false);
  };
  /** One line of the answer as it comes: into the answer being written. */
  function onEvent(ev: ChatEvent) {
    if (ev.type === "chat") {
      title.current = ev.title || title.current;
      if (!id.current) {
        id.current = ev.id;
        onChat(ev.id);
      }
    } else if (ev.type === "text" || ev.type === "thinking") addDelta(ev.type, ev.delta);
    else if (ev.type === "notice") addDelta("text", `> ${ev.text}\n\n`);
    // The person asked this chat to take them somewhere (server/own/chats.ts, go_to; an app's tool that shows its page):
    // the frame goes there (App.tsx), unless they've gone elsewhere meanwhile. The conversation they talk with follows
    // them out of sight (the island), so it takes them places from there too.
    // (Where they were is kept first: "go back" goes there, appViews.ts.)
    else if (ev.type === "go") {
      // (In a conversation it has said where it's going before the view changes.)
      const to = ev.to,
        goNow = () => {
          leaving();
          window.dispatchEvent(new CustomEvent<GoPlace>("archmarshal-go", { detail: to }));
        };
      if (talkNow.current?.leads) void whenSaid().then(goNow);
      else if (inSightNow.current) goNow();
    } else if (ev.type === "tool" || ev.type === "research" || ev.type === "code")
      edit((m) => {
        const parts = [...(m.parts || [])],
          at = parts.findIndex((p) => p.type === ev.type && p.id === ev.part.id);
        if (at >= 0) parts[at] = ev.part;
        else parts.push(ev.part);
        return { ...m, parts };
      });
    else if (ev.type === "rate") {
      code.rate(ev.tokS, ev.doing, ev.slow);
      if (!code.on || talk.on) edit((m) => (m?.role === "assistant" && m.live ? { ...m, says: ev.doing } : m));
    }
    // A message of theirs that was waiting is picked up here: it shows at this place in the answer.
    else if (ev.type === "queued")
      edit((m) =>
        (m.parts || []).some((p) => p.type === "queued" && p.id === ev.id)
          ? m
          : {
              ...m,
              parts: [
                ...(m.parts || []),
                { type: "queued", id: ev.id, text: ev.text, ...(ev.images ? { images: ev.images } : {}) },
              ],
            },
      );
    else if (ev.type === "summary")
      edit((m) => ({ ...m, parts: [...(m.parts || []), { type: "summary", text: ev.text }] }));
    else if (ev.type === "context" || ev.type === "done") {
      if (ev.context?.harness) setCodeContext(ev.context);
      else if (ev.context) setContext(ev.context);
    } else if (ev.type === "error") edit((m) => ({ ...m, error: ev.error }));
    // (A setting the person allowed a chat to change, server/own/settings.ts: carried out in this page.)
    else if (ev.type === "setting") settingFromChat(ev, onModel);
  }
  /** The turn is through (or was stopped): nothing is being written any more. */
  function ended() {
    edit((m) =>
      m?.role !== "assistant"
        ? m
        : {
            ...m,
            live: false,
            parts: (m.parts || []).map((p) =>
              (p.type === "tool" || p.type === "research") && (p.status === "running" || p.status === "asking")
                ? { ...p, status: "error", note: "Stopped" }
                : p.type === "code" && (p.status === "running" || p.status === "asking")
                  ? { ...p, status: "error", note: "Stopped" }
                  : p,
            ),
          },
    );
    stop.current = null;
    busyNow.current = false;
    following.current = null;
    setBusy(false);
    setAnswered((n) => n + 1);
    onChanged();
    // The chat may be at work again already (a queued message became the next turn, "send now", a message from
    // another chat): that turn is joined.
    const anew = letGo.current;
    letGo.current = false;
    setTimeout(
      () => {
        const r = runNow.current;
        if (r && (r.state === "working" || r.state === "waiting") && !busyNow.current) join(r);
        else if (anew) void catchUp();
      },
      anew ? 150 : 700,
    );
  }
  /** A turn runs on the server that this page didn't start (it was loaded again meanwhile, or another chat sent this
   *  one a message): the chat is read again for what was asked, and the turn is followed from its start. */
  async function join(r: ChatRun, tries = 0) {
    const chat = id.current;
    if (!chat || busyNow.current) return;
    busyNow.current = true;
    const ctrl = new AbortController();
    following.current = { since: r.since, round: roundNow.current, ctrl };
    let started = false;
    try {
      const c = await api<Chat>(`/api/chats/${chat}`).catch(() => null);
      await followRun(
        chat,
        (ev) => {
          if (!started) {
            if (ev.type === "done") return;
            started = true;
            viaRun.current = true;
            stop.current = ctrl;
            setBusy(true);
            stick.current = true;
            artAuto.current = { opened: new Set(), closed: false };
            // (What the server kept of this turn's answer so far is left out: the events bring all of it again.)
            setMessages((now) => {
              const all: Shown[] = c?.messages || now;
              let cut = all.length;
              while (cut > 0 && all[cut - 1].role === "assistant") cut--;
              return [
                ...all.slice(0, cut),
                { role: "assistant", parts: [], model: r.model, at: r.since || Date.now(), live: true },
              ];
            });
          }
          onEvent(ev);
        },
        ctrl.signal,
        r.since,
      );
    } catch {
      /* the watching broke: the turn goes on, and is joined again below */
    }
    if (!started) {
      busyNow.current = false;
      following.current = null;
      // Nothing came, though the server said a turn runs (it wasn't there yet, or the asking failed): asked again a
      // few times, as long as it still says so. (Before, a join that found nothing was never tried again for that turn.)
      if (tries < 6)
        setTimeout(
          () => {
            const now = runNow.current;
            if (now && (now.state === "working" || now.state === "waiting") && !busyNow.current && id.current === chat)
              join(now, tries + 1);
          },
          1200 * (tries + 1),
        );
      return;
    }
    ended();
    if (!ctrl.signal.aborted)
      api<Chat>(`/api/chats/${chat}`)
        .then((now) => {
          if (!busyNow.current) setMessages(now.messages);
        })
        .catch(() => {});
  }
  const runKey = run && (run.state === "working" || run.state === "waiting") ? run.since || 1 : 0;
  // What was sent while it works and isn't picked up yet (the server says, so it's the same in every window).
  const picked_up = new Set(
    (messages[messages.length - 1]?.parts || []).flatMap((p) => (p.type === "queued" ? [p.id] : [])),
  );
  const queue = (run?.queue || []).filter((q) => !picked_up.has(q.id));
  /** A queued message comes back into the message box, to be changed (and sent again). */
  const unqueue = (q: Queued) => {
    if (!id.current) return;
    queueDrop(id.current, q.id).then(
      () => {
        setText((now) => (now ? `${q.text}\n${now}` : q.text));
        box.current?.focus();
      },
      (e) => setFileNote(t("queue.pickedUp", { error: (e as Error).message })),
    );
  };
  const queued = id.current && queue.length > 0 && (
    <QueueStack chatId={id.current} queue={queue} onEdit={unqueue} onError={(why) => setFileNote(why)} />
  );
  useEffect(() => {
    if (!runKey || !loaded || !run) return;
    const f = following.current;
    if (!busyNow.current) join(run);
    // (The turn this page started itself: now it's known when it began.)
    else if (f && !f.since) f.since = run.since;
    // The chat is on another turn than the one still followed here (its stream died without ending, as when the
    // server started again in the middle and the loop went on): that one is let go of, and `ended` joins the new one.
    // Before, the page stayed "busy" on the dead stream for good, and took up no later turn until it was loaded again.
    else if (f && f.since !== run.since) drop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runKey, loaded]);
  /** Looks at the chat anew when this page follows no turn: joins the turn that runs, else shows what was saved. */
  async function catchUp() {
    const chat = id.current;
    if (!chat || busyNow.current) return;
    const [now, runs] = await Promise.all([
      api<Chat>(`/api/chats/${chat}`).catch(() => null),
      api<ChatRun[]>("/api/runs").catch(() => null),
    ]);
    if (busyNow.current || id.current !== chat) return;
    const r = Array.isArray(runs) ? runs.find((x) => x.chatId === chat) : undefined;
    if (r && (r.state === "working" || r.state === "waiting")) return void join(r);
    if (now?.messages?.length) setMessages(now.messages);
  }
  // "Show it" in the loop's strip found no step that waits here (loop/LoopPanel.tsx): the turn followed, if any, is
  // let go of and joined afresh from its start; else the chat is looked at anew.
  const caught = useRef(() => {});
  caught.current = () => {
    if (busyNow.current && following.current) drop();
    else void catchUp();
  };
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<string>).detail === id.current) caught.current();
    };
    window.addEventListener(CATCH_UP, on);
    return () => window.removeEventListener(CATCH_UP, on);
  }, []);

  /** Summarizes the older messages now, instead of when the context is full. In code mode the conversation is the
   *  harness's, which does it itself (`keep`: what the summary should hold on to). Why it couldn't is said in
   *  the message box. */
  async function squeeze(keep = "") {
    const say = setFileNote;
    if (squeezing) return;
    if (!id.current) return say(t("compact.nothing"));
    if (busy || busyNow.current) return say(t("compact.busy"));
    setSqueezing(true);
    setFileNote("");
    try {
      const r = await post<{ done: boolean; summary: string; context: ContextUse | null }>(
        `/api/chats/${id.current}/compact`,
        { model, ...(code.on ? { code: true, keep } : {}) },
      );
      if (r.context?.harness) setCodeContext(r.context);
      else if (r.context) setContext(r.context);
      if (r.done)
        setMessages((all) =>
          all.at(-1)?.role === "assistant"
            ? [
                ...all.slice(0, -1),
                { ...all.at(-1)!, parts: [...(all.at(-1)!.parts || []), { type: "summary", text: r.summary }] },
              ]
            : all,
        );
      else say(t("compact.nothing"));
    } catch (e) {
      say(t("compact.error", { error: (e as Error).message }));
    }
    setSqueezing(false);
  }
  /** The chat's helpers (code mode's Task tool), for the pill in the message box and the map it opens. */
  const helpers = useMemo(() => helpersOf(messages), [messages]);
  /** Their map: opened from the pill, or at one helper from its card in an answer. */
  const helperMap = useHelperMap(helpers);
  /** The ring shows Claude Code's own count while Code is on, the estimate otherwise. */
  const ring = code.on ? codeContext : context;
  const squeezeNow = useRef(squeeze);
  squeezeNow.current = squeeze;
  useEffect(() => {
    if (onRing && !hidden) onRing({ context: ring, squeezing, compact: () => void squeezeNow.current() });
  }, [onRing, hidden, ring, squeezing]);
  const phone = usePhone() && !side;

  // The commands of the message box ("/" lists them, slash.tsx).
  const lastAnswer = () =>
    [...messages]
      .reverse()
      .find((m) => m.role === "assistant" && (m.parts || []).some((p) => p.type === "text" && p.text.trim()));
  const answerText = (m: Shown | undefined) =>
    (m?.parts || [])
      .flatMap((p) => (p.type === "text" ? [p.text.trim()] : []))
      .filter(Boolean)
      .join("\n\n");
  const commands: SlashCommand[] = [
    {
      name: "compact",
      group: t("slash.group"),
      about: t("slash.compact"),
      ...(code.on ? { hint: t("slash.compactHint") } : {}),
      run: (arg) => void squeeze(arg),
    },
    {
      name: "context",
      group: t("slash.group"),
      about: t("slash.context"),
      run: () => {
        if (ring) setRingOpen(true);
        else setFileNote(t("slash.contextEmpty"));
      },
    },
    {
      name: "clear",
      also: ["new", "reset"],
      group: t("slash.group"),
      about: t("slash.clear"),
      run: () => runCommand("chat.new"),
    },
    {
      name: "model",
      group: t("slash.group"),
      hint: t("slash.modelHint"),
      about: t("slash.model"),
      run: (arg) => {
        if (!arg) return formEl.current?.querySelector<HTMLButtonElement>(".model-btn")?.click();
        const words = arg.toLowerCase().split(/\s+/),
          hit = models.models.filter((m) =>
            words.every((w) => `${m.name} ${m.provider} ${m.id}`.toLowerCase().includes(w)),
          );
        if (hit.length) {
          onModel(hit[0].id);
          setFileNote(t("slash.modelPicked", { model: hit[0].name }));
        } else setFileNote(t("slash.modelNotFound", { name: arg }));
      },
    },
    {
      name: "usage",
      also: ["cost", "limits"],
      group: t("slash.group"),
      about: t("slash.usage"),
      run: () => runCommand("settings.usage"),
    },
    {
      name: "copy",
      group: t("slash.group"),
      about: t("slash.copy"),
      run: () => {
        const said = answerText(lastAnswer());
        if (!said) return setFileNote(t("slash.copyNone"));
        navigator.clipboard.writeText(said).then(
          () => setFileNote(t("common:actions.copied")),
          () => setFileNote(t("slash.copyError")),
        );
      },
    },
    {
      name: "export",
      group: t("slash.group"),
      about: t("slash.export"),
      run: () => {
        if (!messages.length) return setFileNote(t("slash.exportEmpty"));
        const md =
          `# ${title.current || t("slash.exportTitle")}\n\n` +
          messages
            .map(
              (m) =>
                `## ${m.role === "user" ? t("slash.exportYou") : theme.brand}\n\n${m.role === "user" ? (m.text || "").trim() : answerText(m)}`,
            )
            .join("\n\n") +
          "\n";
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
        a.download = `${
          (title.current || "chat")
            .replace(/[\\/:*?"<>|]+/g, " ")
            .trim()
            .slice(0, 60) || "chat"
        }.md`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      },
    },
    {
      name: "rename",
      group: t("slash.group"),
      hint: t("slash.renameHint"),
      about: t("slash.rename"),
      run: (arg) => {
        if (!id.current) return setFileNote(t("slash.renameNoChat"));
        if (!arg) return setFileNote(t("slash.renameNoName"));
        api(`/api/chats/${id.current}`, { method: "PATCH", body: JSON.stringify({ title: arg }) }).then(
          () => {
            title.current = arg.slice(0, 80);
            onChanged();
            setFileNote(t("slash.renamed"));
          },
          (e) => setFileNote(t("slash.renameError", { error: (e as Error).message })),
        );
      },
    },
    ...(code.on && code.setMode
      ? ([
          { name: "plan", group: t("slash.group"), about: t("slash.plan"), run: () => code.setMode!("plan") },
          { name: "auto", group: t("slash.group"), about: t("slash.auto"), run: () => code.setMode!("edits") },
        ] satisfies SlashCommand[])
      : []),
    {
      name: "settings",
      also: ["config"],
      group: t("slash.group"),
      about: t("slash.settings"),
      run: () => runCommand("settings.open"),
    },
    {
      name: "keybindings",
      also: ["keys"],
      group: t("slash.group"),
      about: t("slash.keybindings"),
      run: () => runCommand("settings.keys"),
    },
    {
      name: "help",
      group: t("slash.group"),
      about: t("slash.help"),
      run: () => {
        setText("/");
        box.current?.focus();
      },
    },
  ];
  // What they might write next, offered in the empty box after an answer (Tab takes it).
  const lastShown = messages[messages.length - 1];
  const suggest = useSuggest({
    can: !side && loaded && !code.answering && !code.loop && !loopOpen(loop) && !talk.on,
    busy,
    text,
    setText,
    model,
    chatId: id,
    box,
    answered: lastShown?.role === "assistant" && !lastShown.error && !lastShown.live && !lastShown.cut,
  });
  const slash = useSlash({
    text,
    setText,
    own: commands,
    folder: code.on && code.folder ? code.folder : "",
    model,
    onSend: (t) => void send(t, []),
  });
  /** "Ask about this trip": the chat is about it from the next message on, and the box is ready to type in. */
  const pick = (f: Focus) => {
    setFocus(f);
    box.current?.focus();
  };

  // A skill the model suggested in the latest answer: a notice above the message box, once the answer is whole.
  const latest = messages[messages.length - 1];
  const suggested =
    !busy && latest?.role === "assistant" && !latest.live
      ? [...(latest.parts || [])].reverse().find(isSkillNotice)
      : undefined;
  const settle = (partId: string) => {
    noticeDone(partId);
    setNoticed((now) => new Set(now).add(partId));
  };
  const notice = suggested && !noticed.has(suggested.id) && (
    <SkillNotice
      card={suggested.card}
      onDismiss={() => settle(suggested.id)}
      onAction={(a) => {
        settle(suggested.id);
        act(a, {
          appId: suggested.app,
          title: suggested.card.title,
          host: { onOpenApp, onFocus: pick, onSay: (t) => send(t, []) },
        });
      }}
    />
  );

  /** The attached pictures, in order; a click on one opens them all in the viewer, at the one clicked. */
  const pics = attached.filter((f): f is Extract<Attached, { picture: Picture }> => "picture" in f);
  const viewPic = (f: Extract<Attached, { picture: Picture }>) =>
    openPictures(
      pics.map((a) => ({ src: picSrc(a.picture), title: a.name })),
      pics.indexOf(f),
    );

  const composer = (
    <form
      ref={formEl}
      className={`cp-box${over ? " over" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) box.current?.focus();
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files") || refs.canDrop(e)) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!refs.drop(e)) attach(e.dataTransfer.files);
      }}
    >
      {slash.menu}
      {cant !== null && code.loop && <LoopCant why={cant} onClose={() => setCant(null)} />}
      <UsageBanner model={model} after={answered} />
      <StrataStart model={model} />
      {(attached.length > 0 || fileNote || sharp.note || (refs.any && !code.row)) && (
        <div className="cp-attach">
          {!code.row && refs.chips}
          {attached.map((f, i) =>
            "picture" in f ? (
              <span
                key={i}
                className="cp-file pic"
                role="button"
                tabIndex={0}
                title={t("attach.pictureTip")}
                onClick={() => viewPic(f)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    viewPic(f);
                  }
                }}
              >
                <img src={picSrc(f.picture)} alt={f.name} />
                <button
                  type="button"
                  title={t("common:actions.remove")}
                  onClick={(e) => {
                    e.stopPropagation();
                    setAttached((now) => now.filter((_, n) => n !== i));
                  }}
                >
                  <X />
                </button>
              </span>
            ) : (
              <span
                key={i}
                className="cp-file text att-tile"
                role="button"
                tabIndex={0}
                title={t("attach.fileTip", { name: f.name, size: sizeOf(f.text) })}
                onClick={() => setReading(i)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    setReading(i);
                  }
                }}
              >
                <FileText />
                <span className="att-name">{f.name}</span>
                {f.pasted && <small>{linesIn(f.text)}</small>}
                <button
                  type="button"
                  title={t("common:actions.remove")}
                  onClick={(e) => {
                    e.stopPropagation();
                    setReading(null);
                    setAttached((now) => now.filter((_, n) => n !== i));
                  }}
                >
                  <X />
                </button>
              </span>
            ),
          )}
          {fileNote && <span className="cp-note">{fileNote}</span>}
          {sharp.note}
          {attached.some((f) => "picture" in f) && picked?.vision === false && (
            <span className="cp-note">{t("attach.noVision", { model: picked.name })}</span>
          )}
        </div>
      )}
      {focus && (
        <span className="cp-focus" title={t("focus.tip", { item: focus.label })}>
          <AppIcon name={apps.find((a) => a.id === focus.app)?.icon} />{" "}
          <Trans t={t} i18nKey="focus.label" values={{ item: focus.label }} components={{ b: <b /> }} />
          <button type="button" title={t("common:actions.remove")} onClick={() => setFocus(null)}>
            <X />
          </button>
        </span>
      )}
      {code.row}
      {deep && web && !talk.on && (
        <span className="cp-focus cp-research" title={t("deep.onTip")}>
          <Telescope /> <b>{t("deep.label")}</b> <span className="muted">{t("deep.next")}</span>
          <button type="button" title={t("common:actions.remove")} onClick={() => setDeep(false)}>
            <X />
          </button>
        </span>
      )}
      {voice.preview && (
        <div
          className={`cp-voice-layer${voice.preview.final ? " final" : ""}`}
          aria-live="polite"
          title={voice.preview.final ? t("voicePreview.finalTip") : t("voicePreview.tip")}
        >
          {text.slice(0, voice.preview.from)}
          <em>
            {text.slice(0, voice.preview.from) && !/\s$/.test(text.slice(0, voice.preview.from)) ? " " : ""}
            {voice.preview.text || (voice.preview.final ? "" : t("voicePreview.listening"))}
          </em>
          {text.slice(voice.preview.to)}
        </div>
      )}
      <textarea
        ref={box}
        rows={1}
        maxLength={20000}
        value={text}
        className={voice.preview ? "cp-ghost" : undefined}
        readOnly={!!voice.preview || sharp.busy}
        placeholder={
          suggest.placeholder
            ? suggest.placeholder
            : code.answering
              ? code.answerHint
              : code.loop
                ? t("box.loopPlaceholder")
                : loopOpen(loop)
                  ? t("box.notePlaceholder")
                  : busy && viaRun.current
                    ? t("box.placeholder")
                    : inProject?.create && !id.current
                      ? t("box.taskPlaceholder")
                      : deep && web && !talk.on
                        ? t("box.researchPlaceholder")
                        : t("box.placeholder")
        }
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          const files = [...e.clipboardData.files],
            pasted = files.length ? "" : e.clipboardData.getData("text/plain");
          if (files.length) {
            e.preventDefault();
            attach(files);
          } else if (longPaste(pasted)) {
            e.preventDefault();
            attachPaste(pasted);
          }
        }}
        onKeyDown={(e) => {
          if (talk.keys(e) || voice.keys(e)) return;
          if (voice.preview) {
            if (e.key === "Enter") e.preventDefault();
            return;
          }
          if (slash.keys(e) || code.keys(e) || sharp.keys(e) || suggest.keys(e)) return;
          if (e.key === "ArrowUp" && !text && queue.length) {
            e.preventDefault();
            unqueue(queue[queue.length - 1]);
            return;
          }
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
      />
      {code.loop && <LoopStartRow models={models} model={model} opts={loopOpt} onOpts={setLoopOpt} />}
      <div className="cp-tools">
        {phone ? (
          <PlusMenu onFiles={attach} />
        ) : (
          <label className="cp-tool" title={t("attach.tip")}>
            <Paperclip />
            <input
              type="file"
              multiple
              hidden
              accept="image/*,text/*,.md,.csv,.json,.yaml,.yml,.xml,.ics,.log"
              onChange={(e) => {
                attach([...(e.target.files || [])]);
                e.target.value = "";
              }}
            />
          </label>
        )}
        {talk.mic || voice.button}
        {!side && talk.button}
        {/* Who answers: the model and, beside it, how much it thinks. */}
        {models.models.length ? (
          <div className="cp-group">
            <ModelMenu models={models} value={model} onChange={onModel} onOpenSettings={onOpenSettings} />
            <ThinkingPick
              model={talk.on ? talk.by : picked}
              code={code.on && !talk.on}
              talk={talk.on ? talk.thinking : undefined}
            />
          </div>
        ) : (
          <button type="button" className="cp-tool" onClick={() => onOpenSettings()}>
            <TriangleAlert /> {t("box.noModels")}
          </button>
        )}
        {ring && ring.used > 0 && (
          <ContextRing
            context={ring}
            busy={busy}
            squeezing={squeezing}
            open={ringOpen}
            onOpen={setRingOpen}
            onCompact={() => void squeeze()}
          />
        )}
        <HelpersPill
          helpers={helpers}
          title={title.current}
          model={model}
          context={ring}
          modelName={(id) => models.models.find((x) => x.id === id)?.name || ""}
        />
        {text.trim() && sharp.button}
        <span className="cp-tools-fill" />
        {/* What it does, and what it may do unasked. Deep research goes with the next message, whatever it does. */}
        {(code.offered || !code.on || code.mode) && (
          <div className="cp-group">
            {!inProject && (
              <PickMenu<Does>
                value={does}
                head={t("does.head")}
                title={t("does.tip", { mode: t(`does.${does}.label`) })}
                onPick={pickDoes}
                choices={[
                  { id: "chat", icon: MessageCircle, label: t("does.chat.label"), tip: t("does.chat.tip") },
                  { id: "agent", icon: Bot, label: t("does.agent.label"), tip: t("does.agent.tip") },
                  ...(code.offered
                    ? [
                        {
                          id: "code" as const,
                          icon: SquareTerminal,
                          label: t("does.code.label"),
                          tip: code.cant || t("does.code.tip"),
                          off: !!code.cant,
                        },
                      ]
                    : []),
                  ...(talk.on
                    ? []
                    : [
                        {
                          id: "research" as const,
                          icon: Telescope,
                          label: t("deep.label"),
                          tip: web ? t("deep.tip") : t("deep.needsWebTip"),
                          extra: true,
                          on: deep && web,
                        },
                      ]),
                ]}
              />
            )}
            {code.on ? code.mode : agent && chatMode.button}
          </div>
        )}
        {inProject && !talk.on && (
          <button
            type="button"
            className={`cp-tool cp-mode cp-deep${deep && web ? " on" : ""}`}
            aria-pressed={deep && web}
            title={web ? t("deep.tip") : t("deep.needsWebTip")}
            onClick={() => pickDoes("research")}
          >
            <Telescope />
          </button>
        )}
        {/* One button: while it works and there's nothing to send, it stops; as soon as something is written (or an
            answer picked), it sends that. */}
        {code.answering && code.canAnswer ? (
          <button type="submit" className="rc-send" title={t("send.answerTip")}>
            <ArrowUp />
          </button>
        ) : busy && (!(text.trim() || attached.length) || !viaRun.current || code.answering) ? (
          <button
            type="button"
            className="rc-send stop"
            title={code.on ? t("send.stopCodeTip") : t("send.stopTip")}
            onClick={stopTurn}
          >
            <Square />
          </button>
        ) : busy ? (
          <button type="submit" className="rc-send" title={t("send.queueTip")}>
            <ArrowUp />
          </button>
        ) : starting ? (
          <button type="button" className="rc-send" disabled title={t("send.starting")}>
            <LoaderCircle className="spin" />
          </button>
        ) : (
          <button
            type="submit"
            className="rc-send"
            title={code.on && code.why ? code.why : code.loop ? t("send.startTip") : t("send.tip")}
            disabled={
              (!text.trim() && !attached.length && !refs.pinned) ||
              (code.loop && !text.trim()) ||
              !model ||
              !code.ready ||
              sharp.busy
            }
          >
            <ArrowUp />
          </button>
        )}
      </div>
      {read && "text" in read && (
        <TextReader
          title={read.name}
          text={read.text}
          onClose={() => setReading(null)}
          actions={
            text.length + read.text.length + 1 <= MOST_TYPED && (
              <button type="button" className="btn small" onClick={() => unattach(reading!)}>
                {t("attach.insert")}
              </button>
            )
          }
        />
      )}
    </form>
  );

  if (!messages.length && side)
    return (
      <div className="chat side" hidden={hidden}>
        <div className="chat-log side-empty">
          <div className="side-hints">
            <div className="side-intro">
              <span className="side-badge">
                <Sparkles />
              </span>
              <b>{t("side.title")}</b>
              <span className="muted">
                {side.focus ? (
                  <Trans t={t} i18nKey="side.lead" values={{ item: side.focus.label }} components={{ i: <i /> }} />
                ) : (
                  t("side.leadAll")
                )}
              </span>
            </div>
            {side.hints.map((h) => (
              <button key={h} onClick={() => send(h, [])} disabled={!model}>
                <span>{h}</span>
                <ArrowRight />
              </button>
            ))}
          </div>
        </div>
        <div className="chat-foot">{composer}</div>
      </div>
    );
  // A chat that's there but not read yet: its own layout, quiet, until its messages are in (the welcome showed first
  // and the conversation jumped in after it). Lines like messages show only if it takes a moment.
  if (chatId && !loaded)
    return code.wrap(
      <div className={`chat${side ? " side" : ""}${code.on ? " coding" : ""}`} hidden={hidden}>
        <div className="chat-main">
          <div className="chat-log">
            <div className="chat-col chat-wait" aria-busy="true">
              <i />
              <i />
              <i className="mine" />
              <i />
            </div>
          </div>
          <div className="chat-foot">{composer}</div>
        </div>
      </div>,
      hidden,
    );
  if (!messages.length)
    return code.wrap(
      <div className={`chat${code.on ? " coding" : ""}`} hidden={hidden}>
        <div className={`welcome${inProject?.below ? " pj-home" : ""}`}>
          <div className={`mark${inProject ? " pj-mark" : ""}`}>
            {inProject ? (
              <>
                <FolderOpen /> {inProject.name}
              </>
            ) : (
              <>
                <Mark /> {theme.brand}
              </>
            )}
          </div>
          {inProject?.under}
          <p className="tagline">
            {inProject?.below
              ? t("welcome.projectHome")
              : inProject
                ? t("welcome.projectNew", { project: inProject.name })
                : code.on
                  ? t("welcome.code")
                  : theme.tagline}
          </p>
          {talk.bar}
          {composer}
          {code.loop && !sharpenUsed() && <p className="loop-tip">{t("welcome.sharpenTip")}</p>}
          {inProject?.below}
          <div className="suggest">
            {!code.on &&
              agent &&
              usable
                .flatMap((a) => a.examples)
                .slice(0, 4)
                .map((e) => (
                  <button key={e} onClick={() => send(e, [])}>
                    {e}
                  </button>
                ))}
            {!code.on && agent && !usable.length && <span className="muted">{t("welcome.noApps")}</span>}
          </div>
        </div>
      </div>,
      hidden,
    );

  return code.wrap(
    <div
      className={`chat${side ? " side" : ""}${art ? " with-art" : ""}${code.on ? " coding" : ""}`}
      hidden={hidden}
      data-chat={id.current || undefined}
    >
      <div className="chat-main">
        <HelperMapHost.Provider value={helperMap}>
          {quietChat && !loop && (
            <button
              type="button"
              className={`icon-btn quiet-mark${loud ? "" : " on"}`}
              aria-pressed={!loud}
              title={loud ? t("quiet.hideTip") : t("quiet.showTip")}
              onClick={toggleLoud}
            >
              <VolumeX />
            </button>
          )}
          <div
            className="chat-log"
            ref={log}
            onScroll={(e) => {
              const el = e.currentTarget;
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
            }}
          >
            <div className="chat-col">
              {messages.map((m, i) =>
                m.role === "user" ? (
                  roundTitle(m.from) ? (
                    <RoundMark key={i} m={m} />
                  ) : (
                    <Asked
                      key={i}
                      m={m}
                      retry={canRetry(i) ? () => retry(i) : undefined}
                      edit={
                        canEdit(i)
                          ? {
                              on: editing === i,
                              coding: code.on,
                              start: () => setEditing(i),
                              cancel: () => setEditing(null),
                              send: (said) => resend(i, said),
                            }
                          : undefined
                      }
                    />
                  )
                ) : (
                  <Answer
                    key={i}
                    at={i}
                    m={m}
                    apps={apps}
                    arts={arts}
                    quiet={hush}
                    host={
                      id.current
                        ? {
                            chatId: id.current,
                            model,
                            onOpenApp,
                            onAppChanged,
                            onFocus: pick,
                            onSay: (t) => send(t, []),
                          }
                        : null
                    }
                    fork={canFork(i) ? { busy: forking, go: () => void forkAt(i) } : undefined}
                    readKey={`${readKey}:${i}`}
                    onGrow={toEnd}
                  />
                ),
              )}
              {/* A question that waits for an answer is part of the conversation, at its end: the chat scrolls to it. */}
              {code.ask.dock}
            </div>
          </div>
          <div className="chat-foot">
            {code.status}
            {queued}
            {notice}
            {talk.bar}
            {composer}
          </div>
        </HelperMapHost.Provider>
      </div>
      {art && (
        <aside className="art-panel" ref={setArtPanel}>
          {artFile && (
            <FilePanel
              file={artFile}
              files={project.files}
              show={artShow}
              onFile={openFile}
              onPreviewed={sawPage}
              onClose={closeArt}
              zipName={zipNameOf(title.current)}
            />
          )}
        </aside>
      )}
    </div>,
    hidden,
  );
}

/** Changing a message of theirs in place (Edit): whether it's being changed, whether the chat works in a folder, and
 *  what Edit, Escape and Send do. */
type Editing = { on: boolean; coding: boolean; start: () => void; cancel: () => void; send: (said: string) => void };

/** What they sent: the pictures, the text files as chips, and what they wrote. And, when the answer to it never came,
 *  a quiet Retry under it; Copy and Edit under it on the pointer. */
function Asked({ m, retry, edit }: { m: Shown; retry?: () => void; edit?: Editing }) {
  const { t } = useTranslation("chat");
  const { said: all, files, refs } = split(m.text || "");
  // A message another chat of the project sent: said so above it, in that chat's colour, and a click shows that chat.
  const projects = useContext(Projects),
    from = m.from,
    sender = from && projects.byChat.get(from.chatId);
  const said =
    from && all.startsWith(`Message from ${from.title}:`)
      ? all.slice(`Message from ${from.title}:`.length).trim()
      : all;
  const [reading, setReading] = useState<number | null>(null);
  const read = reading === null ? null : files[reading];
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(said).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => {
        /* not allowed */
      },
    );
  };
  if (edit?.on) return <EditAsked said={said} edit={edit} />;
  return (
    <>
      <div className={`rc-msg me${from ? " from" : ""}`}>
        {from && (
          <button
            type="button"
            className="from-chat"
            title={t("asked.fromTip", { chat: sender?.title || from.title })}
            onClick={() => projects.openChat(from.chatId)}
          >
            <i />{" "}
            <Trans
              t={t}
              i18nKey="asked.from"
              values={{ chat: sender?.title || from.title }}
              components={{ b: <b /> }}
            />
          </button>
        )}
        {m.images?.length || files.length || refs.length ? (
          <div className="sent-files">
            {(m.images || []).map((p, i) => (
              <button
                key={i}
                type="button"
                className="sent-pic"
                title={t("attach.pictureTip")}
                onClick={() =>
                  openPictures(
                    m.images!.map((x) => ({ src: picSrc(x) })),
                    i,
                  )
                }
              >
                <img src={picSrc(p)} alt="" />
              </button>
            ))}
            {files.map((f, i) => (
              <button
                key={i}
                type="button"
                className="att-tile sent-file"
                title={t("attach.fileTip", { name: f.name, size: sizeOf(f.text) })}
                onClick={() => setReading(i)}
              >
                <FileText />
                <span className="att-name">{f.name}</span>
              </button>
            ))}
            {refs.length > 0 && <SentRefs refs={refs} />}
          </div>
        ) : null}
        {said}
        {read && <TextReader title={read.name} text={read.text} onClose={() => setReading(null)} />}
      </div>
      {(retry || edit || said) && (
        <div className={`rc-acts me${retry || copied ? " shown" : ""}`}>
          {said && (
            <button
              type="button"
              className="icon-btn"
              onClick={copy}
              title={copied ? t("common:actions.copied") : t("asked.copyTip")}
            >
              {copied ? <Check /> : <Copy />}
            </button>
          )}
          {edit && (
            <button
              type="button"
              className="icon-btn"
              onClick={edit.start}
              title={edit.coding ? t("asked.editCodeTip") : t("asked.editTip")}
            >
              <Pencil />
            </button>
          )}
          {retry && (
            <button type="button" className="link-btn rc-retry" onClick={retry}>
              <RotateCcw /> {t("common:actions.tryAgain")}
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** A message of theirs being changed, in its place: Enter (or Send) sends it anew, Escape (or Cancel) leaves it as it was. */
function EditAsked({ said, edit }: { said: string; edit: Editing }) {
  const { t } = useTranslation("chat");
  const [now, setNow] = useState(said);
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${Math.min(320, el.scrollHeight + 2)}px`;
    }
  }, [now]);
  useEffect(() => {
    const el = box.current;
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, []);
  return (
    <form
      className="rc-msg me editing"
      onSubmit={(e) => {
        e.preventDefault();
        edit.send(now);
      }}
    >
      <textarea
        ref={box}
        rows={1}
        value={now}
        maxLength={MOST_TYPED}
        aria-label={t("edit.aria")}
        onChange={(e) => setNow(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            edit.cancel();
          } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            edit.send(now);
          }
        }}
      />
      <div className="rc-edit-foot">
        {edit.coding && <span className="muted">{t("edit.filesNote")}</span>}
        <span className="fill" />
        <button type="button" className="btn small" title={t("common:actions.cancelEscTip")} onClick={edit.cancel}>
          {t("common:actions.cancel")}
        </button>
        <button type="submit" className="btn small primary" disabled={!now.trim() && !!said} title={t("edit.sendTip")}>
          {t("common:actions.send")}
        </button>
      </div>
    </form>
  );
}

type Host = Omit<CardHost, "partId" | "app"> | null;
/** What the chat knows about its artifacts; each text part adds its own text to it (see ArtifactHost). */
type Arts = Omit<ArtifactHost, "part" | "source" | "live"> | null;
function Answer({
  m,
  at,
  apps,
  arts,
  host,
  quiet,
  fork,
  readKey,
  onGrow,
}: {
  m: Shown;
  at: number;
  apps: AppInfo[];
  arts: Arts;
  host: Host;
  /** Only its steps and the last thing it said show. */ quiet?: boolean;
  /** "Continue in a new chat from here" under it, on the pointer (and whether that's being done). */ fork?: {
    busy: boolean;
    go: () => void;
  };
  /** What it's known by for reading aloud (Read aloud under it), and in conversation mode for drawing it as it's said. */ readKey: string;
  /** It grew without the chat's messages changing (drawn as it's said): the chat follows it down when it was at the end. */ onGrow?: () => void;
}) {
  const { t } = useTranslation("chat");
  // In conversation mode, what the voice hasn't said yet isn't drawn (voice/pace.ts); the message itself is whole.
  const { parts, paced } = usePaced(readKey, m.parts || []);
  useLayoutEffect(() => {
    if (paced) onGrow?.();
  });
  const aloud = useReadAloudShown(readKey, m);
  const lastText = quiet ? parts.map((p) => p.type).lastIndexOf("text") : -1;
  // Deep research: its sources number the report's citations, and are all listed under it.
  const research = parts.find((p): p is Research => p.type === "research");
  // What it did (thought, used a tool, researched) is a trail of steps; a text or a tool's card ends the trail, and
  // the next step starts a new one.
  const shown: ReactNode[] = [];
  let run: Step[] = [];
  const trail = () => {
    if (run.length) shown.push(<Trail key={`t${run[0].at}`} steps={run} live={!!m.live} apps={apps} />);
    run = [];
  };
  parts.forEach((p, i) => {
    const last = !!m.live && i === parts.length - 1;
    // (Quiet: what it said between its steps is left out, so the steps around it read as one run.)
    if (quiet && p.type === "text" && i !== lastText) return;
    if (p.type === "queued") {
      trail();
      shown.push(
        <div key={i} className="rc-msg me queued-in" title={t("answer.queuedTip")}>
          {(p.images || []).length > 0 && (
            <div className="sent-files">
              {p.images!.map((x, n) => (
                <button
                  key={n}
                  type="button"
                  className="sent-pic"
                  title={t("attach.pictureTip")}
                  onClick={() =>
                    openPictures(
                      p.images!.map((y) => ({ src: picSrc(y) })),
                      n,
                    )
                  }
                >
                  <img src={picSrc(x)} alt="" />
                </button>
              ))}
            </div>
          )}
          {split(p.text).said}
        </div>,
      );
      return;
    }
    // (A helper's own steps are shown with the helper, in the map the message box's pill opens: code/Helpers.tsx.)
    if (p.type === "code" && ofHelper(p)) return;
    if (!isStep(p)) {
      trail();
      shown.push(<PartView key={i} p={p} at={`${at}.${i}`} open={last} arts={arts} sources={research?.sources} />);
      return;
    }
    run.push({ p, at: i, now: p.type === "thinking" ? last : p.status === "running" || p.status === "asking" });
    if (p.type === "tool" && p.card && !isSkillNotice(p)) {
      trail();
      if (host)
        shown.push(
          <CardView
            key={`c${i}`}
            card={p.card}
            host={{ ...host, partId: p.id, app: apps.find((a) => a.id === p.app) }}
          />,
        );
    }
    // Archmarshal's own tools (Made.tsx): the OK one waits for in a plain chat, and what one made, to open.
    if (p.type === "tool" && p.status === "asking") {
      trail();
      shown.push(<OwnAsk key={`a${i}`} part={p} chatId={host?.chatId ?? null} />);
    }
    if (p.type === "tool" && p.shots) {
      const all = p.shots.map((x) => ({ src: picSrc(x) }));
      trail();
      shown.push(
        <div key={`s${i}`} className="sent-files screen-shots">
          {all.map((x, n) => (
            <button
              key={n}
              type="button"
              className="sent-pic"
              title={t("attach.pictureTip")}
              onClick={() => openPictures(all, n)}
            >
              <img src={x.src} alt="" />
            </button>
          ))}
        </div>,
      );
    }
    if ((p.type === "tool" || p.type === "code") && p.made) {
      trail();
      shown.push(<MadeCard key={`m${i}`} made={p.made} />);
    }
  });
  trail();
  return (
    <>
      <div className="rc-msg ai">
        {shown}
        {(m.live || paced) && (!parts.length || (m.live && m.says)) && (
          <span className="muted dots">{(m.live && m.says) || t("answer.thinking")}</span>
        )}
        {m.error && (
          <div className="msg-error">
            <TriangleAlert /> <span>{m.error}</span>
          </div>
        )}
        {m.cut && !m.live && (
          <div className="msg-error">
            <TriangleAlert /> <span>{t("answer.cutOff")}</span>
          </div>
        )}
        {research && <Sources r={research} />}
        {!m.live && <StepsFiles parts={parts} />}
        {!m.live && host && <TestsLine chatId={host.chatId} at={m.at} onSay={host.onSay} />}
      </div>
      {(fork || aloud) && (
        <div className={`rc-acts ai${fork?.busy ? " shown" : ""}`}>
          {aloud && <ReadAloudButton readKey={readKey} markdown={m.live ? "" : answerText(m)} />}
          {fork && (
            <button type="button" className="icon-btn" disabled={fork.busy} onClick={fork.go} title={t("fork.tip")}>
              {fork.busy ? <LoaderCircle className="spin" /> : <Split />}
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** Links in an answer open in a new tab (the chat stays where it is); a fenced code block gets its strip, colours and
 *  line numbers, or, when it's big, becomes an artifact. */
const MD = {
  a: ({ node: _node, ...props }: any) => <a {...props} target="_blank" rel="noreferrer" />,
  pre: Fence as any,
};
/** A report's citations ("[3]", "[1, 4]") as links to the sources they number. */
function cite(text: string, sources: WebSource[]) {
  const by = new Map(sources.map((s) => [s.n, s.url.replace(/[<>\s]/g, encodeURIComponent)]));
  return text.replace(/\[(\d{1,3}(?:\s*[,;]\s*\d{1,3})*)\](?!\()/g, (all, list: string) => {
    const ns = list.split(/\s*[,;]\s*/).map(Number);
    return ns.every((n) => by.has(n)) ? ns.map((n) => `[[${n}]](<${by.get(n)}>)`).join("") : all;
  });
}

/** Under a researched answer: every page it was written from, by its number in the text, and the pages that were
 *  opened but gave nothing. */
function Sources({ r }: { r: Research }) {
  const { t } = useTranslation("chat");
  if (!r.sources.length && !r.skipped.length) return null;
  const done = r.status === "done",
    uncited = done ? r.sources.filter((s) => !s.cited).length : 0;
  return (
    <div className="sources">
      {r.sources.length > 0 && (
        <>
          <h4>
            {t("sources.title")}{" "}
            <span>
              {t("sources.read", { count: r.sources.length })}
              {uncited ? ` · ${t("sources.uncited", { count: uncited })}` : ""}
            </span>
          </h4>
          <ol>
            {r.sources.map((s) => (
              <li key={s.n} value={s.n} className={done && !s.cited ? "uncited" : ""}>
                <a href={s.url} target="_blank" rel="noreferrer">
                  {s.title || s.url}
                </a>
                <small>
                  {[s.site, s.date].filter(Boolean).join(" · ")}
                  {done && !s.cited ? ` · ${t("sources.notCited")}` : ""}
                </small>
              </li>
            ))}
          </ol>
        </>
      )}
      {r.skipped.length > 0 && (
        <details>
          <summary>{t("sources.skipped", { count: r.skipped.length })}</summary>
          <ul>
            {r.skipped.map((s, i) => (
              <li key={i}>
                <a href={s.url} target="_blank" rel="noreferrer">
                  {s.title || s.url}
                </a>
                <small>{s.why}</small>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** The text of an answer. Its code blocks are told where they are (which part, its text, whether it's still being
 *  written), so the big ones can be artifacts. */
function TextPart({ text, at, live, arts }: { text: string; at: string; live: boolean; arts: Arts }) {
  const host = useMemo(() => (arts ? { ...arts, part: at, source: text, live } : null), [arts, at, text, live]);
  return (
    <div className="md">
      <Artifacts.Provider value={host}>
        <Markdown remarkPlugins={[remarkGfm]} components={MD}>
          {text}
        </Markdown>
      </Artifacts.Provider>
    </div>
  );
}

/** A part of an answer that isn't a step (Trail.tsx has those): its text, or the note that older messages were
 *  summarized. */
function PartView({
  p,
  at,
  open,
  arts,
  sources,
}: {
  p: Part;
  at: string;
  open: boolean;
  arts: Arts;
  sources?: WebSource[];
}) {
  const { t } = useTranslation("chat");
  if (p.type === "text")
    return <TextPart text={sources?.length ? cite(p.text, sources) : p.text} at={at} live={open} arts={arts} />;
  if (p.type === "summary")
    return (
      <details className="thinking summary">
        <summary>
          <Shrink /> {t("answer.summary")}
        </summary>
        <pre>{p.text.trim()}</pre>
      </details>
    );
  return null;
}
