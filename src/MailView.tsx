// Mail: the connected Gmail accounts as a mail client, shown once an account is connected (Settings → Accounts).
// A search bar across the top (Gmail's own search, or described in words for the model to find), a bar on the left
// with the accounts, the places and the labels, the conversations, and the opened one beside them, which never
// scrolls as a whole: the email being read fills what's left and scrolls by itself. Writing is MailCompose.tsx; a
// chat about the open conversation opens as a panel on the right.
//
// An email's own layout is shown in a frame that can run nothing and, until asked, loads nothing from the internet
// (pictures in an email tell its sender that it was opened). Nothing is deleted for good: the bin is Gmail's.
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  Archive,
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  ChevronDown,
  ExternalLink,
  FileText,
  Forward,
  ImageOff,
  Inbox,
  Languages,
  Menu,
  MailMinus,
  MailOpen,
  Mails,
  MessageCircleQuestion,
  Moon,
  Paperclip,
  PenLine,
  RefreshCw,
  Reply,
  ReplyAll,
  Search,
  SendHorizontal,
  SquarePen,
  ShieldAlert,
  Sparkles,
  Star,
  Sun,
  Tag,
  Trash2,
  TriangleAlert,
  Undo2,
  X,
  type LucideIcon,
} from "lucide-react";
import type { DeskAck, DeskCommand, DeskState, PortalView } from "../shared/mail-desk";
import type { Focus, ModelList } from "../shared/types";
import { api, post, streamLines } from "./api";
import { Avatar } from "./Avatar";
import { type ComposeHandle, type Draft, type Kept, MailCompose, emptyDraft } from "./MailCompose";
import { takeDesk, tellDesk } from "./mailDesk";
import { MailSubscriptions } from "./MailSubscriptions";
import { MailSearchInput } from "./MailSearchInput";
import { PhoneSheet } from "./phone/Sheet";
import { formatDateTime, formatList, formatNumber, formatTime, formatWhen, locale } from "./i18n/format";
import { linksLeave } from "./links";

interface Thread {
  id: string;
  account: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  count: number;
  unread: boolean;
  starred: boolean;
  attachment: boolean;
  draft: boolean;
}
interface Msg {
  id: string;
  account: string;
  subject: string;
  from: string;
  name: string;
  address: string;
  to: string;
  cc: string;
  replyTo: string;
  date: string;
  text: string;
  html: string;
  files: Kept[];
  mine: boolean;
  draft: boolean;
  threadId: string;
}
interface Full {
  id: string;
  account: string;
  subject: string;
  messages: Msg[];
  unread: boolean;
  starred: boolean;
  inbox: boolean;
  trash: boolean;
  spam: boolean;
  labels: string[];
}
interface Account {
  email: string;
  expired?: boolean;
  readOnly?: boolean;
}
interface Unread {
  total: number;
  by: Record<string, number>;
}
interface Page {
  accounts: Account[];
  threads: Thread[];
  next: string;
  unread?: Unread;
  signatures?: Record<string, string>;
}
interface Label {
  id: string;
  name: string;
}
/** What a card in the chat asked for: an email to show, or a draft to open for writing. */
export interface MailTarget {
  n: number;
  account?: string;
  id?: string;
  compose?: Partial<Draft>;
}

/** Gmail's box for all mail: no label. */
const ALL_MAIL = "";
/** The places: Gmail's id, the English name the model is told, the key of the name shown, the icon. */
const PLACES: [string, string, string, LucideIcon][] = [
  ["INBOX", "Inbox", "places.inbox", Inbox],
  ["STARRED", "Starred", "places.starred", Star],
  ["SENT", "Sent", "places.sent", SendHorizontal],
  ["DRAFT", "Drafts", "places.drafts", FileText],
  [ALL_MAIL, "All mail", "places.all", Mails],
  ["SPAM", "Spam", "places.spam", ShieldAlert],
  ["TRASH", "Bin", "places.bin", Trash2],
];
const UNDO: Record<string, string> = {
  archive: "inbox",
  inbox: "archive",
  trash: "untrash",
  untrash: "trash",
  spam: "notspam",
  notspam: "spam",
};
/** The toast after a move: keys of the mail namespace. */
const DONE: Record<string, string> = {
  archive: "toast.archived",
  inbox: "toast.movedToInbox",
  trash: "toast.movedToBin",
  untrash: "toast.restored",
  spam: "toast.markedSpam",
  notspam: "toast.movedToInbox",
};
const NOTIFY = "portal-mail-notify",
  DARK = "portal-mail-dark",
  LANG = "portal-mail-lang";
/** The languages offered for translating an email into; any other can be typed. */
const LANGS = [
  "English",
  "German",
  "French",
  "Spanish",
  "Italian",
  "Portuguese",
  "Dutch",
  "Polish",
  "Turkish",
  "Ukrainian",
  "Russian",
  "Arabic",
  "Chinese",
  "Japanese",
  "Korean",
];
const LANG_CODES: Record<string, string> = {
  English: "en",
  German: "de",
  French: "fr",
  Spanish: "es",
  Italian: "it",
  Portuguese: "pt",
  Dutch: "nl",
  Polish: "pl",
  Turkish: "tr",
  Ukrainian: "uk",
  Russian: "ru",
  Arabic: "ar",
  Chinese: "zh",
  Japanese: "ja",
  Korean: "ko",
};
/** A language as the person reads it: one of ours in the page's language, a typed one as typed. (The model is told the English name.) */
function langName(name: string) {
  try {
    return LANG_CODES[name]
      ? new Intl.DisplayNames([locale()], { type: "language" }).of(LANG_CODES[name]) || name
      : name;
  } catch {
    return name;
  }
}
/** The language last translated into, else the browser's own. */
function ownLang() {
  try {
    return (
      localStorage.getItem(LANG) ||
      new Intl.DisplayNames(["en"], { type: "language" }).of(navigator.language.split("-")[0]) ||
      "English"
    );
  } catch {
    return "English";
  }
}

/** As a mailbox shows it: the time for today's, the date for older ones. */
function when(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : formatWhen(d);
}
const size = (n: number) =>
  n > 1e6
    ? formatNumber(n / 1e6, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 })
    : n > 1e3
      ? formatNumber(Math.round(n / 1e3), { style: "unit", unit: "kilobyte" })
      : n
        ? formatNumber(n, { style: "unit", unit: "byte" })
        : "";
const address = (s: string) => (s.match(/<([^>]+)>/)?.[1] || s).trim().toLowerCase();
const re = (subject: string, mark: string) =>
  new RegExp(`^${mark}:`, "i").test(subject) ? subject : `${mark}: ${subject}`;

/** The email's own HTML as a page for the frame. Nothing in it may run or load, except pictures once allowed; the
 *  pictures that came inside the email are asked of the portal. `dark` turns a light email dark (and its pictures back). */
