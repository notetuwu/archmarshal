// Tailscale Funnel for sharing (the person's side of server/share/, like main.ts and its API): the share server
// answers only this computer, so shares reach other people over the internet through Tailscale's Funnel — the same
// way Archmarshal answers from the person's phone (server/remote/), with its same steps and its same way of
// opening the pages Tailscale asks the person to visit. From the one button in Settings → Sharing it: starts the
// share server if it isn't running, has Tailscale installed and signed in (the first "enable Funnel" page opens on
// its own, and it waits for it), switches Funnel on for the share server's port (at FUNNEL_PORT, 8443: the phone's
// serve keeps 443, tailnet only), then a look that the address really answers with the share server — and the address it is published at is what invite links and the Origin allow-list use after
// that (mail.ts's setPublicBase). What it's at is in funnelState(), for the settings to render like the phone's:
// not set up (setup null), a step under way (with the page it opened, if one did), done with the address, or
// failed with what went wrong — Tailscale missing or not answering are answers, not crashes.
//
// Off the internet again (Settings → Sharing): pauseSharing() ends Funnel and stops the share server until it's resumed
// (startFunnelSetup again), everything shared staying as it is; stopSharing() does the same and takes every share,
// link and sign-in away. Funnel is ended too when Archmarshal quits (closeFunnel) and comes back with it
// (restoreFunnel): Tailscale would otherwise go on passing the public address to that port, whatever program has it next.
//
// The parts: tailscale.ts (Tailscale's status and the tools run), live.ts (what the setup is at), watch.ts (running a
// command), run.ts (the setup), restore.ts (back after a restart), off.ts (off the internet again).
export { FUNNEL_PORT, HTTPS_PAGE, funnelTarget, tailscaleStatus, useFunnelTools, type FunnelSetup } from "./tailscale";
export { funnelState, type FunnelState } from "./live";
export { startFunnelSetup } from "./run";
export { restoreFunnel } from "./restore";
export { teardownFunnel, pauseSharing, stopSharing, closeFunnel } from "./off";
