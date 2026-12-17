// Sharpen: a small button in the message box that turns a rough message into a clear ask (POST /api/sharpen), put
// back into the box for the person to change before sending. What they wrote is kept for one Undo: Ctrl+Z in the box
// while the sharpened text is untouched, or "Undo" in the note that shows for a while.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { LoaderCircle, WandSparkles } from "lucide-react";
import { sharpenText } from "./loop";

/** Whether Sharpen was ever used in this browser (the tip in Keep going mode is for those who haven't). */
const USED = "portal-sharpen-used";
export const sharpenUsed = () => localStorage.getItem(USED) === "1";

interface Args {
  text: string;
  setText: (t: string) => void;
  model: string;
  folder?: string | null;
  project?: string;
  box: RefObject<HTMLTextAreaElement | null>;
  /** Says why it didn't work (the box's note). */ onNote: (why: string) => void;
  most: number;
}

export function useSharpen({ text, setText, model, folder, project, box, onNote, most }: Args) {
  const { t } = useTranslation("projects");
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<{ was: string; now: string } | null>(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  // (Sent, or cleared: there is nothing to go back from.)
  useEffect(() => {
    if (undo && !text) setUndo(null);
  }, [text, undo]);
  const run = async () => {
    const was = text;
    if (!was.trim() || busy || !model) return;
    setBusy(true);
    onNote("");
    setUndo(null);
    try {
      const now = (
        await sharpenText({ text: was, model, ...(folder ? { folder } : {}), ...(project ? { project } : {}) })
      ).slice(0, most);
      if (!now) throw new Error(t("sharpen.empty"));
      setText(now);
      setUndo({ was, now });
      try {
        localStorage.setItem(USED, "1");
      } catch {
        /* storage blocked */
      }
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setUndo(null), 45_000);
    } catch (e) {
      onNote(t("sharpen.error", { error: (e as Error).message }));
    }
    setBusy(false);
    requestAnimationFrame(() => box.current?.focus());
  };
  const back = () => {
    if (!undo) return;
    setText(undo.was);
    setUndo(null);
    box.current?.focus();
  };
  return {
    /** It's being sharpened: the box isn't typed in meanwhile. */
    busy,
    button: (
      <button
        type="button"
        className="cp-tool cp-sharpen"
        disabled={!text.trim() || busy || !model}
        onClick={run}
        title={busy ? t("sharpen.busyTip") : t("sharpen.tip")}
      >
        {busy ? <LoaderCircle className="spin" /> : <WandSparkles />}
      </button>
    ),
    /** For a while after: that it was sharpened, and the way back. */
    note: undo && (
      <span className="cp-note cp-sharp">
        {t("sharpen.done")}{" "}
        <button type="button" className="link-btn" title={t("sharpen.undoTip")} onClick={back}>
          {t("common:actions.undo")}
        </button>
      </span>
    ),
    /** Ctrl+Z in the box right after: back to what they wrote. True: taken. */
    keys: (e: ReactKeyboardEvent) => {
      if (
        !undo ||
        text !== undo.now ||
        !(e.ctrlKey || e.metaKey) ||
        e.shiftKey ||
        e.altKey ||
        e.key.toLowerCase() !== "z"
      )
        return false;
      e.preventDefault();
      back();
      return true;
    },
  };
}
