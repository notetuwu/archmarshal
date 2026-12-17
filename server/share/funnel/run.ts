// The setup itself (Settings → Sharing → Set up): share server, Tailscale installed and signed in, Funnel on, and a
// look that the public address answers with the share server.
import { ports, setPublicBase, startShareServer } from "../server";
import { setSharingState, sharingState } from "../state";
import {
  FUNNEL_PORT,
  funnelOff,
  LONG,
  pause,
  tailscaleStatus,
  tools,
  until,
  type FunnelSetup,
  type Step,
} from "./tailscale";
import { watch } from "./watch";
import { live } from "./live";
/** Which setup is the current one: pausing or stopping meanwhile makes the one under way end at its next step. */
class Ended extends Error {}
async function runFunnel() {
  const mine = ++live.turn,
    still = () => {
      if (mine !== live.turn) throw new Ended("ended");
    };
  const go = (step: Step) => {
    still();
    live.setup = { step, at: Date.now() };
  };
  try {
    // (The share server first: Funnel points at the port it actually listens on, and the link's address comes from
    // it as soon as it runs — this computer's, until the public one answers.)
    if (!ports.share) await startShareServer();
    const port = ports.share;
    let t = await tailscaleStatus();
    if (!t.installed) {
      if (process.platform !== "win32")
        throw new Error("Install Tailscale from tailscale.com/download, then press Set up again.");
      go("install");
      await watch(tools.winget, [
        "install",
        "--id",
        "Tailscale.Tailscale",
        "-e",
        "--silent",
        "--accept-package-agreements",
        "--accept-source-agreements",
        "--disable-interactivity",
      ]).catch((e: Error) => {
        throw new Error(
          (e as NodeJS.ErrnoException).code === "ENOENT"
            ? "Windows can't install it by itself here. Install Tailscale from tailscale.com/download, then press Set up again."
            : `Tailscale wasn't installed (was Windows' prompt allowed?). ${e.message}`,
        );
      });
      t = await until((x) => x.state !== "", 90_000);
    }
    const signIn = async (again: boolean) => {
      go("signin");
      // (Never signed in: login; signed in but switched off: up, which keeps the person's own settings; dropped by
      // Tailscale's servers: down and up, which asks to sign in again.)
      if (again) await watch(tools.tailscale, ["down"], 30_000);
      await watch(tools.tailscale, [!again && t.state !== "Stopped" ? "login" : "up"]);
      t = await until((x) => !!x.name, 60_000);
      if (!t.name)
        throw new Error(
          "Tailscale isn't connected yet. Open Tailscale, check you're signed in, then press Set up again.",
        );
    };
    const enable = async () => {
      if (t.funnel) return;
      go("enable");
      for (const began = Date.now(); ; await pause(5000)) {
        still();
        try {
          await watch(tools.tailscale, ["funnel", "--bg", `--https=${FUNNEL_PORT}`, `http://127.0.0.1:${port}`]);
          break;
        } catch (e) {
          still();
          if (!live.setup?.link || Date.now() - began > LONG) throw e;
        } // (Waiting for the page to switch Funnel on.)
      }
    };
    // (The first time, Tailscale fetches the address's certificate: up to a minute or two.)
    const origin = () => `https://${t.name}:${FUNNEL_PORT}`;
    const answers = async () => {
      go("verify");
      for (
        const began = Date.now();
        Date.now() - began < tools.patience;
        await pause(Math.min(5000, tools.patience / 3))
      )
        if (await tools.reaches(origin())) return true;
      return false;
    };
    if (t.state !== "Running") await signIn(false);
    await enable();
    if (!(await answers())) {
      still();
      await signIn(true);
      t = await tailscaleStatus();
      await enable();
      if (!(await answers()))
        throw new Error(
          `Tailscale is set up, but ${origin()} doesn't answer. Open Tailscale, sign out and in again, then press Set up again.`,
        );
    }
    still();
    setSharingState({ on: true });
    live.address = origin();
    setPublicBase(live.address); // invite links and the share server's Origin allow-list use it from here on
    go("done");
  } catch (e) {
    // (Ended by a pause: whatever it had switched on by then goes off again, and the pause's own state stands.)
    if (mine !== live.turn) {
      if (!live.setup) await funnelOff();
      return;
    }
    live.setup = { step: "failed", error: (e as Error).message, at: Date.now() };
  }
}

/** The button, and Resume: starts the setup (already under way: its state as it is, and nothing is started twice). */
export function startFunnelSetup(): FunnelSetup | null {
  const busy = live.setup && live.setup.step !== "done" && live.setup.step !== "failed";
  if (!busy) {
    if (sharingState().paused) setSharingState({ paused: false });
    clearTimeout(live.again);
    live.closing = false;
    live.setup = { step: "check", at: Date.now() };
    void runFunnel();
  }
  return live.setup;
}
