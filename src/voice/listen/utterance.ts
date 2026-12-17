// One thing being said, as the listener records it: begun (with what came just before), sent to the server's
// recogniser as it comes, told to be talk, ended (the server hears it once more), or dropped.
import i18n from "i18next";
import { sharedEvents } from "../../sharedEvents";
import type { Listener } from "./Listener";
import { talkLog } from "./log";
import { api } from "./server";
import { FRAME } from "./tuning";
import type { Utterance } from "./types";
import { noWords } from "./words";

/** Maybe talk: a recording begins, with what came just before. */
export function beginUtterance(l: Listener) {
  const u: Utterance = {
    id: "",
    pending: l.before.splice(0),
    sending: Promise.resolve(),
    text: "",
    sure: false,
    frames: 0,
    speech: l.recent.filter((x) => x.loud).length,
    voiced: l.recent.filter((x) => x.voiced).length,
    quiet: 0,
    gone: false,
    strict: l.opts.strict(),
  };
  l.utt = u;
  talkLog("start", "", l.at);
  l.hooks.start();
  void api("/start", { method: "POST" })
    .then((x) => (x.ok ? x.json() : x.json().then((j) => Promise.reject(new Error(j.error || `${x.status}`)))))
    .then(
      (made: { id: string }) => {
        if (u.gone) {
          void api(`/${made.id}`, { method: "DELETE" }).catch(() => {});
          return;
        }
        u.id = String(made.id);
        u.events = sharedEvents(`/api/voice/${u.id}/text`);
        u.events.onmessage = (e) => {
          let m: { text?: string; error?: string };
          try {
            m = JSON.parse(e.data);
          } catch {
            return;
          }
          if (u.gone) return;
          if (typeof m.text === "string" && m.text !== u.text) {
            u.text = m.text;
            l.hooks.text(m.text);
            if (!u.sure && isTalk(l, u, m.text)) confirmTalk(l, u);
          } else if (m.error) talkLog("error", m.error, l.at);
        };
        sendFrames(u);
      },
      (e) => {
        if (!u.gone) {
          dropUtterance(l);
          l.hooks.nothing();
          l.hooks.state("error", i18n.t("voice:input.transcribeError", { error: (e as Error).message }), "retry");
        }
      },
    );
}

/** Whether what's heard is the person talking: words that aren't the reply's own; while a reply is spoken, also a
 *  stretch of voice behind them (a cough the recogniser takes for "Yeah" is short and hardly voiced). */
export function isTalk(l: Listener, u: Utterance, text: string) {
  if (noWords(text) || l.opts.echo(text)) return false;
  return !u.strict || u.voiced >= 10 || text.trim().split(/\s+/).length >= 2;
}

export function confirmTalk(l: Listener, u: Utterance) {
  u.sure = true;
  talkLog("sure", `${u.text} (${u.speech} ${l.vad ? "speech" : "loud"}, ${u.voiced} voiced)`, l.at);
  l.hooks.sure(u.text);
}

/** What's been recorded since the last time goes to the server (once it has the recording's id). */
export function sendFrames(u: Utterance) {
  if (!u.id || !u.pending.length) return;
  const frames = u.pending.splice(0),
    pcm = new Int16Array(frames.length * FRAME);
  frames.forEach((f, i) => pcm.set(f, i * FRAME));
  u.sending = u.sending
    .then(() =>
      api(`/${u.id}/audio`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: pcm.buffer as ArrayBuffer,
      }),
    )
    .catch(() => {});
}

/** The end of what was said: the rest goes, the server hears it once more, and that's the text. */
export function endUtterance(l: Listener, u: Utterance) {
  l.utt = null;
  u.gone = true;
  u.events?.close();
  talkLog("end", u.text, l.at);
  l.hooks.wrapping(true);
  const heardSoFar = u.text;
  l.line = l.line.then(async () => {
    // (The recording's id may still be on its way.)
    for (let i = 0; i < 40 && !u.id; i++) await new Promise((r) => setTimeout(r, 50));
    let text = heardSoFar;
    if (u.id) {
      sendFrames(u);
      await u.sending;
      text = await api(`/${u.id}/stop`, { method: "POST" })
        .then((x) => (x.ok ? x.json() : null))
        .then(
          (j) => String(j?.text ?? heardSoFar),
          () => heardSoFar,
        );
    }
    text = text.trim();
    talkLog("said", text, l.at);
    l.hooks.wrapping(false);
    if (!text || noWords(text) || l.opts.echo(text)) l.hooks.nothing();
    else l.hooks.said(text);
  });
}

/** What was being heard is thrown away. */
export function dropUtterance(l: Listener) {
  const u = l.utt;
  l.utt = null;
  if (!u) return;
  u.gone = true;
  u.events?.close();
  if (u.id) void api(`/${u.id}`, { method: "DELETE" }).catch(() => {});
}
