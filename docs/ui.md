# How things look and are built

This is the one guide for the interface of Archmarshal and of every app made for it (the trip planner, the finance app, Quartermaster, whatever comes next). Read it before you add a view, a page or a component. Its purpose is that a new app looks and behaves like the ones that exist, instead of arriving with its own layout and its own chat box.

**The shared look is one file: [`kit/kit.css`](../kit/kit.css).** It holds the variables, the form controls and buttons, the small parts, the frame of an app's page, dialogs, toasts, the chat with its message box, and the cards. Archmarshal imports it at the top of its own [`src/styles.css`](../src/styles.css), which holds only what Archmarshal alone has (its sidebar, Mail, Settings).

An app is its own repository and must run on its own, so it carries a copy:

1. Copy `kit/kit.css` **whole and unchanged** into the app as `src/kit.css`.
2. Import it before the app's own stylesheet.
3. Put only what is the app's own in that stylesheet (a board, a chart, a map).
4. Never edit the copy. To change something shared, change `kit/kit.css` here and copy the file again into every app.

The markup that goes with the classes is in Archmarshal's components in [`src/`](../src), named below. Copy their structure with the same class names. Do not rebuild a component from a description of it, and do not rename its classes.

If something you need isn't in the kit, look for the nearest thing in it first. If you really do add a new shared part, add it to `kit/kit.css` and to this guide in the same change.

## The rules in short

1. **Colours, font, corners and control height come from the theme variables.** No colour or font is written into a rule.
2. **The window doesn't scroll.** A view fills it, and each part (a list, a detail, a chat log) scrolls by itself.
3. **An app's places are a bar down the left**, not tabs across the top.
4. **The chat is Archmarshal's message box**, wide on a page of its own, small as a panel beside the content. There is no third kind.
5. **Asking about something opens the small chat beside it.** The thing stays in view.
6. **A prominent picker is a menu, never a native `<select>`.**
7. **Toolbars are icon buttons with tooltips**, not rows of text links.
8. **Text sizes are in `em`**, so the person's font size setting reaches everything.
9. **Cards in any chat are the protocol's `Card`**, drawn the way Archmarshal draws it.
10. **An app works on its own**, and inside Archmarshal it follows the theme and drops its own brand.

## The theme variables

