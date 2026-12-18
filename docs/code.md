# The code

How Archmarshal's code is laid out and the rules that keep it easy to work on by hand. For how the interface looks, see [ui.md](ui.md); for how apps plug in, [apps.md](apps.md).

## The rules in short

- **At most 200 lines per file.** That holds for every `.ts`, `.tsx`, `.css` and `.mjs` file in `src/`, `server/`, `shared/`, `kit/parts/` and `scripts/`. Two kinds of files may be longer: tests (`tests/`), and files that hold nothing but data (a table of colours, scopes, snippets or pixel art, such as `src/code/ext/codeTheme/data.ts`). `kit/kit.css` is built from its parts (see The kit) and doesn't count either.
- **One concern per file.** Types, state, one component, one group of routes, helpers. Split by meaning, not by counting lines.
- **Formatted by Prettier.** Run `npm run format` (or `npx prettier --write <files>`) before committing; `npm run format:check` says what isn't. The settings are in `.prettierrc.json`: width 120, double quotes, semicolons, trailing commas.
- **Every file starts with a comment** of a line or two saying what it holds and what it's for. A folder's overview is at the top of its `index.ts`.
- **Module state lives in one place.** A `let`, a `Map`, a cache or a timer belongs to exactly one module; the others import it (or a setter for it). Never copy it.
- **Behaviour doesn't change when code moves.** Moving code is a commit of its own, without changes in what it does.

## A big module is a folder

When a file grows past 200 lines, it becomes a folder of the same name with an `index.ts` that exports what the file did:

```
server/strata.ts        →  server/strata/index.ts     (overview comment, the exports)
                           server/strata/state.ts     (the module's state, in one place)
                           server/strata/download.ts  (one part each)
                           …
```

`import { … } from "./strata"` keeps working everywhere, because Vite, tsx and esbuild all resolve a folder to its `index.ts`. Inside the folder, the parts import each other directly (`./state`), not through the index.

Watch for **import cycles** between the parts: a value read at the top level of a module that's still loading throws at run time ("Cannot access … before initialization"), and the type checker doesn't see it. Keep top-level code free of calls into other parts, or put what two parts share in a third file that both import. A server folder can be checked by loading it alone:

```sh
PORTAL_DATA=$(mktemp -d) STRATA_DATA_DIR=$(mktemp -d) npx tsx -e "import('./server/strata/index.ts').then(() => { console.log('loaded'); process.exit(0) })"
```

On Windows, `src/Settings` and `src/settings` are the same folder: don't make two folders whose names differ only in capitals.

## Where things are

`shared/` exists twice: the TypeScript in `shared/` for the page, and its Rust copy in `server/src/shared/` for the server. They describe the same types and texts, so change both together.

| Folder | What's in it |
| --- | --- |
| `server/` | The Node server (run with tsx). `main.ts` only starts it; `http/` holds the request handling and the groups of routes in the order they're asked. One folder per feature: `chat/` (a turn of the chat), `runs/` (turns that run on their own), `loop/` (Keep going), `projects/`, `strata/`, `ollama/`, `ai/` and `claude/` (where models come from), `voice/` and `speech/` (listening and reading aloud), `google/` (Gmail), `share/` and `drive/` (Drive and sharing), `term/` (terminals), `own/` (Archmarshal's own tools for the chat), `code/` (code mode: the Claude Code harness, its policy, git, the editor's language servers), `store/` (settings and chats on disk). |
| `shared/` | Types and pure code used by both the server and the page. Nothing that needs Node. `protocol/` is what apps speak; `types/` the common types; `own-settings/` the settings a chat may read and change. |
| `src/` | The page (React 19, built by Vite). `main.tsx` starts it; `App/` is the frame (left bar, the page beside it, the terminal drawer). One folder per view: `ChatView/`, `mail/`, `drive/`, `projects/`, `code/` (code mode: `CodeSpace/`, `FileTree/`, `EditorGroups/`, `git/`, `cm/` and `ext/` for the editor, `lsp/`, `side/` for the side bar's tabs), `voice/`, `term/`, `loop/`. `Settings/` is the Settings window, with its pages in `Settings/pages/`. |
| `src/i18n/` | The page's texts in each language ([i18n.md](i18n.md)). |
| `kit/` | The look Archmarshal shares with its apps (see below). |
| `scripts/` | Plain Node scripts: `dev.mjs` (`npm run dev`), `live.mjs` and `package.mjs` (each a short entry with its steps in a folder beside it), `build-kit.mjs`. |
| `tests/` | One file per area, each run on its own: `npx tsx tests/<name>.test.ts`. Tests that touch data use throwaway folders (`PORTAL_DATA`, `STRATA_DATA_DIR`). |

The views that aren't on screen when the page opens (a project, Mail, Drive, Search, Settings, Games) load when they're first opened (`src/App/views.ts`, with `React.lazy`), so the first load stays small. Put a new big view there too.

## The kit

`kit/kit.css` is the one stylesheet the apps copy. It is **built** from `kit/parts/*.css` (in the order of their numbers) by `npm run kit`. Edit a part, run `npm run kit`, then copy `kit/kit.css` over each app's `src/kit.css` and rebuild the app (CLAUDE.md names them). `node scripts/build-kit.mjs --check` fails when `kit/kit.css` is out of date with its parts.

## Before committing

```sh
npm run format          # Prettier
npm run typecheck       # tsc, the whole project
npm run kit             # only after changing kit/parts
npx tsx tests/<name>.test.ts   # the tests of what you changed
```

To see a change in the page, follow CLAUDE.md: build into a folder of your own and start a throwaway copy with its own data folder.
