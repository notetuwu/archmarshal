// A stand-in for tailscale and winget (tests/remote.test.ts): acts as they do for a person setting up for the first
// time. Its state is in the file named by FAKE_TS. Usage: node fake-tailscale.mjs <tailscale|winget> args…
import fs from "node:fs";
const file = process.env.FAKE_TS, [, , who, ...args] = process.argv;
const st = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { installed: false };
const save = () => fs.writeFileSync(file, JSON.stringify(st));
const cmd = args.join(" ");
if (who === "winget") { setTimeout(() => { st.installed = true; st.state = "NeedsLogin"; save(); process.exit(0); }, 600); }
else {
  if (!st.installed) process.exit(1);
  if (cmd === "status --json") { console.log(JSON.stringify({ BackendState: st.state, Self: { DNSName: st.state === "Running" ? "pc.tail1.ts.net." : "" } })); process.exit(0); }
  if (cmd === "serve status --json") { console.log(st.serving ? '{"Web":{"pc.tail1.ts.net:443":{}}}' : "{}"); process.exit(0); }
  if (cmd === "down") { st.state = "Stopped"; st.again = true; save(); process.exit(0); }
  if (cmd === "login" || cmd === "up") {
    console.error("\nTo authenticate, visit:\n\n\thttps://login.tailscale.com/a/fake1\n");
    setTimeout(() => { st.state = "Running"; st.reaches = !!st.again || !process.env.FAKE_DROPPED; save(); process.exit(0); }, 500); // (The person signs in. With FAKE_DROPPED, Tailscale's servers drop this computer until it signs in again.)
  } else if (args[0] === "serve") {
    // (The first time HTTPS isn't on: the link, and it ends; the person switches it on meanwhile.)
    if (!st.https) { st.https = true; save(); console.error("Serve is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/serve?node=fake2\n"); process.exit(1); }
    st.serving = true; save(); process.exit(0);
} else process.exit(2);
}
