# The code

How Archmarshal's code is laid out and the rules that keep it easy to work on by hand. For how the interface looks, see [ui.md](ui.md); for how apps plug in, [apps.md](apps.md).

## The rules in short

- **At most 200 lines per file.** That holds for every `.ts`, `.tsx`, `.css` and `.mjs` file in `src/`, `shared/`, `kit/parts/` and `scripts/`, and every `.rs` file in `server/src/`. Two kinds of files may be longer: tests (`tests/`, and the server's `tests.rs` files), and files that hold nothing but data (a table of colours, scopes, snippets or pixel art, such as `src/code/ext/codeTheme/data.ts`). `kit/kit.css` is built from its parts (see The kit) and doesn't count either.
- **No `:has()` on what holds the page.** A rule like `.shell:has(.x) > .y` or `:root:has(.x)` makes the browser look over everything in it whenever anything changes: in a long chat each key typed took over 20 ms. Put a class on the frame instead (`bar-back`, `walled`). `:has()` on something small (a tab, a field) is fine.
- **One concern per file.** Types, state, one component, one group of routes, helpers. Split by meaning, not by counting lines.
- **Formatted.** The page, `shared/` and the scripts by Prettier: run `npm run format` (or `npx prettier --write <files>`) before committing; `npm run format:check` says what isn't. The settings are in `.prettierrc.json`: width 120, double quotes, semicolons, trailing commas. The server by `cargo fmt` (settings in `server/rustfmt.toml`, width 120 too).
- **Every file starts with a comment** of a line or two saying what it holds and what it's for. A folder's overview is at the top of its `index.ts` (in the server: its `mod.rs`).
- **Module state lives in one place.** A `let`, a `Map`, a cache or a timer belongs to exactly one module; the others import it (or a setter for it). Never copy it.
- **Behaviour doesn't change when code moves.** Moving code is a commit of its own, without changes in what it does.

## A big module is a folder

When a file grows past 200 lines, it becomes a folder of the same name with an `index.ts` that exports what the file did:

```
src/voice/speak.ts      →  src/voice/speak/index.ts    (overview comment, the exports)
                           src/voice/speak/state.ts    (the module's state, in one place)
                           src/voice/speak/engine.ts   (one part each)
                           …
```

`import { … } from "./speak"` keeps working everywhere, because Vite and tsx resolve a folder to its `index.ts`. Inside the folder, the parts import each other directly (`./state`), not through the index.

Watch for **import cycles** between the parts: a value read at the top level of a module that's still loading throws at run time ("Cannot access … before initialization"), and the type checker doesn't see it. Keep top-level code free of calls into other parts, or put what two parts share in a third file that both import.

In the server it's the same with Rust's modules: `server/src/strata/mod.rs` has the overview comment and `pub use`s what other modules call; the parts sit beside it, one concern each, file names in snake_case.

On Windows, `src/Settings` and `src/settings` are the same folder: don't make two folders whose names differ only in capitals.

## Where things are

`shared/` exists twice: the TypeScript in `shared/` for the page, and its Rust copy in `server/src/shared/` for the server. They describe the same types and texts, so change both together.

| Folder | What's in it |
| --- | --- |
| `server/` | The server, in Rust: one program (`archmarshal`, a Cargo crate) that serves the API, the built page with `--prod`, and is the installed app itself. `src/main.rs` only starts it; `start/` is how it starts (installed or from source, `--locked` helpers, the voice worker); `base/` the groundwork (the one-thread runtime, requests and answers, errors, JavaScript's rules); `http_api/` the request handling and the groups of routes in the order they're asked. One folder per feature: `chat/` (a turn of the chat), `runs/` (turns that run on their own), `loops/` (Keep going), `projects/`, `automations/` (what runs by itself in a project), `strata/`, `ollama/`, `ai/` and `claude/` (where models come from), `voice/` and `speech/` (listening and reading aloud), `google/` (Gmail), `share/` and `drive/` (Drive and sharing), `term/` (terminals), `uia/` (the person's desktop as text, on Windows: UI Automation reads a window as numbered controls and acts in it), `own/` (Archmarshal's own tools for the chat), `code/` (code mode: the Claude Code harness, its policy, git, the editor's language servers), `store/` (settings and chats on disk), `shared/` (the Rust copy of `shared/`). `parity/` compares its answers with the Node version's ([its README](../server/parity/README.md)). |
| `shared/` | Types and pure code of the page, which the server has in Rust in `server/src/shared/`. Nothing that needs Node. `protocol/` is what apps speak; `types/` the common types; `own-settings/` the settings a chat may read and change. |
| `src/` | The page (React 19, built by Vite). `main.tsx` starts it; `App/` is the frame (left bar, the page beside it, the terminal drawer). One folder per view: `ChatView/`, `mail/`, `drive/`, `projects/`, `code/` (code mode: `CodeSpace/`, `FileTree/`, `EditorGroups/`, `git/`, `cm/` and `ext/` for the editor, `lsp/`, `side/` for the side bar's tabs), `voice/`, `term/`, `loop/`. `Settings/` is the Settings window, with its pages in `Settings/pages/`. |
| `src/i18n/` | The page's texts in each language ([i18n.md](i18n.md)). |
| `kit/` | The look Archmarshal shares with its apps (see below). |
| `scripts/` | Plain Node scripts: `dev.mjs` (`npm run dev`: the server built and restarted by cargo, the page by Vite), `live.mjs` and `package.mjs` (each a short entry with its steps in a folder beside it), `build-kit.mjs`. |
| `tests/` | The page's and `shared/`'s tests, one file per area, each run on its own: `npx tsx tests/<name>.test.ts`. The server's tests are Rust tests beside its code (`cargo test`). |

The views that aren't on screen when the page opens (a project, Mail, Drive, Search, Settings, Games) load when they're first opened (`src/App/views.ts`, with `React.lazy`), so the first load stays small. Put a new big view there too.

## The kit

`kit/kit.css` is the one stylesheet the apps copy. It is **built** from `kit/parts/*.css` (in the order of their numbers) by `npm run kit`. Edit a part, run `npm run kit`, then copy `kit/kit.css` over each app's `src/kit.css` and rebuild the app (CLAUDE.md names them). `node scripts/build-kit.mjs --check` fails when `kit/kit.css` is out of date with its parts.

## The server

The server is Rust (`server/`, edition 2024), built with Cargo; Node is only needed to build the page. What it answers (routes, statuses, JSON, texts shown to the person or the model) is what the page expects: change both together.

- **One thread.** It runs on a Tokio current-thread runtime with a `LocalSet` (`base::task`). All state is `thread_local!` with `RefCell`/`Cell`, in the one file of its module that owns it (often `state.rs`). Code between two awaits isn't interrupted, so the order of checks, changes and awaits matters as it does in JavaScript. Use `Rc`, not `Arc`; futures needn't be `Send`. No `Mutex`, no threads of your own.
- **Never hold a `RefCell` borrow across an `.await`**, or while calling a callback or another module: take out what's needed first (a clone, an `Rc`), then go on.
- **Heavy work off the thread.** Quick file work stays synchronous (`std::fs`). What takes more than a few milliseconds (walking big folders, searching, hashing, pictures, parsing very large files) goes into `heavy(move || …).await` with data that's `Send`. Work nobody waits for is `go(async move { … })`; timers are `after`/`every`, a shared job `task::shared`, a queue `task::Line`, cancelling `Signal`.
- **Requests.** A group of routes is `async fn x(req: &Rc<Req>) -> Handled`: `Ok(None)` when the request isn't its, else `Ok(Some(reply))` (`reply::reply`, `reply::events`, `reply::ndjson`, `reply::pipe`). An `Err` is answered as `{ "error": message }` with its status (500 when it has none).
- **Errors.** `Res<T>` is `Result<T, Fail>`: `fail!("…")`, `fail!(404; "…")`, `bail!("…")`, a kind with `Fail::kind("PathError", "…")` asked by `e.is(…)`; io errors carry their code ("ENOENT") as their kind. Never `unwrap()` what data, files or the network can make fail.
- **JavaScript's rules for texts the page and models see** (`base::js`, `base::re`): lengths and cuts by `js::len`, `js::cut`, `js::slice` (never cut a `&str` at a byte index you didn't find by a search); `re!(r"…")` for patterns read as JavaScript reads them, `rx!(…)` where look-around or back-references are needed; numbers in texts by `js::num` and `js::grouped`; `js::number(&v)` is `Number(v)`, and a number that may be missing is `js::number_of(obj.get("x"))` (missing is NaN, null is 0); sorting names by `base::natural::compare`.
- **JSON.** The types of `shared/` are structs of the same name in `src/shared/` (`#[serde(rename_all = "camelCase")]`, optional fields left out when `None`). What comes from the page, an app or a model is read as a `Value` and checked field by field, so a wrong type is tolerated rather than refused whole.
- **Small and quick.** Nothing loaded or started before it's needed; stream files rather than read them whole; no helper program for what a system call does. Windows, macOS and Linux are all supported: `#[cfg(…)]` keeps each system's branch.
- **Tests** are `#[cfg(test)] mod tests` in a `tests.rs` beside the code (`task::run(async { … })` for async ones). `store::testing::folder()` gives a test a data folder of its own. Never touch the person's own `data/`, never stop programs a test didn't start, never start Strata, Ollama, Docker or a Claude turn. Tests that start the program itself find it by `ARCHMARSHAL_EXE`.

## Before committing

```sh
npm run format          # Prettier
npm run typecheck       # tsc: the page and shared/
npm run check           # the server: cargo fmt --check, cargo check, cargo test
npm run kit             # only after changing kit/parts
npx tsx tests/<name>.test.ts   # the page's tests of what you changed
```

To see a change in the page, follow CLAUDE.md: build into a folder of your own and start a throwaway copy with its own data folder.
