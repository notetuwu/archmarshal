// Whether sharing is on, kept in data/drive-sharing.json so it holds over a restart (Settings → Sharing):
//   on      it was set up: the share server is reached from outside, and comes back by itself after a restart
//   paused  the owner paused it: the share server isn't running and nothing starts it (server.ts's startShareServer
//           refuses) until they resume; the shares, invites and sign-ins stay as they are
//   port    the share server's port on this computer. One of its own, picked at random once: Tailscale keeps passing the
//           public address on to it even while Archmarshal isn't running, so it mustn't be a port another program
//           would likely take (the usual ones after 8787 are).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { writeWhole } from "../files";
import { DATA } from "../store";

export interface SharingState {
  on: boolean;
  paused: boolean;
  port: number;
}
const FILE = () => path.join(DATA, "drive-sharing.json");

export function sharingState(): SharingState {
  let raw: string;
  try {
    raw = fs.readFileSync(FILE(), "utf8");
  } catch {
    return { on: false, paused: false, port: 0 };
  } // never set up
  try {
    const s = JSON.parse(raw),
      port = Number(s.port);
    return {
      on: s.on === true,
      paused: s.paused !== false,
      port: Number.isInteger(port) && port > 1023 && port < 65536 ? port : 0,
    };
  } catch {
    return { on: false, paused: true, port: 0 };
  } // (There, but unreadable: closed, not open.)
}
export function setSharingState(change: Partial<SharingState>): SharingState {
  const next = { ...sharingState(), ...change };
  writeWhole(FILE(), JSON.stringify(next, null, 2));
  return next;
}
/** The port to start the share server at: the one it had, else a random one, far from what other programs use. */
export const sharingPort = () => sharingState().port || crypto.randomInt(21_000, 44_000);
