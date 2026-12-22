// Settings' saving: the draft of the AI settings the places change, each change sent by itself (typed text a moment
// after the last key), and the note beside the title that says saving, saved or what went wrong.
import { useCallback, useEffect, useRef, useState } from "react";
import type { SettingsView } from "../../shared/types";
import { put } from "../api";
import { i18n } from "../i18n";

/** Strata's download speed limits offered as buttons, in MB a second (0: none); any other is typed beside them. */
export const RATES = [0, 5, 25, 100];
/** Strata's context sizes offered as buttons; any other is typed beside them. */
export const CTX_SIZES = [32768, 65536, 131072, 262144, 524288, 1048576];

/** The note beside the title: saving, saved (these two as codes, so they follow the language), or what went wrong. */
export const SAVING = "\u0001saving",
  SAVED = "\u0001saved";

/** The AI settings the places change, as they are when the window opens. */
const draftOf = (settings: SettingsView) => ({
  ollamaUrl: settings.ai.ollamaUrl,
  strataUrl: settings.ai.strataUrl,
  autoStart: settings.ai.autoStart,
  strataCtx: settings.ai.strataCtx,
  strataEffort: settings.ai.strataEffort,
  codeEffort: settings.ai.codeEffort,
  strataIdle: settings.ai.strataIdle,
  strataRate: settings.ai.strataRate,
  findLocal: settings.ai.findLocal,
  basaltUrl: settings.ai.basaltUrl,
  basaltDir: settings.ai.basaltDir,
  basaltPacks: settings.ai.basaltPacks,
  basaltCtx: settings.ai.basaltCtx,
  basaltRam: settings.ai.basaltRam,
  basaltVision: settings.ai.basaltVision,
  basaltEffort: settings.ai.basaltEffort,
  basaltCodeEffort: settings.ai.basaltCodeEffort,
  basaltThinkLimit: settings.ai.basaltThinkLimit,
  basaltIdle: settings.ai.basaltIdle,
  defaultModel: settings.ai.defaultModel,
  numCtx: settings.ai.numCtx,
  claudeWindow: settings.ai.claudeWindow,
  localHelpers: settings.ai.localHelpers,
  instructions: settings.ai.instructions,
});
export type AiDraft = ReturnType<typeof draftOf>;
/** A setting changed: shown at once, saved now (a switch, a menu) or shortly (typing). */
export type Change = (patch: Partial<AiDraft>, typing?: boolean) => void;

export function useAiSaving(settings: SettingsView, onSaved: (s: SettingsView) => void) {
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

  // ---- Saving: each change goes out by itself, typed text a moment after the last key. ----
  const [ai, setAi] = useState(() => draftOf(settings));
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
  // (A context that isn't one of the buttons was typed: it shows in the field.)
  const [ownCtx, setOwnCtx] = useState(() =>
    CTX_SIZES.includes(settings.ai.strataCtx) ? "" : String(Math.round(settings.ai.strataCtx / 1024)),
  );
  // (A speed limit that isn't one of the buttons was typed: it shows in the field.)
  const [ownRate, setOwnRate] = useState(() =>
    RATES.includes(settings.ai.strataRate) ? "" : String(settings.ai.strataRate),
  );
  const change: Change = (patch, typing = false) => {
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
  return { ai, change, send, saved, note, setNote, ownCtx, setOwnCtx, ownRate, setOwnRate };
}
export type Saving = ReturnType<typeof useAiSaving>;
