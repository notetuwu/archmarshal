// Talking to the portal's server.
import type { ChatEvent } from "../shared/types";

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...(init.headers || {}) } });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `${res.status} ${res.statusText}`);
  return data as T;
}
export const put = <T,>(path: string, body: unknown) => api<T>(path, { method: "PUT", body: JSON.stringify(body) });
export const post = <T,>(path: string, body: unknown) => api<T>(path, { method: "POST", body: JSON.stringify(body) });

/** One turn of the chat: each event as it arrives. Ends when the answer is whole, or when `signal` stops it. */
export const streamChat = (body: unknown, onEvent: (ev: ChatEvent) => void, signal: AbortSignal) => streamLines("/api/chat", body, onEvent, signal);

/** An answer that comes as one JSON object per line: each as it arrives. */
export async function streamLines<T>(path: string, body: unknown, onEvent: (ev: T) => void, signal: AbortSignal) {
  const res = await fetch(path, { method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error || `${res.status} ${res.statusText}`);
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) try { onEvent(JSON.parse(line)); } catch { /* a broken line: skipped */ }
    }
  }
}

export const ago = (at: number) => {
  const mins = Math.round((Date.now() - at) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)} h ago`;
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: mins > 60 * 24 * 300 ? "numeric" : undefined });
};
