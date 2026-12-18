# Parity

`<group>.json` lists requests that are sent, in order, to the Node server and to the Rust one, each with a fresh copy of the same made-up data (`seed.mjs`); the answers (status, main headers, body) and the files left in the data folder must be the same.

    [
      { "name": "rename a chat", "method": "PATCH", "path": "/api/chats/00000000-0000-4000-8000-000000000007", "body": { "title": "New" } },
      { "name": "a phone isn't let in", "path": "/api/settings", "headers": { "host": "elsewhere.ts.net" }, "ignore": ["at"] },
      { "name": "the id a later request needs", "method": "POST", "path": "/api/projects", "body": { "folder": "$PROJECT", "name": "P" }, "keep": { "pid": "id" } },
      { "name": "uses it", "path": "/api/projects/${pid}" }
    ]

- `method` is GET when left out; `body` is sent as JSON, `raw` as it is. An `origin` header of the page is sent with what isn't a GET, unless `headers` has one (null: none).
- In any string: `$PROJECT` is a small git repository of the test's own, `$DATA` the data folder, `$FAKE` the address of a fake model server that speaks both the OpenAI and the Ollama API (fake.mjs), `${name}` a value kept earlier.
- `keep`: values taken from the JSON answer by their path ("a.0.id").
- `ignore`: keys left out of the comparison wherever they are. Ids, times near now, ports and the folders' own paths are made equal by themselves.
- `stream`: true for an endless stream: what comes in the first `ms` (default 800) is compared. `wait`: milliseconds to wait before it. `shape`: true compares only keys and types.
- Nothing that reaches the internet, starts Docker, Ollama, Strata or Claude, installs something, or opens a window.
- The seed: chats `00000000-0000-4000-8000-` + the number in 12 digits, 0 to 299; every fifth is in project `…000000009000` (folder `$PROJECT`).

## Running it

The Node server is kept on the branch `node-server`: check it out in a folder of its own and install its packages there (`git worktree add ../archmarshal-node node-server`, then `npm ci` in it). `NODE_CWD` names that folder; the Node side is started there, the Rust side in its own work folder. From `server/`, with the program built (`cargo build --release`):

    NODE_CWD=../../archmarshal-node node parity/run.mjs <work folder> "npx tsx server/main.ts" "<path of target/release/archmarshal(.exe)> --no-window" [group …]

`FAKE` names the address of a running fake model server (`parity/fake.mjs`), `DIST` a built page to serve. What differs is printed; each side's output is in the work folder (`<group>-node.log`, `<group>-rust.log`).
