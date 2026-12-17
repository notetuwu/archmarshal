// Writing an email: a new one, a reply, a forward, or a draft that's continued. Formatted text with pictures in it,
// files attached, a signature, addresses suggested as they're typed, and the model's help with the text (write it
// from a few words, answer the conversation, correct or reword what's there). The model only ever fills the message
// box: nothing is sent until Send is pressed, and what's sent is what the box shows. While it's written the email is
// kept under Gmail's Drafts, so it's there on the phone too and survives closing the page.
import { askConfirm, askText } from "./Ask";
import { type MutableRefObject, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Bold,
  Eraser,
  ShieldQuestion,
  Image,
  ImagePlus,
  Italic,
  Link,
  List,
  ListOrdered,
  Maximize2,
  Minimize2,
  Paperclip,
  Send,
  Sparkles,
  Square,
  Trash2,
  TriangleAlert,
  Underline,
  Undo2,
  X,
} from "lucide-react";
import type { DeskCompose, Fill } from "../shared/mail-desk";
import type { ModelList } from "../shared/types";
import { api, post, streamLines } from "./api";
import { ModelMenu } from "./ModelMenu";
import { formatList, formatNumber } from "./i18n/format";

export interface Kept {
  n: number;
  name: string;
  size: number;
}
export interface Draft {
  account: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  /** The text as written, with its formatting; `text` is for a draft that arrives as plain words (from the chat). */
  html: string;
  text?: string;
  /** The email this answers or passes on (its id), and the conversation it's in. */
  reply?: string;
  forward?: string;
  thread?: string;
  /** Put the original's text under a reply. */
  quote: boolean;
  /** Files that go along from an email already in the account: a forward's original, or the kept draft itself. */
  carry?: { id: string; files: Kept[] };
  /** For a draft that's continued: what it's kept as in Gmail, and the emails it follows. */
  draftId?: string;
  inReplyTo?: string;
  references?: string;
}
export interface Contact {
  name: string;
  address: string;
}
interface Attached {
  name: string;
  type: string;
  size: number;
  data: string;
}
export const emptyDraft = (account: string): Draft => ({
  account,
  to: "",
  cc: "",
  bcc: "",
  subject: "",
  html: "",
  quote: false,
});
const size = (n: number) =>
  n > 1e6
    ? formatNumber(n / 1e6, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 })
    : n > 1e3
      ? formatNumber(Math.round(n / 1e3), { style: "unit", unit: "kilobyte" })
      : formatNumber(n, { style: "unit", unit: "byte" });
const dataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
const esc = (s: string) => s.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Plain words as the message box holds them: a line each. */
const toHtml = (text: string) =>
  text
    .split("\n")
    .map((l) => `<div>${esc(l) || "<br>"}</div>`)
    .join("");
const signed = (signature: string) =>
  signature.trim() ? `<div data-sig><div><br></div><div>--</div>${toHtml(signature.trim())}</div>` : "";
/** What a piece of the message box says in plain words (its lines kept), leaving the signature out when asked. */
function toText(node: Node, withSignature = true): string {
  let out = "";
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) {
      out += n.textContent;
      return;
    }
    if (!(n instanceof HTMLElement) || (!withSignature && n.hasAttribute("data-sig"))) return;
    if (n.tagName === "BR") {
      out += "\n";
      return;
    }
    const block = /^(DIV|P|LI|H[1-6]|BLOCKQUOTE|UL|OL|TR|PRE)$/.test(n.tagName);
    if (block && out && !out.endsWith("\n")) out += "\n";
    if (n.tagName === "LI") out += "- ";
    // (An empty line is a block holding only a line break: it counts once.)
    if (block && n.childNodes.length === 1 && n.firstChild instanceof HTMLElement && n.firstChild.tagName === "BR") {
      out += "\n";
      return;
    }
    n.childNodes.forEach(walk);
    if (block && !out.endsWith("\n")) out += "\n";
  };
  node.childNodes.forEach(walk);
  return out.replace(/\n+$/, "");
}

