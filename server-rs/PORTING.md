# Porting the server from TypeScript to Rust

The TypeScript in `server/` and `shared/` is the specification. The Rust in `server-rs/src/` replaces it and must behave the same: the same routes, statuses, headers, JSON (names, omitted keys, order where it's shown), files on disk, texts shown to the person or the model (word for word), time limits, refusals and security checks. The page (`src/`), the person's data folder and the apps don't change.

Goals, in order: same behaviour, small memory, speed. Don't add features. Where the TypeScript has a plain bug, port the intended behaviour and list it in your report.

## Layout

- `server/<module>/x.ts` becomes `server-rs/src/<module>/x.rs`, `server/code/<part>/x.ts` becomes `src/code/<part>/x.rs`. File names in snake_case. `loop` is `loops`, `shared/loop.ts` is `shared::loops`. A module is a folder with a `mod.rs` that has the overview comment and re-exports what others use.
- At most 200 lines a file (files of nothing but data may be longer; tests don't count), one concern each, a comment of a line or two at the top saying what it's for. Carry over the comments that say why; drop those that only made sense in TypeScript. English as in the original: plain, short.
- `cargo fmt` (settings in `rustfmt.toml`).
- `src/<module>/mod.rs` exists already with the functions other modules call, as stubs (`todo!()`). **Their names, paths and signatures are the contract**: others write against them at the same time as you. Fill them in (move them to the right file and `pub use` them). If a signature can't work, keep the old one working and say so in your report; don't change other modules' files. Never edit `Cargo.toml`, `src/main.rs`, `src/base/`, or another group's folder; if you need a crate that isn't there, say so in the report and do without (most are there: read `Cargo.toml`).
- Text embedded in the TypeScript for other programs (Python, PowerShell, page scripts) stays as it is, in a raw string or an `include_str!` file beside the module.

## How it runs

- **One thread** (`base::task`): a Tokio current-thread runtime with a `LocalSet`. All state is `thread_local!` with `RefCell`/`Cell` in the one file that owned it in TypeScript (`state.rs`). Code between two awaits isn't interrupted, exactly as in JavaScript, so keep the TypeScript's order of checks, changes and awaits. Use `Rc`, not `Arc`; futures needn't be `Send`. No `Mutex`, no threads of your own.
- **Never hold a `RefCell` borrow across an `.await`, or while calling a callback or another module**: take what you need out first (clone, `Rc`), then go on. `thread_local!` with `RefCell` has `.with_borrow(…)`, `.with_borrow_mut(…)`, `.take()`, `.set(…)`.
- Quick file work stays synchronous (`std::fs`), as it was. Work that takes more than a few milliseconds (walking big folders, searching, hashing, pictures, parsing very large files) goes into `heavy(move || …).await` with data that's `Send`.
- `void f()` is `go(async move { … })`; it isn't cancelled when its handle is dropped. `setTimeout`/`setInterval` are `after`/`every` (call `.stop()`). A shared promise (`let job: Promise | null`) is `task::shared`. A promise chain used as a queue is `task::Line`.
- `AbortSignal`/`AbortController` is `Signal`: `abort(why)`, `aborted()`, `check()?`, `race(future).await?`, `Signal::any`, `.within(ms)`.
- An async callback that's stored is `Rc<dyn Fn(A) -> Soon<T>>`. An object several parts change (a chat during its turn) is `Rc<RefCell<…>>`.
- A future that's dropped stops at its await. Where a JavaScript function would have gone on although nobody waited, run it with `go`. Request handlers do go on when whoever asked leaves (`base::serve`); `req.gone` tells.

## Requests and answers

Every `handle…`/`…routes` function is `async fn x(req: &Rc<Req>) -> Handled`: `Ok(None)` when the request isn't its (TypeScript: `return false`), else `Ok(Some(reply))`. It reads `req.method()`, `req.path()` (still encoded), `req.q("name")`, `req.header("…")`, `req.json().await?` (a `Value`, `{}` when there's none) itself. Whole answers: `reply::reply(status, &value)`; events: `let (out, r) = reply::events()` and `out.event(&v)`; lines: `reply::ndjson()`, `out.line(&v)`; files and other big things: `reply::pipe`. Dropping the last `Out` ends the answer. `res.on("close")` is `req.gone.wait()`, or `out.closed()`. An `Err(Fail)` is answered by the caller as `{ "error": message }` with `fail.status` (500 when there's none): where the TypeScript catches errors itself and answers 400, do that too.

## Errors

`Res<T>` = `Result<T, Fail>`. `fail!("…")`, `fail!(404; "…")`, `bail!("…")`. An error class is a `kind`: `Fail::kind("PathError", "…")`, asked with `e.is("PathError")`. Any std error turns into a `Fail` with `?` (io errors get Node's code as their kind: "ENOENT"). Don't `unwrap()` what data, files or the network can make fail. A panic ends only the task it's in, but treat it as a bug.

## JavaScript's rules (`base::js`, `base::re`)

- Lengths and cuts of text: `js::len`, `js::cut(s, n)` (`slice(0, n)`), `js::slice`, `js::from`. Never cut a `&str` at a byte index you haven't found with a search.
- `re!(r"…")`: the `regex` crate reading the pattern as JavaScript does without the `u` flag (ASCII `\d \w \b`); flags in front: `re!(r"(?i)…")`. `rx!(r"…", "iu")`: JavaScript's own semantics with look-around and back-references, slower. Check every `g`, `i`, `m`, `s`, `y`, `u` flag. `try_build` for patterns made at run time.
- Numbers in texts: `js::num` (3, not 3.0), `js::grouped` (`toLocaleString`). `js::number(&v)` is `Number(v)` (of what may be missing: `js::number_of(obj.get("x"))`, since `Number(undefined)` is NaN and `Number(null)` is 0), `js::text(&v)` is `String(v ?? "")`, `js::truthy`. Times in ms: `js::now()` (i64), `js::iso`.
- Sort with `Intl.Collator` numeric/base: `base::natural::compare`. JavaScript's `sort` is stable, as `sort_by` is.
- `encodeURIComponent` is `js::encode`; `path.resolve` is `files::resolve` (don't use `fs::canonicalize` where the TypeScript didn't use `realpath`; where it did, strip Windows' `\\?\` from the result).

## Types and JSON

- `shared/*.ts` interfaces are structs of the same name in `src/shared/`: `#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)] #[serde(rename_all = "camelCase")]`, optional ones `Option<T>` with `#[serde(skip_serializing_if = "Option::is_none", default)]`, unions of strings as enums, unions by `type` as `#[serde(tag = "type")]` enums. Times and counts that are whole are `i64`; what may have a fraction is `f64`.
- What comes from the page, an app or a model is read as `Value` and checked field by field as the TypeScript does (wrong types are tolerated there: don't deserialize such input into a strict struct and fail). What's read from the person's files must accept all the TypeScript accepts.
- An answer built only to be sent can be a `json!({…})`, or better a small struct (less memory). Leave out keys that were `undefined`.

## Memory and speed

- Nothing loaded or started that isn't needed; caches as big as the TypeScript's or smaller; big buffers dropped early; stream files, don't read them whole. Don't clone chats, histories or file contents where a reference does. No background work that wasn't there.
- Don't start a helper program for what a system call does (process trees: `proc::kill_tree`; process lists and the like through the `windows` crate), as long as the result is the same.

## Windows, macOS, Linux

All three are supported; `#[cfg(…)]` where the TypeScript asks `process.platform`. Keep the branches for the others even though only Windows is tested here.

## Tests

Port the matching `tests/*.test.ts` as Rust tests (`#[cfg(test)] mod tests` in a `tests.rs` beside the code, run with `task::run(async { … })` where they're async). Test data folders: `store::testing::folder()` gives this test a data folder of its own. Never touch the person's own `data/`, never stop programs you didn't start, never start Strata, Ollama, Docker or a Claude turn. A program a test needs to see running is one the test starts itself.

## Your place to work

Each group has a git worktree and branch of its own: `C:\\Users\\lukas\\Documents\\code\\archmarshal-rs\\<group>`, branch `rs/<group>`. Work and commit only there. The TypeScript to read is in the same worktree (`server/`, `shared/`, `tests/`; ignore `server/ai/apps` if you see one). Don't delete or move anything outside your own Rust files. Others do the other groups at the same time: call their functions through the stubs, and test what depends on them once merged (a test of yours that would run into another group's `todo!()` gets `#[ignore = "needs <group>"]`). Build with `CARGO_BUILD_JOBS=4`. Your scratch files go in a folder of your own under `C:\\Users\\lukas\\rs-tools\\<group>`, deleted when you're done.

## When you're done

`cargo fmt`, `cargo check` without errors or warnings from your files, your tests green, no `todo!()` left in your group, then commit on your branch with a one-line message and the trailer `Co-Authored-By: Claude Opus <noreply@anthropic.com>`. Report in at most 25 lines: what's ported, what differs from the TypeScript and why, bugs found in it, signatures that were a problem, what couldn't be tested here.

## Parity requests

Write `server-rs/parity/<your group>.json` as `parity/README.md` says: every route of yours, with good input, bad input, what's missing and what's refused. They're run against the Node server and the Rust one once everything is merged, so they are the real test of your part: be thorough (texts of errors included).

## Working within the limits

The person's plan has a limit on use, and an agent can be cut off at any moment. So: commit on your branch after every finished file or two (a one-line message, with the trailer), so that whoever goes on finds it. Start no agents of your own. Read a TypeScript file once, right before porting it; don't read other groups' code beyond the stubs you call. Keep command output short (`cargo check 2>&1 | grep -E '^(error|warning)' -A6 | head -60`). If `git log rust-server..` shows work of an earlier agent on your branch, go on from it: look at what's there against the list of TypeScript files, trust finished files, finish the half ones.
