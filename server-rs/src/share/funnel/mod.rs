// Tailscale Funnel for sharing (the person's side of server/share/, like main.rs and its API): the share server answers
// only this computer, so shares reach other people over the internet through Tailscale's Funnel — the same way
// Archmarshal answers from the person's phone (server/remote/), with its same steps and its same way of opening the pages
// Tailscale asks the person to visit. From the one button in Settings → Sharing it: starts the share server if it isn't
// running, has Tailscale installed and signed in (the first "enable Funnel" page opens on its own, and it waits for it),
// switches Funnel on for the share server's port (at FUNNEL_PORT, 8443: the phone's serve keeps 443, tailnet only), then
// a look that the address really answers with the share server — and the address it is published at is what invite
// links and the Origin allow-list use after that (mail.rs's set_public_base). What it's at is in funnel_state(), for the
// settings to render like the phone's: not set up (setup null), a step under way (with the page it opened, if one did),
// done with the address, or failed with what went wrong — Tailscale missing or not answering are answers, not crashes.
//
// Off the internet again (Settings → Sharing): pause_sharing() ends Funnel and stops the share server until it's resumed
// (start_funnel_setup again), everything shared staying as it is; stop_sharing() does the same and takes every share,
// link and sign-in away. Funnel is ended too when Archmarshal quits (close_funnel) and comes back with it
// (restore_funnel): Tailscale would otherwise go on passing the public address to that port, whatever program has it next.
//
// The parts: tailscale.rs (Tailscale's status and the tools run), live.rs (what the setup is at), watch.rs (running a
// command), run.rs (the setup), restore.rs (back after a restart), off.rs (off the internet again).
pub mod live;
pub mod off;
pub mod restore;
pub mod run;
pub mod tailscale;
pub mod watch;

pub use live::{FunnelState, funnel_state};
pub use off::{close_funnel, pause_sharing, stop_sharing, teardown_funnel};
pub use restore::restore_funnel;
pub use run::start_funnel_setup;
pub use tailscale::{FUNNEL_PORT, FunnelSetup, HTTPS_PAGE, funnel_target, tailscale_status, use_funnel_tools};