/** A field for addresses that suggests people as they're typed (the last one after a comma). */
function Addresses({
  name,
  value,
  onChange,
  contacts,
  placeholder,
}: {
  name?: string;
  value: string;
  onChange: (v: string) => void;
  contacts: Contact[];
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const cut = value.lastIndexOf(",") + 1,
    typed = value.slice(cut).trim().toLowerCase();
  const hits = useMemo(
    () =>
      typed.length < 1
        ? []
        : contacts
            .filter(
              (c) =>
                !value.slice(0, cut).toLowerCase().includes(c.address.toLowerCase()) &&
                (c.address.toLowerCase().includes(typed) || c.name.toLowerCase().includes(typed)),
            )
            .slice(0, 6),
    [typed, contacts, value, cut],
  );
  const pick = (c: Contact) => {
    onChange(
      `${value.slice(0, cut)}${cut ? " " : ""}${c.name ? `${/^[\w .'-]+$/.test(c.name) ? c.name : `"${c.name.replace(/"/g, "")}"`} <${c.address}>` : c.address}, `,
    );
    setOpen(false);
  };
  return (
    <span className="addr">
      <input
        name={name}
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setAt(0);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || !hits.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setAt((a) => (a + 1) % hits.length);
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setAt((a) => (a + hits.length - 1) % hits.length);
          }
          if (e.key === "Enter" || e.key === "Tab") {
            e.preventDefault();
            pick(hits[at]);
          }
          if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && hits.length > 0 && (
        <span className="addr-menu">
          {hits.map((c, i) => (
            <button
              type="button"
              key={c.address}
              className={i === at ? "on" : ""}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(c);
              }}
            >
              <b>{c.name || c.address}</b>
              {c.name && <span>{c.address}</span>}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

/** The model's ways of changing the text: the task, the key of its name. */
const REWORD: [string, string][] = [
  ["fix", "compose.reworkFix"],
  ["shorter", "compose.reworkShorter"],
  ["formal", "compose.reworkFormal"],
  ["friendly", "compose.reworkFriendly"],
  ["translate", "compose.reworkTranslate"],
];
/** The fields the chat can change, as the window names them (`changed` from fillFrom). */
const FIELDS: Record<string, string> = {
  to: "compose.fieldTo",
  cc: "compose.fieldCc",
  bcc: "compose.fieldBcc",
  subject: "compose.fieldSubject",
  text: "compose.fieldText",
  "a passage of the text": "compose.fieldText",
  "a paragraph added": "compose.fieldText",
};

/** What the chat's mail tools do to the window (through MailView, shared/mail-desk.ts): read it as it is, change its
 *  fields where the person hasn't changed them meanwhile, and send it as it is once the person said yes. */
export interface ComposeHandle {
  state: () => DeskCompose;
  fill: (set: Fill, base: Partial<Record<string, string>>) => { changed: string[]; kept: string[] };
  /** "" once sent, else why not. */
  send: (expect: DeskCompose) => Promise<string>;
}

interface Props {
  first: Draft;
  accounts: string[];
  signatures: Record<string, string>;
  models: ModelList;
  model: string;
  onModel: (id: string) => void;
  onOpenSettings: () => void;
  /** Closed without sending: `kept` says whether it's under Drafts now. */
  onClose: (kept: boolean) => void;
  onSent: (d: Draft) => void;
  /** For the chat's mail tools: the window's handle, what it holds once it's open, and that it changed (a moment after typing). */
  desk?: MutableRefObject<ComposeHandle | null>;
  onOpened?: (s: DeskCompose) => void;
  onChange?: () => void;
  /** A chat asks the person whether to send it (its card's Allow or Deny): said above Send, with the way to that chat. */
  asking?: { text: string; chat: string } | null;
}

export function MailCompose({
  first,
  accounts,
  signatures,
  models,
  model,
  onModel,
  onOpenSettings,
  onClose,
  onSent,
  desk,
  onOpened,
  onChange,
  asking,
}: Props) {
  const { t } = useTranslation("mail");
  const [d, setD] = useState<Draft>(first);
  const [files, setFiles] = useState<Attached[]>([]);
  const [more, setMore] = useState(!!(first.cc || first.bcc));
  const [big, setBig] = useState(false);
  const [wish, setWish] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [kept, setKept] = useState(!!first.draftId);
  /** What the chat changed last (keys of the fields), for a few seconds. */
  const [told, setTold] = useState<string[]>([]);
  const toldTimer = useRef(0),
    changeTimer = useRef(0),
    busyNow = useRef("");
  const [before, setBefore] = useState<string | null>(null);
  /** Files being dragged over the window: pictures among them (they can go into the text) or other files only. */
  const [over, setOver] = useState<"" | "files" | "images">("");
  const depth = useRef(0);
  /** The picture in the text that was clicked, to resize; `tick` places its frame again after a change or a scroll. */
  const [pic, setPic] = useState<HTMLImageElement | null>(null);
  const [, setTick] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [empty, setEmpty] = useState(true);
  /** The AI's help under the text: closed until asked for. */
  const [aiOpen, setAiOpen] = useState(false);
  const editor = useRef<HTMLDivElement>(null);
  const stop = useRef<AbortController | null>(null);
  // What's being written now, for the saving that runs later; whether it changed since it was last kept; a save under way.
  const now = useRef({ d, files }),
    dirty = useRef(false),
    saving = useRef<Promise<unknown> | null>(null),
    timer = useRef(0);
  now.current = { d, files };
  const touched = () => {
    dirty.current = true;
    setKept(false);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      save().catch(() => {});
    }, 25_000);
    setEmpty(!editor.current?.textContent?.trim() && !editor.current?.querySelector("img"));
    clearTimeout(changeTimer.current);
    changeTimer.current = window.setTimeout(() => onChange?.(), 500);
  };
  const set = (patch: Partial<Draft>) => {
    setD((was) => ({ ...was, ...patch }));
    touched();
  };

  // The message box starts with what the draft holds (or the plain words it came as), and a new email with the signature.
  useEffect(() => {
    const el = editor.current!;
    el.innerHTML =
      (first.html || (first.text ? toHtml(first.text) : "<div><br></div>")) +
      (first.draftId || first.html.includes("data-sig") ? "" : signed(signatures[first.account] || ""));
    setEmpty(!el.textContent?.trim());
    dirty.current = !first.draftId && !!(first.text || first.html);
    (first.to ? el : document.querySelector<HTMLInputElement>(".compose input[name=to]"))?.focus();
    onOpened?.(stateNow());
    return () => {
      stop.current?.abort();
      clearTimeout(timer.current);
      clearTimeout(toldTimer.current);
      clearTimeout(changeTimer.current);
      if (desk) desk.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    api<Contact[]>(`/api/mail/contacts?account=${encodeURIComponent(d.account)}`)
      .then(setContacts)
      .catch(() => setContacts([]));
  }, [d.account]);
  // Another account to send from: its signature takes the place of the other's.
  const from = (account: string) => {
    editor.current?.querySelector("[data-sig]")?.remove();
    editor.current?.insertAdjacentHTML("beforeend", signed(signatures[account] || ""));
    set({ account });
  };

  const run = (command: string, value?: string) => {
    editor.current?.focus();
    document.execCommand(command, false, value);
    touched();
  };
  /** Pictures into the text, at a size that fits it (they can be resized by clicking them). Others become attachments. */
  async function picture(list: Iterable<File>) {
    const rest: File[] = [];
    for (const f of list) {
      if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type) || f.size >= 8e6) {
        rest.push(f);
        continue;
      }
      run("insertImage", await dataUrl(f));
    }
    for (const img of editor.current?.querySelectorAll<HTMLImageElement>("img:not([width])") || []) {
      const fit = () => {
        if (!img.getAttribute("width")) sizeTo(img, Math.min(img.naturalWidth || 600, 600, maxWidth()));
      };
      if (img.complete) fit();
      else img.addEventListener("load", fit, { once: true });
    }
    if (rest.length) attach(rest);
  }
  const maxWidth = () => Math.max(60, (editor.current?.clientWidth || 600) - 36);
  /** A picture's width, in pixels (as an attribute too: some mail programs only read that). */
  function sizeTo(img: HTMLImageElement, w: number) {
    const px = Math.round(Math.max(40, Math.min(w, maxWidth())));
    img.style.width = `${px}px`;
    img.style.height = "auto";
    img.setAttribute("width", String(px));
    img.removeAttribute("height");
    setTick((t) => t + 1);
  }
  function resize(e: React.PointerEvent, img: HTMLImageElement) {
    e.preventDefault();
    const x0 = e.clientX,
      w0 = img.getBoundingClientRect().width,
      el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => sizeTo(img, w0 + ev.clientX - x0);
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      touched();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  }
  // Where the clicked picture is, inside the box around the text.
  const frame = (() => {
    if (!pic || !pic.isConnected || !body.current) return null;
    const r = pic.getBoundingClientRect(),
      b = body.current.getBoundingClientRect();
    return { left: r.left - b.left, top: r.top - b.top, width: r.width, height: r.height };
  })();
  useEffect(() => {
    if (!pic) return;
    const off = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPic(null);
      if ((e.key === "Delete" || e.key === "Backspace") && document.activeElement === editor.current) {
        e.preventDefault();
        pic.remove();
        setPic(null);
        touched();
      }
    };
    const again = () => setTick((t) => t + 1);
    window.addEventListener("keydown", off);
    window.addEventListener("resize", again);
    return () => {
      window.removeEventListener("keydown", off);
      window.removeEventListener("resize", again);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pic]);
  async function attach(list: Iterable<File>) {
    const add: Attached[] = [];
    for (const f of list)
      add.push({
        name: f.name || "file",
        type: f.type || "application/octet-stream",
        size: f.size,
        data: (await dataUrl(f)).split(",")[1] || "",
      });
    const all = [...now.current.files, ...add];
    if (all.reduce((n, f) => n + f.size, 0) > 24e6) return setNote(t("compose.tooBig"));
    setFiles(all);
    touched();
  }

  /** What goes to the server: the fields, the text both plain and as written, the files. */
  const payload = () => {
    const { d: draft, files: attached } = now.current,
      el = editor.current!;
    return {
      ...draft,
      html: el.innerHTML,
      text: toText(el),
      carry: draft.carry ? { id: draft.carry.id, files: draft.carry.files.map((f) => f.n) } : undefined,
      files: attached.map(({ name, type, data }) => ({ name, type, data })),
    };
  };
  /** Keeps it under Gmail's Drafts. Its files are part of the kept draft from then on. */
  async function save(): Promise<boolean> {
    if (saving.current) await saving.current.catch(() => {});
    if (!dirty.current) return !!now.current.d.draftId;
    const sent = payload();
    if (!sent.text.trim() && !sent.subject.trim() && !sent.to.trim() && !sent.files.length && !sent.carry?.files.length)
      return false;
    dirty.current = false;
    const work = post<{ draftId: string; messageId: string; files: Kept[] }>("/api/mail/draft", sent)
      .then((r) => {
        setD((was) => ({
          ...was,
          draftId: r.draftId,
          carry: r.files.length ? { id: r.messageId, files: r.files } : undefined,
        }));
        // (Files added while it was being saved stay as they are, for the next time.)
        setFiles((all) => all.filter((f) => !sent.files.some((s) => s.data === f.data && s.name === f.name)));
        setKept(true);
        return true;
      })
      .catch((e) => {
        dirty.current = true;
        setKept(false);
        throw e;
      });
    saving.current = work;
    try {
      return await work;
    } finally {
      if (saving.current === work) saving.current = null;
    }
  }

  /** The model writes into the message box (above the signature); what was there can be had back with Undo. */
  async function ai(task: string, instruction = "") {
    if (busy) return;
    if (task === "translate") {
      instruction =
        (await askText({
          title: t("compose.translateTitle"),
          label: t("compose.translatePrompt"),
          value: t("compose.translateDefault"),
          ok: t("compose.translateOk"),
        })) || "";
      if (!instruction) return;
    }
    const el = editor.current!,
      was = el.innerHTML,
      sig = el.querySelector("[data-sig]")?.outerHTML || "",
      ctrl = (stop.current = new AbortController());
    const show = (text: string) => {
      el.innerHTML = toHtml(text) + sig;
    };
    let got = "",
      failed = "";
    setBusy(task);
    setNote("");
    setBefore(null);
    try {
      await streamLines<{ type: string; delta?: string; error?: string }>(
        "/api/mail/ai",
        {
          task,
          model,
          draft: toText(el, false),
          instruction,
          account: d.account,
          thread: d.thread,
          to: d.to,
          subject: d.subject,
          forward: !!d.forward,
        },
        (ev) => {
          if (ev.type === "text" && ev.delta) {
            got += ev.delta;
            show(got.replace(/^\s+/, ""));
          }
          if (ev.type === "error") failed = ev.error || t("compose.aiError");
        },
        ctrl.signal,
      );
    } catch (e) {
      if (!ctrl.signal.aborted) failed = (e as Error).message;
    }
    if (failed || !got.trim()) {
      el.innerHTML = was;
      setNote(failed || (ctrl.signal.aborted ? "" : t("compose.aiNothing")));
    } else {
      show(got.trim());
      setBefore(was);
      touched();
      if (task === "write") setWish("");
    }
    stop.current = null;
    setBusy("");
  }

  async function send() {
    if (busy) return;
    const text = toText(editor.current!, false);
    if (!d.subject.trim() && !(await askConfirm({ ask: t("compose.noSubjectConfirm"), ok: t("common:actions.send") })))
      return;
    if (
      /\[[^\]\n]{2,60}\]/.test(text) &&
      !(await askConfirm({ ask: t("compose.placeholdersConfirm"), ok: t("common:actions.send") }))
    )
      return;
    await deliver();
  }
  /** Sends what the window holds: "" once sent, else why not. (The chat's mail_send comes here once the person said yes
   *  to who it goes to and its subject, so it doesn't ask again.) */
  async function deliver(): Promise<string> {
    setBusy("send");
    busyNow.current = "send";
    setNote("");
    clearTimeout(timer.current);
    try {
      if (saving.current) await saving.current.catch(() => {});
      await post("/api/mail/send", payload());
      dirty.current = false;
      onSent(now.current.d);
      return "";
    } catch (e) {
      setNote((e as Error).message);
      setBusy("");
      busyNow.current = "";
      return (e as Error).message;
    }
  }

  /** The window as the chat's tools read it: the fields, the text without the signature, the files. */
  const stateNow = (): DeskCompose => {
    const { d: o, files: attached } = now.current;
    return {
      kind: o.reply ? "reply" : o.forward ? "forward" : first.draftId ? "draft" : "new",
      account: o.account,
      to: o.to,
      cc: o.cc,
      bcc: o.bcc,
      subject: o.subject,
      body: editor.current ? toText(editor.current, false) : "",
      files: [...(o.carry?.files || []).map((f) => f.name), ...attached.map((f) => f.name)],
    };
  };
  const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();
  /** A change from the chat: a field the person changed since the tool read it (`base`) stays as they wrote it. */
  function fillFrom(set: Fill, base: Partial<Record<string, string>>) {
    const was = stateNow(),
      el = editor.current!,
      changed: string[] = [],
      kept: string[] = [],
      patch: Partial<Draft> = {};
    for (const f of ["to", "cc", "bcc", "subject"] as const) {
      if (set[f] === undefined) continue;
      if (base[f] === undefined || same(base[f]!, was[f])) {
        patch[f] = set[f];
        changed.push(f);
      } else kept.push(f);
    }
    let body = was.body,
      whole = false;
    if (set.body !== undefined) {
      if (base.body === undefined || same(base.body, was.body)) {
        body = set.body;
        whole = true;
        changed.push("text");
      } else kept.push("text");
    }
    if (set.replace?.find) {
      if (body.includes(set.replace.find)) {
        body = body.replace(set.replace.find, set.replace.with);
        whole = true;
        changed.push("a passage of the text");
      } else kept.push("replace");
    }
    const sig = el.querySelector("[data-sig]");
    if (whole) el.innerHTML = toHtml(body.replace(/\s+$/, "")) + (sig?.outerHTML || "");
    if (set.add) {
      // (Added under what's there, which keeps its formatting.)
      const more = `${el.textContent?.trim() ? "<div><br></div>" : ""}${toHtml(set.add.trim())}`;
      if (!el.textContent?.trim()) el.innerHTML = toHtml(set.add.trim()) + (sig?.outerHTML || "");
      else if (el.querySelector("[data-sig]")) el.querySelector("[data-sig]")!.insertAdjacentHTML("beforebegin", more);
      else el.insertAdjacentHTML("beforeend", more);
      changed.push("a paragraph added");
    }
    if (!changed.length) return { changed, kept };
    now.current = { ...now.current, d: { ...now.current.d, ...patch } };
    if (patch.cc || patch.bcc) setMore(true);
    setBefore(null);
    set_(patch);
    setTold([...new Set(changed.map((c) => FIELDS[c]).filter(Boolean))]);
    clearTimeout(toldTimer.current);
    toldTimer.current = window.setTimeout(() => setTold([]), 8000);
    return { changed, kept };
  }
  const set_ = (patch: Partial<Draft>) => {
    if (Object.keys(patch).length) set(patch);
    else touched();
  };
  if (desk)
    desk.current = {
      state: stateNow,
      fill: fillFrom,
      send: async (expect) => {
        const is = stateNow();
        if (busyNow.current || busy) return "the compose window is busy (the AI is writing in it, or it's being sent)";
        if (!(["to", "cc", "bcc", "subject", "body"] as const).every((f) => same(is[f], expect[f])))
          return "the email was changed after the user was asked, so it wasn't sent; ask them again";
        return deliver();
      },
    };
  /** Closing keeps it under Drafts; the bin takes it out of there too. */
  async function close() {
    if (busy === "send") return;
    clearTimeout(timer.current);
    setBusy("close");
    try {
      onClose(await save());
    } catch (e) {
      setNote(t("compose.saveError", { error: (e as Error).message }));
      dirty.current = false;
      setBusy("");
    }
  }
  async function discard() {
    if (!empty && !(await askConfirm({ ask: t("compose.discardConfirm"), ok: t("common:ask.discard"), danger: true })))
      return;
    clearTimeout(timer.current);
    dirty.current = false;
    if (saving.current) await saving.current.catch(() => {});
    if (now.current.d.draftId)
      await post("/api/mail/draft/delete", { account: d.account, draftId: now.current.d.draftId }).catch(() => {});
    onClose(false);
  }
  const writing = !!busy && busy !== "send" && busy !== "close",
    fixed = !!(d.reply || d.forward || d.draftId);
  const Tool = ({ title, onUse, children }: { title: string; onUse: () => void; children: React.ReactNode }) => (
    <button
      type="button"
      className="icon-btn"
      title={title}
      onMouseDown={(e) => {
        e.preventDefault();
        onUse();
      }}
    >
      {children}
    </button>
  );

  return (
    <div
      className={`compose${over ? " over" : ""}${big ? " big" : ""}`}
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        depth.current++;
        setOver(
          [...e.dataTransfer.items].some((i) => i.kind === "file" && /^image\/(png|jpeg|gif|webp)$/.test(i.type))
            ? "images"
            : "files",
        );
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDragLeave={() => {
        if (--depth.current <= 0) {
          depth.current = 0;
          setOver("");
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        depth.current = 0;
        setOver("");
        attach(e.dataTransfer.files);
      }}
    >
      {over && (
        <div className={`compose-drop${over === "images" ? " two" : ""}`}>
          {over === "images" && (
            <div
              className="compose-zone"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                depth.current = 0;
                setOver("");
                picture([...e.dataTransfer.files]);
              }}
            >
              <ImagePlus />
              <b>{t("compose.dropInText")}</b>
              <span>{t("compose.dropInTextHint")}</span>
            </div>
          )}
          <div className="compose-zone">
            <Paperclip />
            <b>{t("compose.dropAttach")}</b>
            <span>{over === "images" ? t("compose.dropAsFiles") : t("compose.dropFiles")}</span>
          </div>
        </div>
      )}
      <div className="compose-top">
        <b>
          {d.reply
            ? t("compose.titleReply")
            : d.forward
              ? t("compose.titleForward")
              : d.draftId && first.draftId
                ? t("compose.titleDraft")
                : t("compose.titleNew")}
        </b>
        {told.length ? (
          <span className="muted compose-told">
            <Sparkles /> {t("compose.changedByChat", { fields: formatList(told.map((k) => t(k))) })}
          </span>
        ) : (
          kept && <span className="muted">{t("compose.saved")}</span>
        )}
        <span className="fill" />
        <button
          className="icon-btn"
          title={big ? t("compose.smallerTip") : t("compose.largerTip")}
          onClick={() => setBig((b) => !b)}
        >
          {big ? <Minimize2 /> : <Maximize2 />}
        </button>
        <button className="icon-btn" title={t("compose.closeTip")} onClick={close}>
          <X />
        </button>
      </div>
      <div className="compose-fields">
        <div className="compose-row">
          <span>{t("compose.from")}</span>
          {accounts.length > 1 && !fixed ? (
            <div className="pills">
              {accounts.map((a) => (
                <button key={a} className={d.account === a ? "on" : ""} onClick={() => from(a)}>
                  {a}
                </button>
              ))}
            </div>
          ) : (
            <span className="muted">{d.account}</span>
          )}
        </div>
        <label className="compose-row">
          <span>{t("compose.to")}</span>
          <Addresses
            name="to"
            value={d.to}
            onChange={(to) => set({ to })}
            contacts={contacts}
            placeholder={t("compose.toPlaceholder")}
          />
          {!more && (
            <button type="button" className="link-btn" onClick={() => setMore(true)}>
              {t("compose.ccBcc")}
            </button>
          )}
        </label>
        {more && (
          <label className="compose-row">
            <span>{t("compose.cc")}</span>
            <Addresses value={d.cc} onChange={(cc) => set({ cc })} contacts={contacts} />
          </label>
        )}
        {more && (
          <label className="compose-row">
            <span>{t("compose.bcc")}</span>
            <Addresses value={d.bcc} onChange={(bcc) => set({ bcc })} contacts={contacts} />
          </label>
        )}
        <label className="compose-row">
          <span>{t("compose.subject")}</span>
          <input value={d.subject} onChange={(e) => set({ subject: e.target.value })} />
        </label>
      </div>
      <div className="compose-format">
        <Tool title={t("compose.boldTip")} onUse={() => run("bold")}>
          <Bold />
        </Tool>
        <Tool title={t("compose.italicTip")} onUse={() => run("italic")}>
          <Italic />
        </Tool>
        <Tool title={t("compose.underlineTip")} onUse={() => run("underline")}>
          <Underline />
        </Tool>
        <Tool title={t("compose.listTip")} onUse={() => run("insertUnorderedList")}>
          <List />
        </Tool>
        <Tool title={t("compose.numberedTip")} onUse={() => run("insertOrderedList")}>
          <ListOrdered />
        </Tool>
        <Tool
          title={t("compose.linkTip")}
          onUse={async () => {
            const url = await askText({
              title: t("compose.linkTip"),
              label: t("compose.linkPrompt"),
              value: "https://",
            });
            if (url && /^(https?:|mailto:)/i.test(url)) run("createLink", url);
          }}
        >
          <Link />
        </Tool>
        <label className="icon-btn" title={t("compose.pictureTip")}>
          <Image />
          <input
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) picture(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <Tool title={t("compose.clearFormatTip")} onUse={() => run("removeFormat")}>
          <Eraser />
        </Tool>
        <span className="fill" />
        <button
          type="button"
          className={`compose-ai-toggle${aiOpen ? " on" : ""}`}
          aria-pressed={aiOpen}
          title={aiOpen ? t("compose.aiHideTip") : t("compose.aiShowTip")}
          onClick={() => setAiOpen((o) => !o)}
        >
          <Sparkles /> {t("compose.ai")}
        </button>
      </div>
      <div className="compose-body" ref={body}>
        <div
          ref={editor}
          className={`compose-text${empty ? " blank" : ""}`}
          onClick={(e) => setPic(e.target instanceof HTMLImageElement ? e.target : null)}
          onScroll={() => pic && setTick((t) => t + 1)}
          contentEditable={!writing}
          suppressContentEditableWarning
          role="textbox"
          aria-multiline
          data-placeholder={t("compose.messagePlaceholder")}
          onInput={() => {
            setBefore(null);
            touched();
          }}
          onPaste={(e) => {
            const pics = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
            if (pics.length) {
              e.preventDefault();
              picture(pics);
            }
          }}
        />
        {pic && frame && (
          <div
            className="pic-frame"
            style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height }}
          >
            <div className={`pic-bar${frame.top < 44 ? " below" : ""}`} onMouseDown={(e) => e.preventDefault()}>
              {(
                [
                  ["compose.sizeSmall", 0.25],
                  ["compose.sizeMedium", 0.5],
                  ["compose.sizeLarge", 0.75],
                  ["compose.sizeFull", 1],
                ] as const
              ).map(([label, share]) => (
                <button
                  key={label}
                  type="button"
                  title={
                    share === 1
                      ? t("compose.sizeFullTip")
                      : t("compose.sizeShareTip", { share: formatNumber(share, { style: "percent" }) })
                  }
                  onClick={() => {
                    sizeTo(pic, Math.min(pic.naturalWidth || 9999, maxWidth() * share));
                    touched();
                  }}
                >
                  {t(label)}
                </button>
              ))}
              <span>{t("compose.pixels", { width: formatNumber(Math.round(frame.width)) })}</span>
              <button
                type="button"
                title={t("compose.removePictureTip")}
                onClick={() => {
                  pic.remove();
                  setPic(null);
                  touched();
                }}
              >
                <Trash2 />
              </button>
            </div>
            <span className="pic-handle" title={t("compose.resizeTip")} onPointerDown={(e) => resize(e, pic)} />
          </div>
        )}
      </div>
      {(files.length > 0 || !!d.carry?.files.length) && (
        <div className="compose-files">
          {(d.carry?.files || []).map((f) => (
            <span className="chip" key={`o${f.n}`}>
              <Paperclip /> {f.name} {f.size ? <span className="muted">{size(f.size)}</span> : null}
              <button
                title={t("common:actions.remove")}
                onClick={() => set({ carry: { id: d.carry!.id, files: d.carry!.files.filter((x) => x.n !== f.n) } })}
              >
                <X />
              </button>
            </span>
          ))}
          {files.map((f, i) => (
            <span className="chip" key={i}>
              <Paperclip /> {f.name} <span className="muted">{size(f.size)}</span>
              <button
                title={t("common:actions.remove")}
                onClick={() => {
                  setFiles(files.filter((_, n) => n !== i));
                  touched();
                }}
              >
                <X />
              </button>
            </span>
          ))}
        </div>
      )}
      {d.reply && (
        <label className="check compose-quote">
          <input type="checkbox" checked={d.quote} onChange={(e) => set({ quote: e.target.checked })} />{" "}
          {t("compose.quote")}
        </label>
      )}
      {d.forward && <span className="muted compose-quote">{t("compose.forwardHint")}</span>}
      {(aiOpen || writing) && (
        <div className="compose-ai">
          <form
            className="compose-wish"
            onSubmit={(e) => {
              e.preventDefault();
              ai("write", wish);
            }}
          >
            <Sparkles />
            <input
              value={wish}
              onChange={(e) => setWish(e.target.value)}
              disabled={writing}
              placeholder={d.reply ? t("compose.replyPlaceholder") : t("compose.writePlaceholder")}
            />
            {writing ? (
              <button type="button" className="btn small" onClick={() => stop.current?.abort()}>
                <Square /> {t("common:actions.stop")}
              </button>
            ) : (
              <button className="btn small" disabled={!model || (!wish.trim() && !d.thread && empty)}>
                {!empty && !wish.trim() ? t("compose.improve") : t("compose.write")}
              </button>
            )}
          </form>
          <div className="compose-tools">
            {REWORD.map(([task, label]) => (
              <button key={task} className="link-btn" disabled={!!busy || empty || !model} onClick={() => ai(task)}>
                {busy === task ? t("compose.working") : t(label)}
              </button>
            ))}
            {before !== null && !busy && (
              <button
                className="link-btn"
                onClick={() => {
                  editor.current!.innerHTML = before;
                  setBefore(null);
                  touched();
                }}
              >
                <Undo2 /> {t("common:actions.undo")}
              </button>
            )}
            <span className="fill" />
            <ModelMenu models={models} value={model} onChange={onModel} onOpenSettings={onOpenSettings} />
          </div>
        </div>
      )}
      {asking && (
        <p className="compose-note compose-asking">
          <ShieldQuestion /> {t("compose.asking")}{" "}
          <button
            type="button"
            className="link-btn"
            title={asking.text}
            onClick={() =>
              window.dispatchEvent(new CustomEvent("archmarshal-go", { detail: { kind: "chat", id: asking.chat } }))
            }
          >
            {t("compose.goToChat")}
          </button>
        </p>
      )}
      {note && (
        <p className="warn compose-note">
          <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {note}
        </p>
      )}
      <div className="compose-foot">
        <button
          className="btn primary"
          disabled={!!busy || !(d.to.trim() || d.cc.trim() || d.bcc.trim())}
          onClick={send}
        >
          <Send /> {busy === "send" ? t("compose.sending") : t("compose.send")}
        </button>
        <label className="btn" title={t("compose.attachTip")}>
          <Paperclip /> {t("compose.attach")}
          <input
            type="file"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) attach(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <span className="fill" />
        <button className="icon-btn" title={t("compose.discardTip")} onClick={discard}>
          <Trash2 />
        </button>
      </div>
    </div>
  );
}
