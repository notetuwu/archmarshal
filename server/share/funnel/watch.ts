// Runs a Tailscale or winget command, opening the pages it asks the person to visit.
import { spawn } from "node:child_process";
import { HTTPS_PAGE, LONG, tools } from "./tailscale";
import { live } from "./live";
/** Runs a command, opening any Tailscale page it asks the person to visit; done when it ends well. (The phone's
 *  own, server/remote/'s watch: the same pages, opened the same way.) */
export function watch([cmd, ...pre]: string[], args: string[], ms = LONG): Promise<void> {
  return new Promise((done, fail) => {
    let out = "";
    const child = spawn(cmd, [...pre, ...args], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    live.running = child;
    const end = setTimeout(() => child.kill(), ms);
    const read = (b: Buffer) => {
      out = (out + b.toString()).slice(-4000);
      const link = out.match(/https:\/\/login\.tailscale\.com\/\S+/g)?.pop();
      // (Tailscale's own link for HTTPS (/f/serve) can land on its sign-in page: its DNS page has that switch. The
      // link for Funnel (/f/funnel) is the page that allows Funnel itself, and is opened as it is.)
      const show = link && /login\.tailscale\.com\/f\/serve/.test(link) ? HTTPS_PAGE : link;
      if (show && live.setup && show !== live.setup.link) {
        live.setup.link = show;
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
