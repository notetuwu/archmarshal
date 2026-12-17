// An upload streamed from the guest's browser to Archmarshal, which writes it (uploads.ts).
import type { IncomingMessage } from "node:http";
import type { Ask, Desk, Reply } from "../desk";
import { LIMITS, mayDawdle } from "../limits";
/** An upload, handed on piece by piece as it arrives: it's Archmarshal that writes it (uploads.ts). */
export async function upload(req: IncomingMessage, ask: Ask, desk: Desk, say: (r: Reply) => void): Promise<void> {
  const begun = await desk.begin(ask, req.headers["content-length"]);
  if ("refused" in begun) {
    say(begun.refused);
    return;
  }
  const { id, who } = begun;
  let idle: NodeJS.Timeout | undefined,
    over = false;
  const wake = () => {
    clearTimeout(idle);
    idle = setTimeout(() => req.destroy(), LIMITS.uploadIdleMs);
  };
  mayDawdle.add(req);
  try {
    wake();
    for await (const c of req) {
      wake();
      await desk.piece(id, c as Buffer);
    }
    over = true;
    say(await desk.end(id));
  } catch (e) {
    const { status, message } = e as { status?: number; message: string };
    say({ do: "json", status: status || 400, body: { error: status ? message : "The upload stopped half-way." }, who });
  } finally {
    clearTimeout(idle);
    if (!over) await desk.drop(id).catch(() => {});
  }
}
