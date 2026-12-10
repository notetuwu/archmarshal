// Messages sent while a chat works (shared/projects.ts, "Messages sent while a chat works"): they wait in a compact
// stack directly above the message box, each a slim row, until the turn picks them up by itself. A row can be sent
// now, taken back into the box to change, or removed.
import { CornerDownLeft, Image as ImageIcon, Pencil, X } from "lucide-react";
import type { Queued } from "../../shared/projects";
import { api, post } from "../api";

const at = (chatId: string, id = "") => `/api/runs/${encodeURIComponent(chatId)}/queue${id ? `/${encodeURIComponent(id)}` : ""}`;
/** Puts a message into the chat's queue. */
export const queueSend = (chatId: string, text: string, images?: Queued["images"]) => post<Queued>(at(chatId), { text, ...(images?.length ? { images } : {}) });
/** Takes a queued message back (it's not sent). */
export const queueDrop = (chatId: string, id: string) => api(at(chatId, id), { method: "DELETE" });
const queueNow = (chatId: string, id: string) => post(`${at(chatId, id)}/now`, {});

/** `onEdit`: the message goes back into the message box (and out of the queue). */
export function QueueStack({ chatId, queue, onEdit, onError }: { chatId: string; queue: Queued[]; onEdit: (q: Queued) => void; onError: (why: string) => void }) {
  if (!queue.length) return null;
  const tried = (p: Promise<unknown>) => p.catch((e) => onError((e as Error).message));
  return (
    <div className="queue" role="list" aria-label="Messages waiting to be sent">
      {queue.map((q) => (
        <div key={q.id} className="queue-row" role="listitem" tabIndex={0} title={q.text}>
          <span className="queue-tag">Queued</span>
          {!!q.images?.length && <span className="queue-pics" title={`${q.images.length} picture${q.images.length === 1 ? "" : "s"} with it`}><ImageIcon /> {q.images.length}</span>}
          <span className="queue-text">{q.text.replace(/\n*\[File: ([^\]\n]+)\]\n```\n[\s\S]*?\n```/g, " [$1]").replace(/\s+/g, " ").trim() || "(pictures)"}</span>
          <span className="queue-acts">
            <button type="button" className="queue-now" title="Send it now: it's given to the model at once, in the middle of what it's doing" onClick={() => tried(queueNow(chatId, q.id))}><CornerDownLeft /> Send now</button>
            <button type="button" className="icon-btn" title="Change it: it comes back into the message box" onClick={() => onEdit(q)}><Pencil /></button>
            <button type="button" className="icon-btn" title="Remove it: it isn't sent" onClick={() => tried(queueDrop(chatId, q.id))}><X /></button>
          </span>
        </div>
      ))}
    </div>
  );
}
