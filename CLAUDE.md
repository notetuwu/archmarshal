# Archmarshal

How the code is laid out, and its rules, are in [docs/code.md](docs/code.md): every source file at most 200 lines (a big module is a folder with an `index.ts`, in the server a `mod.rs`), one concern per file, a comment at the top of each, formatted with Prettier (`npm run format`) and the server with `cargo fmt`. The server is Rust (`server/`); its rules (one thread, no borrow across an await, `heavy()`, JavaScript's rules for texts) are in docs/code.md too. `npm run check` checks it. Keep to them in every change.

Before adding or changing anything the person sees (a view, a page, a component, an app's page), read [docs/ui.md](docs/ui.md) and follow it. Use the parts and class names that exist; don't make a new layout or a new chat box.

What Archmarshal shares with its apps is in `kit/kit.css`; what only it has is in `src/styles.css`. `kit/kit.css` is built from `kit/parts/*.css` by `npm run kit`: change the parts, never `kit/kit.css` itself. Apps carry a copy of the kit as `src/kit.css` (on this computer: `../finance module` and `../quartermaster`). After changing the kit, run `npm run kit`, copy `kit/kit.css` over those copies, unchanged, and rebuild the apps.

To check a change you can see: build (`npx vite build`), start a copy of your own with a throwaway data folder on a free port (in `server/`: `PORTAL_DATA=<temp folder> PORT=<free port> STRATA_DATA_DIR=<empty folder> cargo run --release -- --prod --no-window`, never the person's own `data/`), open it with browser_open, click to the place, and look with browser_screenshot. For an exact colour, style, blur or what covers what, ask browser_inspect (`{"selector": "dialog.settings"}`, `{"x": 640, "y": 400}`); don't write scripts that read a picture's pixels. If browser_open says the browser can't be started, believe it: don't call it again, end browsers or delete their folders; check another way (curl, the build) and say so. Stop that copy when done.

Keep test copies small, and clean up after them (they once left 40 GB behind):
- Voice models: only when the test needs them, and never copied or downloaded again when `data/voice` has them. Hard-link its folders into the throwaway data folder (`$T`), in Git Bash: `mkdir -p "$T/voice" && for d in data/voice/*/; do cp -rl "$d" "$T/voice/"; done`. Copy the small `.json` files beside them normally, since those get written to. Don't use a junction or symlink: removing a model in the test copy would then remove the real one. Never edit a linked file in place.
- Browser profiles: one per session, used again for each test, not a new one per test.
- When done, stop what you started (test servers, browsers, `tail -f`) by its process id, then delete the throwaway data folders, browser profiles, test repositories and downloads you made. Logs and screenshots may stay. Only delete what this session made.

An app made for Archmarshal follows the same guide and speaks the protocol in [docs/apps.md](docs/apps.md).
