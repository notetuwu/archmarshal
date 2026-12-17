// Archmarshal's own popups, never the browser's confirm(), prompt() or alert(): the kit's dialog, asked for with a
// promise so a caller can write `if (await askConfirm({ ask: t("…Confirm") })) …`. The dialogs are drawn into one host
// of their own, put on the page the first time one is wanted, so they work wherever they're asked from (the desk, the
// phone's page, a dialog that is open already: a modal dialog lies over the one before it).
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { useTranslation } from "react-i18next";
import { NameDialog } from "./drive/NameDialog";

export type ConfirmAsk = {
  /** The whole question as one sentence or more ("Delete “Plans”? This can't be undone."): its first sentence, up to
   *  the first "?", becomes the title and the rest the text under it. Or give the two yourself. */
  ask?: string;
  title?: string;
  text?: string;
  /** The button that goes ahead ("Delete"); OK when left out. */
  ok?: string;
  /** Destroys or loses something: the button is warn-coloured. */
  danger?: boolean;
};
export type TextAsk = { title: string; label?: string; value?: string; placeholder?: string; ok?: string };

type Req =
  | { id: number; kind: "confirm"; ask: ConfirmAsk; resolve: (v: boolean) => void }
  | { id: number; kind: "text"; ask: TextAsk; resolve: (v: string | null) => void };

const queue: Req[] = [];
let nextId = 1,
  poke: (() => void) | null = null,
  mounted = false;

function push(r: Req) {
  queue.push(r);
  if (!mounted) {
    mounted = true;
    const host = document.createElement("div");
    host.className = "ask-host";
    document.body.append(host);
    createRoot(host).render(<AskHost />);
  } else poke?.();
}

/** Asks a yes-or-no question in Archmarshal's dialog: true when the person goes ahead. */
export function askConfirm(ask: ConfirmAsk): Promise<boolean> {
  return new Promise((resolve) => push({ id: nextId++, kind: "confirm", ask, resolve }));
}

/** Asks for a line of text (a name, an address): what was typed, trimmed, or null when cancelled. */
export function askText(ask: TextAsk): Promise<string | null> {
  return new Promise((resolve) => push({ id: nextId++, kind: "text", ask, resolve }));
}

/** "Delete “X”? This can't be undone." → title "Delete “X”?", text "This can't be undone." (A text given beside the
 *  question goes under the rest of it.) */
function split(a: ConfirmAsk): { title: string; text: string } {
  if (a.title) return { title: a.title, text: a.text ?? "" };
  const s = (a.ask ?? "").trim(),
    i = s.search(/\?(\s|$)/);
  const [title, rest] = i < 0 ? [s, ""] : [s.slice(0, i + 1), s.slice(i + 1).trim()];
  return { title, text: [rest, a.text].filter(Boolean).join("\n\n") };
}

function AskHost() {
  const [, setN] = useState(0);
  useEffect(() => {
    poke = () => setN((n) => n + 1);
    return () => {
      poke = null;
    };
  }, []);
  const r = queue[0];
  if (!r) return null;
  // The element that had the keyboard before gets it back afterwards.
  const done = (v: boolean | string | null) => {
    if (queue[0] !== r) return;
    queue.shift();
    (r.resolve as (v: unknown) => void)(v);
    setN((n) => n + 1);
  };
  if (r.kind === "text") return <TextAskDialog key={r.id} ask={r.ask} onAnswer={done} />;
  return <ConfirmDialog key={r.id} ask={r.ask} onAnswer={done} />;
}

/** Puts the keyboard back where it was once the dialog has gone. */
function useGiveBack() {
  const was = useRef<Element | null>(document.activeElement);
  useEffect(
    () => () => {
      const el = was.current;
      if (el instanceof HTMLElement && el.isConnected) el.focus({ preventScroll: true });
    },
    [],
  );
}

function TextAskDialog({ ask, onAnswer }: { ask: TextAsk; onAnswer: (v: string | null) => void }) {
  const { t } = useTranslation("common");
  useGiveBack();
  return (
    <NameDialog
      title={ask.title}
      label={ask.label ?? ""}
      placeholder={ask.placeholder}
      initial={ask.value ?? ""}
      submit={ask.ok ?? t("ask.ok")}
      onClose={() => onAnswer(null)}
      onDone={async (v) => onAnswer(v)}
    />
  );
}

function ConfirmDialog({ ask, onAnswer }: { ask: ConfirmAsk; onAnswer: (v: boolean) => void }) {
  const { t } = useTranslation("common");
  const box = useRef<HTMLDialogElement>(null),
    go = useRef<HTMLButtonElement>(null),
    downOn = useRef<EventTarget | null>(null);
  const said = useRef(false);
  const say = (v: boolean) => {
    if (said.current) return;
    said.current = true;
    box.current?.close();
    onAnswer(v);
  };
  useGiveBack();
  // (The button that goes ahead has the keyboard, as the browser's own confirm() had: Enter goes ahead.)
  useEffect(() => {
    const d = box.current;
    if (d && !d.open) d.showModal();
    go.current?.focus();
  }, []);
  const { title, text } = split(ask);
  return (
    <dialog
      ref={box}
      className="dialog ask"
      onClose={() => say(false)}
      onPointerDown={(e) => {
        downOn.current = e.target;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && downOn.current === e.currentTarget) say(false);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
        // Enter on another button (tabbed to on purpose) does that button's thing.
        if (e.target instanceof HTMLButtonElement && e.target !== go.current) return;
        e.preventDefault();
        say(true);
      }}
    >
      <div className="dialog-in">
        <div className="dialog-head">
          <h3>{title}</h3>
          <button
            type="button"
            className="icon-btn"
            tabIndex={-1}
            title={t("actions.cancelEscTip")}
            onClick={() => say(false)}
          >
            <X />
          </button>
        </div>
        {text && <p className="ask-text">{text}</p>}
        <div className="dialog-foot">
          <span className="fill" />
          <button type="button" className="btn" onClick={() => say(false)}>
            {t("actions.cancel")}
          </button>
          <button
            type="button"
            ref={go}
            className={ask.danger ? "btn primary danger" : "btn primary"}
            onClick={() => say(true)}
          >
            {ask.ok ?? t("ask.ok")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
