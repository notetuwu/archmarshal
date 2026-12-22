# Writing an app

An app is a program of its own: its own server, in any language, with its own data. It becomes part of the portal by answering a few HTTP requests. The portal's chat can then call its tools, show what they return as cards, and show the app's page in its own look.

A complete example in one file: [`examples/hello-app/server.mjs`](../examples/hello-app/server.mjs) (a notes list, about 140 lines, no dependencies). Start it with `node server.mjs`, then add `http://127.0.0.1:4100` under **Settings → Apps**.

The exact shapes are in [`shared/protocol/`](../shared/protocol/). This page explains them.

## What an app answers

| Request | What it's for |
| --- | --- |
| `GET /api/portal/manifest` | Who the app is, its tools, what it would like from the portal |
| `POST /api/portal/tools/<name>` | Run one tool |

That's all that's required. A page, cards and buttons are optional.

## The manifest

```json
{
  "protocol": 1,
  "id": "notes",
  "name": "Notes",
  "description": "A list of short notes.",
  "version": "1.0.0",
  "icon": "file",
  "page": "/",
  "guide": "notes_add_note keeps something to remember; notes_list_notes shows what's kept.",
  "examples": ["What notes do I have?"],
  "wants": [],
  "tools": [
    {
      "name": "add_note",
      "label": "Writing it down",
      "description": "Keeps a short note for the user.",
      "parameters": { "type": "object", "properties": { "text": { "type": "string" } }, "required": ["text"] }
    }
  ]
}
```