function page(m: Msg, pictures: boolean, dark: boolean) {
  const here = location.origin,
    inline = (cid: string) => `${here}/api/mail/inline?${new URLSearchParams({ account: m.account, id: m.id, cid })}`;
  const safe = m.html
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<meta\b[^>]*http-equiv[^>]*>/gi, "")
    .replace(/<base\b[^>]*>/gi, "")
    .replace(/(["'(])cid:([^"')\s>]+)/gi, (_m, lead: string, cid: string) => lead + inline(cid));
  return (
    `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: ${here}${pictures ? " https: http:" : ""}">` +
    `<base target="_blank"><style>html{color-scheme:light;background:#fff}body{margin:18px 22px;font:14px/1.5 system-ui,sans-serif;color:#222;overflow-wrap:anywhere}img{max-width:100%;height:auto}` +
    `${dark ? "html{background:#e6e6e4;filter:invert(1) hue-rotate(180deg)}img,video,picture>source,[background]{filter:invert(1) hue-rotate(180deg)}" : ""}</style>${safe}`
  );
}
/** An email's body, filling the room it's given and scrolling by itself: its own layout in a frame, or its plain text. */
function Body({ m, pictures, dark }: { m: Msg; pictures: boolean; dark: boolean }) {
  const { t } = useTranslation("mail");
  const doc = useMemo(() => (m.html ? page(m, pictures, dark) : ""), [m, pictures, dark]);
  if (!doc) return <pre className="mail-plain">{m.text || t("read.noText")}</pre>;
  // (In the installed app's window the frame is of this page's origin, so that its links can be sent to the default
  // browser from here (links.ts). Scripts stay off either way: by the sandbox, and by the page's own policy above.)
  return (
    <iframe
      key={`${pictures}${dark}`}
      className={`mail-frame${dark ? " dark" : ""}`}
      title={m.subject}
      sandbox={`allow-popups allow-popups-to-escape-sandbox${linksLeave() ? " allow-same-origin" : ""}`}
      referrerPolicy="no-referrer"
      srcDoc={doc}
    />
  );
}

interface Props {
  hidden: boolean;
  target: MailTarget | null;
  models: ModelList;
  model: string;
  onModel: (id: string) => void;
  scheme: "light" | "dark";
  /** Unread mail as the portal last counted it: when it changes, the list is looked at again. */
  unread: number;
  /** A chat about the open conversation, as a panel. */
  /** On the phone's page (phone/Phone.tsx): one column, the places as a row, the chat as a sheet. */
  phone?: boolean;
  chat: (
    side: { focus: Focus | null; hints: string[]; say?: { text: string; n: number } },
    key: number,
    hidden: boolean,
  ) => ReactNode;
  onSettings: () => void;
  /** What Mail shows, in the portal's words (shared/mail-desk.ts PortalView), whenever that changes: for "that one" and
   *  "the second one". Senders and subjects only, never what an email says. */
  onView?: (view: PortalView) => void;
}

export function MailView({
  hidden,
  phone,
  target,
  models,
  model,
  onModel,
  scheme,
  unread,
  chat,
  onSettings,
  onView,
}: Props) {
  const { t } = useTranslation("mail");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [smart, setSmart] = useState(false);
  const [box, setBox] = useState("INBOX");
  /** Mail → Subscriptions, in place of the list and the conversation. */
  const [subs, setSubs] = useState(false);
  const [account, setAccount] = useState("");
  const [list, setList] = useState<Page | null>(null);
  const [counts, setCounts] = useState<Unread>({ total: 0, by: {} });
  const [labels, setLabels] = useState<Record<string, Label[]>>({});
  const [checked, setChecked] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<{ account: string; id?: string; message?: string } | null>(null);
  const [thread, setThread] = useState<Full | null>(null);
  const [threadError, setThreadError] = useState("");
  const [shown, setShown] = useState("");
  /** The email being read, closed again by clicking its header (in a conversation of several). */
  const [closed, setClosed] = useState(false);
  const [folded, setFolded] = useState(true);
  const [pictures, setPictures] = useState(false);
  const [dark, setDark] = useState(() => localStorage.getItem(DARK) !== "off");
  const [labelling, setLabelling] = useState(false);
  /** One email put into another language by the model: shown in place of its text until the original is asked for. */
  const [tr, setTr] = useState<{
    id: string;
    lang: string;
    text: string;
    busy: boolean;
    show: boolean;
    error?: string;
  } | null>(null);
  const [langs, setLangs] = useState<{ find: string } | null>(null);
  const [lang, setLang] = useState(ownLang);
  const [writing, setWriting] = useState<{ draft: Draft; n: number } | null>(null);
  /** The chat beside Mail: one conversation that follows what's open (`focus`), kept while the panel is closed
   *  (`shown`), so opening it again goes on where it was. `say`: what the search bar asked it to find. */
  const [side, setSide] = useState<{
    key: number;
    focus: Focus | null;
    shown: boolean;
    say?: { text: string; n: number };
  } | null>(null);
  const chatting = !!side?.shown;
  /** On the phone: Mail's places live in the phone's drawer (its slot, phone/Phone.tsx), the accounts in a sheet. */
  const [slot, setSlot] = useState<HTMLElement | null>(null),
    [acctSheet, setAcctSheet] = useState(false);
  useEffect(() => {
    if (!phone) return;
    const find = () => setSlot(document.getElementById("ph-drawer-mail"));
    find();
    window.addEventListener("phone:drawer-slot", find);
    return () => window.removeEventListener("phone:drawer-slot", find);
  }, [phone]);
  const drawer = (open: boolean) => {
    if (phone) window.dispatchEvent(new CustomEvent("phone:drawer", { detail: open }));
  };
  const [notify, setNotify] = useState(
    () =>
      localStorage.getItem(NOTIFY) === "on" &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted",
  );
  const [note, setNote] = useState<{ text: string; undo?: { account: string; id: string; action: string } } | null>(
    null,
  );
  /** The compose window, as the chat's mail tools reach it; the command waiting for it to open; that it changed. */
  const composeRef = useRef<ComposeHandle | null>(null),
    opening = useRef(0);
  const [composeTick, setComposeTick] = useState(0);
  /** A chat asking the person whether to send the email being written (its card's Allow and Deny). */
  const [asking, setAsking] = useState<{ text: string; chat: string } | null>(null);
  const turn = useRef(0),
    pages = useRef(1),
    trans = useRef<AbortController | null>(null),
    langPop = useRef<HTMLSpanElement>(null),
    noteTimer = useRef(0);

  /** The list as it stands in Gmail. `quiet`: looked at again in the background, without a spinner or a jump. */
  const load = useCallback(
    async (more = "", quiet = false) => {
      const mine = ++turn.current;
      if (!quiet) {
        setLoading(true);
        setError("");
      }
      try {
        const got = await api<Page>(
          `/api/mail?${new URLSearchParams({ q, box, account, ...(more ? { page: more } : {}) })}`,
        );
        if (mine !== turn.current) return;
        if (more) pages.current++;
        else if (!quiet) pages.current = 1;
        setList((was) => {
          if (more && was) return { ...was, threads: [...was.threads, ...got.threads], next: got.next };
          // (Looked at again with older pages already shown: what's new goes on top, the rest stays.)
          if (quiet && was && pages.current > 1) {
            const fresh = new Set(got.threads.map((t) => `${t.account}/${t.id}`));
            return {
              ...got,
              threads: [...got.threads, ...was.threads.filter((t) => !fresh.has(`${t.account}/${t.id}`))],
              next: was.next,
            };
          }
          return got;
        });
        if (got.unread) setCounts(got.unread);
        setChecked(Date.now());
      } catch (e) {
        if (mine === turn.current && !quiet) setError((e as Error).message);
      }
      if (mine === turn.current && !quiet) setLoading(false);
    },
    [q, box, account],
  );
  useEffect(() => {
    load();
  }, [load]);
  // New mail shows by itself: looked at again every minute while Mail is in view, and when the portal counts more unread.
  const loadNow = useRef(load);
  loadNow.current = load;
  useEffect(() => {
    if (hidden) return;
    const again = () => {
      if (!document.hidden) loadNow.current("", true);
    };
    const timer = setInterval(again, 60_000);
    return () => clearInterval(timer);
  }, [hidden]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    loadNow.current("", true);
  }, [unread]);
  useEffect(() => {
    api<Record<string, Label[]>>("/api/mail/labels")
      .then(setLabels)
      .catch(() => {});
  }, []);

  const accounts = useMemo(() => list?.accounts.filter((a) => !a.expired) || [], [list]);
  const canWrite = (email: string) => accounts.some((a) => a.email === email && !a.readOnly);
  const senders = accounts.filter((a) => !a.readOnly).map((a) => a.email);
  const say = (text: string, undo?: { account: string; id: string; action: string }) => {
    setNote({ text, undo });
    clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(null), 9000);
  };
  const compose = (draft: Draft) => setWriting((was) => ({ draft, n: (was?.n || 0) + 1 }));
  const one = account || (accounts.length === 1 ? accounts[0].email : "");

  /** The focus of the chat: the conversation open, if any. */
  const focusOf = (t: Full | null): Focus | null =>
    t ? { app: "mail", label: t.subject.slice(0, 80), value: { account: t.account, id: t.messages.at(-1)!.id } } : null;
  /** Opens the chat beside Mail (the same conversation as before, if there was one), and has it find what's described. */
  const askChat = (text?: string) =>
    setSide((was) => ({
      key: was?.key || 1,
      focus: was?.focus ?? focusOf(thread),
      shown: true,
      ...(text ? { say: { text, n: (was?.say?.n || 0) + 1 } } : was?.say ? { say: was.say } : {}),
    }));
  /** A search: Gmail's own words, or (Ask) a description, which the chat looks for and shows in the list. */
  function search() {
    const text = typed.trim();
    if (!smart) {
      setQ(text);
      return;
    }
    if (!text) return;
    askChat(t("search.askPrompt", { text }));
    setTyped("");
  }
  const go = (patch: { box?: string; account?: string }) => {
    drawer(false);
    if (patch.box !== undefined) setSubs(false);
    setTyped("");
    setQ("");
    if (patch.box !== undefined) setBox(patch.box);
    if (patch.account !== undefined) {
      setAccount(patch.account);
      if (/^Label_/.test(patch.box ?? box)) setBox("INBOX");
    }
  };

  // What a card in the chat asked for: an email to show, or a draft to open.
  useEffect(() => {
    if (!target) return;
    if (target.compose)
      compose({ ...emptyDraft(target.compose.account || ""), ...target.compose, quote: !!target.compose.reply });
    if (target.compose?.thread && target.compose.account)
      setOpen({ account: target.compose.account, id: target.compose.thread });
    else if (target.account && target.id) setOpen({ account: target.account, message: target.id });
  }, [target]);

  // What the chat's mail tools ask (src/mailDesk.ts): done as the person would do it by hand, and answered.
  const deskNow = useRef<(cmd: DeskCommand) => void>(() => {});
  deskNow.current = (cmd) => {
    const ack = (a: Omit<DeskAck, "id">) =>
      tellDesk({ ack: { id: cmd.id, compose: composeRef.current?.state() ?? null, ...a } });
    if (cmd.do === "search") {
      setSubs(false);
      setSmart(false);
      setAccount("");
      setTyped(cmd.q);
      setQ(cmd.q);
      setOpen(null);
      return ack({ ok: true });
    }
    if (cmd.do === "open") {
      setSubs(false);
      setOpen({ account: cmd.account, id: cmd.thread });
      return ack({ ok: true });
    }
    if (cmd.do === "list") {
      setOpen(null);
      return ack({ ok: true });
    }
    if (cmd.do === "reload") {
      load("", true);
      if (open) readThread(open, true);
      return ack({ ok: true });
    }
    if (cmd.do === "asking") {
      setAsking(cmd.text ? { text: cmd.text, chat: cmd.chat } : null);
      return ack({ ok: true });
    }
    if (cmd.do === "report") {
      reportNow.current();
      return ack({ ok: true });
    }
    if (cmd.do === "compose") {
      const was = composeRef.current?.state();
      if (was && (was.to.trim() || was.subject.trim() || was.body.trim()))
        return ack({ ok: false, error: "An email is being written already." });
      opening.current = cmd.id;
      setSubs(false);
      compose({
        ...emptyDraft(String(cmd.draft.account || "")),
        ...(cmd.draft as Partial<Draft>),
        quote: !!cmd.draft.reply,
      });
      if (cmd.open) setOpen({ account: cmd.open.account, id: cmd.open.thread });
      return;
    }
    const c = composeRef.current;
    if (!c) return ack({ ok: false, error: "No email is being written." });
    if (cmd.do === "fill") {
      const r = c.fill(cmd.set, cmd.base);
      return ack({ ok: true, ...r });
    }
    if (cmd.do === "send")
      c.send(cmd.expect).then((error) =>
        tellDesk({
          ack: { id: cmd.id, ok: !error, ...(error ? { error } : {}), compose: composeRef.current?.state() ?? null },
        }),
      );
  };
  useEffect(() => takeDesk((cmd) => deskNow.current(cmd)), []);

  const openKey = open ? `${open.account}/${open.id || ""}/${open.message || ""}` : "";
  const readThread = useCallback(async (o: { account: string; id?: string; message?: string }, quiet = false) => {
    if (!quiet) {
      setThread(null);
      setThreadError("");
      setPictures(false);
      setFolded(true);
      setLabelling(false);
      setTr(null);
      setLangs(null);
      trans.current?.abort();
    }
    try {
      const t = await api<Full>(
        `/api/mail/thread?${new URLSearchParams({ account: o.account, ...(o.id ? { id: o.id } : { message: o.message || "" }) })}`,
      );
      setThread(t);
      // The email asked for (else the newest) is the one shown; read again after sending, the new one.
      setClosed(false);
      setShown(quiet ? t.messages.at(-1)!.id : t.messages.find((m) => m.id === o.message)?.id || t.messages.at(-1)!.id);
      return t;
    } catch (e) {
      if (!quiet) setThreadError((e as Error).message);
      return null;
    }
  }, []);
  useEffect(() => {
    if (!open) {
      setThread(null);
      return;
    }
    let gone = false;
    readThread(open).then((t) => {
      if (!t || gone) return;
      // The chat panel, when it's open, is about what's being read.
      setSide((was) => (was ? { ...was, focus: focusOf(t) } : was));
      // In Drafts, a draft opens for writing.
      const kept = t.messages.filter((m) => m.draft).at(-1);
      if (box === "DRAFT" && kept) continueDraft(kept);
      // Opened means read, as in any mailbox (for an account that may change things).
      if (!t.unread || !list?.accounts.some((a) => a.email === t.account && !a.readOnly)) return;
      post("/api/mail/move", { account: t.account, id: t.id, action: "read" })
        .then(() => {
          setList((was) =>
            was
              ? {
                  ...was,
                  threads: was.threads.map((x) =>
                    x.id === t.id && x.account === t.account ? { ...x, unread: false } : x,
                  ),
                }
              : was,
          );
          setCounts((c) => ({
            total: Math.max(0, c.total - 1),
            by: { ...c.by, [t.account]: Math.max(0, (c.by[t.account] || 0) - 1) },
          }));
        })
        .catch(() => {});
    });
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey]);

  /** Archive, bin, star, a label and the like, on the open conversation. */
  async function move(th: { account: string; id: string }, action: string, undoing = false) {
    try {
      await post("/api/mail/move", { account: th.account, id: th.id, action });
      const same = (x: Thread) => x.id === th.id && x.account === th.account,
        [verb, label] = action.split(":");
      if (action === "star" || action === "unstar") {
        setList((was) =>
          was ? { ...was, threads: was.threads.map((x) => (same(x) ? { ...x, starred: action === "star" } : x)) } : was,
        );
        setThread((was) => (was && was.id === th.id ? { ...was, starred: action === "star" } : was));
      } else if (verb === "label" || verb === "unlabel") {
        setThread((was) =>
          was && was.id === th.id
            ? { ...was, labels: verb === "label" ? [...was.labels, label] : was.labels.filter((l) => l !== label) }
            : was,
        );
      } else if (action === "unread") {
        setList((was) =>
          was ? { ...was, threads: was.threads.map((x) => (same(x) ? { ...x, unread: true } : x)) } : was,
        );
        setCounts((c) => ({ total: c.total + 1, by: { ...c.by, [th.account]: (c.by[th.account] || 0) + 1 } }));
        setOpen(null);
        say(t("toast.markedUnread"));
      } else {
        // It left the place being looked at (or came back to it).
        setOpen(null);
        if (undoing) load();
        else setList((was) => (was ? { ...was, threads: was.threads.filter((x) => !same(x)) } : was));
        say(DONE[action] ? t(DONE[action]) : t("toast.done"), undoing ? undefined : { ...th, action: UNDO[action] });
      }
    } catch (e) {
      say((e as Error).message);
    }
  }

  /** The email being read, in another language: the model's translation of its words, shown as it's written. */
  async function translate(m: Msg, into: string) {
    const to = into.trim().slice(0, 60);
    if (!to) return;
    trans.current?.abort();
    const ctrl = (trans.current = new AbortController());
    let text = "",
      failed = "";
    setLangs(null);
    setLang(to);
    localStorage.setItem(LANG, to);
    setTr({ id: m.id, lang: to, text: "", busy: true, show: true });
    try {
      await streamLines<{ type: string; delta?: string; error?: string }>(
        "/api/mail/ai",
        { task: "translate", model, draft: m.text, instruction: to },
        (ev) => {
          if (ctrl.signal.aborted) return;
          if (ev.type === "text" && ev.delta) {
            text += ev.delta;
            setTr((was) => (was ? { ...was, text } : was));
          }
          if (ev.type === "error") failed = ev.error || t("read.translateError");
        },
        ctrl.signal,
      );
    } catch (e) {
      if (!ctrl.signal.aborted) failed = (e as Error).message;
    }
    if (!ctrl.signal.aborted)
      setTr((was) => (was ? { ...was, text, busy: false, ...(failed ? { error: failed } : {}) } : was));
  }
  // The language menu closes on Escape and on a click elsewhere.
  const picking = !!langs;
  useEffect(() => {
    if (!picking) return;
    const away = (e: MouseEvent) => {
      if (!langPop.current?.contains(e.target as Node)) setLangs(null);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setLangs(null);
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [picking]);

  /** A reply (to the sender, or to everyone) or a forward of one email, ready to write. */
  function answer(m: Msg, kind: "reply" | "all" | "forward") {
    const me = address(m.account),
      back = m.mine ? m.to : m.replyTo || m.from;
    if (kind === "forward")
      return compose({
        ...emptyDraft(m.account),
        subject: re(m.subject, "Fwd"),
        forward: m.id,
        thread: m.threadId,
        ...(m.files.length ? { carry: { id: m.id, files: m.files } } : {}),
      });
    const others =
      kind === "all"
        ? [...(m.mine ? [] : m.to.split(",")), ...m.cc.split(",")]
            .map((s) => s.trim())
            .filter((s) => s && address(s) !== me && address(s) !== address(back))
        : [];
    compose({
      ...emptyDraft(m.account),
      to: back,
      cc: others.join(", "),
      subject: re(m.subject, "Re"),
      reply: m.id,
      thread: m.threadId,
      quote: true,
    });
  }
  /** A draft kept in Gmail, opened to go on writing. */
  async function continueDraft(m: Msg) {
    try {
      const r = await api<{
        draftId: string;
        messageId: string;
        thread: string;
        to: string;
        cc: string;
        bcc: string;
        subject: string;
        text: string;
        html: string;
        files: Kept[];
        inReplyTo: string;
        references: string;
      }>(`/api/mail/draft?${new URLSearchParams({ account: m.account, message: m.id })}`);
      compose({
        ...emptyDraft(m.account),
        to: r.to,
        cc: r.cc,
        bcc: r.bcc,
        subject: r.subject,
        html: r.html,
        ...(r.html ? {} : { text: r.text }),
        draftId: r.draftId,
        thread: r.thread,
        inReplyTo: r.inReplyTo,
        references: r.references,
        ...(r.files.length ? { carry: { id: r.messageId, files: r.files } } : {}),
      });
    } catch (e) {
      say((e as Error).message);
    }
  }
  const alerts = async () => {
    if (notify) {
      localStorage.setItem(NOTIFY, "off");
      return setNotify(false);
    }
    if (typeof Notification === "undefined") return say(t("toast.noNotifications"));
    if ((await Notification.requestPermission()) !== "granted") return say(t("toast.notificationsBlocked"));
    localStorage.setItem(NOTIFY, "on");
    setNotify(true);
    say(t("toast.alertsOn"));
  };

  const last = thread?.messages.at(-1),
    current = thread?.messages.find((m) => m.id === shown) || last;
  const remote = !!current && /<img\b[^>]*\bsrc\s*=\s*["']?https?:/i.test(current.html);
  const writable = thread ? canWrite(thread.account) : false;
  const several = !!current && (current.to.split(",").length > 1 || !!current.cc.trim());
  const own = thread ? labels[thread.account] || [] : [];
  // The place in English for the model (and the chat's mail tools), and as the person reads it.
  const placeOf = PLACES.find(([id]) => id === box),
    labelName = labels[one]?.find((l) => l.id === box)?.name;
  const place = q ? "Search" : placeOf?.[1] || labelName || "Mail";
  const placeShown = q ? t("places.search") : placeOf ? t(placeOf[2]) : labelName || t("places.mail");
  const boxUnread = box === "INBOX" && !q ? (account ? counts.by[account] || 0 : counts.total) : 0;
  // A long conversation folds its middle: the first email, the ones around the one being read, the last.
  const rows = useMemo(() => {
    const all = thread?.messages || [],
      at = all.findIndex((m) => m.id === current?.id);
    if (!folded || all.length <= 5) return all.map((m) => ({ m, gap: 0 }));
    const keep = new Set([0, at - 1, at, at + 1, all.length - 1].filter((i) => i >= 0 && i < all.length));
    const out: { m: Msg; gap: number }[] = [];
    let skipped = 0;
    all.forEach((m, i) => {
      if (keep.has(i)) {
        out.push({ m, gap: skipped });
        skipped = 0;
      } else skipped++;
    });
    return out;
  }, [thread, current, folded]);
  const told = tr && current && tr.id === current.id ? tr : null;
  const offered = langs
    ? [...new Set([lang, ...LANGS])].filter((l) =>
        `${l} ${langName(l)}`.toLowerCase().includes(langs.find.trim().toLowerCase()),
      )
    : [];
  // What Mail shows, told to the server (for the chat's mail tools) and to the portal (`onView`) a moment after it changes.
  const viewNow = useRef(onView);
  viewNow.current = onView;
  const reportNow = useRef(() => {});
  reportNow.current = () => {
    const threads = list?.threads || [],
      c = composeRef.current?.state() ?? null,
      reading = thread && open ? thread : null;
    const first = threads
      .slice(0, 3)
      .map((x, i) => `${i + 1}. ${x.from}: “${x.subject}” (${when(x.date)})`)
      .join("; ");
    const text = [
      subs
        ? "Mail shows the subscriptions (newsletters and lists)."
        : `${q ? `Mail's list shows what the search “${q}” finds` : `Mail shows ${place}`}: ${threads.length ? `${threads.length}${list?.next ? " or more" : ""} conversation${threads.length === 1 ? "" : "s"}${first ? `, ${first}` : ""}` : "nothing"}.`,
      reading
        ? `Open in the reading view: “${reading.subject}” from ${reading.messages.at(-1)?.mine ? "me" : reading.messages.at(-1)?.name}.`
        : "",
      c ? `An email is being written to ${c.to || "nobody yet"}, subject “${c.subject || "(none)"}”.` : "",
    ]
      .filter(Boolean)
      .join(" ")
      .slice(0, 600);
    const view: PortalView = {
      title: reading ? `Mail · ${reading.subject}` : `Mail · ${q ? `Search: ${q}` : place}`,
      text,
      items: threads
        .slice(0, 20)
        .map((x, i) => ({ id: `${x.account}/${x.id}`, label: `${i + 1}. ${x.from} · ${x.subject} · ${when(x.date)}` })),
    };
    const state: Partial<DeskState> = {
      query: q,
      place,
      items: threads.map((x) => ({
        account: x.account,
        id: x.id,
        from: x.from,
        subject: x.subject,
        date: x.date,
        ...(x.unread ? { unread: true } : {}),
      })),
      open: reading ? { account: reading.account, id: reading.id, subject: reading.subject } : null,
      compose: c,
      view,
    };
    tellDesk({ state });
    viewNow.current?.(view);
  };
  useEffect(() => {
    const t = setTimeout(() => reportNow.current(), 400);
    return () => clearTimeout(t);
  }, [list, q, place, thread, open, subs, writing, composeTick]);
  const Tool = ({
    title,
    icon: Icon,
    onUse,
    on,
    disabled,
  }: {
    title: string;
    icon: LucideIcon;
    onUse: () => void;
    on?: boolean;
    disabled?: boolean;
  }) => (
    <button
      className={`icon-btn${on ? " on" : ""}`}
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onUse}
    >
      <Icon />
    </button>
  );

  return (
    <div
      className={`mail${open ? " reading" : ""}${chatting ? " chatting" : ""}${phone ? " phone" : ""}`}
      hidden={hidden}
    >
      <form
        className={`mail-search${smart ? " smart" : ""}`}
        onSubmit={(e) => {
          e.preventDefault();
          search();
        }}
      >
        {phone ? (
          <button
            type="button"
            className="icon-btn mail-burger"
            aria-label={t("nav.places")}
            title={t("nav.places")}
            onClick={() => drawer(true)}
          >
            <Menu />
          </button>
        ) : smart ? (
          <Sparkles />
        ) : (
          <Search />
        )}
        <MailSearchInput
          value={typed}
          onChange={(v) => {
            setTyped(v);
            if (!v && !smart) setQ("");
          }}
          enabled={!smart}
          accounts={account ? [account] : accounts.map((a) => a.email)}
          labels={[...new Set((account ? labels[account] || [] : Object.values(labels).flat()).map((l) => l.name))]}
          placeholder={smart ? t("search.smartPlaceholder") : t("search.placeholder")}
        />
        {(typed || (q && !smart)) && (
          <button type="button" className="icon-btn" title={t("search.clearTip")} onClick={() => go({})}>
            <X />
          </button>
        )}
        <button
          type="button"
          className={`mail-smart${smart ? " on" : ""}`}
          title={smart ? t("search.smartOnTip") : t("search.smartOffTip")}
          onClick={() => {
            setSmart((on) => !on);
            document.querySelector<HTMLInputElement>(".mail-search input")?.focus();
          }}
        >
          <Sparkles /> {t("search.smart")}
        </button>
        {phone && accounts.length > 0 && (
          <button
            type="button"
            className="mail-acct-btn"
            aria-label={t("nav.accounts")}
            title={account || (accounts.length > 1 ? t("nav.allInboxes") : accounts[0].email)}
            onClick={() => setAcctSheet(true)}
          >
            {account || accounts.length === 1 ? (
              <Avatar name={account || accounts[0].email} />
            ) : (
              <span className="avatar all">
                <Inbox />
              </span>
            )}
          </button>
        )}
      </form>

      {phone && (
        <button
          className="btn primary mail-write"
          disabled={!senders.length}
          title={senders.length ? t("nav.writeTip") : t("nav.reconnectTip")}
          aria-label={t("nav.write")}
          onClick={() => compose(emptyDraft(senders.includes(account) ? account : senders[0] || ""))}
        >
          <PenLine />
        </button>
      )}
      {((nav: ReactNode) => (phone ? (slot ? createPortal(nav, slot) : null) : nav))(
        <nav className="mail-nav">
          {!phone && (
            <button
              className="btn primary mail-write"
              disabled={!senders.length}
              title={senders.length ? t("nav.writeTip") : t("nav.reconnectTip")}
              onClick={() => compose(emptyDraft(senders.includes(account) ? account : senders[0] || ""))}
            >
              <PenLine /> <span>{t("nav.write")}</span>
            </button>
          )}
          {accounts.length > 1 && !phone && (
            <>
              <button
                className={`mail-place${account ? "" : " on"}`}
                title={t("nav.allInboxes")}
                onClick={() => go({ account: "" })}
              >
                <Inbox />
                <span>{t("nav.allInboxes")}</span>
                {counts.total > 0 && <b>{formatNumber(counts.total)}</b>}
              </button>
              {accounts.map((a) => (
                <button
                  key={a.email}
                  className={`mail-place acct${account === a.email ? " on" : ""}`}
                  title={a.readOnly ? t("nav.readOnlyAccountTip", { email: a.email }) : a.email}
                  onClick={() => go({ account: a.email })}
                >
                  <Avatar name={a.email} />
                  <span>
                    {a.email.split("@")[0]}
                    <small>{a.email.split("@")[1]}</small>
                  </span>
                  {(counts.by[a.email] || 0) > 0 && <b>{counts.by[a.email]}</b>}
                </button>
              ))}
              <hr />
            </>
          )}
          {PLACES.map(([id, , key, Icon]) => (
            <button
              key={id}
              className={`mail-place${!subs && !q && box === id ? " on" : ""}`}
              title={t(key)}
              onClick={() => go({ box: id })}
            >
              <Icon />
              <span>{t(key)}</span>
              {id === "INBOX" && boxUnread > 0 && <b>{formatNumber(boxUnread)}</b>}
            </button>
          ))}
          <button
            className={`mail-place${subs ? " on" : ""}`}
            title={t("nav.subscriptions")}
            onClick={() => {
              drawer(false);
              setSubs(true);
              setOpen(null);
              setSide((was) => (was ? { ...was, shown: false } : was));
            }}
          >
            <MailMinus />
            <span>{t("nav.subscriptions")}</span>
          </button>
          {one && (labels[one] || []).length > 0 && (
            <>
              <hr />
              {(labels[one] || []).map((l) => (
                <button
                  key={l.id}
                  className={`mail-place${!q && box === l.id ? " on" : ""}`}
                  title={l.name}
                  onClick={() => go({ box: l.id })}
                >
                  <Tag />
                  <span>{l.name}</span>
                </button>
              ))}
            </>
          )}
          <span className="fill" />
          {accounts.some((a) => a.readOnly) && (
            <button
              className="mail-place warn"
              title={t("nav.readOnlyTip", {
                emails: formatList(accounts.filter((a) => a.readOnly).map((a) => a.email)),
              })}
              onClick={onSettings}
            >
              <TriangleAlert />
              <span>{t("nav.readOnly")}</span>
            </button>
          )}
          <button className="mail-place" title={notify ? t("nav.alertsOnTip") : t("nav.alertsOffTip")} onClick={alerts}>
            {notify ? <Bell /> : <BellOff />}
            <span>{notify ? t("nav.alertsOn") : t("nav.alertsOff")}</span>
          </button>
        </nav>,
      )}

      {acctSheet && (
        <PhoneSheet title={t("nav.accounts")} onClose={() => setAcctSheet(false)}>
          <div className="ph-card mail-accts">
            {accounts.length > 1 && (
              <button
                type="button"
                className={`mail-acct${account ? "" : " on"}`}
                onClick={() => {
                  go({ account: "" });
                  setAcctSheet(false);
                }}
              >
                <span className="avatar all">
                  <Inbox />
                </span>
                <span className="grow">
                  <b>{t("nav.allInboxes")}</b>
                </span>
                {counts.total > 0 && <i>{formatNumber(counts.total)}</i>}
                {!account && <Check className="tick" />}
              </button>
            )}
            {accounts.map((a) => (
              <button
                type="button"
                key={a.email}
                className={`mail-acct${account === a.email || accounts.length === 1 ? " on" : ""}`}
                onClick={() => {
                  go({ account: a.email });
                  setAcctSheet(false);
                }}
              >
                <Avatar name={a.email} />
                <span className="grow">
                  <b>{a.email}</b>
                  {a.readOnly && <small>{t("nav.readOnly")}</small>}
                </span>
                {(counts.by[a.email] || 0) > 0 && <i>{formatNumber(counts.by[a.email])}</i>}
                {(account === a.email || accounts.length === 1) && <Check className="tick" />}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn mail-acct-more"
            onClick={() => {
              setAcctSheet(false);
              onSettings();
            }}
          >
            {t("nav.manageAccounts")}
          </button>
        </PhoneSheet>
      )}

      {subs && (
        <MailSubscriptions
          account={account}
          several={accounts.length > 1 && !account}
          canWrite={canWrite}
          onSearch={(text, acct) => {
            setSubs(false);
            setSmart(false);
            setTyped(text);
            setQ(text);
            if (accounts.length > 1) setAccount(acct);
          }}
        />
      )}

      {!subs && (
        <div className="mail-list">
          <div className="mail-list-head">
            <b>{placeShown}</b>
            {boxUnread > 0 && <span>{t("list.unread", { count: boxUnread })}</span>}
            <span className="fill" />
            {!!checked && <small title={t("list.checkedTip")}>{formatTime(checked)}</small>}
            <button className="icon-btn" title={t("common:actions.refresh")} onClick={() => load()}>
              <RefreshCw className={loading ? "spin" : ""} />
            </button>
          </div>
          <div className="mail-items">
            {error && (
              <p className="warn mail-note">
                <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {error}{" "}
                <button className="link-btn" onClick={onSettings}>
                  {t("list.settings")}
                </button>
              </p>
            )}
            {list?.threads.map((x, i) => (
              <button
                key={`${x.account}-${x.id}`}
                className={`mail-item${x.unread ? " unread" : ""}${thread?.id === x.id && thread.account === x.account ? " on" : ""}`}
                onClick={() => setOpen({ account: x.account, id: x.id })}
              >
                <Avatar
                  name={
                    x.from
                      .split(",")
                      .map((s) => s.trim())
                      .filter((s) => s !== "me")
                      .at(-1) || "me"
                  }
                />
                <span className="who">
                  <b>
                    {x.from}
                    {x.count > 1 && <i> {formatNumber(x.count)}</i>}
                  </b>
                  {x.draft && <em>{t("list.draft")}</em>}
                  {x.starred && <Star className="starred" />}
                  {x.attachment && <Paperclip />}
                  <time>{when(x.date)}</time>
                </span>
                <span className="subject">{x.subject}</span>
                <small>{x.snippet}</small>
                {accounts.length > 1 && !account && <small className="acct">{x.account}</small>}
              </button>
            ))}
            {list && !list.threads.length && !error && !loading && (
              <div className="empty">{q ? t("list.noResults") : t("list.empty")}</div>
            )}
            {!list && !error && (
              <div className="mail-wait" aria-busy="true" aria-label={t("list.loading")}>
                {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                  <div key={n} className="mail-wait-row">
                    <i className="av" />
                    <span>
                      <i />
                      <i />
                      <i />
                    </span>
                  </div>
                ))}
              </div>
            )}
            {list?.next && (
              <button className="btn small mail-more" disabled={loading} onClick={() => load(list.next)}>
                {loading ? t("list.loadingMore") : t("list.older")}
              </button>
            )}
          </div>
        </div>
      )}

      {!subs && (
        <div className="mail-read">
          {!open && <div className="empty">{t("read.empty")}</div>}
          {open && !thread && threadError && (
            <div className="empty">
              <span className="warn">
                <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {threadError}
              </span>
              <br />
              <button className="link-btn" onClick={() => setOpen(null)}>
                <ArrowLeft /> {t("read.back")}
              </button>
            </div>
          )}
          {open && !thread && !threadError && (
            <div className="mail-wait read" aria-busy="true" aria-label={t("read.opening")}>
              <i className="title" />
              <div className="mail-wait-row">
                <i className="av" />
                <span>
                  <i />
                  <i />
                </span>
              </div>
              <span className="body">
                <i />
                <i />
                <i />
                <i />
              </span>
            </div>
          )}
          {thread && last && current && (
            <>
              <div className="mail-head">
                <button className="icon-btn mail-back" title={t("read.back")} onClick={() => setOpen(null)}>
                  <ArrowLeft />
                </button>
                <h1 title={thread.subject}>{thread.subject}</h1>
                <div className="mail-tools">
                  {writable && (
                    <>
                      {thread.trash ? (
                        <Tool title={t("read.restoreTip")} icon={Undo2} onUse={() => move(thread, "untrash")} />
                      ) : thread.spam ? (
                        <Tool title={t("read.notSpamTip")} icon={Inbox} onUse={() => move(thread, "notspam")} />
                      ) : (
                        <>
                          {thread.inbox ? (
                            <Tool title={t("read.archiveTip")} icon={Archive} onUse={() => move(thread, "archive")} />
                          ) : (
                            <Tool title={t("read.toInboxTip")} icon={Inbox} onUse={() => move(thread, "inbox")} />
                          )}
                          <Tool title={t("read.binTip")} icon={Trash2} onUse={() => move(thread, "trash")} />
                        </>
                      )}
                      <Tool title={t("read.markUnreadTip")} icon={MailOpen} onUse={() => move(thread, "unread")} />
                      <button
                        className={`icon-btn${thread.starred ? " on" : ""}`}
                        title={thread.starred ? t("read.unstarTip") : t("read.starTip")}
                        onClick={() => move(thread, thread.starred ? "unstar" : "star")}
                      >
                        <Star className={thread.starred ? "starred" : ""} />
                      </button>
                      {own.length > 0 && (
                        <span className="mail-pop">
                          <Tool
                            title={t("read.labelsTip")}
                            icon={Tag}
                            on={labelling || thread.labels.length > 0}
                            onUse={() => setLabelling((l) => !l)}
                          />
                          {labelling && (
                            <span className="mail-menu">
                              {own.map((l) => (
                                <label key={l.id} className="check">
                                  <input
                                    type="checkbox"
                                    checked={thread.labels.includes(l.id)}
                                    onChange={(e) => move(thread, `${e.target.checked ? "label" : "unlabel"}:${l.id}`)}
                                  />{" "}
                                  {l.name}
                                </label>
                              ))}
                            </span>
                          )}
                        </span>
                      )}
                      <i />
                    </>
                  )}
                  {remote && !pictures && (
                    <Tool title={t("read.picturesTip")} icon={ImageOff} onUse={() => setPictures(true)} />
                  )}
                  {scheme === "dark" && !!current.html && (
                    <Tool
                      title={dark ? t("read.originalColoursTip") : t("read.darkTip")}
                      icon={dark ? Sun : Moon}
                      onUse={() =>
                        setDark((d) => {
                          localStorage.setItem(DARK, d ? "off" : "on");
                          return !d;
                        })
                      }
                    />
                  )}
                  <a
                    className="icon-btn"
                    href={`https://mail.google.com/mail/?authuser=${encodeURIComponent(thread.account)}#all/${thread.id}`}
                    target="_blank"
                    rel="noreferrer"
                    title={t("read.gmailTip")}
                  >
                    <ExternalLink />
                  </a>
                  <i />
                  <button
                    className="mail-ai"
                    disabled={!model}
                    title={t("read.summarizeTip")}
                    onClick={() => askChat(t("side.hintSummary"))}
                  >
                    <Sparkles /> {t("read.summarize")}
                  </button>
                  <span className="mail-pop" ref={langPop}>
                    <button
                      className={`mail-ai${told || langs ? " on" : ""}`}
                      disabled={!model || !current.text.trim()}
                      aria-haspopup="listbox"
                      aria-expanded={!!langs}
                      onClick={() => setLangs((l) => (l ? null : { find: "" }))}
                    >
                      <Languages /> {t("read.translate")}
                    </button>
                    {langs && (
                      <div className="menu down mail-langs" role="listbox">
                        <input
                          className="menu-find"
                          autoFocus
                          placeholder={t("read.languagePlaceholder")}
                          value={langs.find}
                          onChange={(e) => setLangs({ find: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              translate(current, offered[0] || langs.find);
                            }
                          }}
                        />
                        <div className="menu-list">
                          {offered.map((l) => (
                            <button
                              type="button"
                              key={l}
                              role="option"
                              aria-selected={l === lang}
                              className={`menu-item${l === lang ? " on" : ""}`}
                              onClick={() => translate(current, l)}
                            >
                              <span className="grow">{langName(l)}</span>
                              {l === lang ? <Check className="tick" /> : <span className="tick" />}
                            </button>
                          ))}
                          {!offered.length && (
                            <div className="menu-empty">
                              {t("read.translateTyped", { language: langs.find.trim() })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </span>
                  <button
                    className={`mail-ai${chatting ? " on" : ""}`}
                    title={t("read.askTip")}
                    onClick={() => (chatting ? setSide((was) => was && { ...was, shown: false }) : askChat())}
                  >
                    <MessageCircleQuestion /> {t("read.ask")}
                  </button>
                </div>
              </div>
              {thread.labels.length > 0 && (
                <div className="mail-labels">
                  {thread.labels.map((id) => (
                    <span key={id} className="chip">
                      <Tag /> {own.find((l) => l.id === id)?.name || t("read.label")}
                    </span>
                  ))}
                </div>
              )}
              <div className="mail-msgs">
                {rows.map(({ m, gap }) => {
                  const on = m.id === current.id && !closed;
                  const pick = () => {
                    if (m.id === current.id && !closed && thread.messages.length > 1) setClosed(true);
                    else {
                      setShown(m.id);
                      setClosed(false);
                    }
                  };
                  return (
                    <div key={m.id} className={`mail-msg${on ? " on" : ""}`}>
                      {gap > 0 && (
                        <button className="mail-gap" onClick={() => setFolded(false)}>
                          {t("read.moreEmails", { count: gap })}
                        </button>
                      )}
                      <div
                        className="mail-from"
                        role="button"
                        tabIndex={0}
                        title={on && thread.messages.length > 1 ? t("read.collapseTip") : undefined}
                        onClick={pick}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") pick();
                        }}
                      >
                        <Avatar name={m.mine || m.draft ? t("me") : m.name} big={on} />
                        <div className="fill">
                          <b>{m.mine || m.draft ? t("me") : m.name}</b>
                          {m.draft && <em>{t("list.draft")}</em>}
                          {on && !m.mine && m.address && m.address !== m.name && (
                            <span className="muted"> {m.address}</span>
                          )}
                          <small>
                            {on
                              ? !m.to && m.draft
                                ? t("read.noRecipients")
                                : m.cc
                                  ? t("read.toCc", { to: m.to || m.account, cc: m.cc })
                                  : t("read.to", { to: m.to || m.account })
                              : m.text.replace(/\s+/g, " ").slice(0, 160)}
                          </small>
                        </div>
                        {!on && m.files.length > 0 && <Paperclip />}
                        <time title={formatDateTime(new Date(m.date), { dateStyle: "full", timeStyle: "short" })}>
                          {on ? formatDateTime(new Date(m.date)) : when(m.date)}
                        </time>
                        {!on && thread.messages.length > 1 && <ChevronDown className="chev" />}
                      </div>
                      {on && m.files.length > 0 && (
                        <div className="mail-files">
                          {m.files.map((f) => (
                            <a
                              key={f.n}
                              className="chip"
                              href={`/api/mail/attachment?${new URLSearchParams({ account: m.account, id: m.id, n: String(f.n) })}`}
                              download={f.name}
                              title={t("read.downloadTip", { name: f.name })}
                            >
                              <Paperclip /> {f.name}
                              {f.size ? <span className="muted"> {size(f.size)}</span> : null}
                            </a>
                          ))}
                        </div>
                      )}
                      {on && told && (
                        <div className="mail-translated">
                          <Languages />
                          {told.error ? (
                            <span className="warn">
                              <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {told.error}
                            </span>
                          ) : (
                            <span>
                              {told.busy ? (
                                <>
                                  {t("read.translating", { language: langName(told.lang) })}
                                  <span className="dots" />
                                </>
                              ) : (
                                t("read.translated", { language: langName(told.lang) })
                              )}
                            </span>
                          )}
                          <span className="fill" />
                          {!!told.text && (
                            <button className="link-btn" onClick={() => setTr({ ...told, show: !told.show })}>
                              {told.show ? t("read.showOriginal") : t("read.showTranslation")}
                            </button>
                          )}
                          <button
                            className="icon-btn"
                            title={told.busy ? t("read.stopTranslatingTip") : t("read.closeTranslationTip")}
                            onClick={() => {
                              trans.current?.abort();
                              setTr(null);
                            }}
                          >
                            <X />
                          </button>
                        </div>
                      )}
                      {on &&
                        (told?.show && told.text ? (
                          <pre className="mail-plain">{told.text}</pre>
                        ) : (
                          <Body m={m} pictures={pictures} dark={dark && scheme === "dark"} />
                        ))}
                    </div>
                  );
                })}
              </div>
              {writable && (
                <div className="mail-answer">
                  {current.draft ? (
                    <button className="btn primary" onClick={() => continueDraft(current)}>
                      <PenLine /> {t("read.continueDraft")}
                    </button>
                  ) : (
                    <>
                      <button className="btn" onClick={() => answer(current, "reply")}>
                        <Reply /> {t("read.reply")}
                      </button>
                      {several && (
                        <button className="btn" onClick={() => answer(current, "all")}>
                          <ReplyAll /> {t("read.replyAll")}
                        </button>
                      )}
                      <button className="btn" onClick={() => answer(current, "forward")}>
                        <Forward /> {t("read.forward")}
                      </button>
                    </>
                  )}
                  {thread.messages.length > 1 && (
                    <span className="muted">
                      {t("read.position", {
                        n: formatNumber(thread.messages.findIndex((m) => m.id === current.id) + 1),
                        total: formatNumber(thread.messages.length),
                      })}
                    </span>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {side && (
        <div className="chat-panel" hidden={!side.shown}>
          <div className="chat-panel-top">
            <b>
              <MessageCircleQuestion /> {side.focus ? t("side.title") : t("side.titleMail")}
            </b>
            <span className="fill" />
            <button
              className="icon-btn"
              title={t("side.newTip")}
              onClick={() => setSide((was) => was && { key: was.key + 1, focus: focusOf(thread), shown: true })}
            >
              <SquarePen />
            </button>
            <button
              className="icon-btn"
              title={t("side.closeTip")}
              onClick={() => setSide((was) => was && { ...was, shown: false })}
            >
              <X />
            </button>
          </div>
          {chat(
            {
              focus: side.focus,
              say: side.say,
              hints: side.focus
                ? [t("side.hintSummary"), t("side.hintTodo"), t("side.hintReply")]
                : [t("side.hintUnread"), t("side.hintWeek"), t("side.hintBills")],
            },
            side.key,
            hidden || !side.shown,
          )}
        </div>
      )}

      {writing && (
        <MailCompose
          key={writing.n}
          first={writing.draft}
          accounts={senders}
          signatures={list?.signatures || {}}
          models={models}
          model={model}
          onModel={onModel}
          onOpenSettings={onSettings}
          desk={composeRef}
          asking={asking}
          onChange={() => setComposeTick((t) => t + 1)}
          onOpened={(s) => {
            if (opening.current) {
              tellDesk({ ack: { id: opening.current, ok: true, compose: s } });
              opening.current = 0;
            }
            setComposeTick((t) => t + 1);
          }}
          onClose={(kept) => {
            setWriting(null);
            setAsking(null);
            if (kept) say(t("toast.savedToDrafts"));
            if (box === "DRAFT") load();
          }}
          onSent={(d) => {
            setWriting(null);
            setAsking(null);
            say(t("toast.sent", { to: d.to || d.cc || d.bcc }));
            if (thread && d.thread === thread.id) readThread({ account: thread.account, id: thread.id }, true);
            if (box === "SENT" || box === "DRAFT") load();
          }}
        />
      )}
      {note && (
        <div className="mail-toast">
          {note.text}
          {note.undo && (
            <button
              className="link-btn"
              onClick={() => {
                const u = note.undo!;
                setNote(null);
                move(u, u.action, true);
              }}
            >
              <Undo2 /> {t("common:actions.undo")}
            </button>
          )}
          <button className="icon-btn" aria-label={t("common:actions.close")} onClick={() => setNote(null)}>
            <X />
          </button>
        </div>
      )}
    </div>
  );
}
