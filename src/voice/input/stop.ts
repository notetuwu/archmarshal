// Ending a recording for voice input: what's in the box is text now; the server hears the last words once more, and
// they're put right if that changed them and nothing was typed meanwhile.
import i18n from "i18next";
import { api, send, type StopHow, type VoiceCtx } from "./rec";
import { startRecording } from "./start";

/** Done speaking: what's in the box is text now. The server hears the last words once more, and they're put right
 *  if that changed them and nothing was typed meanwhile. (`how`: rec.ts.) */
export async function stopRecording(c: VoiceCtx, how: StopHow = "stop") {
  const { box, at, give, now, letGoEarly, setPreview, to, end } = c;
  if (now.current === "asking") {
    letGoEarly.current = true;
    setPreview(null);
    return to("idle");
  }
  const r = end();
  if (!r) return;
  const el = box.current,
    where = at.current,
    said = r.text.trim(),
    once = !!give.current.whole || how === "send";
  /** Why nothing could be made out: no sound at all from the microphone, too short, or not loud enough. */
  const nothing = () =>
    r.loudest < 0.0005
      ? i18n.t("voice:input.silent")
      : Date.now() - r.began < 900
        ? i18n.t("voice:input.tooShort")
        : i18n.t("voice:input.noWords");
  setPreview(null);
  // What ChatView puts into the box for a text (a space before it when needed, one after it): how long that is.
  const before = (el?.value || "").slice(0, Math.min(where.from, (el?.value || "").length));
  const put = (text: string) => (before && !/\s$/.test(before) ? 1 : 0) + text.length + 1;
  let shown = "";
  if (said && !once) {
    give.current.onText(said, where);
    to("idle");
    await new Promise((f) => requestAnimationFrame(() => f(null)));
    shown = box.current?.value ?? "";
    if (how === "renew") void startRecording(c, r.held);
  } else to("wrapping");
  try {
    if (!r.id) throw new Error("it had only just begun");
    send(r);
    await r.sending;
    const fin = await api(`/${r.id}/stop`, { method: "POST" }).then((x) =>
      x.ok ? x.json() : Promise.reject(new Error(`${x.status}`)),
    );
    const text = String(fin.text || "").trim();
    if (!said || once) {
      if (text || said) give.current.onText(text || said, where);
      else give.current.onNote(nothing());
    }
    // (The last words came out differently on the last pass: put right, as long as the box is as it was left.)
    else if (text && text !== said && (box.current?.value ?? "") === shown) {
      const end = before.length + put(said),
        more = put(text) - put(said);
      give.current.onText(text, { from: before.length, to: end });
      // (The next recording's text goes after this one's, which is as much longer or shorter now.)
      if (how === "renew" && at.current !== where && at.current.from >= end)
        at.current = { from: at.current.from + more, to: at.current.to + more };
    }
  } catch (e) {
    if (!said)
      give.current.onNote(r.id ? i18n.t("voice:input.transcribeError", { error: (e as Error).message }) : nothing());
    else if (once) give.current.onText(said, where);
  }
  if (now.current === "wrapping") {
    to("idle");
    box.current?.focus();
  }
}
