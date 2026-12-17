// Off the internet again: Funnel ended (and looked after until it's gone), sharing paused or stopped, and Funnel
// ended when Archmarshal quits.
import { removeAllShares, setPublicBase, stopShareServer } from "../server";
import { setSharingState } from "../state";
import { funnelOff, tailscaleStatus } from "./tailscale";
import { live } from "./live";
/** Ends Funnel and looks that it's gone, trying again every minute until Tailscale says so. (Guests are out at once
 *  either way: the share server is stopped by then.) */
export async function takeDown(): Promise<void> {
  clearTimeout(live.again);
  const mine = live.turn;
  live.closing = true;
  await funnelOff();
  const t = await tailscaleStatus();
  if (mine !== live.turn) return;
  live.closing = t.funnelTo > 0 || (t.installed && !t.name);
  if (live.closing) {
    live.again = setTimeout(() => void takeDown(), 60_000);
    live.again.unref();
  }
}

/** Takes the share server back off the internet: Funnel ended (best effort), the public address forgotten (invite
 *  links fall back to this computer's), the state back to not set up. The share server itself keeps answering this
 *  computer. */
export async function teardownFunnel(): Promise<void> {
  live.turn++;
  live.running?.kill();
  setPublicBase("");
  live.address = "";
  live.setup = null;
  await takeDown();
}

/** Pause: nobody outside reaches anything, from this moment until it's resumed, over restarts too. Guests' connections
 *  are cut, an upload under way is dropped. Shares, invite links and sign-ins stay, and work again once resumed. */
export async function pauseSharing(): Promise<void> {
  setSharingState({ paused: true }); // (First: from here on nothing starts the share server again.)
  await stopShareServer();
  await teardownFunnel();
}

/** Stop sharing: off the internet, and every share, override, unused link and sign-in gone. Sharing something later
 *  starts from nothing: Set up, and new invites. */
export async function stopSharing(): Promise<void> {
  setSharingState({ paused: true });
  await stopShareServer();
  removeAllShares();
  await teardownFunnel();
  setSharingState({ on: false, paused: false });
}

/** Archmarshal quits: Funnel doesn't stay on without it. */
export async function closeFunnel(): Promise<void> {
  if (live.address) await funnelOff();
}