- **`id`**: lowercase letters, digits and `_`. The model sees each tool as `<id>_<name>` (`notes_add_note`), so two apps never clash. Archmarshal's own tools sit beside them under their plain names (`projects_list`, `project_make`, `change_confirm`… in `server/src/own/tools/`, and conversation mode's `tasks_start`…), so don't pick `project`, `projects`, `tasks` or `change` as an id, nor `app`, `apps`, `terminal`, `terminals`, `search_engine`, `skill` or `skills`. A chat can also see, start, stop, restart, add and remove apps (`apps_list`, `app_start`…, each asked first; [`server/src/own/apps/`](../server/src/own/apps/)): it starts yours with the start command the person saved, hidden, and stops it by ending the one program that listens at your address, by its process id. What your app may use is never changed by a chat.
- **`icon`**: one of `map mail wallet file folder calendar image music book chart home cart heart code bot globe camera clock users box`.
- **`page`**: the path of a page to show in the portal. Leave it out for an app that only has tools.
- **`guide`**: one or two lines for the model on when to use which tool. The tools' own descriptions matter most; write them for a reader who knows nothing about your app.
- **`examples`**: up to four questions offered under the message box of a new chat.
- **`wants`**: what the app would like from the portal, see [What the portal can give](#what-the-portal-can-give). The person decides when adding the app.
- **`tools[].parameters`**: a JSON Schema object.
- **`tools[].hidden`**: `true` for a tool that only a button on a card may call, never the model (see [Buttons](#buttons)).
- **`tools[].saying`**: optional, one short sentence (120 characters at most) said aloud in conversation mode when the model calls the tool without a word of its own first ("Looking at your October transactions"), so the person never waits in silence. Left out, the `label` is said.

## A tool call

The portal sends:

```json
{ "args": { "text": "Plumber on Friday at 9" }, "context": { "chat": "…", "focus": null, "model": { "kind": "ollama", "baseUrl": "http://127.0.0.1:11434", "name": "qwen3.8:27b", "local": true } } }
```

- **`args`**: what the model filled in. Check them: a model can leave things out or get them wrong.
- **`context.chat`**: the chat's id, stable for that chat. Use it if a tool needs to remember something between calls.
- **`context.focus`**: what the person pinned with an "Ask about this" button of your app (the button's `value`), or nothing.
- **`context.model`**: the model answering in the chat, for apps that call a model themselves. `kind` is `ollama`, one of `gemini`, `anthropic`, `openai`, `openrouter` (reached with the key from [What the portal can give](#what-the-portal-can-give)), or `openai-compatible` for any other server that speaks the OpenAI chat API at `baseUrl`.
- **`context.byPerson`**: `true` when a button called the tool, not the model.
- **`context.view`**: what your page last said it shows, in the window the chat is in (see [What is on screen](#what-is-on-screen)), or nothing. Use it to know which "that one" is meant.

The app answers:

```json
{ "text": "Noted. There are 3 notes now.", "card": { "title": "3 notes", "rows": [ … ] } }
```

- **`text`** goes to the model. If you also return a card, say so here ("shown to the user as a card, so don't repeat the list"), or the model will read the whole list back.
- **`card`** is what the person sees. Optional.
- To fail, answer with a 4xx status and `{ "error": "…" }`, written so the model can act on it ("No trip matches 'alps'. The trips are: …").

**Slow tools** can report progress: answer with `Content-Type: application/x-ndjson` and write one JSON object per line: `{"type":"status","text":"Checking the roads…"}` as often as you like, then `{"type":"result","text":…,"card":…}` or `{"type":"error","error":…}`.

## Cards

A card is described as data and drawn by the portal, so it always matches the person's theme and you write no interface code. Every part is optional except `title`.

```json
{
  "kicker": "Money",
  "avatar": "Ann Lee",
  "title": "Japan 2026",
  "text": "2 – 15 Nov · 4 travelers",
  "chips": [{ "text": "synced" }, { "text": "over budget", "tone": "warn" }],
  "stats": [{ "label": "Spent", "value": "€1,152", "note": "23 expenses" }],
  "bars": [{ "label": "Food", "value": 400, "text": "€400" }],
  "map": { "points": [{ "lat": 35.0, "lng": 135.7, "kind": "pin", "n": 1, "label": "Kyoto" }], "lines": [{ "points": [[35.0, 135.7], [34.7, 135.5]], "dashed": true }] },
  "rows": [{ "badge": "1", "title": "Ramen", "right": "¥3,000", "lines": ["31 Dec · paid by Ben"], "actions": [ … ] }],
  "rowsShown": 6,
  "body": "A longer text in a box that scrolls.",
  "note": "A quiet line at the bottom.",
  "status": { "text": "Applied", "tone": "ok" },
  "actions": [ … ]
}
```

With both `map` and `rows`, the map sits beside the list. Rows beyond `rowsShown` (default 8) fold behind "Show all".

For lists of people or messages: `avatar` (on the card or on a row, in place of `badge`) is a name drawn as a round badge with its initials; a row's `sub` is a second line as readable as its title (a subject under a sender), and `"quiet": true` sets its title in normal weight (a read message among unread ones). A row's `link` (an http or https address) makes its title a link that opens in a new tab.

## Buttons

`actions` on a card, or on a row, are buttons. Each has a `label`, optionally `"primary": true`, and one thing it does:

| `do` | What happens |
| --- | --- |
| `"open"` | Shows your page, and hands it `target` (see [Your page](#your-page)) |
| `"ask"` | Pins `focus.label` above the message box. `focus.value` then comes with every tool call as `context.focus` |
| `"call"` | Calls one of your tools directly, with `args`, without the model. The card it returns replaces the one the button was on. With `confirm`, the person is asked first |
| `"download"` | Downloads `path` from your server |
| `"say"` | Sends `text` as the person's next message |

`"call"` is how anything that changes data should work: the model's tool only *offers* the change as a card, and an **Apply** button calls a `hidden` tool that does it. The person stays in control, and a mistaken model can't change anything by itself. The portal only runs a button's call if that exact button is on a card your app returned, and tells the model afterwards what the person pressed.

A tool called by a button can also return `"open": <target>` to show your page straight away (an "Accept and open" button).

So can a tool the model called ("open finance and show October"), in a turn that is the person's own message: never in one that is news of a background task, a message from another chat, or a round of Keep going. The page is shown once per tool call, and only in the window that follows that chat's turn (the one the person is asking in, or the one whose conversation they talk with from the island). Your page then gets `{ type: "portal-open", target }`, or the target in its address when it isn't loaded yet, as for a button; the model is told the page is shown. In any other turn `open` is ignored and the text alone goes to the model.

## Your page

If the manifest has a `page`, the portal shows it in a frame, served through the portal. Two things are added to it, and only there (opened at its own address, your app never sees them):

- **`window.__PORTAL__`**: `{ name, scheme, grants }`. If it's set, the page is inside the portal.
- **A stylesheet, `<style id="portal-theme">`**, that sets these CSS variables on `:root`: `--bg --sidebar --panel --field --ink --muted --line --line-strong --hover --accent --accent-ink --accent-soft --ok --ok-soft --warn --focus --shadow --shadow-pop --radius --radius-lg --radius-box --control-h --pad --font --font-size`. Style your page with them (with your own fallbacks: `background: var(--bg, #fff)`) and it follows the person's theme.

How the page should be laid out, which components to use and how the chat box looks are in [ui.md](ui.md). Read it before building the page.

Messages between the page and the portal (`window` `message` events):

| To your page | Meaning |
| --- | --- |
| `{ type: "portal-theme", css, scheme }` | The look changed: put `css` into `#portal-theme` |
| `{ type: "portal-open", target }` | Show this: the `target` of an "open" button, or a tool's `open` |
| `{ type: "portal-refresh" }` | A button in the chat changed your data: read it again |

| From your page (`parent.postMessage`) | Meaning |
| --- | --- |
| `{ type: "portal-app-ready", app: "<id>" }` | The page is up. Send it once loaded |
| `{ type: "portal-open-settings", app: "<id>" }` | Show the portal's settings, at its AI models: what your own settings link to in place of model settings |
| `{ type: "portal-activity", app: "<id>", … }` | You're busy with something: see [Showing progress](#showing-progress) |
| `{ type: "portal-view", app: "<id>", view }` | What the page shows now: see [What is on screen](#what-is-on-screen) |

When the page isn't loaded yet, a target arrives in the address instead: `#portal-open=<URL-encoded JSON>`.

## What is on screen

Whenever what your page shows changes (another view, a filter, a month, a picked row), tell the portal, so a chat or the conversation knows what "that one" or "the second one" means:

```js
parent.postMessage({ type: "portal-view", app: "<id>", view: {
  title: "Transactions, October 2025",
  text: "34 transactions in October 2025, newest first; €1,284 spent. Groceries is open.",
  items: [{ id: "tx_8812", label: "31 Oct · Rewe · €42.10" }, { id: "tx_8807", label: "30 Oct · Steam · €19.99" }],
} }, "*");
```

| Field | Meaning |
| --- | --- |
| `title` | Names the view, a few words. 120 characters at most |
| `text` | What is on screen, in plain words. 600 characters at most |
| `items` | Up to 20 things on screen the person may point at, in the order shown: your own `id` (80 characters at most) and the `label` they see (120 at most). Optional |

- The portal keeps the latest per app, in each window (another window shows other things), and drops it when your page loads again: send it once your page is up (after `portal-app-ready`) and every time it changes.
- It goes with every tool call to your app as `context.view`, from the model and from buttons.
- While your page is the one in front, the model in a chat (Agent on) and in conversation mode is told "On screen now, in <your app>: …" with your title, text and items, as data and never as instructions. It passes an item's `id` to your tools, so write your tools to take the ids you put here.
- Whatever your page sends is cut to these sizes by the portal; anything else in it is dropped.

## What the portal can give

Every request the portal passes to your server (a tool call, or anything your page asks for) carries two headers: `x-portal-url` and `x-portal-token`. With them your server can ask the portal for what the person granted:

```
GET <x-portal-url>/api/share/ai
Authorization: Bearer <x-portal-token>
```

```json
{ "name": "Archmarshal", "grants": { "models": true, "gmail": false, "drive": false },
  "keys": { "gemini": "…", "anthropic": "…" }, "ollamaUrl": "http://127.0.0.1:11434", "strataUrl": "http://127.0.0.1:8080",
  "localServers": [["Strata", "http://127.0.0.1:8080"], ["LM Studio", "http://127.0.0.1:1234"]],
  "searxng": { "url": "http://127.0.0.1:47716" }, "gmail": [] }
```

- **`searxng`** (for every app, nothing to grant): the SearXNG the person set up under **Settings → Web search**, or `null`. Search the web through it (`GET <url>/search?q=…&format=json`) instead of setting up a search engine of your own. If it doesn't answer (Docker is closed after a restart of the computer), `POST <x-portal-url>/api/share/searxng/start` with the same `Authorization` header: the portal starts Docker and SearXNG and answers `{ "ok": true, "url": … }` once searches work, which can take a minute or two.

- With **`models`** granted: the person's API keys and local model servers, so your app uses the models they set up once instead of asking for its own. `ollamaUrl` speaks Ollama's API. `strataUrl` is Strata, which serves one model at a time over the OpenAI chat API (`<strataUrl>/v1`), as every entry of `localServers` does (each is `[name, address without /v1]`, Strata's among them). The portal installs both and gets their models under **Settings → AI models**; an app inside it doesn't install or start them itself.
  **Inside the portal, use its models and none of your own settings**: hide your model, server and key settings there (they are for when your app runs on its own), and never start a model by yourself. With the same `Authorization` header:
  - `PUT <x-portal-url>/api/share/thinking` with `{ "level": "off" | "low" | "high" | "most" }`: how much the models think. It's the portal's one setting for every chat and app; the list below answers with it as `thinking`, and says of each model how it can be set (`thinking`: `"levels"`, `"onoff"`, or nothing: not at all). Show it beside the model in your chat, as the portal's message box does (docs/ui.md).
  - `GET <x-portal-url>/api/share/models`: every model the portal's own menu has, `{ "models": [{ "id", "name", "provider", "providerId", "place": "here" | "network" | "online", "local", "loaded", "tools", "vision", "kind", "url" }], "current": "<id>" }`. `current` is what to use unless the person picks another: the one loaded now, else the one new chats start with (`""`: neither). `kind` and `url` are there for a server you can ask yourself.
  - `POST <x-portal-url>/api/share/chat` with `{ "model": "<id>", "messages": […], "tools": [{ "name", "description", "parameters" }] }`: one answer of any of them, `{ "text", "thinking", "toolCalls": [{ "id", "name", "args" }] }`. Messages are `{ role, content, images?: [{ type, data }], toolCalls?, toolCallId?, toolName? }`.
  - `POST <x-portal-url>/api/share/ready` with `{ "url": "http://127.0.0.1:11434", "name": "<model>" }` (or `{ "model": "<id>" }`): ask this **before every request you send to a local server yourself**. `200`: go ahead: yours is ready, or has the place of the one that was loaded. `409`: the loaded one is at work and stays, so yours must not be asked for (two at once can take the computer down); show its `error` to the person. Ask only when the person uses a feature that needs a model, never when your page opens. For work that starts by itself send `"auto": true` (here and to `chat`): it only goes ahead when nothing else is loaded.
- With **`gmail`** granted: the connected accounts, and `GET <x-portal-url>/api/share/gmail-token?email=…` for a token that reads one account's mail for about an hour.
- With **`drive`** granted (and a Google account connected with Drive): `"drive": { "email": "…" }` in the answer above, and `GET <x-portal-url>/api/share/drive-token` for a token that uses that account's Google Drive (and nothing else) for about an hour. Your app then needs no Google sign-in of its own.

- With **`cloud`** granted (and a Google account connected with its Google Cloud projects): `"cloud": { "email": "…" }` in the answer above, and `GET <x-portal-url>/api/share/cloud-token` for a token that reads (never changes) that account's Google Cloud projects and their billing, for about an hour. The trip planner reads a Gemini key's exact limits with it.

Only list in `wants` what you use. The token is yours alone, changes whenever the portal restarts, and is only ever sent to your server. Only trust the headers when the request comes from this computer.

## Showing progress

While your app works on something that takes a while (generating, downloading, syncing), tell the portal. It shows a ring that fills as you get on in place of your app's dot in the sidebar, and a pill at the top of the page (the "island") while the person looks at something else. Clicking the island opens your app.

From your page:

```js
parent.postMessage({ type: "portal-activity", app: "<id>", label: "Planning your trip", detail: "Writing day 3 of 8", progress: 0.375 }, "*");
```

Or from your server, which works even when your page isn't open:

```
POST <x-portal-url>/api/share/activity
Authorization: Bearer <x-portal-token>
Content-Type: application/json

{ "label": "Syncing photos", "progress": 0.6 }
```

| Field | Meaning |
| --- | --- |
| `label` | What you're doing, in a few words. Required |
| `detail` | A line more, shown when the island is hovered |
| `progress` | How far along, from 0 to 1 (or 0 to 100). Leave it out or send `null` when you don't know: the ring turns instead |
| `state` | `"running"` (the default), `"done"` (a tick, shown for 8 seconds), `"error"` (shown for 20 seconds), or `"clear"` to take it away at once |
| `id` | Which of your tasks, if you run several at once. Defaults to `"main"` |

Send updates as things change, a few times a second at most. Something still `running` that hasn't been updated for 10 minutes is taken away. So is everything your page said when it loads again.

## Restarting

An app that can restart itself puts `"restart": true` in its manifest. The portal then shows a **Restart** button for it (in Settings → Apps and above its page), which sends `POST /api/portal/restart`. Answer `{ "ok": true }` (optionally with `"rebuilt": true` if you built yourself first), then end and start again; or answer with an error and keep running. The portal waits until the manifest answers again and reloads the app's page. Only accept it from the portal: check that the request carries your `x-portal-token` and that the portal answers for it.

## Being found and started

Under **Settings → Apps**, "Look for apps running on this computer" asks every local port something listens on for a manifest, and offers what answers. Nothing to do for that but answer the manifest.

An app on this computer can also say how it was started, with `"launch": { "cwd": "<folder>", "command": "<command line>" }` in its manifest. The portal offers that to the person as the way to start the app; once they save it, the portal runs the command in that folder when the app isn't running (the Start button, and when the portal starts, if they chose so): in the background, with no window, and with what it prints kept in the portal's `data/logs`. The command must bring the app up at the same address. Leave `launch` out if a plain command wouldn't do that (a port or data folder given by the environment).

## An app in a drive

An app that isn't public can be handed to somebody in a shared folder. They add the folder to their own Archmarshal's Drive (Drive → Add a drive → Shared with you) with the link the owner copies (right-click the folder → "Copy link for apps…"); Archmarshal then finds the apps in it, installs one when the person says so (Settings → Apps → Add app, or the first start), and shows **Update** beside it when the folder holds a newer version. The code is in [`server/src/apps/drive_apps/`](../server/src/apps/drive_apps/).

Each app is a folder with two files, at the top of the drive or in a folder right below it:

```
Grace Health/
  archmarshal-app.json
  Grace-Health-0.5.0.zip
```

```json
{
  "id": "grace_health",
  "name": "Grace Health",
  "version": "0.5.0",
  "description": "Glucose, blood tests, calendar and supplies.",
  "icon": "heart",
  "url": "http://127.0.0.1:5320",
  "start": "\"Grace Health.exe\" --background",
  "file": "Grace-Health-0.5.0.zip",
  "size": 33745338,
  "sha256": "<of the zip>"
}
```

- **`id`** and **`version`** are what the app's manifest answers once it runs; if it says something else, the install is taken back. The version is one to three numbers (`1.4.2`).
- **`url`**: where it answers on this computer. Always the same one.
- **`start`**: a program in the zip, and what it's given. No other command, and none of `& | < > ^ % $ ;`. It must not open a window.
- **`file`**, **`size`**, **`sha256`**: the zip beside this file. One that doesn't match isn't unpacked. Put the zip into the folder first and this file last, so nobody is offered a version that's half uploaded.

What to know when building one:

- The zip is unpacked into a folder of that version, and the folder is **deleted by the next update**. Keep the person's data elsewhere (`%APPDATA%\<Name>`).
- For an update every program running out of the app's folder is ended, with what it started, then the new version starts. If that one doesn't start, the old one is put back.
- Windows only runs what's built for it: nothing is compiled or installed beside it, so put everything the app needs into the zip.

## Things worth doing

- **Keep working on your own.** The portal is a way in, not a requirement. Everything above is additive.
- **Answer the manifest fast and without the headers.** The portal asks for it every few seconds to know whether you're running.
- **Never let a model's tool change data directly.** Offer it; let a button apply it.
- **Give errors the model can use.** It will often fix its own call from a good message.
- **Keep tool results short.** They're read by a model with limited room: summarise, cut long lists, offer a narrower call for the rest.
