// Conversation mode's log (talkLog): what it did, when, kept on this computer in the data folder's logs (talk.log).

/** For testing: what it did, when (localStorage "talk-log" set: window.__talkLog). */
declare global {
  interface Window {
    __talkLog?: { t: number; a: number; ev: string; x?: string }[];
  }
}
let logOn = false;
try {
  logOn = !!localStorage.getItem("talk-log");
} catch {
  /* none */
}
const pending: { t: number; a: number; ev: string; x?: string }[] = [];
let flushing = 0;
/** What conversation mode did, when: kept on this computer in the data folder's logs (talk.log), so a fault can be
 *  read afterwards. It holds what was heard, as text; nothing leaves the computer. */
export function talkLog(ev: string, x?: string, a = 0) {
  const row = { t: Date.now(), a, ev, ...(x ? { x } : {}) };
  if (logOn) (window.__talkLog ||= []).push(row);
  pending.push(row);
  if (!flushing)
    flushing = window.setTimeout(() => {
      flushing = 0;
      const rows = pending.splice(0);
      fetch("/api/talk/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows }),
        keepalive: true,
      }).catch(() => {});
    }, 800);
}