Archmarshal's theme sets these on `:root`. An app's page shown inside it gets the same values from the `<style id="portal-theme">` the portal injects (see [apps.md](apps.md#your-page)). On its own, an app has the values at the top of the kit: the trip planner's dark colours, or its light ones when the system is light.

| Variable | What it's for |
| --- | --- |
| `--bg` | The page behind everything |
| `--sidebar` | The left bar, lists and side panels |
| `--panel` | Cards, boxes, menus, dialogs |
| `--field` | Inputs, the message box, quiet insets |
| `--ink`, `--muted` | Text, and quieter text (labels, dates, hints) |
| `--line`, `--line-strong` | Borders; the stronger one for buttons, menus and anything floating |
| `--hover` | The background of a row or button under the pointer |
| `--accent`, `--accent-ink` | The one highlight colour, and text on top of it |
| `--accent-soft` | What's selected or switched on (a place, a row, your own chat bubble) |
| `--ok`, `--ok-soft`, `--warn` | Good, and needs attention. There is no separate error colour: errors use `--warn` |
| `--focus` | The 3px ring around a focused field |
| `--shadow`, `--shadow-pop` | Resting panels (none in dark themes), and anything floating |
| `--radius`, `--radius-lg`, `--radius-box` | Corners of controls, of containers, and of the message box |
| `--control-h` | The height of inputs and buttons (32, 36 or 40px by density) |
| `--pad` | Density: vertical padding of rows and boxes is multiplied by it |
| `--font`, `--font-size` | Set once on `body`; everything else inherits |

Using them:

- **Inside the portal, an app's page sets `document.documentElement.dataset.scheme`** from `window.__PORTAL__.scheme` and from each `portal-theme` message. That also switches off the kit's own light colours.
- **Tints are mixed, not picked**: `color-mix(in srgb, var(--warn) 40%, var(--line))`. That keeps them right in every theme.
- **Colours that carry data** (chart series, one colour per account) are the only ones an app may define itself. Give them names of their own (`--s1`, `--a1`), with a dark and a light value each, and never use them for interface parts.
- **Corners**: `--radius` for controls, `--radius-lg` for containers, `--radius-box` for the message box, `999px` for pills and chips. Don't add fixed pixel radii.
- **Spacing**: gaps and padding are plain pixels in steps of about 2, 4, 6, 8, 10, 12, 14, 16, 18. Vertical padding of rows and boxes is multiplied by `--pad` (`padding: calc(9px * var(--pad)) 8px`).

### Text

`body` is `var(--font-size)/1.5 var(--font)`. Everything else is relative to it:

| Use | Size |
| --- | --- |
| Page title (`h1`) | `1.45em`, weight 700, letter-spacing `-.015em` |
| Section label (`h2`, `.menu-head`, `.sub`) | `.72em` to `.82em`, weight 700, uppercase, letter-spacing `.07em` to `.09em`, `--muted` |
| Card title (`h3`) | `1.12em` |
| Buttons, places, rows | `.9em` to `.95em` |
| Secondary lines, dates, hints | `.82em` to `.88em`, `--muted` |
| Counts and tiny badges | `.76em` to `.8em`, weight 700 |

Numbers that line up (amounts, percentages, counts) get `font-variant-numeric: tabular-nums`. Code is `ui-monospace, Consolas, monospace`.

### Icons

Icons are [Lucide](https://lucide.dev) (`lucide-react`), sized by the text around them. In the left bar the chosen place's icon is `--accent`; in toolbars icons are `--muted` and turn `--ink` on hover. An app's own icon in its manifest is one of the names in `ICONS` in [`shared/protocol.ts`](../shared/protocol.ts).

**The same thing has the same icon everywhere, in every app.** Someone who learned an icon in one app should not have to learn another for the same thing in the next. Before picking an icon, look the thing up here; if it isn't listed, look at how Archmarshal and the other apps show it, and add it to this table in the same change. An icon in the table is not used for anything else.

| The thing | Icon (Lucide name) |
| --- | --- |
| A model on this computer (a "local model") | `Cpu` |
| A skill (instructions the model reads for one kind of task) | `BookOpen` |
| Models over the internet | `Cloud` |
| How much of a plan or a key is left | `Gauge` |
| How something behaves (settings of the chat, of planning) | `SlidersHorizontal` |
| The web, web search | `Globe` |
| The apps | `LayoutGrid` |
| The look, the theme | `Palette` |
| Something a model does for you, or did (sum up, sort, "chosen by the model") | `Sparkles` |
| The model thinking before it answers | `Brain` |
| Translate into another language | `Languages` |
| The model may use the apps' tools (Agent) | `Bot` |
| The model only talks (Chat) | `MessageCircle` |
| Ask about this, beside it (opens the small chat) | `MessageCircleQuestion` |
| The list of chats | `MessageSquare` |
| A new chat | `SquarePen` |
| Deep research on the web | `Telescope` |
| A model can use tools; can look at pictures | `Wrench`; `Eye` |
| Search, find | `Search` |
| Settings | `Settings` |
| Add, new | `Plus` |
| Close, remove from a list, clear a field | `X` |
| Delete for good | `Trash2` |
| Rename, edit | `Pencil` |
| Take it back | `Undo2` |
| Attach a file | `Paperclip` |
| Speak instead of typing (voice input) | `Mic` |
| A text file; a picture | `FileText`; `Image` |
| Send; stop the answer | `ArrowUp`; `Square` |
| Goes on to something (a suggestion, a button that opens the app) | `ArrowRight` |
| Back to the list | `ArrowLeft` |
| Opens in a new tab, or outside the app | `ExternalLink` |
| Download; upload or import | `Download`; `Upload` |
| Download all files of a chat (a zip) | `FolderDown` |
| Code mode (the switch in the message box) | `SquareTerminal` |
| A terminal: a command that was run, the person's shell (the drawer at the bottom of the page and its tabs) | `Terminal` |
| SSH to another computer, a remote machine | `Server` |
| A new file | `FilePlus` |
| A question the model asks | `CircleHelp` |
| Waiting for the person's OK | `ShieldQuestion` |
| A project's Overview (its home tab) | `House` |
| A tile below the others | `Rows2` |
| More (a menu of the rest) | `Ellipsis` |
| Add a folder to a project | `FolderPlus` |
| A file kept from the model | `Lock` |
| Keep going (code mode's fifth mode; the loop's own mark) | `Repeat` |
| Sharpen a rough message | `WandSparkles` |
| Quiet (what it says between steps is folded) | `VolumeX` |
| Holding: it waits by itself and tries again | `Hourglass` |
| The picture before / the next one | `ChevronLeft` / `ChevronRight` |
| Not allowed, denied | `Ban` |
| The working folder | `Folder` / `FolderOpen` |
| Code mode's modes: ask before edits, auto, plan, bypass permissions | `Hand`, `ShieldCheck`, `Map`, `ShieldOff` |
| A project (a folder with several chats working in it); make a chat a project | `FolderKanban` |
| A chat that works in a copy of its own (a branch); merge it into the folder | `GitBranch`; `GitMerge` |
| What changed (a chat's changes in its copy) | `FileDiff` |
| Two side by side (two chats of a project) | `Columns2` |
| Send a queued message now | `CornerDownLeft` |
| A file's preview (what the page or picture looks like) | `AppWindow` |
| Follow what the harness is doing | `LocateFixed` |
| Copy | `Copy` |
| Look again, reload, try again | `RefreshCw` |
| Retry a message that got no answer (send it again) | `RotateCcw` |
| Restart or update the app; rebuild Archmarshal (the built copy) | `RotateCw` |
| Start something that isn't running, or go on with something paused | `Play` |
| Pause something under way, to go on with later (a download) | `Pause` |
| Working on it | `LoaderCircle` with `.spin` |
| Done, applied, chosen | `Check` (`CheckCircle2` beside a sentence that says it worked) |
| A warning, or something failed | `TriangleAlert` |
| A sign-in, a key | `KeyRound` |
| The menu's open and closed arrow | `ChevronDown` |

The trip planner draws its own icons from the same set under its own names (`cpu`, `sparkles`, `refresh`); the rule holds there too.

## Layout

### The frame of an app's page

```
┌─────────┬──────────────┬─────────────────────┬───────────────┐
│ left    │ a list       │ the one being       │ the chat      │
│ bar     │ (if the view │ looked at           │ (when asked)  │
│ 204px   │ has one)     │                     │ 300–370px     │
└─────────┴──────────────┴─────────────────────┴───────────────┘
```

```html
<div class="app">                          <!-- .app.chatting while the chat is open -->
  <nav class="app-nav">
    <div class="app-brand">icon <span>Name</span></div>            <!-- only when NOT inside the portal -->
    <button class="btn primary app-write">icon <span>New …</span></button>   <!-- the one main action -->
    <button class="app-place on">icon <span>Place</span> <b class="count">3</b></button>
    <button class="app-place">icon <span>Another</span></button>
    <span class="fill"></span><hr>
    <button class="app-place">icon <span>Ask</span></button>       <!-- opens and closes the chat; .on while open -->
    <button class="app-place">icon <span>Settings</span></button>
  </nav>
  <main class="app-main">…the view…</main>
  <aside class="chat-panel">…the small chat…</aside>               <!-- only while it's open -->
</div>
```

- **`.app` fills the window and never scrolls.** `.app-main` is a column with `min-height: 0`; what's in it scrolls by itself.
- **The left bar** holds the one main action at the top, then the app's places (the chosen one `.on`), and at the bottom Ask and Settings. Every entry has a `title`, because under 1250px the bar folds to icons.
- **Inside the portal** (`window.__PORTAL__` is set) the app leaves out `.app-brand`: the bar above its page already says where you are.
- **A list beside a detail** is `.app-list` (a box with `.app-list-head`: a title, a count, icon buttons at the end) holding `.app-items` with `.app-item` rows: a bold first line, a quieter `small` under it, the open one `.on`, text cut with an ellipsis and never wrapped.
- **Toolbars** are `.icon-btn`s with a `title` each.
- **Nothing picked yet** is an `.empty` line in the middle of the pane ("Pick a decision to see its options side by side.").
- **Narrower windows**: under 1250px the left bar becomes icons (58px) and the chat lies over the right edge as a drawer; under 900px a list and its detail show one at a time, with a back button.

Mail ([`src/MailView.tsx`](../src/MailView.tsx)) is the fullest example of this layout: a search bar across the top, the left bar, the list, the conversation, the chat. The finance app and Quartermaster are the two examples built on the kit's classes.

### The terminal drawer

Archmarshal has a shell of its own at the bottom of the page, under whatever is shown (a project, a chat, an app, anything): ``Ctrl+` `` opens or folds it, and the left bar's **Terminal** entry does the same. Its sessions run on the server ([`server/term.ts`](../server/term.ts)), so they keep going while it's folded, the page changes or the window reloads — what was in them is replayed when they come back, and one that's gone for good offers to start again. The drawer is Archmarshal's own (its styles are in `src/styles.css`); apps don't carry it.

- **Tabs are sessions**, each its own terminal; the × closes one. The **+** opens a menu of the shells found on the computer (PowerShell, Git Bash, cmd…); the one picked for a folder is remembered and used when the drawer opens with none open. A new terminal starts in the folder in use: the project's, or the open chat's when it works in one.
- **Terminals can be kept to the sidebar** (the save button on a tab, or the **+** in its **Terminals** group): a shell in a folder, or **SSH to a computer** (address, user, port; its password is asked for in the terminal itself). A kept one opens with a click from any page — its session brought to the front, or started — and wears a `Server` icon when it's an SSH one and a `Terminal` when it's a shell; a dot says when a session of it is running.
- The height is dragged from the drawer's top edge and remembered; folding it (its chevron, ``Ctrl+` ``) leaves the sessions running.

### A page of figures, forms or reading

A dashboard, a long table or a settings page may be one pane that scrolls from top to bottom inside `.app-main`, with its content held to a maximum width in the middle. It starts with an `h1` (and a `p.lead` if it needs explaining), then `.box`es.

In Archmarshal itself this is `.view.padded` with `.inner` (860px at most), with `.tabs` under the title if the page has sections.

### Settings

Settings open as a dialog over the app, not as another page: Archmarshal's own ([`src/Settings.tsx`](../src/Settings.tsx)) and an app's.

- **A few settings** are a plain `<dialog class="dialog">`.
- **Many settings** are Archmarshal's window: `dialog.dialog.settings` holding `.set-win`, with the places down the left in an `.app-nav.set-nav` (a "Find a setting" field, then `.app-place` entries under `.menu-head` group names) and the chosen place at the right (`.set-main`: a `.dialog-head` with the title and the close button, then `.set-body`, which scrolls).
- **A place is short.** Something big gets a page of its own behind a row that leads to it (`.box.links` holding `.set-link` rows: a name, a `.state`, a line of explanation, a chevron), with a way back in the title. Lists inside a page are split with `.tabs` (Installed, Find a model) instead of stacked.
- **Everything is saved as it's changed.** There is no Save button for the page: a switch or a menu saves at once, typed text a moment after the last key, and "Saved" shows beside the title (`.set-note`). Only something that is entered as a whole and could be wrong half-typed (an API key, a server's address) has its own small Save.
- **Explanations are short or folded.** One line under the title; anything longer goes into a `details.fold` ("What SearXNG is").

## The chat

There is one chat. Its message box is Archmarshal's (`.cp-box`), and it comes in two forms. Both are in [`src/ChatView.tsx`](../src/ChatView.tsx).

| | Wide | Small |
| --- | --- | --- |
| Where | A page of its own | A panel beside the content |
| Container | `.chat` | `.chat-panel` holding `.chat-panel-top` and `.chat.side` |
| Width | A column of `min(820px, 100%)`, centred | The panel's: `minmax(300px, 370px)` |
| The box | `--radius-box` corners, a soft shadow | 16px corners, no shadow, a `--line` border until focused |
| Mode buttons | Icon and label | Icon only (`.cp-label` is hidden; the tooltip says the rest) |
| Empty | `.welcome`: the name, a tagline, the box in the middle, suggestions as pills under it (`.suggest`) | `.chat-log.side-empty`: a short intro (`.side-intro` with `.side-badge`) and suggestions as full-width buttons (`.side-hints`) just above the box |
| Head | None | `.chat-panel-top`: an icon in `--accent` and a title in a `b`, `.fill`, then icon buttons (new chat, close) |

An app with its own chat uses the small form, at the right of `.app`, opened and closed by the Ask entry at the bottom of its left bar. It doesn't add a full-page chat: that is Archmarshal's. The finance app's `src/Chat.tsx` is an example.

### The message box

```html
<form class="cp-box">                      <!-- .over while files are dragged onto it -->
  <div class="cp-usage">…</div>            <!-- a warning that a limit is nearly used (optional) -->
  <div class="cp-usage cp-starting">…</div><!-- the chat's model is being started (Strata; see The model menu) -->
  <div class="cp-attach">                  <!-- only when something is attached -->
    <span class="cp-file pic"><img><button>×</button></span>
    <span class="cp-file text">icon name<button>×</button></span>   <!-- a text file or a long paste; a click opens it to read -->
    <span class="cp-note">why something wasn't added</span>
  </div>
  <span class="cp-focus">icon About <b>the thing</b><button>×</button></span>   <!-- what the chat is about -->
  <textarea rows="1"></textarea>
  <div class="cp-tools">
    <label class="cp-tool">paperclip<input type="file" hidden></label>
    <div class="menu-wrap">…the model menu…</div>
    <button class="cp-tool cp-ring">…</button>                <!-- how full the context is (optional) -->
    <span class="cp-tools-fill"></span>
    <button class="cp-tool cp-mode">icon<span class="cp-label">Label</span></button>   <!-- a switch; .on when on -->
    <button class="rc-send">arrow up</button>                 <!-- .rc-send.stop with a square while answering -->
  </div>
</form>
```

The order is fixed: attachments, the focus, the text, then the tools row with the paperclip and the model on the left and the switches and Send on the right. Leave out what an app doesn't have; don't add rows or move things.

How it behaves, everywhere:

- **Enter sends, Shift+Enter makes a new line**, and Enter while an input method is composing does neither (`!e.nativeEvent.isComposing`).
- **The text grows** from 26px to 200px with what's typed, then scrolls.
- **A click anywhere in the box** puts the cursor in the text.
- **Files** come in by the paperclip, a paste or a drop on the box. What can't be attached is said, not silently dropped.
- **A long pasted text becomes an attachment**, not a wall of text in the box: more than 2,000 characters or more than 40 lines makes a `.cp-file.text` chip named "Pasted text", sent as a text file like any other. A shorter paste goes into the text as usual.
- **A text attachment opens to read.** A click on its chip (`.cp-file.text` in the box, `button.chip.sent-file` on a sent message) opens the reader ([`src/TextReader.tsx`](../src/TextReader.tsx)): a `dialog.dialog.wide.reader` with the name as the title, its size (`.reader-size`), the text in a scrolling monospace block (`pre.reader-text`), and Copy in the `.dialog-foot`. In the box it also offers "Put it in the message", which turns the attachment back into typed text.
- **While it answers**, Send becomes Stop. Send is disabled with nothing typed and nothing attached, or with no model.
- **A switch** (`.cp-mode`) explains itself in its `title`, in both states: what it does now, and what a click changes.
- **The tools row never grows past the box.** When room runs out, the model's name is cut with an ellipsis first; in the small form the context ring also loses its number.
- **The log follows the answer** as it grows, unless the person scrolled up to read.

### The model menu

The model is picked from `.menu` ([`src/ModelMenu.tsx`](../src/ModelMenu.tsx)): a quiet button with the name and a chevron (`.cp-tool.model-btn`), and a menu that opens to whichever side has more room (`.menu.up` or `.menu.down`). Inside: a search field when there are more than 8 entries (`.menu-find`), groups with a small heading (`.menu-head`), entries with a tick on the chosen one (`.menu-item`, `.on`), and a last entry that leads to the settings (`.menu-item.foot`). It closes on Escape and on a click elsewhere.

Strata serves one model at a time, and the menu lists every model it has installed: the one that runs has a `.state.up` "running", the others say "starts when picked" in muted text (`.menu-hint`). Picking one of those starts Strata with it; when the running one is answering somebody, the menu asks first at its foot (`.menu-ask`: "Strata is answering something right now. Switch anyway?" with Keep it / Switch). While the model starts, a quiet line sits at the top of the message box (`.cp-usage.cp-starting`, [`src/StrataStart.tsx`](../src/StrataStart.tsx)): a spinner, "Starting qwen4-35b-a3b-balanced…", what Strata says it's at, the seconds, and Cancel. A message sent meanwhile waits and is answered once the model is there. Both forms of the chat have it.

Use this same menu for any other prominent picker (which trip, which account, which stop).

### Messages

| Part | Classes | Looks like |
| --- | --- | --- |
| What the person sent | `.rc-msg.me` | A bubble on `--accent-soft`, at the right, at most 92% wide. Sent files above the text (`.sent-files`) |
| The answer | `.rc-msg.ai` | No bubble, the full width, its parts stacked 10px apart |
| Text | `.md` | Markdown; links open in a new tab |
| Code in the text | `.codeblock` holding `.codeblock-head` and a `pre.code-lines` ([`src/CodeBlock.tsx`](../src/CodeBlock.tsx)) | A strip with the language's name and a Copy `icon-btn` (a tick for a moment once copied), then the code, coloured, scrolling sideways instead of wrapping. From 3 lines on, line numbers in a quiet gutter (`.code-nums`) that stays put while the code scrolls sideways; they are drawn by the stylesheet, so they are never selected or copied. The colours are data colours of their own (`--code-kw`, `--code-str`, `--code-num`, `--code-fn`, `--code-type`, `--code-com`), a dark and a light value each, in `src/styles.css` |
| Big code: an artifact | `button.art-card` ([`src/Artifact.tsx`](../src/Artifact.tsx)) | In place of a code block of more than 30 lines: a card with a file icon, the file's name (or "Python code") and a quiet line ("HTML · 124 lines"; "Writing… 57 lines" while it's being written). A click opens it beside the conversation; `.on` while it's the one open. See Artifacts |
| What it did, step by step | `.trail` holding `.trail-step`s ([`src/Trail.tsx`](../src/Trail.tsx)) | Thinking, tools and research, each a line of its own: a round marker (`.trail-dot`) and the words (`.trail-body`), the markers joined by a thin line in `--line-strong`. See The trail |
| An edit to a file | `button.art-card.edit` | Like an artifact's card, with a `Pencil`: the file's name and "Edited · 2 changes" ("Editing…" while written; in `--warn` with a warning icon when a change didn't fit the file). See Artifacts |
| Waiting, nothing yet | `.muted.dots` | "Thinking" with moving dots |
| Something went wrong | `.msg-error` | In `--warn`, with a warning icon, saying what to do |

Messages sit in `.chat-col` inside `.chat-log`. The log and the foot with the message box (`.chat-foot`) are in `.chat-main`.

### The trail

Consecutive steps of an answer (thinking, a tool, research) are one `.trail`; a text or a tool's card ends it, and the next step starts a new one. A single step is just its line, with no connecting line.

- **The marker says what and how**: the step's icon when it's done (`Brain` for thinking, `BookOpen` for a skill, the app's icon for its tool, else `Wrench`, `Telescope` for research), a spinner in `--accent` while it runs, `TriangleAlert` in `--warn` when it failed. The step under way (`.now`) has its words in `--ink`; finished steps are `--muted`.
- **The words**: "Thinking…" then "Thought about it"; for a tool "App · what it does · its note".
- **Thinking and research unfold in place** (a `details`; `.trail-more` under the words, beside the line, which goes on past it).
- **More than 6 steps fold**: while the answer is written the last 4 show under "3 earlier steps"; after, the first 2 and the last 2 around "5 more steps". A click shows all.
- A step that arrives while the answer is written slides in (`.fresh`; not under `prefers-reduced-motion`). Both forms of the chat use the trail. The note that older messages were summarized stays a `details.thinking.summary`.

### Artifacts

A fenced code block of more than 30 lines (`ARTIFACT_LINES` in [`src/Artifact.tsx`](../src/Artifact.tsx)) is an artifact: in the answer there is only its card, and the code opens in a panel at the right of the chat (`aside.art-panel`, while `.chat` is `.chat.with-art`), with the conversation still there to read and write in. Nothing is stored for it: it is read out of the answer's Markdown each time.

- **Its name** is the file name the model gave: in the fence (```` ```html index.html ````, ```` ```python title="app.py" ````, ```` ```ts:src/app.ts ````), or as the last line before the fence when that line is only a file name (plain, bold, in backticks or a heading, with or without a colon). Without one it's the language: "Python code".
- **The panel** has a head (`.art-head`: the name, a `.seg` "Code / Preview" for HTML and SVG only, then `icon-btn`s to copy, to download as a file, and to close) and the code with its colours and line numbers (`.art-body`), scrolling by itself. Preview shows what the code makes in an `iframe.art-frame` with `sandbox="allow-scripts"` and no `allow-same-origin`, so the page inside can't reach Archmarshal; it is on white, as a page expects.
- **While the answer is written**, the panel follows the code. In a window wider than 1250px it opens by itself when an artifact starts; never in a narrower one, and not again during an answer in which the person closed it. Opening a saved chat opens nothing.
- **Narrower windows**: up to 1250px the panel lies over the right part as a drawer; up to 900px it covers the chat, with a back button in place of the close button.
- **Files of the chat.** Every code block with a file name is a file of the chat's project, whatever its length, collected from all the answers by name (case and a leading "./" or "/" don't count); a file written again later is the later one, and the earlier card says "rewritten further down". A named block is a card when it has more than 30 lines, when it is a page or a picture (HTML, SVG), and when its answer names two or more files, so a website's short stylesheet is a card like its pages.
- **With two or more files**, the name in the panel's head is a `.menu` (`.art-files`: the model menu's button and entries, with a tick on the open file) listing index.html, then the other pages, then the rest by name.
- **A page's preview is the site.** The stylesheets and scripts it links by relative name are taken from the chat's files and put into it, and its SVG pictures too; what isn't among the files, and anything at an http(s) address, is left as written. A click on a link to another page of the chat shows that page in the same panel (the frame only says where the link leads, and the panel listens to nothing but its own frame), with Back and Forward `icon-btn`s beside the switch. A link to a file the chat doesn't have shows a line under the head (`.art-note`: "prices.html isn't one of the files in this chat."); a link to the web opens in a new tab; forms aren't sent.
- **Edits.** A block whose fence says `edit <file>` changes that file instead of writing it again: sections of `<<<<<<< SEARCH` / `=======` / `>>>>>>> REPLACE`, each replacing the first place its text is found (exactly, or else with the ends of lines not counting; nothing to find adds at the end, or makes the file). A section is made once it is whole. The file as changed is what the panel, the preview, the pages that link it and the downloads have. The edit's card opens the file's code with the changed lines pointed out for a moment (`.code-mark`, a band in `--accent-soft` that fades). While an answer edits, the panel shows the page being changed in the preview (the edited page, or the page last looked at).
- **Download all** (`FolderDown`, with two or more files) saves every file as one zip named after the chat ([`src/zip.ts`](../src/zip.ts), no compression).
- **Inside the preview** the chat's files also answer `fetch()` by name, stylesheets take their `@import`s and SVG `url()`s from them, and modules import each other. Going elsewhere by script (`location.href = …`, `location.assign()`, `window.open()`, a GET form's button) is followed like a link. When a page leaves in a way that can't be followed, `.art-note` says so and offers to show the page again (`RefreshCw`).
- **The small chat has no artifacts**: there, code of any length stays in the text.

### Code mode

The **Code** switch in the message box (`SquareTerminal`, beside Deep research and Agent) is shown only when Claude Code is on this computer (`GET /api/code`), and works with a model that has `code: true`. With it on, the turn is run by the Claude Code harness in a working folder ([`server/code/harness.ts`](../server/code/harness.ts)), and the chat sits inside `CodeSpace` ([`src/code/CodeSpace.tsx`](../src/code/CodeSpace.tsx)). What the two sides say to each other is in [`shared/code.ts`](../shared/code.ts).

- **Layout**: the folder's side bar (`.cs-side`: find field, the tree, and the **Source control** and **Timeline** sections that fold at its foot), then the editor when a file is open, then the chat as a column at the right (about 420 px, with a splitter). With no file open the chat has the room. Nothing scrolls as a page.
- **The folder picker** ([`FolderPicker.tsx`](../src/code/FolderPicker.tsx)) is the trip planner's, measure for measure (its pixel sizes are kept on purpose): places at the left, one field with the path as crumbs (a click on its empty part makes it a field to type a path into), Paste and New folder beside it, Name / Modified / Size.
- **The editor** is CodeMirror, loaded when first needed ([`cm.ts`](../src/code/cm.ts)). Its panes tile as a tree of splits, as deep as the person likes ([`space.ts`](../src/code/space.ts), [`EditorGroups.tsx`](../src/code/EditorGroups.tsx)): a tab dragged to a pane's edge, or to the edge of the whole area, splits there. A file is open in one pane at a time. Lines that differ from the last commit have a bar in the gutter and a tick by the scrollbar; a click on the bar shows that change under the line.
- **Follow** (`LocateFixed`, on by default): a file the harness reads or edits opens by itself and scrolls there; going elsewhere pauses it for that run.
- **The mode** is a button in the tool row with a menu above it, Claude Code's own four: Ask before edits, Auto, Plan mode, Bypass permissions (Shift+Tab goes through them). Auto is Claude Code's auto mode: with a Claude model Anthropic's safety check judges; with another model, Archmarshal's quick reading ([`policy.ts`](../server/code/policy.ts)) clears the usual work and the model itself judges the rest by auto mode's rules ([`autocheck.ts`](../server/code/autocheck.ts)). The row above the text holds the working folder.
- **Steps** ([`StepsCode.tsx`](../src/code/StepsCode.tsx)) are lines of the trail (class `steps-trail`): quiet one-line rows that open to a card: a command with its output, a diff with the file's name and line numbers, a to-do list. A finished run folds to one line ("Read 3 files, edited 1 file +2 −2, ran 1 command").
- **Asking**: a step that waits for the person opens by itself as a card with what it wants to do and Deny / Always allow / Allow at the right ([`Approval.tsx`](../src/code/Approval.tsx)). A plan is a card with the plan and Keep planning / Yes, ask before edits / Yes, in auto mode; what's written in the message box goes along as what should be different. A question sits in the message box, which grows upwards to hold it, with answers to pick ([`StepsAsk.tsx`](../src/code/StepsAsk.tsx), the trip planner's `cp-ask`).
- While it works, a line above the message box says what it's doing, for how long, and that Esc stops it.

### The notice above the message box

When the model suggests a skill it doesn't have (the tool part `skills_suggest` of the app `skills`, with a `Card`), the conversation shows only the tool's pill, and the card is drawn as a notice that rises out of the message box's top edge (`.skill-notice`, in `.chat-foot` just before the box; [`src/SkillNotice.tsx`](../src/SkillNotice.tsx)): a `BookOpen` icon in `--accent`, the title in bold, the text in `--muted`, the card's buttons as `.btn.small` (they do what a card's buttons do), and an `icon-btn` to dismiss it. It shows for the latest answer only, once that answer is whole, until a button is pressed, it is dismissed, or the person writes again. Both forms of the chat have it.

## Cards

What an app's tool shows in a chat is a `Card` (the shape is in [`shared/protocol.ts`](../shared/protocol.ts), explained in [apps.md](apps.md#cards)). Archmarshal draws it in [`src/cards.tsx`](../src/cards.tsx).

An app with a chat of its own shows the **same `Card`, drawn the same way**: copy `CardView`'s markup. The parts, in order: `.card-head` (the kicker in `--accent`, the title, a line of text), `.chips`, the stats (`.money-grid`), `.bars`, the rows (`ol.stays`), the scrolling body (`.mail-text`), and `.card-foot` (the status, "Show all", a note, then the buttons at the right). The map beside the rows is only in Archmarshal.

A change the model proposes is never applied by the model. The card offers it, and a button applies it.

## The parts

Use these before making anything new. All are in the kit unless a file is named.

| Need | Use | Notes |
| --- | --- | --- |
| A button | `.btn` | One `.btn.primary` per view at most. `.btn.small` in tight places |
| An action in running text or in a row | `.link-btn` | Accent-coloured text, underlined on hover |
| An icon-only action | `.icon-btn` | Always with a `title`. `.on` when it is a switch that's on |
| A choice between two to four | `.seg` | Buttons in one border, the chosen one `.on` |
| A choice among many | `.menu` | See the model menu. Never a native `<select>` where it's prominent |
| A choice in a form or a table cell | `<select>` | Fine there; the kit draws its arrow |
| A text field | `input`, `textarea` | A `label.field` around it gives the label above |
| A tick box, a radio button | `input[type="checkbox"]`, `input[type="radio"]` | Drawn by the kit, not the browser's. In a `label.check` |
| A status word | `.chip`, `.chip.ok`, `.chip.warn` | A pill. Not clickable |
| Running or not | `.state`, `.state.up`, `.state.down` | A dot before the words |
| A count beside a name | `.count` | Accent pill |
| A boxed group | `.box`, with `.box-head` | `.box.inset` for a box inside a box |
| Sections of a form page | `.tabs` | Underlined, the chosen one in `--accent`. Not for an app's places |
| A person or sender | `.avatar` | A round badge with initials ([`src/Avatar.tsx`](../src/Avatar.tsx)) |
| Something in progress | A Lucide `LoaderCircle` with `.spin`, or words with `.dots` | For work that takes a while, also tell the portal ([apps.md](apps.md#showing-progress)) |
| How far along | A track on `--field` with a fill in `--accent` (`.bar`) | 6 to 8px high. The fill turns `--warn` when a limit is near |
| "Done", with a way back | `.toasts` holding `.toast` (`.toast.warn` when it failed) | A pill at the bottom centre, with **Undo** in it wherever the action can be undone. Give `.toasts` `popover="manual"` and show it again whenever a toast is added, so it's also over an open dialog |
| A window over the page | `<dialog class="dialog">`, opened with `showModal()` | Inside it `.dialog-in` with `.dialog-head` (an `h3`, a close button) and `.dialog-foot` (buttons at the right). It closes on Escape by itself; close it on a click beside it too. `.wide` for a wider one |
| "Are you sure?" | `confirm("…")` | Only before something is deleted for good or sent. Prefer doing it and offering Undo |
| Nothing to show | `.empty` | One line saying why, and what to do if there is something to do |

Layers, when something floats: popovers inside a view up to 9, the activity island 30, menus 40, toasts 60. Dialogs and toasts shown as popovers are in the browser's top layer, above all of these.

## Words

- **Plain sentences in sentence case.** "Pick a conversation to read it here." Not "No Conversation Selected".
- **Say what to do when something fails.** "No local model answers at 127.0.0.1:11434. Start Ollama, or change the address."
- **A tooltip says what the button does, and why you'd want it.** "Close the chat (it stays under Chats)".
- **Work under way ends in an ellipsis**: "Importing…", "Looking at your mail…".
- **Buttons are verbs**: Save, Remove, Send, Apply, Undo.
- **Counts agree**: "1 page", "3 pages".

## Checklist for a new app's page

- [ ] `src/kit.css` is the kit, whole and unchanged, imported before the app's own stylesheet.
- [ ] The app's own stylesheet has no colours, fonts or fixed corner radii of its own (data colours excepted), and reuses no class name of the kit for something else.
- [ ] The page is `.app`: places down the left, Ask and Settings at the bottom of that bar.
- [ ] The window never scrolls; each pane does.
- [ ] Its chat, if it has one, is the small form, with the kit's class names.
- [ ] Its cards are `Card`s drawn as `src/cards.tsx` draws them.
- [ ] Every icon for a thing in the icon table is the one the table names.
- [ ] Prominent pickers are `.menu`s; windows are `<dialog class="dialog">`; "done" is a `.toast`.
- [ ] Inside the portal it follows `portal-theme`, sets `data-scheme`, answers `portal-open` and `portal-refresh`, and hides its brand.
- [ ] A `CLAUDE.md` in the app's repository points to this guide and says not to edit `src/kit.css`.

## Where the existing code differs

These are known departures, written down so they aren't copied. None of them is a second standard.

**The trip planner** (not yet on the kit)

- It has its own stylesheets; the kit's variable names and its message box came from there, but nothing is shared.
- Text sizes are in pixels, so the font size setting doesn't reach them.
- Icons are `svg.i`, not `svg.lucide`, and the scheme is `html[data-theme]`, not `data-scheme`.
- Its layout is a header over three columns. The columns do scroll by themselves, which is the rule; the header is its own.
- An older message box (`.rc-box`) is still used in one place beside `.cp-box`.

**The finance app** (on the kit)

- Its pages (overview, tables) are single panes that scroll, built from its own `.panel`, `.tile` and table classes, not from `.box`.
- Answers in its chat are plain text with bold, not Markdown.

**Archmarshal itself**

- Mail was built before the kit's frame and keeps its own names for the same things: `.mail-nav` and `.mail-place` (the kit's `.app-nav`, `.app-place`), `.mail-list` and `.mail-item` (`.app-list`, `.app-item`), `.mail-toast` (`.toast`). The Google guide's window is `.wz-dialog` (`.dialog`).
- Mail and the compose window have some fixed pixel radii (9, 12, 14, 16px).
- "Limit used up" is a fixed red (`#e5484d`), because the theme has no colour for it.
