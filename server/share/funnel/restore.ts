// Sharing back on the internet after Archmarshal starts again, when it was on.
import { execFile } from "node:child_process";
import { ports, setPublicBase, startShareServer } from "../server";
import { sharingState } from "../state";
import { FUNNEL_PORT, funnelOff, sharesAt, tailscaleStatus, tools } from "./tailscale";
import { live } from "./live";
import { takeDown } from "./off";
/** After Archmarshal starts again: when sharing was on, the share server and its public address back, for guests, without
 *  pressing Set up again (and without opening any page). Paused or never set up: nothing is started, and a Funnel still
 *  pointing at this one's port is ended. Tailscale often starts later than Archmarshal: tried again for a while. */
export async function restoreFunnel(tries = 20): Promise<void> {
  const was = sharingState(),
    mine = live.turn;
  try {
    const t = await tailscaleStatus();
    if (mine !== live.turn) return; // (Set up, paused or stopped meanwhile.)
    if (!was.on || was.paused) {
      if (was.port && t.funnelTo === was.port && !(await sharesAt(was.port))) void takeDown();
      return;
    }
    if (!t.name) {
      if (t.installed && tries > 0) setTimeout(() => void restoreFunnel(tries - 1), 30_000).unref();
      return;
    }
    // (Another Archmarshal on this computer has the public address: it isn't taken over, only by Set up.)
    if (
      t.funnelTo &&
      t.funnelTo !== ports.share &&
      (ports.share || t.funnelTo !== was.port) &&
      (await sharesAt(t.funnelTo))
    )
      return;
    const port = await startShareServer();
    if (t.funnelTo !== port) {
      const [bin, ...pre] = tools.tailscale;
      await new Promise<void>((done) =>
        execFile(
          bin,
          [...pre, "funnel", "--bg", `--https=${FUNNEL_PORT}`, `http://127.0.0.1:${port}`],
          { windowsHide: true, timeout: 30_000 },
          () => done(),
        ),
      );
      const now = await tailscaleStatus();
      if (mine !== live.turn) {
        if (sharingState().paused) await funnelOff();
        return;
      }
      if (now.funnelTo !== port)
        throw new Error("Tailscale didn't open the public address again. Press Set up sharing.");
    }
    live.address = `https://${t.name}:${FUNNEL_PORT}`;
    setPublicBase(live.address);
    live.setup = { step: "done", at: Date.now() };
  } catch (e) {
    console.error("[share] Funnel wasn't restored:", (e as Error).message);
    if (mine === live.turn) live.setup = { step: "failed", error: (e as Error).message, at: Date.now() };
  }
}
