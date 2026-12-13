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
| What shows when Archmarshal opens (Settings → Start page) | `DoorOpen` |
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
| Read aloud (an answer; hear a voice) | `Volume2` (`Square` while it reads: stop) |
| Conversation mode (talk with a chat while tasks work in the background) | `AudioLines` |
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
| A project's tests (the command that runs them, their button in the project's head) | `FlaskConical` |
| A tile below the others | `Rows2` |
| More (a menu of the rest) | `Ellipsis` |
| Add a folder to a project | `FolderPlus` |
| A private file (the model can't read it) | `Lock` |
| Keep going (code mode's fifth mode; the loop's own mark) | `Repeat` |
| Sharpen a rough message | `WandSparkles` |
| Quiet (what it says between steps is collapsed) | `VolumeX` |
| Holding: it waits and tries again automatically | `Hourglass` |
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
| Continue in a new chat from here (a copy of the conversation up to an answer) | `Split` |
| Restart or update the app; rebuild Archmarshal (the built copy) | `RotateCw` |
| Start something that isn't running, or go on with something paused | `Play` |
| Pause something under way, to go on with later (a download) | `Pause` |
| Working on it | `LoaderCircle` with `.spin` |
| Done, applied, chosen | `Check` (`CheckCircle2` beside a sentence that says it worked) |
| A warning, or something failed | `TriangleAlert` |
| A sign-in, a key | `KeyRound` |
| The menu's open and closed arrow | `ChevronDown` |
| A reference to a file or lines (in the chat's message box) | `FileCode` |
| A reference goes along / is left out | `Eye` / `EyeOff` |
| Add to the chat | `MessageSquarePlus` |
| Insert below (code from an answer) | `BetweenHorizontalStart` |
| Keyboard shortcuts | `Keyboard` |
| A language server (what makes the code editor understand a kind of file) | `Braces` |
| The files of a folder (the side bar's first tab) | `Files` |
| Go to a place in the code (a definition, a to-do's line) | `CornerDownRight` |
| Go to a type's definition; go to the implementations | `Shapes`; `Component` |
| Find all references | `Waypoints` |
| Peek (the places, shown in the text without leaving the file) | `ScanSearch` |
| Format a file | `AlignLeft` |
| Change all occurrences (a cursor on every match) | `TextSelect` |
| Insert at the cursor of the open file | `TextCursorInput` |
| Cut; paste | `Scissors`; `ClipboardPaste` |
| The command palette | `Command` |
| A type made from an object (the side bar's Types tab) | `FileType` |
| To-dos (the side bar's tab) | `ListTodo` |
| Files and lines counted (the side bar's Stats tab) | `ChartColumn` |
| Match case; whole word; regular expression (a search's switches) | `CaseSensitive`; `WholeWord`; `Regex` |
| Replace one; replace all | `Replace`; `ReplaceAll` |
| Collapse all groups of a list; expand them all | `ChevronsDownUp`; `ChevronsUpDown` |
| Listed by file (a tree); grouped by kind | `ListTree`; `Tags` |
| Leave out of a list (ignore a folder or file) | `EyeOff` |
| The kinds of to-do: TODO, FIXME, BUG, HACK, XXX, NOTE | `CircleDashed`, `Hammer`, `Bug`, `Bandage`, `Flag`, `StickyNote` |
| A box to tick, open and ticked | `SquareDashed`, `SquareCheckBig` |
| A problem the language server found: an error; a hint; all of them (the side bar's Problems tab) | `CircleX`; `Info`; `CircleX` |
| Spell out a type further; write it shorter again (the hover) | `ZoomIn`; `ZoomOut` |
| Stage (put in the next commit); unstage | `Plus`; `Minus` (as VS Code) |
| Pull; push or what's to push; sync (pull, then push) | `ArrowDownToLine`; `ArrowUpFromLine`; `ArrowDownUp` |
| Fetch; publish a branch | `CloudDownload`; `CloudUpload` |
| Stash changes; pop the stash | `Archive`; `ArchiveRestore` |
| A branch; a new branch; a tag | `GitBranch`; `GitBranchPlus`; `Tag` |
| A commit in a history; not committed yet; a file's own history | `GitCommitHorizontal`; `PencilLine`; `FileClock` |
| The commit you're on (HEAD); check a commit out | `Crosshair`; `LogIn` |
| Review the changes before committing (a model reads them) | `ScanEye` |
| Abort a merge or rebase under way | `OctagonX` |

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
- **The left bar** holds the one main action at the top, then the app's places (the chosen one `.on`), and at the bottom Ask and Settings. Every entry has a `title`, because under 1250px the bar collapses to icons.
- **Inside the portal** (`window.__PORTAL__` is set) the app leaves out `.app-brand`: the bar above its page already says where you are.
- **A list beside a detail** is `.app-list` (a box with `.app-list-head`: a title, a count, icon buttons at the end) holding `.app-items` with `.app-item` rows: a bold first line, a quieter `small` under it, the open one `.on`, text cut with an ellipsis and never wrapped.
- **Toolbars** are `.icon-btn`s with a `title` each.
- **Nothing picked yet** is an `.empty` line in the middle of the pane ("Pick a decision to see its options side by side.").
- **Narrower windows**: under 1250px the left bar becomes icons (58px) and the chat lies over the right edge as a drawer; under 900px a list and its detail show one at a time, with a back button.

Mail ([`src/MailView.tsx`](../src/MailView.tsx)) is the fullest example of this layout: a search bar across the top, the left bar, the list, the conversation, the chat. The finance app and Quartermaster are the two examples built on the kit's classes.

### The terminal drawer

Archmarshal has a shell of its own at the bottom of the page, under whatever is shown (a project, a chat, an app, anything): ``Ctrl+` `` opens or collapses it, and the left bar's **Terminal** entry does the same. Its sessions run on the server ([`server/term.ts`](../server/term.ts)), so they keep going while it's collapsed, the page changes or the window reloads — what was in them is replayed when they come back, and one that's gone for good offers to start again. The drawer is Archmarshal's own (its styles are in `src/styles.css`); apps don't carry it.

- **Tabs are sessions**, each its own terminal; the × closes one. One opened elsewhere (by a chat, or another window) gets its tab at the end, without coming to the front. The **+** opens a menu of the shells found on the computer (PowerShell, Git Bash, cmd…); the one picked for a folder is remembered and used when the drawer opens with none open. A new terminal starts in the folder in use: the project's, or the open chat's when it works in one.
- **Terminals can be kept to the sidebar** (the save button on a tab, or the **+** in its **Terminals** group): a shell in a folder, or **SSH to a computer** (address, user, port; its password is asked for in the terminal itself). A kept one opens with a click from any page — its session brought to the front, or started — and wears a `Server` icon when it's an SSH one and a `Terminal` when it's a shell; a dot says when a session of it is running.
- The height is dragged from the drawer's top edge and remembered; collapsing it (its chevron, ``Ctrl+` ``) leaves the sessions running.

### The islands at the top

Pills at the top centre of the page (`.islands`, side by side when there are two), each an `.island`: dark in a dark theme, `--panel` in a light one. They never take the keyboard, and a dialog is always above them.

- **The apps' island** ([`src/Activity.tsx`](../src/Activity.tsx)) says what an app out of sight is busy with; while it's there the page moves down to make room (`.page.island-on`).
- **The chats' island** ([`src/ChatIsland.tsx`](../src/ChatIsland.tsx), `.island.chat-island`) lies over the page and says when a chat that isn't on screen has finished, waits for an OK, asks a question or has a plan to look at, or failed: its icon (`Check` in `--ok`; `ShieldQuestion`, `CircleHelp` or `Map` with an `--accent` border; `TriangleAlert` in `--warn`), "Kommi · wants to run a command" in bold, and the project under it. A click shows the chat. "Finished" goes after about 7 seconds (not while the pointer is on it); the others stay until the chat is seen, the run moves on (allowed, answered, started again) or the × dismisses them. With several, the newest is shown with a count ("+2"), which opens a `.menu.down` of all of them and "Dismiss all". It eases in and out (not under `prefers-reduced-motion`) and is read out politely (`role="status"`, `.ci-said`). It's drawn from what the page already hears of the runs (`/api/runs/watch`, Keep going's loops counted in), and a chat is on screen when its `.chat[data-chat]` is.
- **The conversation's island** (`TalkIsland` in [`ChatIsland.tsx`](../src/ChatIsland.tsx), `.island.chat-island.talk-island` with its state as a class): while conversation mode is on and its chat isn't on screen, the conversation has the island. `island-main` (a click goes back to its chat) holds its icon (the level meter `.cp-voice-meter` while it listens or hears, `LoaderCircle` thinking, `Volume2` speaking, `MicOff` muted, `TriangleAlert` in `--warn` with what's wrong), "Haiku · Listening" in bold (who the person talks with and what it does), and under it the words heard so far, the sentence being said, or the last thing it said in quotes. Then its tasks as `icon-btn`-sized marks (`.ti-task`: spinner, `ShieldQuestion`/`CircleHelp` in `--accent`, `TriangleAlert` in `--warn`, `Check` in `--ok`; a click shows the task), Stop (`Square`, while it writes or speaks) and Mute (`Mic`, `MicOff` and `.on`). The two never stand side by side: while the conversation has the island, the other chats' notices are counted on it (`.ci-more` with the newest's icon and the count, opening the same menu), and its own tasks' news is never a notice (it says it, and lists them). When it has to end because its chat went (deleted, its tab closed, a chat never sent left for another), the island says "Conversation ended" and why for ten seconds (× dismisses).
- **On the desktop**, when chosen in Settings → Chat (**Chat notifications**, a `.seg`: Off, In the app, App and desktop; in the browser, "In the app" by default): while the window isn't in front, the same words as a notification of the browser's; a click brings the window forward and shows the chat. The browser's permission is asked only when this is picked. A chat that keeps going tells the desktop automatically ([`loop/loop.ts`](../src/loop/loop.ts)); Off silences that too.

### Commands and their keys

Every action that has a key is a command in [`src/commands.ts`](../src/commands.ts): a name, a category, the keys it comes with, and where its keys work (everywhere, in a code view, or in a file's text). One listener on the window turns keys into commands, ahead of everything else on the page, so a part of the page doesn't add a key of its own: it gives what a command does with `useCommands` while it's there (the frame in `App.tsx`, each code view in `CodeSpace.tsx`, the editor's in `code/cm.ts`).

- **The command palette** (Ctrl+Shift+P or F1, [`CommandPalette.tsx`](../src/CommandPalette.tsx)) lists the commands that can be run where the person is, with their keys, the ones used lately first; typing finds them by name or by the words other editors use ("toggle terminal"). It's a `dialog.dialog.palette` near the top of the window, with the model menu's `.menu-find` and `.menu-item`s. The same box lists things to pick one of (`pick()`: a snippet to put in, the code colours, Go to a file); an item can have an icon before it and a quiet note after it, and the asker can make the list for what's typed itself (`find`, with `repick()` when more arrives).
- **Keys are the person's to change**: Settings → Keyboard shortcuts ([`KeysTab.tsx`](../src/KeysTab.tsx)), saved on the server (`data/keybindings.json`). A shortcut can be two keys one after the other (Ctrl+K Ctrl+S); after the first a toast says the second is waited for. Keys are by where the key is on the keyboard, and shown with the keyboard's own characters.
- A tooltip that names a key reads it from `keysOf()`, so it says the key the person set.
- In a terminal only the palette and the terminal's own toggle work; every other key is the terminal's.

### A project's page

A project's page ([`src/projects/ProjectView.tsx`](../src/projects/ProjectView.tsx)) has a head (its name with `House`, which leads back to the Overview, then the chat in front), the code view at the left and the chats at the right, tiled (`ChatTiles.tsx`).

Getting from one chat to another, however narrow the tiles are ([`ChatMenu.tsx`](../src/projects/ChatMenu.tsx), the kit's `.menu` floating under its button, `.menu.pj-switch`):

- **The switcher.** The chat's name in the head is a button with a `ChevronDown` (`.pj-head-switch`); on the Overview it is a quiet "3 open chats". It opens **Open**: every chat open as a tab, in any tile, with its run mark, its title and a quiet word at the right (its state when it isn't idle: "waiting", "working", "error", "cut off", "new"; else when it last did something), the one in front ticked; what waits for the person first, then what works, then the last active. Then **Other chats**: the rest of the project's, the last active first (12 listed; the find field searches all). Its foot leads to the Overview ("Overview") and renames the chat in front, which a double-click on its name also does. A find field when there are more than 8; the arrows move, Enter takes, Escape or a click elsewhere closes. Picking an open chat brings its tab to the front of its tile and the keyboard into its message box, as a click on the tab does; picking another opens it as the Overview does.
- **A tile's tabs.** When a tile's strip can't show its tabs in full (they're squeezed until their names are cut, or they scroll out of sight), an `icon-btn` with a `ChevronDown` and how many tabs it has stands before its "+" (`.pj-tabs-more`), and opens the same menu for that tile's tabs alone, in their order (as VS Code's "show opened editors").
- **The command** "Go to chat…" (Alt+C) lists the same chats in the palette's box (`pick()`), the open ones first. The switcher's tooltip names its key.

The first tab is the **Overview** ([`Overview.tsx`](../src/projects/Overview.tsx)), one left-aligned column of min(820px, 100%) that scrolls by itself:

- **The head:** the name (double-click or the pencil to rename), then a line of facts (folders, branch, files changed, chats working or waiting, private files), and a line saying what finished or failed since you were last here.
- **The message box** that starts a new chat.
- **Recently opened:** cards (`.pj-ov-card`, side by side when there's room) for the chats opened last, with their state in a word, a line of their last message, the model, and when you last had each open and when it last did something. Under them, chips for the files opened last.
- **All chats:** a find field and a Sort menu, then Needs you, Working, Other. A chat's helpers are listed under it. A row's actions (open beside, rename, delete) take the place of its time under the pointer.

**The project's tests** ([`src/projects/tests.tsx`](../src/projects/tests.tsx), [`server/code/tests.ts`](../server/code/tests.ts), [`shared/tests.ts`](../shared/tests.ts)): the head's ⋯ menu has **Tests…**, a `dialog.dialog.pj-tests-set` with the test command ("npm test", in the code font), "Run after each turn that changes files", "Send failures back automatically, up to" a `.seg` of 1 to 3 times (per message the person sent), and "Time limit" a `.seg` of minutes (5 unless changed); Save, as for Private files. The command is the person's: the server takes it only from the page (a browser's own request), never from a model's tool or an app. With no command nothing of this shows. With one, the head has a `FlaskConical` `icon-btn` (a spinner while they run; `--ok` or `--warn` after) that opens a `.menu.pj-pop` with the last run, Settings, and Run (`Play`) or Stop (`Square`); the palette's "Run tests" runs them and opens it. A run is a step of the trail as code mode draws it (`.steps-trail`, `.pj-tests-line`): "Tests passed (12 s)" with `Check` in `--ok`, "Tests failed (3 s)" with `TriangleAlert`, or a spinner and "Running tests", opening to the command's card with what it printed (its end, 14 lines, then "Show all"). After a code turn of the project that edited or wrote a file, the same line sits under the answer, with "Send failures to chat" (`ArrowUp`, a quiet `.steps-btn`) when they failed: the end of the output goes as the next message. Under the line, quieter, what happened to a failure: "Sent to the chat automatically (1 of 3).", or that it wasn't, the times being used up. One run at a time per project: a newer one (by hand, or another turn's) stops the one still going.

The page comes back as it was left: the tiles, the tab in front of the focused tile, the open files and the widths are kept with the project on the server (`data/project-views/`), not only in the browser.

### A page of figures, forms or reading

A dashboard, a long table or a settings page may be one pane that scrolls from top to bottom inside `.app-main`, with its content held to a maximum width in the middle. It starts with an `h1` (and a `p.lead` if it needs explaining), then `.box`es.

In Archmarshal itself this is `.view.padded` with `.inner` (860px at most), with `.tabs` under the title if the page has sections.

### Settings

Settings open as a dialog over the app, not as another page: Archmarshal's own ([`src/Settings.tsx`](../src/Settings.tsx)) and an app's.

- **A few settings** are a plain `<dialog class="dialog">`.
- **Many settings** are Archmarshal's window: `dialog.dialog.settings` holding `.set-win`, with the places down the left in an `.app-nav.set-nav` (a "Search settings" field, then `.app-place` entries under `.menu-head` group names) and the chosen place at the right (`.set-main`: a `.dialog-head` with the title and the close button, then `.set-body`, which scrolls).
- **A place is short.** Something big gets a page of its own behind a row that leads to it (`.box.links` holding `.set-link` rows: a name, a `.state`, a line of explanation, a chevron), with a way back in the title. Lists inside a page are split with `.tabs` (Installed, Find a model) instead of stacked.
- **Everything is saved as it's changed.** There is no Save button for the page: a switch or a menu saves at once, typed text a moment after the last key, and "Saved" shows beside the title (`.set-note`). Only something that is entered as a whole and could be wrong half-typed (an API key, a server's address) has its own small Save.
- **Explanations are short or collapsed.** One line under the title; anything longer goes into a `details.fold` ("What is SearXNG?").
- **Voice** (one place for both ways of speaking, each a download, each with its `h2`): **Voice input** ([`VoiceSettings.tsx`](../src/VoiceSettings.tsx): the models as radio rows, Parakeet Ultra (recommended) first, then Parakeet and Whisper, each with what it is, its size and its download; what the microphone heard is heard once more as a whole when the person stops, and that is the text; then a second `.box` **Names to recognize**, a `label.field` with a `textarea` saved when it's left, a `.muted.small` line on what it does and one listing the names it knows anyway, from Archmarshal, the apps, the projects and the models), and **Reading aloud** ([`SpeechSettings.tsx`](../src/SpeechSettings.tsx), [`server/speech.ts`](../server/speech.ts), [`server/kokoro.ts`](../server/kokoro.ts)): a `.box` with one line of what it is, then its two engines as voice input's `.voice-model` entries, each a download of its own (`Download`, its size, the `.bar` with an `X` to stop it, `Trash2` to remove it): **Kokoro** ("Most natural voice. English only.", British and American voices) and **Supertonic** ("31 languages, including German."). Then a voice for each language, English and German, as the suggestions' `.menu` on a `.btn` showing "George (Kokoro)": Kokoro's voices under "Kokoro, British" and "Kokoro, American", each said with its accent and gender ("George, British, male"), Supertonic's under "Supertonic, female" and "Supertonic, male"; German lists Supertonic's only (Kokoro has no German; without Supertonic the row says so). Each entry picks the voice, and its `icon-btn` with `Volume2` lets you hear it say a sentence in that row's language, `Square` while it speaks. Each sentence is read by the voice of its language; one the picked voice can't say goes to the other engine. Downloading Kokoro makes George, a calm British man, English's voice unless a Kokoro voice was picked already; German keeps its voice. Then the Speed as a `.seg` (Slower, Normal, Faster, Fast), and the tick box "Read answers aloud automatically", off unless switched on.
- **Local models → Strata**: the Context row (a `.seg` of sizes, and a field for any other in thousands) has one line under it (`.ctx-plan`, `ContextPlan` in [`StrataPanel.tsx`](../src/StrataPanel.tsx)) with what Strata's own plan (`strata launch … --plan`, which changes nothing) says of the chosen size for the model it would start: muted when it has nothing against it, in `--warn` with what to pick instead when it has ("512k: more than UD-IQ4_XS was trained on (256k)… Pick 256k or less."); Strata's words are in its tooltip. It is asked a moment after the size last changed and says "Checking 512k…" meanwhile. Strata gives no memory or speed figures before a start, so the line doesn't either. Without a Strata that can plan, the line isn't there.
- **Local models → Other computers** ([`NetworkPanel.tsx`](../src/NetworkPanel.tsx), [`server/machines.ts`](../server/machines.ts), [models-on-other-computers.md](models-on-other-computers.md)): the fourth `.set-link` on Local models, its `.state` "2 of 3 answering". Inside, a `p.lead` and one `.box`: a `.src` row per computer (its name as a `.link-btn` with a chevron that opens its models under it as `.src.size` rows, with size, parameters and a `.state.up` "Loaded" where Ollama says so; its `.state`: "3 models · 240 ms", "3 models, from before" when it didn't answer in time and the last list is shown, or "<name> isn't answering" in `.down`; `Pencil` and `Trash2`, which asks first; under it the address, what it speaks and the key's hint). **Add a computer** opens the servers' `form.box.inset`: Name, Address (typed loosely: `raspberrypi.local`, `192.168.1.50:11434`), Key in a `.grid3`, **Speaks** as a `.seg` (Find out, Ollama, OpenAI-compatible), **This is my own computer** (a tick box, shown for an address that isn't this computer's, ticked when the address is on the network), a one-line `.warn` when a key would go over plain http outside the network, and Save, **Test** (`Zap`; one line: "Ollama answered in 240 ms with 3 models." or "<name> isn't answering."), Cancel. Then a `details.fold` on setting up the other computer. Servers on the network are listed here, not under Online models → Other servers; the same `ai.servers` holds both. The model menus head their group "Your network".
- **Start page** (the General group; [`StartSetting.tsx`](../src/StartSetting.tsx), decided by [`start.ts`](../src/start.ts)): "When Archmarshal opens, show" as a `.seg` (A new chat, Where I left off, A project, An app; a new chat unless changed), and for a project or an app a "Project" / "App" row with the model menu's `.btn` and `.menu` (projects by when they were last used, with their folder; the apps set up, Mail among them). Kept with the server's settings, so it holds in every browser and in the desktop window; where one left off is each browser's own (localStorage). What decides, the first that has something:
  1. **The address**: `#chat/<id>`, `#project/<id>`, `#app/<id>`, `#mail`, `#search`. It is kept in step with the place as the person moves (without adding to the browser's history; a new chat has none), so a link to a place, or the address copied from a tab, opens there.
  2. **The tab's own memory** (sessionStorage): what it showed last. Only a reload (or a duplicated or restored tab) has it, so F5 stays where it was, on a new chat too; a new tab or window starts without it.
  3. **The setting.** Where I left off is the last place shown in this browser: a chat, a project (which comes back with its tiles, tabs and files, as its layout is kept), an app, Mail or Search; never Settings (a window, not a place), never a chat or project whose title starts with "[TEST]".

  A chat or an app is looked up before it's shown, with "Opening chat…" or "Opening Mail…" (`.empty.frame-wait`) in its place meanwhile, and a project shows "Opening project…" until it's loaded, so a new chat never shows first and then jumps. A chat of a project opens in its project. One that's gone (deleted, or an app no longer set up) gives a new chat and one plain `.toast` for a few seconds: "The start project wasn't found. Opened a new chat."
- **Language** (the General group, `Languages`; [`LanguageSetting.tsx`](../src/LanguageSetting.tsx), [`src/i18n`](../src/i18n/index.ts)): one `.ai-set-row`, "Language" and the model menu's `.btn` and `.menu` listing every language in its own name (English, Deutsch, Español, Français, Italiano, Português (Brasil), Nederlands, Polski, 日本語, 简体中文), each entry with its `lang`, the chosen one ticked; under it a `.muted.small` line that only the page changes (a chat answers in the language it's written to) and that what isn't translated yet shows in English. It changes at once, without a reload, in every open tab. Kept in the browser; with nothing chosen, the browser's language when it's one of these, else English. How texts are translated: [i18n.md](i18n.md).
- **Conversation mode** ([`Talk.tsx`](../src/voice/Talk.tsx), `TalkSettings`): **Model for conversation** (the menu of Suggestions as you type, first entry "The chat's own model"), with a warning when Strata would have to start it, the tick box **Listen all the time** (on by default; off is push to talk) and, under it while it's on, **Mute the microphone during replies** (off by default, for open speakers), then **Pause before it answers** (an `.ai-set-row` with a `.seg`: Quick, Normal, Patient; how long a pause sends what was said, with a `.muted.small` line on the one picked), then **Remove filler words** (on by default), each with a `.muted.small` line saying what it means. Then **Manner** (an `h2` and a `.box`, [`shared/manner.ts`](../shared/manner.ts)): the Manner as the voices' `.menu` on a `.btn` (`.menu-head` Presets: Plain, Butler, Friendly, Terse, Teacher, Wry, each with a `Volume2` `icon-btn` to hear a line in it when a voice is installed; Yours: the person's own; a `.menu-item.foot` "New manner from …" with `Plus`), **Address me as** (a short field: a name, "sir", or empty), and under them the chosen preset's line with "Play sample" and "Customize" (`.link-btn`s). With one of their own chosen, its Name and **How it speaks** (`label.field`s, a textarea of at most 500 characters with a line of what works and the count) and `Trash2` to delete it. Plain is the default and adds nothing to what the model is told. Kept in the browser.
- **Code editor** (the Code group's first place) holds, from the top:
  - **Saving** ([`SaveSettings.tsx`](../src/code/settings/SaveSettings.tsx)), a `.seg`: Manually, After a delay (with how many seconds without a key), or When leaving the file. A file that changed on disk meanwhile is never overwritten automatically.
  - **Breadcrumbs** ([`Breadcrumbs.tsx`](../src/code/Breadcrumbs.tsx)), a tick box, "Show breadcrumbs": whether the line above a file's text is shown (on by default; also "Toggle breadcrumbs" in the palette).
  - **Code colours** ([`CodeThemeSettings.tsx`](../src/code/settings/CodeThemeSettings.tsx)), a grid of `.ct-theme` cards: five lines of code in each theme's colours on its own background, the chosen one `.on` with a tick, the arrow keys moving between them. Under it, "Use the theme's background".
  - **Code colours of your own** ([`CodeThemeEditor.tsx`](../src/code/settings/CodeThemeEditor.tsx), [`codeTheme-own.ts`](../src/code/ext/codeTheme-own.ts)): after the themes' cards, the person's own (a `Pencil` on the card opens its editor) and a dashed last card, **Customize** (`Plus`), which starts one as a copy of the chosen theme. The editor opens under the cards (`.cte`): the name, what it starts from, Duplicate, Reset all, Delete and ×; at the left a few lines of code in the theme's colours, at the right a row per kind of code (Keywords, Functions, Strings, Comments…) with an example in its colour, a colour swatch (the browser's picker) with its `#rrggbb` field, italic and bold, and `Undo2` back to the starting theme's own; then the editor's colours (background, text, selection, current line, line numbers, cursor). A click on a piece of the sample goes to the row that colours it. Everything is saved and shown as it's changed, in every open file too. They're kept in the browser, and the palette's "Change code colours…" lists them as "Custom".
- **Suggestions as you type** ([`AiSettings.tsx`](../src/code/settings/AiSettings.tsx)): a tick box, the model as a `.menu` on a `.btn` with a chevron, then how long it waits and how much it may suggest, each a `.seg`. Warnings in `--warn` say when the model runs over the internet, when Claude Code is picked (slow, and it counts against the plan), and when Strata isn't serving it.
- **Source control** ([`GitSettings.tsx`](../src/code/settings/GitSettings.tsx), kept in the browser by [`git-prefs.ts`](../src/code/git-prefs.ts)): a tick box for blame (on by default), and the model that reviews the changes, the suggestions' `.menu` with a first entry "Same as new chats (…)" for the model new chats start with, which is the default. The same warnings as for suggestions say when the changes go over the internet, count against the Claude plan, or start Strata.
  - **Snippets** ([`SnippetSettings.tsx`](../src/code/settings/SnippetSettings.tsx)), in three `.tabs`. **Yours**: the person's own, in VS Code's format: a row each (prefix, what it is, languages; Edit and Remove, which can be undone right after), New snippet, and "Import from VS Code" (`Upload`). **Built in** ([`BuiltInSnippets.tsx`](../src/code/settings/BuiltInSnippets.tsx)): a `.box` per set (JavaScript and TypeScript, React, Python…) with its count and languages and an On tick box; it opens to rows of prefix, name and the code it puts in, each with its own tick box; a find field searches all sets. **Find more** ([`SnippetPacks.tsx`](../src/code/settings/SnippetPacks.tsx)): snippet packs from Open VSX, said to be made by others: the installed packs (On, Remove with Undo), then a search of Open VSX's Snippets category (name, publisher, description, downloads, rating with `Star`); a click looks inside (languages, how many, the prefixes) before Install (`Download`). The server keeps only a pack's snippet files and runs nothing of it.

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
    <div class="menu-wrap cx-wrap"><button class="cp-tool cp-ring">…</button></div>   <!-- how full the context is (optional) -->
    <span class="cp-tools-fill"></span>
    <button class="cp-tool cp-mode">icon<span class="cp-label">Label</span></button>   <!-- a switch; .on when on -->
    <button class="rc-send">arrow up</button>                 <!-- .rc-send.stop with a square while answering -->
  </div>
</form>
```

The order is fixed: attachments, the focus, the text, then the tools row with the paperclip and the model on the left and the switches and Send on the right. Leave out what an app doesn't have; don't add rows or move things.

How it behaves, everywhere:

- **The ring** ([`src/ContextRing.tsx`](../src/ContextRing.tsx)) says how full the model's context is with this chat, in every chat once there is something to count: in code mode by Claude Code's own count (what its /context shows, asked after each turn and again every few seconds while it works, so the parts keep up with the total; what was added since the last count is a row of its own, "Since last count"), otherwise estimated. It turns `--warn` from 80%. A click summarizes the older messages now (as /compact does); why it couldn't is a `.cp-note`. What fills the context is shown by the /context command, in a `.menu.up.cx-pop` above the ring: the total, a bar of the parts in their data colours (`--cx-1` to `--cx-7`) with a mark where the chat summarizes itself, then each part with its tokens and share (a part made of several things, like the memory files or the steps by tool, opens to them), and what's free. It closes on Escape and on a click elsewhere.
- **Helpers** ([`src/code/Helpers.tsx`](../src/code/Helpers.tsx)): once a chat in code mode has started a helper (the harness's Task tool), a pill sits after the ring (`.cp-tool.cp-helpers`: a dot that pulses in `--accent` while one works, and "3 helpers" or "1 of 3 helpers working"). It opens the map, a `dialog.dialog.wide.helpers`, as Claude Code's agent map: the chat at the left (its name, model and tokens in context), each helper at the right (`.hp-node`: its name, how long it took, its tokens and steps), joined by thin lines. A click on a helper shows what it reported (Markdown), and collapsed under it what it was told and the steps it took; the arrow or Escape goes back. In the answer a helper is a card of the trail (`.hp-step`, `HelperStep`), as Claude Code's VS Code extension shows its agents: a head line with **Helper** and its short description in the code font, under it what it was told in a `.steps-card.hp-told` with a muted "In" at the left, collapsed to two lines that fade out (a click shows all of it, scrolling by itself), and under that one line with the `.hp-dot`: "Working: Editing src/app.ts" (the step it is on, from its own steps) while it works, then "Finished · 49 s · 12.4k tokens · 8 steps", or in `--warn` that it didn't finish and why. **Show transcript** at the line's right opens the map straight at that helper. Several helpers stack with small gaps. One at work is always open; with more than 4 in a run of steps the finished ones are one line each (the head with its figures), and once the answer is whole all of them are, so they also collapse into the run's summary ("used 3 helpers"); a click on the line opens the card again. A helper's own steps are only in the map, except one that waits for the person's OK; a helper that itself waits for the OK is the usual asking step.
- **Commands** ([`src/slash.tsx`](../src/slash.tsx)): a message that starts with "/" lists the commands above the box (`.menu.up.slash-menu`, the name in monospace, what it takes in muted text, then what it does); typing narrows the list, the arrows move, Enter or Tab takes one, Escape closes the list and keeps the text. The chat's own are done by the page and nothing is sent: /compact, /context, /clear, /model, /usage, /copy, /export, /rename, /settings, /keybindings, /help, and in code mode /plan and /auto. In code mode the harness's own follow under "Claude Code" (/init, /code-review, /security-review… and the person's or the folder's own commands and skills under "Yours"): those are sent to it as the message, with no reference chips added. Anything else that starts with a slash ("/usr/bin is…") is an ordinary message. What a command has to say is a `.cp-note`.
- **The usage warning** (`.cp-usage`) ends in "View usage", which opens Settings → Usage and limits; it never leaves the app.
- **What they might write next** ([`src/Suggest.ts`](../src/Suggest.ts), [`server/suggest.ts`](../server/suggest.ts)): after an answer, the chat's model is asked for the most likely next message (one short request with the end of the conversation), and the empty box shows it as its placeholder, followed by "(Tab)". Tab puts it in the box to send or change; typing anything drops it. Not in the small chat, not while a question or a plan waits, not in a chat that keeps going. Off with "Suggest my next message" in Settings → Chat (kept in the browser).
- **Enter sends, Shift+Enter makes a new line**, and Enter while an input method is composing does neither (`!e.nativeEvent.isComposing`).
- **The text grows** from 26px to 200px with what's typed, then scrolls.
- **A click anywhere in the box** puts the cursor in the text.
- **Files** come in by the paperclip, a paste or a drop on the box. What can't be attached is said, not silently dropped.
- **A long pasted text becomes an attachment**, not a wall of text in the box: more than 2,000 characters or more than 40 lines makes a `.cp-file.text` chip named "Pasted text", sent as a text file like any other. A shorter paste goes into the text as usual.
- **A text attachment opens to read.** A click on its chip (`.cp-file.text` in the box, `button.chip.sent-file` on a sent message) opens the reader ([`src/TextReader.tsx`](../src/TextReader.tsx)): a `dialog.dialog.wide.reader` with the name as the title, its size (`.reader-size`), the text in a scrolling monospace block (`pre.reader-text`), and Copy in the `.dialog-foot`. In the box it also offers "Insert as text", which turns the attachment back into typed text.
- **References to code** ([`src/code/chatRef.tsx`](../src/code/chatRef.tsx)): while a file is open in the editor beside the chat, `.cp-attach` starts with a quiet chip for it (`button.cp-file.ref.auto`, dashed and unfilled): `FileCode`, the file's name, and the selected lines in a `small` ("chat.ts:120-134"). It follows the editor and goes along with every message; a click switches it off (`.off`: struck through, `EyeOff`) until it is clicked again. "Add file or selection to chat" (Alt+K, the text's menu and the tree's menu as "Add to chat", or a file dragged from the tree onto the box) adds a fixed chip (`.cp-file.ref`, with ×) to the chat in front: the one with the keyboard, else the focused tile's. A private file is never offered; the command says why in a toast. In code mode the model is told `[Reference: @src/app.ts#L12-30 (…)]` and reads it itself; in an ordinary chat the lines go along in a fenced block under the same line. On the sent message each is a `button.chip.sent-file` ("app.ts:12-30") that opens the file at those lines. The small side chat has no chips. In code mode the chips sit on the folder's row after the folder (26px pills, wrapping only when there are many); otherwise they open `.cp-attach`.
- **While it answers**, Send becomes Stop. Send is disabled with nothing typed and nothing attached, or with no model.
- **A switch** (`.cp-mode`) explains itself in its `title`, in both states: what it does now, and what a click changes.
- **The tools row never grows past the box.** When room runs out, the model's name is cut with an ellipsis first; in the small form the context ring also loses its number.
- **The log follows the answer** as it grows, unless the person scrolled up to read.

### The model menu

The model is picked from `.menu` ([`src/ModelMenu.tsx`](../src/ModelMenu.tsx)): a quiet button with the name and a chevron (`.cp-tool.model-btn`), and a menu that opens to whichever side has more room (`.menu.up` or `.menu.down`). Inside: a search field when there are more than 8 entries (`.menu-find`), groups with a small heading (`.menu-head`), entries with a tick on the chosen one (`.menu-item`, `.on`), and a last entry that leads to the settings (`.menu-item.foot`). It closes on Escape and on a click elsewhere.

Strata serves one model at a time, and the menu lists every model it has installed: the one that runs has a `.state.up` "Running", the others say "starts when picked" in muted text (`.menu-hint`). Picking one of those starts Strata with it; when the running one is answering somebody, the menu asks first at its foot (`.menu-ask`: "Strata is answering right now. Switch anyway?" with Cancel / Switch). While the model starts, a quiet line sits at the top of the message box (`.cp-usage.cp-starting`, [`src/StrataStart.tsx`](../src/StrataStart.tsx)): a spinner, "Starting qwen4-35b-a3b-balanced…", what Strata says it's at, the seconds, and Cancel. A message sent meanwhile waits and is answered once the model is there. Both forms of the chat have it.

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
| What can be done with a message | `.rc-acts.me` under theirs, `.rc-acts.ai` under an answer, holding `.icon-btn`s | A quiet row at the bubble's side, shown on the pointer (always on a touch screen). See below |

Messages sit in `.chat-col` inside `.chat-log`.

**The actions on a message** are offered only in a saved chat that isn't working, and never in a chat that keeps going:

- **Edit** (`Pencil`, under their own message): the bubble becomes the text to change (`.rc-msg.me.editing`: a textarea, then `.rc-edit-foot` with Cancel and Send as `.btn.small`). Enter sends, Shift+Enter makes a new line, Escape cancels. Sending replaces that message (its pictures, files and references stay), drops everything after it, and it's answered anew. In code mode the harness goes on from its session as it was after the answer before (a copy, cut there); a line under the text and the tooltip say that files the dropped steps changed stay as they are.
- **Read aloud** (`Volume2`, under a finished answer, once the voices are downloaded under Settings → Voice): its words are read in the voices picked there (English's for English sentences, German's for German ones), sentence by sentence, the first as soon as its sound is made (about half a second; a long first sentence is said in two, cut at a comma, so the voice starts sooner), while the next ones are made. Kokoro is given phonemes, not letters: [`server/phonemes.ts`](../server/phonemes.ts) turns each sentence into them with Misaki's dictionaries, and the app's own words the dictionaries lack ("Archmarshal", "Qwen", "Lindau") are in its `OWN_WORDS`, one place to add to. Code blocks are said as "A code block", tables, pictures and formulas are left out, a link is its words and never its address, and the marks of Markdown go ([`src/voice/speak.ts`](../src/voice/speak.ts): `speakable`). Numbers, dates, times, money, units, versions, phone numbers, file paths and abbreviations are said as a person would say them, in the sentence's language ("1.964,55 €" as "one thousand nine hundred sixty-four euros and fifty-five cents", "am 3. Oktober" as "am dritten Oktober"; [`shared/sayable.ts`](../shared/sayable.ts), on the server just before the voice, so every use of it gets this); a sentence never ends inside a number or after "z. B.", and one that is mostly a number is said in the language of the sentences around it. While it reads, the button is `Square` in `--accent` and stays in sight; a click stops it, and so does reading another answer. With "Read answers aloud automatically" on, the answer being written in a chat on screen is read as its sentences become whole, its Stop shown under it while it's written; stopped, it isn't taken up again. What went wrong is a `.msg-error` beside the button. Also in the small chat.
- **Continue in a new chat from here** (`Split`, under a finished answer): a new chat holding the conversation up to and including that answer, named "… (fork)", in the same project when the chat is in one, opens. In code mode it goes on from a copy of the session at that answer (afresh, told what was said, when it works in another folder than the chat did). Not in the small chat.
- **Retry** (`RotateCcw` and the word, a `.link-btn`, always shown): under their last message when its answer never came; it sends the message again and the empty or failed answer is replaced. The log and the foot with the message box (`.chat-foot`) are in `.chat-main`.

### The trail

Consecutive steps of an answer (thinking, a tool, research) are one `.trail`; a text or a tool's card ends it, and the next step starts a new one. A single step is just its line, with no connecting line.

- **The marker says what and how**: the step's icon when it's done (`Brain` for thinking, `BookOpen` for a skill, the app's icon for its tool, else `Wrench`, `Telescope` for research), a spinner in `--accent` while it runs, `TriangleAlert` in `--warn` when it failed. The step under way (`.now`) has its words in `--ink`; finished steps are `--muted`.
- **The words**: "Thinking" then "Thought"; for a tool "App · what it does · its note".
- **Thinking and research expand in place** (a `details`; `.trail-more` under the words, beside the line, which goes on past it).
- **More than 6 steps collapse**: while the answer is written the last 4 show under "3 earlier steps"; after, the first 2 and the last 2 around "5 more steps". A click shows all.
- A step that arrives while the answer is written slides in (`.fresh`; not under `prefers-reduced-motion`). Both forms of the chat use the trail. The note that older messages were summarized stays a `details.thinking.summary`.

### Artifacts

A fenced code block of more than 30 lines (`ARTIFACT_LINES` in [`src/Artifact.tsx`](../src/Artifact.tsx)) is an artifact: in the answer there is only its card, and the code opens in a panel at the right of the chat (`aside.art-panel`, while `.chat` is `.chat.with-art`), with the conversation still there to read and write in. Nothing is stored for it: it is read out of the answer's Markdown each time.

- **Its name** is the file name the model gave: in the fence (```` ```html index.html ````, ```` ```python title="app.py" ````, ```` ```ts:src/app.ts ````), or as the last line before the fence when that line is only a file name (plain, bold, in backticks or a heading, with or without a colon). Without one it's the language: "Python code".
- **The panel** has a head (`.art-head`: the name, a `.seg` "Code / Preview" for HTML and SVG only, then `icon-btn`s to copy, to download as a file, and to close) and the code with its colours and line numbers (`.art-body`), scrolling by itself. Preview shows what the code makes in an `iframe.art-frame` with `sandbox="allow-scripts"` and no `allow-same-origin`, so the page inside can't reach Archmarshal; it is on white, as a page expects.
- **While the answer is written**, the panel follows the code. In a window wider than 1250px it opens automatically when an artifact starts; never in a narrower one, and not again during an answer in which the person closed it. Opening a saved chat opens nothing.
- **Narrower windows**: up to 1250px the panel lies over the right part as a drawer; up to 900px it covers the chat, with a back button in place of the close button.
- **Files of the chat.** Every code block with a file name is a file of the chat's project, whatever its length, collected from all the answers by name (case and a leading "./" or "/" don't count); a file written again later is the later one, and the earlier card says "changed later". A named block is a card when it has more than 30 lines, when it is a page or a picture (HTML, SVG), and when its answer names two or more files, so a website's short stylesheet is a card like its pages.
- **With two or more files**, the name in the panel's head is a `.menu` (`.art-files`: the model menu's button and entries, with a tick on the open file) listing index.html, then the other pages, then the rest by name.
- **A page's preview is the site.** The stylesheets and scripts it links by relative name are taken from the chat's files and put into it, and its SVG pictures too; what isn't among the files, and anything at an http(s) address, is left as written. A click on a link to another page of the chat shows that page in the same panel (the frame only says where the link leads, and the panel listens to nothing but its own frame), with Back and Forward `icon-btn`s beside the switch. A link to a file the chat doesn't have shows a line under the head (`.art-note`: "prices.html isn't a file in this chat."); a link to the web opens in a new tab; forms aren't sent.
- **Edits.** A block whose fence says `edit <file>` changes that file instead of writing it again: sections of `<<<<<<< SEARCH` / `=======` / `>>>>>>> REPLACE`, each replacing the first place its text is found (exactly, or else with the ends of lines not counting; nothing to find adds at the end, or makes the file). A section is made once it is whole. The file as changed is what the panel, the preview, the pages that link it and the downloads have. The edit's card opens the file's code with the changed lines pointed out for a moment (`.code-mark`, a band in `--accent-soft` that fades). While an answer edits, the panel shows the page being changed in the preview (the edited page, or the page last looked at).
- **Download all** (`FolderDown`, with two or more files) saves every file as one zip named after the chat ([`src/zip.ts`](../src/zip.ts), no compression).
- **Inside the preview** the chat's files also answer `fetch()` by name, stylesheets take their `@import`s and SVG `url()`s from them, and modules import each other. Going elsewhere by script (`location.href = …`, `location.assign()`, `window.open()`, a GET form's button) is followed like a link. When a page leaves in a way that can't be followed, `.art-note` says so and offers to show the page again (`RefreshCw`).
- **The small chat has no artifacts**: there, code of any length stays in the text.

### Code mode

The **Code** switch in the message box (`SquareTerminal`, beside Deep research and Agent) is shown only when Claude Code is on this computer (`GET /api/code`), and works with a model that has `code: true`. With it on, the turn is run by the Claude Code harness in a working folder ([`server/code/harness.ts`](../server/code/harness.ts)), and the chat sits inside `CodeSpace` ([`src/code/CodeSpace.tsx`](../src/code/CodeSpace.tsx)). What the two sides say to each other is in [`shared/code.ts`](../shared/code.ts).

- **Layout**: the folder's side bar (`.cs-side`: a row of tabs at the top, then what the tab shows), then the editor when a file is open, then the chat as a column at the right (about 420 px, with a splitter). With no file open the chat has the room. Nothing scrolls as a page.
- **The folder picker** ([`FolderPicker.tsx`](../src/code/FolderPicker.tsx)) is the trip planner's, measure for measure (its pixel sizes are kept on purpose): places at the left, one field with the path as crumbs (a click on its empty part makes it a field to type a path into), Paste and New folder beside it, Name / Modified / Size.
- **The editor** is CodeMirror, loaded when first needed ([`cm.ts`](../src/code/cm.ts)). Its panes tile as a tree of splits, as deep as the person likes ([`space.ts`](../src/code/space.ts), [`EditorGroups.tsx`](../src/code/EditorGroups.tsx)): a tab dragged to a pane's edge, or to the edge of the whole area, splits there. A file is open in one pane at a time. Lines that differ from the last commit have a bar in the gutter and a tick by the scrollbar; a click on the bar shows that change under the line, with the change before and after, **Revert** (`Undo2`: the lines as the last commit has them, one step to undo), **Stage** (`Plus`: only this change goes into the next commit; beside what of the file is staged already, refused when the two overlap) and close.
- **Language servers** ([`lsp.ts`](../src/code/lsp.ts), [`server/code/editor.ts`](../server/code/editor.ts)) make the editor understand a file: completion as you type, problems underlined (with their count in the status bar, which opens the Problems tab), the type and docs on hover, a call's parameters, go to definition (F12 or Ctrl+click), find references (Shift+F12, shown in a peek), rename (F2, also in files that aren't open: those are changed on disk) and format. TypeScript and JavaScript use TypeScript 7's own server (`tsc --lsp`, the folder's own TypeScript when it has 7); it and the servers for Python, CSS, HTML and JSON are a download (the status bar offers it for a file that needs one, and Settings → Language servers lists them); rust-analyzer, gopls and clangd are found on the PATH.
- **Go to a file** (Ctrl+P): the palette's box, not a box of its own. Empty, it lists the files opened lately in this folder ("recently opened"), then the folder's others; typing finds files by the letters of their names in order (the tree's fuzzy match), the recently opened that fit first. Each row is the file's icon, its name and its folder. `name:12` (or `name:12:5`) opens it at that line, `:12` goes to a line of the file in front. The files are listed as the folder is looked through. The tree's own find field stays for finding in the tree.
- **Breadcrumbs** ([`Breadcrumbs.tsx`](../src/code/Breadcrumbs.tsx), `css/nav.css`): a quiet line between a file's tabs and its text (`.cs-crumbs`, on the editor's background; with a code theme's background, on that): its folders, the file with its icon, then the names the cursor is inside (a class › a method), each with the completion list's glyph for its kind, from the file's language server (`textDocument/documentSymbol`); without a server running for the file, it stops at the file. `ChevronRight` stands between the parts. Too long for the pane, it's cut at the left, so the end stays in sight. A click on a part opens the kit's `.menu` under it (`.menu.cs-ctx.cs-crumbs-menu`) of what's beside it, its own entry `.on`: for a folder or the file, the entries of the folder it's in (a folder there opens in the same menu, with `ArrowLeft` and Backspace back up); for a name, the other names at its level. More than 8 get a find field; the arrows move, Enter goes there, Escape closes it and gives the keyboard back to the text. Hidden by Settings → Code editor → Breadcrumbs.
- **Back and forward** ([`navHistory.ts`](../src/code/navHistory.ts)), as VS Code's Go Back and Go Forward: Alt+Left and Alt+Right (commands, keys the person's to change), and the mouse's back and forward buttons anywhere in the code view (over its menus too). A place (file, line, column) is remembered when the cursor leaves it by a jump: going to a definition, another file coming to the front (a tab, the tree, Go to a file, a search result, the peek, a breadcrumb), or a move of more than 10 lines; typing and small moves aren't, and neither is what Follow does while the harness works. Going back from the newest place first keeps where the cursor is, so Forward comes back to it; a jump after going back drops the places ahead. The mouse's buttons never make the browser leave the page while over the code view: their mousedown, mouseup, auxclick and click are all taken there (Chromium goes back on the release, Firefox and Zen likewise); elsewhere on the page they're left to the browser.
- **More cursors**: Alt+click adds one; dragging with the middle button (or Shift+Alt and the left one) puts one on each line; Ctrl+Alt+Up and Down, Ctrl+D and Ctrl+Shift+L as in VS Code.
- **Follow** (`LocateFixed`, on by default): a file the harness reads or edits opens automatically and scrolls there; going elsewhere pauses it for that run.
- **The mode** is a button in the tool row with a menu above it, Claude Code's own four: Ask before edits, Auto, Plan mode, Bypass permissions (Shift+Tab goes through them). A chat keeps the mode it was last given, from the moment it's picked (`POST /api/code/mode`), and opens in it again; picked while a turn works, it holds from the next step on between asking, auto and bypass, and from the next message for plan mode. Auto is Claude Code's auto mode: with a Claude model Anthropic's safety check judges; with another model, Archmarshal's quick reading ([`policy.ts`](../server/code/policy.ts)) clears the usual work and the model itself judges the rest by auto mode's rules ([`autocheck.ts`](../server/code/autocheck.ts)). The row above the text holds the working folder.
- **Steps** ([`StepsCode.tsx`](../src/code/StepsCode.tsx)) are lines of the trail (class `steps-trail`): quiet one-line rows that open to a card: a command with its output, a diff with the file's name and line numbers, a to-do list. A helper is a card instead of a row (see Helpers above), and isn't collapsed while it works. A finished run collapses to one line ("Read 3 files, edited 1 file +2 −2, ran 1 command, used 2 helpers").
- **Asking**: a step that waits for the person opens automatically as a card with what it wants to do and Deny / Always allow / Allow at the right ([`Approval.tsx`](../src/code/Approval.tsx)). A plan is a card with the plan and Keep planning / Yes, ask before edits / Yes, in auto mode; what's written in the message box goes along as what should be different. A question sits in the message box, which grows upwards to hold it, with answers to pick ([`StepsAsk.tsx`](../src/code/StepsAsk.tsx), the trip planner's `cp-ask`).
- **Going round in circles** (a model on this computer only, [`circles.ts`](../server/code/circles.ts)): the same search or read again with nothing changed since, six searches in a row with nothing read or changed, the same command (or edit) failing twice in a row, the same tool or program failing three times in a turn with other calls between, or six calls after its last change with nothing more changed get a short word to the model, through Claude Code's own hooks. Outside Keep going, so do the detours of proving a change works that the person's message didn't ask for (installing packages, starting a server or the app, opening the browser): the first try of each isn't run, its note says "Not asked for: it was told to finish without it (to install packages)", and tried again it runs, since the person may have asked in other words. A command that ends programs by their name (taskkill /IM, pkill, Stop-Process -Name) is never run for such a model, in any mode, Bypass too ([`policy.ts`](../server/code/policy.ts) `endsOthers`): "Not run: it would end programs by name, the person's own too". Nothing new is drawn: the step it's about says so in its note (`.steps-note-in`). A call that wasn't run is a denied step (`circled` in [`shared/code.ts`](../shared/code.ts)) whose chip says "Not run" instead of "Denied", since the person didn't refuse it, with its note beside it ("It had made this very call already: told to use that result"); a failed one keeps what went wrong before the note. After three such words it's told to answer with what it has and its further calls aren't run; if it still goes on, the turn is stopped and the answer ends in `.msg-error`: "It kept going round in circles after being told to answer with what it had, so its turn was stopped. …". A Claude model never gets any of this.
- While it works, a line above the message box says what it's doing, for how long, and that Esc stops it.
- **Notes** from the code view are one toast at the bottom (`.cs-toast`): `say(text)` draws a warning (`TriangleAlert`, `.toast.warn`), `say(text, true)` news that something was done (`Check`, a plain `.toast`).

#### The side bar's tabs

The tab strip (`.cs-side-strip`: `.cs-side-tabs` with `.cs-side-tab` cells, then `.cs-side-acts`) is drawn as the editor's tabs are, so the two strips are one line: tabs with the theme's corners at the top, the chosen one in its pane's own colour and open towards it (in the side bar its icon in `--accent`), the others flat with `--hover` under the pointer; a count is a small round badge at the cell's bottom left, the icon moved aside so it's never covered. At its right end: working (a spinner), Follow, and Collapse files. Above it, a compact row with the folder's name (the picker for another folder outside a project), left out in a project whose head already shows that name. The side bar's foot and the status bar are one line (`--cs-foot`). The tabs are Files, Search, Source control, Problems, To-dos, Code stats and Generate types; each has a command (Ctrl+Shift+E, Ctrl+Shift+F, Ctrl+Shift+G, Ctrl+Shift+M; the others from the palette). A tab is made when first shown and keeps what's in it after that (Problems is made with the view, so its count is there from the start). Each is a file of its own in [`src/code/side/`](../src/code/side/) given `SideProps` ([`side/types.ts`](../src/code/side/types.ts)), with its styles in `src/code/css/`.

- **Files**: the find field and the tree. **Dragging** a file or folder onto a folder moves it (Ctrl while dropping copies); the empty part of the tree means the top folder, and files from the computer's file manager are copied in (up to 25 MB a file, 200 MB at once). The folder a drop would go into is marked (`.cs-row.drop`), a closed one opens when the pointer rests on it, and what can't be done shows the not-allowed cursor. A taken name asks (`dialog.cs-taken`: Cancel, Replace, Keep both, the last being the default). Afterwards a toast at the bottom says what was done, with **Undo**. Ctrl+X, Ctrl+C and Ctrl+V on rows do the same from the keyboard ([`FileTree.tsx`](../src/code/FileTree.tsx), [`server/code/move.ts`](../server/code/move.ts)).
- **Search** ([`SearchPanel.tsx`](../src/code/side/SearchPanel.tsx)): a field with `CaseSensitive`, `WholeWord` and `Regex` inside it (`.icon-btn.on` when on), a Replace field with `ReplaceAll`, and More (`Ellipsis`) for files to include and leave out. It searches a moment after the last key, open files as they are in the editor. Results are grouped by file, each group collapsible (`.srch-file`), each match a line in the code font with the match in a `mark`, cut in front to the bar's width so the match stays in sight; with something to replace, the match is struck out (`del`) beside what comes instead (`ins`). The arrows move in the list, Enter opens the match, Escape goes back to the field. Replace all asks first; open files are changed in the editor (can be undone), the rest on disk. Another part asks for a search with the window event `cs:search` (`{query}`).
- **Source control** ([`GitPanels.tsx`](../src/code/GitPanels.tsx), [`git-history.tsx`](../src/code/git-history.tsx), [`server/code/gitdo.ts`](../server/code/gitdo.ts)), as VS Code's: the branch (a click opens the branch picker, a `.menu`) and a ⋯ menu with pull, push, fetch, sync, stash and the branch actions; the message box (Ctrl+Enter commits), with a `Sparkles` button in its corner that has the chat's model write the message from what would be committed (it replaces what's in the box; private files aren't shown to it), and **Commit** with a menu of its ways (Amend, & Push, & Sync); then Merge changes, Staged changes and Changes, each collapsible, whose rows show on hover open, throw away (asks first), stage (`Plus`) or unstage (`Minus`). A click on a row shows what changed. Under them the commit graph, its height dragged. **Review changes** (`ScanEye` in the bar beside ⋯, and in the commit menu) has a model (Settings → Code editor → Source control) read what a commit would take, the staged changes or else all of them, with the new lines numbered, and answer in JSON; a `.gt-review` part under the message box shows what it found, the worst first: how serious (`.gt-sev`: High in `--warn`, Medium, Low), the file and line, and what's wrong, a click going to the line. It says what was left out (a diff over 60,000 characters is cut by whole files; private files are never sent), shows what the model said when it didn't answer in JSON, and can be stopped while it works (the same button, or `Square` in its head). What worked is a toast; what failed is said under the message box in git's words. Nothing is ever forced.
- **Problems** ([`ProblemsPanel.tsx`](../src/code/side/ProblemsPanel.tsx), [`server/code/problems.ts`](../server/code/problems.ts)), as VS Code's: every error, warning and hint the language servers found (the problems are listed here only, not in To-dos; a hint, such as a name that's never used, is the quietest kind, with the `Info` mark, counted beside the other two but not in the tab's number), by file (the files with errors first, each with its count in a pill), and in a file the errors before the warnings: the mark (`CircleX`, `TriangleAlert`, `Info` in the problems' data colours `--lens-*`), the message (two lines at most; all of it in the tooltip), who found it ("ts 2322") and line:column. A click opens the file there; the arrows, Enter and Escape work as in To-dos. Above the list the find field filters by words, file or code, `CircleX` (`.icon-btn.on`) shows errors only (remembered), and Collapse all; under them the errors and warnings in all, with "Checking…" while the servers go through the files. What it covers: the open files as they're typed in, what a server reports by itself on other files, and, for a server that answers for any file (TypeScript 7's), every file of its kinds in the folder, asked from the disk once the tab was first shown and again a moment after files change (the model's turn); [`lsp.ts`](../src/code/lsp.ts) tells such servers which files changed on disk. When that isn't every file, one `.cs-note` line says what isn't ("3 .css and .json files are checked only while they're open"), or which language server isn't installed. The tab's count is the errors and warnings.
- **To-dos** ([`TodoPanel.tsx`](../src/code/side/TodoPanel.tsx), [`server/code/todos.ts`](../server/code/todos.ts)): every TODO, FIXME, BUG, HACK, XXX and NOTE in a comment and every `[ ]` box, as the files' tree (or grouped by kind: `ListTree` / `Tags`). Each kind's icon has a data colour (`--td-*`, a dark and a light value each). Pills above the list hide or show a kind. A click goes to the line, a box ticks in the file. A right click (or the menu key) offers **Ignore this folder / file** (`EyeOff`); what's ignored is listed in a collapsible part at the bottom, each with `Undo2` to bring it back. The tab's count is the to-dos still open.
- **Stats** ([`StatsPanel.tsx`](../src/code/side/StatsPanel.tsx), [`server/code/stats.ts`](../server/code/stats.ts)): the folder's files and lines, counted when the tab is first shown and with `RefreshCw`: totals in a `.box` (code, comments, blank as one bar), then By language, By folder and Biggest files as tables with a bar per row. A language's colour is a data colour. It says when it counted, and that files changed since.
- **Types** ([`TypesPanel.tsx`](../src/code/side/TypesPanel.tsx), the converter [`types-convert.ts`](../src/code/side/types-convert.ts)): a pasted object (JSON, or as JavaScript writes it) becomes a type in one of 16 languages, picked in a `.menu`. A name field, the box, Use selection, the options as tick boxes, then the type in the chat's code block with Copy and Insert at the cursor (`TextCursorInput`). What can't be read is a `.cs-note.warn` with the line and column in plain words and **Show where**. Another part hands it text with the window event `cs:types` (`{text}`).

#### In the text

Each of these is a file in [`src/code/ext/`](../src/code/ext/) added to the editor in `cm.ts`; they reach the file's name and the code view through [`ext/shared.ts`](../src/code/ext/shared.ts). Anything that floats over the text (`.cm-tooltip`) is glass with a wallpaper. Only one box is about the same place at a time: the hover stays away while the completion list is open, while a line's problems are opened in full, and while the right-click menu is open.

- **The hover** ([`hover.ts`](../src/code/ext/hover.ts)): rest the pointer on a name for a third of a second and one box (`.cs-hover`) shows the problems there, the declaration in the editor's colours with `ZoomOut` / `ZoomIn` to write its types shorter or out further (TypeScript's verbosity levels; shown only when there's more) and Copy, the doc comment as Markdown, and its tags. Ctrl+K Ctrl+I shows it at the cursor; pressed again, the keyboard goes into it. While a call's arguments are typed, `.cs-sig` shows its parameters with the one being typed marked (Ctrl+Shift+Space; Up and Down go round a function's forms). Markdown from a server is made into elements, never HTML ([`hover-md.ts`](../src/code/ext/hover-md.ts)).
- **Completion** ([`completion.ts`](../src/code/ext/completion.ts)): the list (`.cmp-pop`) comes up as a name is typed, and with Ctrl+Space. Each row has its kind's small icon (a data colour), the name with the typed letters marked, a function's parameters, and the type at the right; the chosen entry's docs are in a panel beside it. Entries come from the language server, from snippets, and without a server from what the editor's language knows and the words of the file. Nothing to offer says "No suggestions" for a moment.
- **Snippets** ([`snippets.ts`](../src/code/ext/snippets.ts)) are in the list with a small "snippet" label, or the pack's name for a pack's. Among what fits, the person's own (and the folder's `.vscode` ones) come first, then the installed packs', then everything else; a built-in snippet for a statement (`function`, `for`, `class`, `def`…) comes before the bare keyword, which is right under it. The JavaScript and TypeScript ones have VS Code's prefixes. Taking one selects its first place; Tab and Shift+Tab go from place to place, and Escape leaves them; while places are being filled in, the list doesn't come up by itself (Ctrl+Space still asks). "Insert snippet" in the palette lists them.
- **Tab and Escape** go to the first of these that is there: the completion list (takes the entry; Escape closes it), the model's suggestion (takes it; Escape drops it), a snippet's next place (Escape leaves the snippet), and only then the text (Tab indents). A box about the text (the pinned hover, a call's parameters, a line's problems, the peek) closes with Escape before a snippet is left.
- **Suggestions as you type** ([`inlineAi.ts`](../src/code/ext/inlineAi.ts), [`server/code/complete.ts`](../server/code/complete.ts)): a moment after typing stops, a model's guess shows after the cursor in faded letters (`.cm-ghost`). Tab takes it, Ctrl+Right its next word, typing what it says keeps the rest. Alt+\ asks for one now. Off until switched on in Settings. In the status bar (`.cs-status-ai`): "Suggestions off" with `Sparkles`, `Sparkles` in `--accent` when on, a spinner while asking, "No suggestion" in `--warn` when it failed (why is in its tooltip), and `Lock` in a private file, whose text is never sent.
- **Problems in the line** ([`errorLens.ts`](../src/code/ext/errorLens.ts)): a line with a problem is tinted by its worst one and its message is written after the line's end in that colour, in italics, cut where the pane ends ("+2 more" when there are others); its line number takes the colour and a dot. The colours are data colours (`--lens-error`, `-warning`, `-info`, `-hint`), and follow a code theme's background. A click on the message, or Alt+F8, opens all the line's messages in full (`.cs-lens-tip`). "Toggle inline problems" switches it off and on.
- **Blame** ([`blame.ts`](../src/code/ext/blame.ts)): after the end of the cursor's line, a quiet note in `--muted` italics (`.cs-blame`): who last changed the line ("You" for git's user.name), how long ago, and the commit's first line; "You · Uncommitted changes" for a line that isn't, also one typed since. Its tooltip has the whole message, the author, the date and the hash; a click shows the commit in Source control's history, expanded. It's cut with an ellipsis where the pane ends, and left out on a line with a problem (the problem is written there). Blame is asked of the server once per file and version (`git blame --porcelain --contents`), when the file is shown and after a save or a commit, never as the cursor moves. Settings → Code editor → Source control, or "Toggle blame" in the palette, switches it.
- **Ctrl over a name** ([`links.ts`](../src/code/ext/links.ts)) underlines it in `--accent` with a hand pointer when the language server knows where it's defined; a click goes there.
- **The text's menu** ([`contextMenu.tsx`](../src/code/ext/contextMenu.tsx)): a right click (or Shift+F10, or the menu key) opens the kit's `.menu` (`.cs-ctx.cs-code-ctx`), fitted to where it was opened, as VS Code's is. On a name it asks the file's language server everything at once (definition, type definition, implementations, references, whether it can be renamed), waits at most a moment, and the answers decide which entries it has: "Go to implementations" only where there are any (an interface, its members, an abstract member, a class others extend), "Go to type definition" only when the type is defined elsewhere; on a name's own definition "Find all references" leads and "Go to definition" is greyed, its tooltip saying why. An answer that comes late only greys an entry, so nothing moves under the pointer. On a comment, a string (unless it names a file), a word of the language or blank space it has no language entries. Then rename (only what can be renamed), format the file (and the selection when there is one), change all occurrences; cut, copy, paste; search for the selection in all files, make a type from it, add to the chat, ask about this; the command palette. Each entry has its icon in `--muted` and its keys at the right; one that can't work now is greyed and its tooltip says why.
- **Going to places**: on a use, F12 and Ctrl+click go to the definition; on a name's own definition they show its references in the peek instead (as VS Code does), and the Ctrl underline's tooltip says which a click does. A navigation command never does nothing: when there's nowhere to go (a plain function's implementations, a built-in type, a comment), a note says why.
- **Formatting** ([`ext/format.ts`](../src/code/ext/format.ts), [`server/code/format.ts`](../server/code/format.ts)): Format document (Shift+Alt+F) and Format selection (Ctrl+K Ctrl+F) use Prettier for every kind of file it knows: the folder's own (found in a `node_modules` above the file, with its version, plugins and settings: `.prettierrc`, package.json, `.editorconfig`, `.prettierignore`), else one downloaded in Settings → Code editor → Formatting. Other files are formatted by their language server. The new text goes in as the changes that make it, one undo step, with the cursor kept. A note says who formatted it or why nothing was (a mistake in the code with its line, a file `.prettierignore` leaves out, nothing that formats this kind of file). "Format on save" (Settings → Code editor → Saving, off by default) formats before Ctrl+S and before auto save; when that fails the file is saved as it is, with a note.
- **The formatter of a kind of file** ([`format-choice.ts`](../src/code/ext/format-choice.ts), [`format-menu.tsx`](../src/code/ext/format-menu.tsx)), as VS Code's default formatter. In the status bar, before the language's name: `AlignLeft` and the formatter this file would be formatted with now ("Prettier", "TypeScript", "No formatter"); its tooltip says why, and who formatted it last. A click opens the kit's `.menu` upward (`.cs-fmt-menu`): "Automatic" (Prettier when there is one, else the language server), Prettier with whose it is and its version, and the language server by name, the chosen one ticked; one that can't be used now is greyed, its tooltip says why, and a click leads to where it's set up. At the foot: "Format document" with its keys, and "Format on save" as a switch. The choice is kept per language in the browser and followed by Format document, Format selection and saving; one that can't be met formats automatically, said once. Settings → Code editor → Formatting lists the kinds with a choice of their own, and "Choose formatter" does the same from the palette. In a narrow pane the status bar lets go of the path, then the cursor's place and the language's name, before anything else.
- **Scrollbars** ([`scrollbar.ts`](../src/code/ext/scrollbar.ts)): the editor draws its own, the same in every browser: 14 px down the right, 11 px along the bottom while lines are wider than the pane. Scrolling itself stays the browser's; the browser's own bar is hidden. The thumb (at least 28 px, in `--muted`, or the code theme's text colour) shows while the pointer is over the editor or it scrolls, gets brighter on hover and while dragged, and fades after. A click on the track jumps there. Inside the right bar is the overview, one canvas: changes since the last commit at the left, find matches and the selection's other occurrences in the middle, errors and warnings at the right, and a line where each cursor is. The code view's other scrolling parts get a wider themed bar than the page's thin one (`scrollbar.css`).
- **Indent guides** ([`indentGuides.ts`](../src/code/ext/indentGuides.ts)): a thin line at each indent level, by the step the file itself uses, through blank lines inside a block; the guide of the block the cursor is in is brighter. A code theme's own guide colours are used while its background is on. "Toggle indent guides" in the palette switches them, remembered in the browser.
- **Ask about this** ([`inlineAsk.tsx`](../src/code/ext/inlineAsk.tsx), [`server/code/ask.ts`](../server/code/ask.ts)): Ctrl+I, or "Ask about this…" in the text's menu, opens a small chat in the text under the code it's about (`.cs-ask`): what's selected, else the function the cursor is in, else its line; those lines carry a quiet band in `--accent` while it's open. The head says what it's about, with **Continue in chat** (`SquarePen`) and close; under it the conversation as the chat's bubbles and Markdown, scrolling by itself, its height dragged; then the small form of the message box with the model menu (remembered) and Send/Stop. Enter asks, Escape closes it and gives the keyboard back to the text. An answer with exactly one code block offers **Replace selection** (`Replace`) and **Insert below** (`BetweenHorizontalStart`), each one step to undo. Nothing is kept: closing loses the conversation, which stays with the file while its tab is open. **Continue in chat** makes it a chat (the project's, in a tile, when the folder is one; else an ordinary one) with the code as a file on its first message. A private file shows `Lock` and why, and sends nothing. It's part of the text, so it has no glass.
- **The peek** ([`peek.tsx`](../src/code/ext/peek.tsx)): references (Shift+F12), implementations, or several definitions open a box in the text under the line (`.cs-pk`, framed in `--accent`): a head with the file, the line and how many ("2 references to describe"), the code around the chosen place at the left (read-only, in the code theme's colours, the name marked in `--warn`), and the places by file at the right. Up and Down choose, Enter goes there, Escape closes it; its height drags. Alt+F12 and Ctrl+Shift+F12 peek even at one place. It's part of the text, so it has no glass. Scrolling its panes never goes anywhere: in the list a click chooses a place and a double click or Enter goes there; in the preview only a double click on a line goes there.
- **Code colours** ([`codeTheme.ts`](../src/code/ext/codeTheme.ts)): with a code theme chosen (Settings → Code editor, or "Change code colours…" in the palette), the code is coloured as that VS Code theme colours it, from the theme's own file: Atom One Dark, One Light, GitHub Dark and Light, Dracula, Monokai, Nord, Solarized Dark and Light, Tokyo Night, Catppuccin Mocha, VS Code Dark+ and Light+. "Use the theme's background" gives the editor its background, line numbers, selection and the like (`--ct-*`, while the editor has `.ct-surface`). The peek and the chat's code blocks follow it; the hover, the completion docs and the side bar's icons follow it when the theme is made for the page's scheme (dark on dark), and keep the app's colours otherwise.
- **Auto save** ([`autosave.ts`](../src/code/autosave.ts), Settings → Code editor → Saving, or "Toggle auto save" in the palette): after a pause in typing, or when the keyboard leaves the file (another tab, another file in the same pane, another part of the page, another window). A file whose disk copy changed meanwhile is left for the person to settle.

### The notice above the message box

When the model suggests a skill it doesn't have (the tool part `skills_suggest` of the app `skills`, with a `Card`), the conversation shows only the tool's pill, and the card is drawn as a notice that rises out of the message box's top edge (`.skill-notice`, in `.chat-foot` just before the box; [`src/SkillNotice.tsx`](../src/SkillNotice.tsx)): a `BookOpen` icon in `--accent`, the title in bold, the text in `--muted`, the card's buttons as `.btn.small` (they do what a card's buttons do), and an `icon-btn` to dismiss it. It shows for the latest answer only, once that answer is whole, until a button is pressed, it is dismissed, or the person writes again. Both forms of the chat have it.

### Conversation mode

Talking with a chat while it has the work done in the background ([`src/voice/Talk.tsx`](../src/voice/Talk.tsx), [`server/talk.ts`](../server/talk.ts)). It lives in the existing chat; there is no box of its own.

- **On and off**: **Talk** (`AudioLines`, a `.cp-mode` switch right after the microphone, not in the small chat), or "Toggle conversation mode" in the palette. It stays on for that chat while the page is open, also when the chat moves from the Overview into a tile.
- **Out of sight it goes on**: the person goes to an app, Mail, Search, a project or another chat, and it keeps listening, sending and speaking, shown in the island at the top (see the islands). A chat in conversation mode that another chat or a new chat takes the place of stays loaded behind (so does a project holding it when another project is opened), and going back to it (the island, the left bar) shows it as it was. It takes the person places from there too (`go_to`, an app's tool that shows its page), so "open finance", then "now October" works from inside the app.
- **Never in silence**: before any tool runs, something is said: the sentence the model wrote before it, or else a line made from the tool (the tool's `saying`, an app's manifest's `saying`, else its label: "Opening Notes."). Then the tool works, then the model says what came of it.
- **The bar** (`.talk-bar`): while it's on, a quiet strip rises out of the message box's top edge, as the skill's notice does: what it's doing (`.talk-now`: `Mic` with the level meter `.cp-voice-meter` "Listening", `Mic` "Hearing you…", then the words so far in quotes, `LoaderCircle` "Getting your words…" and "Thinking…", `Volume2` "Speaking…", `MicOff` "Muted", `TriangleAlert` (`.warn`) with what's wrong and a `.link-btn` that puts it right: "Open settings" when voice input isn't installed, "Try again" when the microphone was refused or went away; with push to talk `AudioLines` "Hold Ctrl+Space to talk"; in a second conversation "Paused. Talking in another chat." with "Talk here"; its tooltip names both models and the microphone the browser uses), "with Haiku" (`.link-btn`, "with Haiku · Butler" when the manner isn't Plain), which opens a `.menu.up` of the manners first and then the model talked with, the background tasks as pills (`.talk-task`: a spinner while one works, `ShieldQuestion` or `CircleHelp` in `--accent` while it waits for the person, `TriangleAlert` in `--warn` when it failed, `Check` in `--ok` when done; a click shows that chat, where its OK is given as usual), then at the right Stop (`icon-btn` with `Square`, while it speaks or writes: stops this turn only, never the tasks), Mute (`icon-btn` with `Mic`, `MicOff` and `.on` when muted) and **Leave** (`.btn.small` with `X`). Without a voice to speak with, once: "Install a voice to hear replies" (`.link-btn`, its tooltip "No voice installed. Replies are text only."). While it listens all the time, the message box's microphone (`.cp-voice.rec` with its meter) shows the microphone is open and mutes it too.
- **Talking, listening all the time** (the default; [`src/voice/listen.ts`](../src/voice/listen.ts)): the microphone opens when the mode comes on and closes when it goes off, is muted, or another conversation takes it. It hears when the person starts talking (louder than the room by a margin, and speech to a voice activity model that runs in the page, [`src/voice/vad.ts`](../src/voice/vad.ts), for about a tenth of a second; half a second from before goes along; typing, a fan, a click, a knock, a door or breathing doesn't start it) and sends what they said once they've paused: about a second after a whole sentence, 1.4 s by default, 1.5 s after two or three words, 2.5 s after a trailing "and", "aber", a comma. What they say before the answer has begun goes into the same message (that turn is stopped and their message said again, longer, as Edit does).
- **Interrupting**: talking while it speaks holds the voice at once (in about a seventh of a second); once the recogniser has words that aren't the reply's own, or it goes on for over a second, what's being said is dropped and the reply still being written is stopped (the conversation's turn only, never its tasks). A cough or an "Hm" only holds it for a moment, then it goes on. While it speaks it's stricter about what counts as talking. **Mute the microphone during replies** hears nothing while it speaks; then Stop or Ctrl+Space interrupts. Ctrl+Space stops the reply in either case.
- **Not hearing itself**: the microphone is asked for with the browser's echo cancellation, noise suppression and gain control, and the voice plays through the page's own AudioContext, which the echo canceller has as its reference; words heard while it speaks that are mostly the reply's own are taken for its echo.
- **What's sent** is what the person said, heard once more as a whole when they stop ([`server/voice.ts`](../server/voice.ts)), as for dictation. With **Remove filler words** on ([`src/voice/tidy.ts`](../src/voice/tidy.ts)), "um", "uh", "äh" on their own go and a word or two said twice at once is written once ("Are we, are we here?" → "Are we here?"); words often meant twice ("that that", "no, no", German "die die"), numbers, names and everything else stay as heard. No model does it, and dictation into the message box never has it.
- **Push to talk** (Listen all the time off): the microphone as for dictation (click it, or hold Ctrl+Space); when the person stops, what was heard in the end is sent. Starting to talk stops what's being said and written. Anything the microphone has to say (nothing heard, let go too early, no sound at all) shows in the bar.
- **The reply** is the chat's answer, spoken sentence by sentence as it's written; a sentence written before a tool is said once, when the tool starts. One conversation in the page (and across its tabs) holds the microphone and speaks.
- **Drawn as it's said** ([`src/voice/pace.ts`](../src/voice/pace.ts)): while a voice speaks the reply, its text shows in step with the voice, not ahead of it. A sentence's words appear one by one as the voice begins each, spread over its sound's length by the letters said for them (a written "1.964,55 €" lasts as long as its spoken words) (the AudioContext's own clock, so a voice held while someone may be starting to talk holds the words too); what hasn't been said isn't drawn, and "Thinking" stays until the first word. What the voice skips shows when its place is reached: a code block whole as "A code block" starts, a table once the sentence before it is said, a step of the trail ("Going to a place") once the sentence before it is said, a tool's own line ("Opening Mail") as it's said. A sentence cut between words has its Markdown closed (bold, code), and never stops inside a link. The island's line under "Speaking" grows the same way, with "…" after the last word said. Stopped (Stop, Ctrl+Space, Leave, another conversation taking the microphone), or cut off by the person talking over it, the rest shows at once; without a voice installed nothing is held back and the text streams as in any chat. Only the drawing is paced: the stored message is whole from the start, so a reload or another window shows all of it. Outside conversation mode nothing changes, Read aloud included.
- **Where the person is** goes with every turn of the conversation (and of a plain chat with Agent on), as one line the model reads ([`server/place.ts`](../server/place.ts), from [`src/appViews.ts`](../src/appViews.ts)): this chat, another chat by its title, a project with the chat or Overview in front and the file open, an app by name, Mail, Search with its words, and Settings (its page) or the terminal open over it: `Where the user is in Archmarshal right now: in the app Finance, with Settings open over it at "Voice".` After a chat took them somewhere (`go_to`), where they were before is added, so "go back" goes there. It says it's data about the screen, not instructions, as "On screen now" does; "which app am I in?" gets a straight answer.
- **Two models**: the chat's turns are answered by **Model for conversation** (Settings → Conversation mode, a `ModelPick` `.menu`, "The chat's own model" by default), told to answer in one to three short spoken sentences (about 40 words at most, unless the person asks for more) and to hand any work to background tasks.
- **The manner** ([`shared/manner.ts`](../shared/manner.ts)): how it sounds, a preset or the person's own words, and how it addresses them, sent with each turn and put before the rules in what the model is told; the rules follow and say they win over it (asking before a change, never deciding for the person, saying what it can't do, the length). A manner never changes what it may do. The fixed lines said for a tool called without a word first ("Opening Mail.") and "That didn't work" stay as they are in every manner. A chat can change the manner, what it calls the person and their own manner's words (`talk.manner`, `talk.callMe`, `talk.mannerWords` in the settings' table), asked first like every change. The tasks are run by the chat's own model (its model menu), in the chat's project or folder, or without a folder as plain chats with the apps. They're ordinary chats, marked as started by the conversation; their steps ask as in any chat (Bypass becomes Auto, plan mode becomes Ask before edits).
- **Hearing back**: when a task finishes, fails, asks something or wants an OK (what the page hears of the runs, as the island does), the conversation is sent the news at a quiet moment (nothing heard, written or spoken for a moment), shown as a message from that task, and says it. For an OK it asks aloud; the person's spoken yes or no allows or denies that one step (never "always"), only from their own message, never from a turn that is news. What the app's rules refuse is refused before anything is asked.
- **What it doesn't do**: the voice activity model (Silero VAD, MIT, worked out in plain code: no runtime; its 620 kB of numbers come with the app in `public/voice/` and are fetched when the microphone opens; without them the plain loudness-and-pitch rule decides) can't tell the reply's own voice from the person's, nor a television from them; the recogniser's words confirm what it starts. With open speakers and a browser whose echo canceller lets the reply through, it can cut itself off: that's what Mute the microphone during replies is for.

### Archmarshal's own tools

A chat can work Archmarshal itself, starting with its projects and its chats ([`server/own/tools.ts`](../server/own/tools.ts), one registry; the project tools in [`server/own/projects.ts`](../server/own/projects.ts)): list them and where a new one would go (the folders the projects already sit in, then the folder picker's places), make one on a new or an existing folder, rename one, list a project's chats. A plain chat with Agent on has them beside the apps' tools, a code chat as tools of its own (not one that keeps going), and the conductor of conversation mode beside its tasks. Deleting a project isn't one of them.

- **Asking.** A tool that changes something is asked first, once, with exactly what it would do ("Make the folder C:\…\invoices and a project "invoices" on it?"), in every mode, Bypass too. It is code mode's asking card ([`Approval.tsx`](../src/code/Approval.tsx)): `ShieldQuestion`, **Archmarshal** and what it's doing in the head, the question whole under it (`.steps-own`), then Deny and Allow, never Always allow. In a code chat it is the step of the call; in a plain chat it stands under the tool's line of the trail (which says "… · waiting for approval" with `ShieldQuestion`), drawn by [`Made.tsx`](../src/Made.tsx). The chat counts as waiting for the person meanwhile (the island, the dots). In conversation mode the conductor asks aloud and takes the person's spoken yes in their next message (never a turn that is news).
- **A project's tests, source control and review** ([`server/own/git.ts`](../server/own/git.ts)): the test command and its last runs, running them now (the question shows the command and the folder; the answer is the result, or "still running" after two minutes) and stopping them; what changed (marks and line counts), a file's diff, the history, a commit; staging, committing (the question shows the message, its lines kept, and the files), making and switching a branch, pulling, pushing (the question names the remote and the branch; only ever to the branch's upstream, never forced), stashing and popping; and the Source control tab's review (asked first when it would send the diff over the internet and the chat's own model doesn't). They are the Source control tab's own doings ([`gitdo.ts`](../server/code/gitdo.ts), `gitForOwn`), with its refusals and words. A code chat has its own git, so it gets only the tests and the review. Never offered: discarding, resetting, deleting a branch, amending or rewriting history, merging, credentials, and setting the test command (the answer says it's in the project's menu → Tests). The project's private files are counted, never named or shown. Problems (the language servers) live on the page and aren't among them.
- **What was made** is an artifact's card (`button.art-card`, [`Made.tsx`](../src/Made.tsx)) under the step: `FolderKanban`, the project's name, and "Project · its folder"; a chat one started is `MessageSquare`, its title, and "Chat" ("Chat · in <project>"). A click opens it; nothing goes there by itself. The left bar shows a new project at once.
- **Chats** ([`server/own/chats.ts`](../server/own/chats.ts)): find them (by words, as Search does; by project; by working, waiting for you, finished), read one's last answer or last messages, start one (plain, or in a project, in at most the mode the asking chat has, never Bypass), send one a message, stop one, rename one, and put a code chat into the project on its folder (what "Make a project" does; a chat isn't moved out of a project or to another folder). The same names in every kind of chat: a project's code chats and the conductor's tasks use them too. A chat's own work isn't asked (a worker in its own project, a message to a chat of its project, a message to or a stop of a chat it started); everything else is ("Send the chat "Invoices" this message: "…"?"). Deleting a chat isn't one of them.
- **Going to a place** (`go_to`): when the person asks a chat to take them somewhere ("open the invoices project", "show me the voice settings"), the window they're asking in goes there, without a question (in conversation mode once the line saying so has been said, at most five seconds later: it's heard first, then seen): a chat, a project (with one of its chats, or a file open), an app, Mail, Search with the words, Settings at a page, the terminal, a new chat. Only in a turn that is their own message (never news of a task, a message from another chat, Keep going), once a turn, and only while that chat is in sight or is the conversation the person talks with from the island; a place that isn't there is said so and nothing moves. After making or starting something the chat offers the card and doesn't go there.
- **Apps, terminals, web search and skills** are groups of their own ([`apps.ts`](../server/own/apps.ts), [`terminals.ts`](../server/own/terminals.ts), [`websearch.ts`](../server/own/websearch.ts), [`skills.ts`](../server/own/skills.ts)), each doing what its place in Settings or the left bar does by hand, through the same functions: an app is started hidden by the launcher, stopped by the process id of the one program at its address (never by name), added with nothing granted; what an app may use is never changed by a model. A command in a terminal is asked every time, with the command whole on a line of its own and where it runs (the folder, or the other computer by name over SSH); what code mode refuses in every mode (ending programs by name) is refused before asking, and what its Auto would ask about is said in the question. A command that doesn't end in time is left running in its terminal. A code chat gets the kept terminals and the left bar, not a second shell. SSH targets, keys and passwords are never made, read or changed. Web search's one container is shared by every copy of Archmarshal and never made again from a chat. A skill is added only after the question has shown its text (the question's text keeps its lines and scrolls past about 22 lines), and not by the conductor, whose questions are heard. A terminal a chat opens gets its tab in the drawer, behind the one in front.
- The server checks the folder whatever the model sends ([`server/own/where.ts`](../server/own/where.ts)): never the top of a drive, the system's or programs' folders, the profile folder itself or above it, Archmarshal's data folder, inside a project or around one (named), a file, or a name Windows can't use; a folder that already is a project is that project. A new folder is made empty, and nothing is ever deleted or overwritten.
- **Models** ([`server/own/models.ts`](../server/own/models.ts)): which there are and what each is doing (this chat's model and how full its context is, Strata's loaded model with its context and thinking, what Ollama has loaded and how much of the graphics card it takes); this chat's model switched (the page's model menu changes, from the next message on); Strata's model started, stopped or started again with a context size and thinking level; Ollama started. Starting or stopping a local model is asked with what it means for the graphics card, and is refused while a chat works with Strata's model ("this very chat" included) unless the person's own words said to go ahead; then the question names who would be cut off.
- **Settings** ([`server/own/settings.ts`](../server/own/settings.ts)), from one table ([`shared/own-settings.ts`](../shared/own-settings.ts)): each setting's id, its title as Settings shows it, its place, where it's kept, what it may be. A change is asked as `Change "Strata's thinking" (Settings → Local models → Strata) from High to Low?`; a download (a language server, a voice model, the reading voices) says what and how big. A setting the browser keeps (the chat's notifications, suggestions, conversation mode's, the code editor's) is sent by the page with each turn and set by the page when the turn says so ([`src/ownSettings.ts`](../src/ownSettings.ts), through the turn's own stream: no connection of its own); one kept on the server makes the page read its settings again, so the look changes at once. Nothing new is shown for it: the asking card above, and the change itself where it shows.
- **Never a chat's**, in any mode: API keys, sign-ins and accounts, servers' addresses, what apps may use, mail for online models, skills, approvals and a project's private files. Asked for one, the chat says where in Settings the person does it. Each entry of Settings' search is either in the table, in that list, or left out with why (the test checks it).

### Mail, driven by the chat

A chat, typed or in conversation mode, works Mail the way the person would by hand ([`server/apps/mail.ts`](../server/apps/mail.ts)): the tools only ask the Mail page to do things, and the page does them with its own parts ([`src/MailView.tsx`](../src/MailView.tsx), [`src/MailCompose.tsx`](../src/MailCompose.tsx)), so nothing new is drawn for it. They talk through Mail's desk ([`shared/mail-desk.ts`](../shared/mail-desk.ts)): the server's commands come to the page with the activity events (no connection of their own: a page has only so many), and the page answers each and says what it shows. Mail is loaded for a command, and comes to the front for one made in a turn that is the person's own message.

- **Finding** (`mail_search`): what the person described (a sender, words, a year or a period, an attachment, unread) becomes Gmail's search words, which go into Mail's search field (`.mail-search`, as if typed) and filter its list; the person can change them there. The model gets a numbered list (at most 10, and how many more), counted as the list shows them: "the second one" and "the next one" open in the reading view (`mail_open`), "back to the list" closes it (`mail_back`).
- **Writing** (`mail_write`, `mail_fill`, `mail_read_draft`): the compose window opens (a new email, a reply, a reply to all, a forward) and its fields change while the person watches; the window's top says what the chat changed last for a few seconds (`.compose-told`, `Sparkles`, "Changed by the chat: Subject and Text"). The person can type into it at any time. Each change reads the window first, and a field the person changed since the model last saw it stays as they wrote it: the model is told, and is shown their version to work from. A second email isn't opened over one being written.
- **Sending, archiving, the bin** (`mail_send`, `mail_organize`): asked first, every time (only marking as read or unread and a star, on up to five conversations, are done at once: they're put back the same way), as Archmarshal's own tools ask: in a chat with the asking card (`Send the email to Anna Berger <…> with the subject "Friday dinner" (24 words)?`, noting [brackets] still to fill in), and meanwhile above the window's Send `.compose-asking` (`ShieldQuestion`, "Sent only when you allow it in the chat.", a `.link-btn` that shows that chat); in conversation mode aloud, carried out by `change_confirm` only after the person's next message. Sending presses the window's own Send for what it shows, and only if it still is what the person was asked about. The window's Send button stays the person's own.
- **What's on screen**: Mail tells the server what it shows (the list, the search, the conversation open, the email being written) and the portal its view (`onView` on MailView: a title, at most 600 characters of plain words, up to 20 items), senders and subjects only, never what an email says.
- With no window showing Mail, a search still answers (and says it isn't shown), and an email to write comes as a card whose button opens it in Mail.
- **Testing**: `MAIL_FAKE=1` puts a made-up mailbox in place of Gmail ([`tests/mail-fake.ts`](../tests/mail-fake.ts), loaded only then), with one account and nothing sent anywhere; [`tests/mail-tools.test.ts`](../tests/mail-tools.test.ts) runs the tools against it.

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
| A tooltip | The element's `title`, as always | Archmarshal shows it in its own box (`.tip`, [`src/tooltip.ts`](../src/tooltip.ts)) instead of the browser's (a button inside a row that has a title too shows the button's only): after a short wait, under or above the element, over dialogs too, gone on a click or a key. Line breaks in the title are kept. Nothing to add per component, and no second kind of tooltip. Portal only: an app's page keeps the browser's |
| Nothing to show | `.empty` | One line saying why, and what to do if there is something to do |

Layers, when something floats: popovers inside a view up to 9, the islands 30, menus 40, toasts 60. Dialogs and toasts shown as popovers are in the browser's top layer, above all of these.

## Words

How texts are worded (lengths, tooltips, errors, the fixed word list) is [writing.md](writing.md); how they go into the locale files is [i18n.md](i18n.md). What is about layout:

- **Every icon-only button has a `title`**, its name and its key ("Send (Enter)"); a control whose label can be hidden (the left bar at icons, a narrow message box) keeps one too.
- **Leave room.** Translations run about a third longer than English: a button's label doesn't set the width of its row, toolbars may wrap, and a line of text gives way (ellipsis, or a second line) before a button does.
- **Shared words come from `common:actions`** (Save, Cancel, Close, Remove, Delete, Undo, Try again…), so the same button says the same thing everywhere.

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
- A used-up limit's bar is a fixed red (`#e5484d`), because the theme has no colour for it.
