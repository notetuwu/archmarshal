// Setting Tailscale up from Settings → Phone's one button, step by step, with where it's at kept for the page.
import { spawn } from "node:child_process";
import { read, write } from "./devices";
import { tailscale, tools, type Tailscale } from "./tailscale";

// Setting Tailscale up from the one button: install it (winget; Windows asks the person to allow it), sign in (the
// sign-in page opens in their browser), have it pass requests on here (the first time, Tailscale asks on a page of its
// own to switch HTTPS on for their network: that page opens too, and serve waits for it), phone access on, and then a
// look that the address really answers. (Tailscale here can say it's connected when its servers have dropped this
// computer: then they give no certificate and the address never answers. Signing in again mends it.) What it's at is
// in GET /api/remote's `setup`.
export type Step = "check" | "install" | "signin" | "enable" | "verify" | "done" | "failed";
export let setup: { step: Step; link?: string; error?: string; at: number } | null = null;
const LONG = 15 * 60_000;
// (Tailscale's own link for switching HTTPS on can land on its sign-in page instead. Its DNS page has the switch.)
export const HTTPS_PAGE = "https://login.tailscale.com/admin/dns";
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Runs a command, opening any Tailscale page it asks the person to visit; done when it ends well. */
function watch([cmd, ...pre]: string[], args: string[], ms = LONG): Promise<void> {
  return new Promise((done, fail) => {
    let out = "";
    const child = spawn(cmd, [...pre, ...args], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const end = setTimeout(() => child.kill(), ms);
    const read = (b: Buffer) => {
      out = (out + b.toString()).slice(-4000);
      const link = out.match(/https:\/\/login\.tailscale\.com\/\S+/g)?.pop();
      const show = link && /login\.tailscale\.com\/f\//.test(link) ? HTTPS_PAGE : link;
      if (show && setup && show !== setup.link) {
        setup.link = show;
        void Promise.resolve(tools.open(show)).catch((e) =>
          console.error("The browser couldn't be opened:", e.message),
        );
      }
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.on("error", (e) => {
      clearTimeout(end);
      fail(e);
    });
    child.on("close", (code) => {
      clearTimeout(end);
      code === 0
        ? done()
        : fail(new Error(out.trim().split("\n").slice(-3).join(" ").slice(0, 400) || `${cmd} stopped (${code})`));
    });
  });
}
async function until(port: number, test: (t: Tailscale) => boolean, ms: number): Promise<Tailscale> {
  const began = Date.now();
  for (;;) {
    const t = await tailscale(port);
    if (test(t) || Date.now() - began > ms) return t;
    await pause(2000);
  }
}
async function runSetup(port: number) {
  const go = (step: Step) => {
    setup = { step, at: Date.now() };
  };
  try {
    const s = read();
    if (!s.on) {
      s.on = true;
      write(s);
    }
    let t = await tailscale(port);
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
      t = await until(port, (x) => x.state !== "", 90_000);
    }
    const signIn = async (again: boolean) => {
      go("signin");
      // (Never signed in: login; signed in but switched off: up, which keeps the person's own settings; dropped by
      // Tailscale's servers: down and up, which asks to sign in again.)
      if (again) await watch(tools.tailscale, ["down"], 30_000);
      await watch(tools.tailscale, [!again && t.state !== "Stopped" ? "login" : "up"]);
      t = await until(port, (x) => !!x.name, 60_000);
      if (!t.name)
        throw new Error(
          "Tailscale isn't connected yet. Open Tailscale, check you're signed in, then press Set up again.",
        );
    };
    const serve = async () => {
      if (t.serving) return;
      go("enable");
      for (const began = Date.now(); ; await pause(5000)) {
        try {
          await watch(tools.tailscale, ["serve", "--bg", String(port)]);
          break;
        } catch (e) {
          if (!setup?.link || Date.now() - began > LONG) throw e;
        } // (Waiting for HTTPS to be switched on.)
      }
    };
    // (The first time, Tailscale fetches the address's certificate: up to a minute or two.)
    const answers = async () => {
      go("verify");
      for (
        const began = Date.now();
        Date.now() - began < tools.patience;
        await pause(Math.min(5000, tools.patience / 3))
      )
        if (await tools.reaches(t.name)) return true;
      return false;
    };
    if (t.state !== "Running") await signIn(false);
    await serve();
    if (!(await answers())) {
      await signIn(true);
      t = await tailscale(port);
      await serve();
      if (!(await answers()))
        throw new Error(
          `Tailscale is set up, but https://${t.name} doesn't answer. Open Tailscale, sign out and in again, then press Set up again.`,
        );
    }
    go("done");
  } catch (e) {
    setup = { step: "failed", error: (e as Error).message, at: Date.now() };
  }
}

/** Starts setting up for `port`, unless a setup is under way already. */
export function startSetup(port: number) {
  const busy = setup && setup.step !== "done" && setup.step !== "failed";
  if (!busy) {
    setup = { step: "check", at: Date.now() };
    void runSetup(port);
  }
}
