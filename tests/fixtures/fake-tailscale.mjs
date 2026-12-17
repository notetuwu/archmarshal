// A stand-in for tailscale and winget (tests/remote.test.ts, tests/drive-share-mail.test.ts): acts as they do for a
// person setting up for the first time — serve for the phone, funnel for sharing Drive folders. Its state is in the
// file named by FAKE_TS. Usage: node fake-tailscale.mjs <tailscale|winget> args…
// Like the real one, `serve status --json` and `funnel status --json` print the same config: the phone's serve on
// 443 (tailnet only) and the Funnel on 8443 side by side, Funnel allowed only on its own port.
import fs from "node:fs";
const file = process.env.FAKE_TS,
  [, , who, ...args] = process.argv;
const st = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { installed: false };
const save = () => fs.writeFileSync(file, JSON.stringify(st));
const cmd = args.join(" ");
const NAME = "pc.tail1.ts.net";
function config() {
  const c = {};
  const add = (port, to, funnel) => {
    (c.TCP ??= {})[port] = { HTTPS: true };
    (c.Web ??= {})[`${NAME}:${port}`] = { Handlers: { "/": { Proxy: `http://127.0.0.1:${to}` } } };
    if (funnel) (c.AllowFunnel ??= {})[`${NAME}:${port}`] = true;
  };
  if (st.serving) add(443, st.servePort || 0, false);
  if (st.funnel) add(8443, st.funnelPort || 0, true);
  return c;
}
if (who === "winget") {
  setTimeout(() => {
    st.installed = true;
    st.state = "NeedsLogin";
    save();
    process.exit(0);
  }, 600);
} else {
  if (!st.installed) process.exit(1);
  if (cmd === "status --json") {
    console.log(
      JSON.stringify({ BackendState: st.state, Self: { DNSName: st.state === "Running" ? `${NAME}.` : "" } }),
    );
    process.exit(0);
  }
  if (cmd === "serve status --json" || cmd === "funnel status --json") {
    console.log(JSON.stringify(config()));
    process.exit(0);
  }
  if (cmd === "funnel reset") {
    st.funnelCmd = cmd;
    st.funnel = false;
    st.serving = false;
    save();
    process.exit(0);
  } // (all of it, the phone's serve too, as the real one)
  if (cmd === "funnel --https=8443 off") {
    st.funnelCmd = cmd;
    st.funnel = false;
    save();
    process.exit(0);
  }
  if (cmd === "down") {
    st.state = "Stopped";
    st.again = true;
    save();
    process.exit(0);
  }
  if (cmd === "login" || cmd === "up") {
    console.error("\nTo authenticate, visit:\n\n\thttps://login.tailscale.com/a/fake1\n");
    setTimeout(() => {
      st.state = "Running";
      st.reaches = !!st.again || !process.env.FAKE_DROPPED;
      save();
      process.exit(0);
    }, 500); // (The person signs in. With FAKE_DROPPED, Tailscale's servers drop this computer until it signs in again.)
  } else if (args[0] === "serve") {
    // (The first time HTTPS isn't on: the link, and it ends; the person switches it on meanwhile.)
    if (!st.https) {
      st.https = true;
      save();
      console.error(
        "Serve is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/serve?node=fake2\n",
      );
      process.exit(1);
    }
    st.serving = true;
    st.servePort = Number(args[args.length - 1]) || 0;
    save();
    process.exit(0);
  } else if (args[0] === "funnel") {
    // (The command it was given, for the test to check: the share server's port and --https. The first time Funnel
    // isn't on: the link to switch it on, and it ends; the person does it meanwhile, and it's switched on then.)
    st.funnelCmd = cmd;
    save();
    if (!st.https) {
      st.https = true;
      save();
      console.error(
        "Funnel is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/funnel?node=fake2\n",
      );
      process.exit(1);
    }
    st.funnel = true;
    st.funnelPort = Number((cmd.match(/127\.0\.0\.1:(\d+)/) || [])[1] || 0);
    save();
    process.exit(0);
  } else process.exit(2);
}
