// Small helpers for talking to model servers over HTTP: the key header, a JSON request with a time limit, the lines of
// a streamed answer, and an error answer turned into an Error.
import type { Provider } from "../../shared/types";
import { NoToolsError } from "./types";

export const auth = (p: Provider): Record<string, string> => (p.apiKey ? { Authorization: `Bearer ${p.apiKey}` } : {});
export async function getJson(url: string, headers: Record<string, string>, ms: number): Promise<any> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text().catch(() => "")).slice(0, 160) || res.statusText}`);
  return res.json();
}

/** The lines of a streamed response, as they arrive. */
export async function* lines(res: Response) {
  const reader = res.body!.getReader(),
    dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) yield line;
    }
  }
  if (buf.trim()) yield buf.trim();
}

export async function failure(res: Response): Promise<never> {
  const body = await res.text().catch(() => "");
  let msg = body.slice(0, 300);
  try {
    const j = JSON.parse(body);
    const e = Array.isArray(j) ? j[0]?.error : j.error;
    msg = typeof e === "string" ? e : e?.message || msg;
  } catch {
    /* plain text */
  }
  if (/does not support tools|tool(s)? (use|calling) is not supported|No endpoints found that support tool/i.test(msg))
    throw new NoToolsError(msg);
  throw new Error(msg || `${res.status} ${res.statusText}`);
}
