// What the Funnel setup is at, kept in one place for every part: the setup's step, the verified address, the command
// running, which setup is the current one, and whether Funnel is still being closed.
import type { ChildProcess } from "node:child_process";
import { ports } from "../server";
import { sharingState } from "../state";
import type { FunnelSetup } from "./tailscale";

export const live = {
  setup: null as FunnelSetup | null,
  /** The verified public address, once it answers (shown only when the setup is done). */
  address: "",
  running: null as ChildProcess | null,
  /** Which setup is the current one: pausing or stopping meanwhile makes the one under way end at its next step. */
  turn: 0,
  closing: false,
  again: undefined as NodeJS.Timeout | undefined,
};
/** What the settings render: the setup's state (null until it's been pressed), the verified address (only once
 *  it's done), and the share server's port (0 when it isn't running). */
export interface FunnelState {
  setup: FunnelSetup | null;
  address: string;
  port: number;
  running: boolean;
  on: boolean;
  paused: boolean;
  closing: boolean;
}
export function funnelState(): FunnelState {
  const { on, paused } = sharingState();
  // (closing: the share server is stopped, but Tailscale hasn't confirmed yet that the public address is gone.)
  return {
    on,
    paused,
    closing: live.closing,
    setup: live.setup,
    address: live.setup?.step === "done" ? live.address : "",
    port: ports.share,
    running: ports.share > 0,
  };
}
