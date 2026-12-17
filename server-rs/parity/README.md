# Parity

`<group>.json` lists requests that are sent, in order, to the Node server and to the Rust one, each with a fresh copy of the same made-up data (`seed.mjs`); the answers (status, main headers, body) and the files left in the data folder must be the same.

    [
      { "name": "rename a chat", "method": "PATCH", "path": "/api/chats/00000000-0000-4000-8000-000000000007", "body": { "title": "New" } },
      { "name": "a phone isn't let in", "path": "/api/settings", "headers": { "host": "elsewhere.ts.net" }, "ignore": ["at"] },
      { "name": "the id a later request needs", "method": "POST", "path": "/api/projects", "body": { "folder": "$PROJECT", "name": "P" }, "keep": { "pid": "id" } },
      { "name": "uses it", "path": "/api/projects/${pid}" }
    ]

- `method` is GET when left out; `body` is sent as JSON, `raw` as it is. An `origin` header of the page is sent with what isn't a GET, unless `headers` has one (null: none).
- In any string: `$PROJECT` is a small git repository of the test's own, `$DATA` the data folder, `$FAKE` the address of a fake model server that speaks both the OpenAI and the Ollama API (tests/fake-models.ts), `${name}` a value kept earlier.
- `keep`: values taken from the JSON answer by their path ("a.0.id").
- `ignore`: keys left out of the comparison wherever they are. Ids, times near now, ports and the folders' own paths are made equal by themselves.
- `stream`: true for an endless stream: what comes in the first `ms` (default 800) is compared. `wait`: milliseconds to wait before it. `shape`: true compares only keys and types.
- Nothing that reaches the internet, starts Docker, Ollama, Strata or Claude, installs something, or opens a window.
- The seed: chats `00000000-0000-4000-8000-` + the number in 12 digits, 0 to 299; every fifth is in project `…000000009000` (folder `$PROJECT`).
