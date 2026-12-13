# Writing the interface

How Archmarshal and its apps word what's on screen. Use it for every new text and for rewriting old ones. When this guide and the "Words" section of [ui.md](ui.md) disagree, this guide wins.

## The voice

- **Plain and short.** Say what a control does in the fewest everyday words. Leave out how it works inside.
- **Calm.** No exclamation marks, no jokes, no "please", no "sorry", no "just", "simply" or "easy".
- **Direct.** Talk to the person as "you". Name the thing you mean, not "it". Use contractions (isn't, can't, you'll).
- **Standard words.** Use the words other desktop apps use: Remove, Delete, Download, Install, Collapse, Automatically, Pixels. Don't make up gentle or quaint ones ("take away", "fold", "by itself", "dots").
- **One thought per text.** If you need a colon, a semicolon or brackets to fit in a second thought, cut the second thought or move it somewhere else.

The test: read it aloud as if you were helping someone at their desk. If you wouldn't say it, rewrite it. If you could say it with fewer words, rewrite it.

## Rules by kind of text

Word limits are maximums, not targets. A `{{variable}}` counts as one word.

### Labels: fields, settings, section headings (1 to 4 words)

A noun phrase in sentence case, no end punctuation, no colon. A checkbox label says what's on when it's ticked.

| Now | Rewrite |
| --- | --- |
| Start Ollama by itself when it isn't running | Start Ollama automatically |
| Helpers at once for a model on this computer | Parallel helpers for local models |
| Ollama's address (another computer, or another port) | Ollama address |
| Tidy what I say | Remove filler words |

### Buttons and menu items (1 to 3 words)

Start with a verb. Name the object when the verb alone is unclear ("Download Kokoro", not "Download"). End with "…" only when the command needs more input before it acts ("Another folder…"). Use the same verb for the same action everywhere (see Words to use).

| Now | Rewrite |
| --- | --- |
| Get and run | Download and run |
| Make your own from it | Customize |
| Put it in the message | Insert as text |
| Set up Google, step by step | Set up Google |

### Placeholders (1 to 3 words)

A placeholder is not a label and not an instruction: it disappears as soon as someone types. Put a short noun ("Message", "Search mail") or an example of the format ("http://127.0.0.1:11434"). No "e.g.", no trailing "…", no sentences. Anything the person needs to know goes in the label or a helper line.

| Now | Rewrite |
| --- | --- |
| Message Archmarshal… | Message |
| Write the next message: it's picked up as soon as it can be… | Message |
| What should be built? Say it roughly; it works out the rest | Describe what to build |
| e.g. Answer in German. I live in Dresden, so trips start there unless I say otherwise. | Answer in German. I live in Dresden. |

### Tooltips (icon buttons: 1 to 5 words; others: one sentence, at most 12 words)

An icon-only button's tooltip is its name, a verb phrase, plus the key in brackets if it has one: "Send (Enter)". A control with a visible label gets no tooltip unless the label can be hidden (narrow sidebar, small message box) or there's a consequence the person can't see. Never start with "Click to". Never repeat the label and then explain it after a colon. No end period for a phrase; a period only when the tooltip is a full sentence.

| Now | Rewrite |
| --- | --- |
| Mute: the microphone closes (the browser's recording sign goes off) and nothing is heard until you unmute. Conversation mode stays on. | Mute |
| Stop what it's doing. It goes on with your next waiting message, if there is one. | Stop (Esc) |
| New project: pick its folder. A project is a folder with several chats that can work at the same time. | New project |
| Fold the files away (they stay a click away) | Collapse files |

### Helper lines under a field or setting (one sentence, at most 15 words)

Only when it says something the label can't: an effect that isn't obvious, a limit, a cost or a privacy fact. Never restate the label. Never describe both the on and the off state; describe what happens when it's on. If you can't think of a useful line, leave it out.

| Now | Rewrite |
| --- | --- |
| “Um, what what do you think” is sent as “What do you think”. | (delete: the label "Remove filler words" says it) |
| Talk whenever you like; talking over a reply stops it. What you say is turned into text on this computer. | Speech is turned into text on this computer. |
| A reload stays where it was, and a link to a chat, a project or an app opens that. | (delete) |
| Used when a model is next started. | Applies the next time a model starts. |

### Settings place descriptions and leads (one sentence, at most 12 words)

A settings place's `about` (its tooltip in the left bar) and the `p.lead` at the top say what the place is for, not everything it contains. Longer explanations go in a `details.fold` with a question as its summary ("What is SearXNG?").

| Now | Rewrite |
| --- | --- |
| Speaking instead of typing (Parakeet or Whisper), and answers read aloud (Supertonic): each a download. | Voice input and reading answers aloud. |
| Talking with a chat while it has the work done in the background: the model you talk with, and listening on by itself. | Talk with a chat and hear its replies. |
| When files are saved, the code's colours, suggestions from a model as you type, and snippets. | Saving, colours, suggestions and snippets. |

### Empty states (one sentence, at most 12 words, plus a button if there's something to do)

Say what will show here, or what to do to fill it. Don't explain the feature.

| Now | Rewrite |
| --- | --- |
| No chat in this project yet. Say above what should be done, and the first one starts. Several can work here at the same time, each in its own tab. | No chats yet. Describe a task above to start one. |
| Nothing opened yet. The chats you open come here, the last one first, so you can go back to them. | Chats you open show up here. |
| Nothing by that name. | No matching settings |

### Errors (at most 2 sentences, 20 words)

First what failed, starting "Couldn't …" or naming the problem; then what to do. The technical reason from the server goes last as `{{error}}`, never in the middle. Don't blame the person, don't apologise, don't guess a cause you don't know.

| Now | Rewrite |
| --- | --- |
| It couldn't be made a project: {error} | Couldn't make a project. {{error}} |
| Not saved: the server didn't answer. | Couldn't save. The server isn't responding. |
| No model is picked for this chat: pick one in the message box, then say it again. | Pick a model first, then say it again. |
| Not added: the pasted text is longer than 300,000 characters. Paste a part of it, or attach it as a file in pieces. | Text too long to paste. The limit is 300,000 characters. |

### Confirmations (a question of at most 8 words, plus one sentence of consequence)

Only before something can't be undone, costs money or sends something. The question names the thing; the second sentence says what's lost. Prefer doing the action and offering Undo.

| Now | Rewrite |
| --- | --- |
| Take {id} away? Its files go from the disk and its settings with them, and the model running now is stopped first. The files other models use stay. | Delete {{model}}? Its files and settings are removed. The running model stops first. |
| Discard this email? It's taken out of Drafts too. | Discard this email? It's also deleted from Drafts. |
| Remove the sign-in ID? The connected accounts are forgotten too. | Remove the sign-in ID? Connected accounts are removed too. |

### Status and progress (at most 5 words)

Work under way is a present participle with "…": "Saving…", "Downloading Kokoro…". A state is one or two words in sentence case: "Running", "Not running", "Signed out". No explanations after a colon; put the remedy in a button beside it.

| Now | Rewrite |
| --- | --- |
| Listening… let go or click the microphone when you're done | Listening… |
| Unused long enough: it stops within half a minute. | Stopping soon |
| Not running · in the model menu, where picking it starts it | Not running |
| not looked yet | Not checked |

### Toasts and notes (at most 8 words)

Past tense for something done: "Saved", "Renamed", "Auto save on". Add Undo when it can be undone. A warning toast follows the error rules.

| Now | Rewrite |
| --- | --- |
| Files are now saved by themselves, 1 s after you stop typing. | Auto save on |
| Blame is off: the cursor's line no longer says who last changed it. | Blame off |
| Told. It gets this with its next round. | Sent. It reads this next round. |
| The project set to open first isn't there anymore, so a new chat opened. | The start project was deleted. Opened a new chat. |

### Spoken lines (one sentence, at most 8 words)

What conversation mode says aloud before a tool (`saying`) or on its own. Natural speech, a full sentence with a period, present tense, no symbols or names of buttons.

| Now | Rewrite |
| --- | --- |
| Let me check it before it goes. | Checking it before it goes. |
| That didn't work. The reason is in the chat. | That didn't work. Details are in the chat. |

## Delete or replace on sight

1. **Label, colon, explanation.** "Mute: the microphone closes…", "Code: let the model work in a folder…". Keep the part before the colon.
2. **Brackets with an aside.** "(it stays under Chats)", "(the voice engine goes too…)", "(as it always was)". Delete. The only brackets allowed: a key in a tooltip "(Ctrl+S)", and a unit or count.
3. **Three thoughts in one line**, joined by colons, semicolons, "and" or "so". Keep the one that matters.
4. **"Click to …"** in tooltips: "Click to show it", "Click to pick another". Say the action: "Show chat", "Change folder".
5. **How it works inside.** Command lines, environment variables, licence names, measurements, other programs' internals: "Strata's plan (strata launch … --plan) says nothing of…", "(Ollama: OLLAMA_NUM_PARALLEL)", "Misaki's dictionaries (Apache 2.0)", "about a quarter fewer, measured here". Delete, or move into a fold for those who ask.
6. **On and off in one text.** "Off: … On: …". Describe the on state in the label; drop the off state.
7. **"By itself", "by themselves"** → "automatically", or drop it.
8. **Quaint words** → standard ones: "take away" → Remove/Delete, "fold" → Collapse, "unfold" → Expand, "get" → Download, "throw away" → Discard, "looked at again" → Checked, "dots" → pixels, "anew" → again, "said" → shown, "switched on" → on.
9. **"It" with nothing to point to.** "Start it", "It's working in this folder…", "with what it says". Name the chat, the model, the file.
10. **Settings paths in sentences.** "install a voice under Settings → Voice". Use a button ("Open settings") or a short "Install a voice in Settings".
11. **Selling the feature.** "Talk with this chat as with a person", "free, private, no account". Say what it does.
12. **"e.g." and "…" in examples**, and examples longer than the field.
13. **Text that restates the label** right under or over it. Delete.
14. **Uppercase for emphasis, Title Case, exclamation marks, emoji.** Sentence case only.

## Words to use

| Use | Not | Meaning |
| --- | --- | --- |
| Delete | take away, throw away | Gone for good |
| Remove | take away, forget | Out of this list or app; still exists elsewhere |
| Discard | throw away, drop | Unsaved changes or a draft |
| Download, Install | get, fetch | Download: a file. Install: a program or model that will run |
| Collapse, Expand | fold, unfold | Panels, lists, the sidebar |
| On, Off; Turn on, Turn off | switched on, by itself | Settings and modes |
| Start, Stop, Restart | run again, start anew | Programs and models |
| Local model | model on this computer | Models running on the person's machine |
| Online model | model over the internet | Models on someone else's server |
| Sign in, Sign out | log in | Accounts |

## Never shorten these away

Shorten the words, keep the fact. Every one of these needs to be visible (a helper line or the confirmation), not only in a tooltip.

- **What leaves the computer and to whom.** "A key stays on this computer and is only sent to its own service." "Let online models read mail." "Show pictures. The sender can see you opened the email."
- **Cost.** "Pay per use." "Counts against your Claude plan."
- **What can't be undone and what's lost.** "Discard unsaved changes to {{file}}?" "Changing the client signs out all connected accounts." "Don't amend a commit you've already pushed."
- **What gets cut off or stopped.** "Rebuilding restarts Archmarshal and stops {{count}} working chats." "Starting this stops the model Strata is running."
- **Safety and trust.** "Nothing is asked. Use it in a folder under git." (Bypass permissions) "Only give keys to apps you trust."
- **Waits longer than a few seconds**, with the time: "Restarting takes about 20 seconds."

## Writing for translation

All user-facing text will move into i18next. Write it so it can be translated without seeing the code.

- **One whole sentence per key.** Never build a sentence from pieces in code: not `` `${label} mode: ${tip} Shift+Tab switches.` ``, not `{installed ? "Downloaded" : "A download of"} {size}`, not `` `Download ${name.split(" ")[0]}` ``. Write each variant as its own key.
- **Variables as `{{name}}`** with a name that says what it is: `Delete {{model}}?`, `{{size}} MB`, `Stops at {{time}} if idle`. Never put a translated word into a variable (`The {{what}} {{which}} isn't there` with `what` = "project" breaks every language with gender or case). Write two keys instead.
- **Plurals through `_one` and `_other`** with `count`: `chatCount_one: "{{count}} chat"`, `chatCount_other: "{{count}} chats"`. Never `chat${n === 1 ? "" : "s"}`. Languages add their own forms (`_few`, `_many`).
- **Markup inside a sentence** (`<b>`, `<kbd>`, a link) goes through `<Trans>` with named components: `"<kbd>Esc</kbd> to stop"`. Don't split the sentence around it.
- **No idioms or wordplay** ("a click away", "goes round in circles", "pass the time"). They don't translate.
- **No English-only word order tricks**: no text that relies on a word being both noun and verb, no sentence that ends in a variable to save a key.
- **Leave room.** German runs about a third longer than English. Labels that already fill their button will break.
- **Keep untranslated:** Archmarshal, Strata, Ollama, Parakeet, Whisper, Kokoro, Supertonic, SearXNG, Claude, Claude Code, Gemini, OpenAI, OpenRouter, Google, Gmail, Drive, GitHub, Docker, Qwen; keyboard keys (Ctrl+Shift+P, Esc, Enter, Tab) as written; file names, commands, code and addresses.
- **The server sends codes, not sentences**, for anything shown: a state like `"not running"` or `"no key"` in a `Source.note` must become a code the page translates. A server's own error message may stay as `{{error}}`.
- **Format numbers, sizes and dates** with `Intl` (or i18next's formatting), not by hand.

## Key names

The contract is [i18n.md](i18n.md); in short:

- **Namespaces per area:** `common` (the shell: sidebar, islands, palette, commands; and `common:actions`, the shared action words Save, Cancel, Close, Remove, Delete, Undo, Try again…), `chat`, `settings`, `code` (the code view, its files, editor and steps), `codeTools` (the code view's tools: source control, search, problems, to-dos, formatting, snippets, the editor's menus and hovers), `projects` (projects, their tiles, tests, Keep going, terminals), `mail`, `voice` (voice input, reading aloud, conversation mode and its settings).
- **Keys** are grouped by the component that shows them, then camelCase by what the text is. A text's other forms are **suffixes on the same leaf, never nested under it**: `newChat` (the words shown), `newChatTip` (its tooltip), `newChatAria`. `newChat.tip` is invalid, since `newChat` is already a string.

| Kind of text | Suffix | Example |
| --- | --- | --- |
| Label: a field, a setting, a button's or menu item's text, a heading | none | `talkSettings.wait` → "Pause before it answers" |
| Tooltip | `Tip` | `talk.leaveTip` → "Leave conversation mode" |
| Helper line | `Hint` | `talkSettings.alwaysHint` → "Speech is turned into text on this computer." |
| Placeholder | `Placeholder` | `box.placeholder` → "Message" |
| Accessible name, when there's no visible text | `Aria` | `codeSpace.filesAria` |
| Choices of a `.seg` or menu | `Options.<id>` | `talkSettings.waitOptions.quick` → "Quick" |
| Empty state | `empty` | `overview.empty` |
| Error | `Error` (or `error` alone) | `fork.error` → "Couldn't fork the chat. {{error}}" |
| Confirmation question | `Confirm` | `strata.deleteConfirm` |
| Status or progress | a word for the state | `strata.stopsSoon` → "Stopping soon" |
| Toast | `Toast` | `codeSpace.autoSave.onToast` → "Auto save on" |
| Spoken line | `Say` | `talk.failedSay` → "That didn't work. Details are in the chat." |
| Settings place description | `places.<id>.about` | `settings:places.voice.about` |

- A word used the same way in many places (Save, Cancel, Remove, Close, Undo, Try again) lives once in `common:actions`. A word that means something specific in one place gets its own key, even if the English is the same.

## What stays English and untouched

Text that a model reads, not a person:

- system prompts, tool names, tool descriptions and parameter descriptions in `server/`;
- the `about` texts in `shared/own-settings.ts`, written for the model;
- what a turn tells the model of where the person is (`src/appViews.ts`, `setOverlays`, and Mail's lines like "Mail's list shows what the search … finds");
- manner presets' instructions to the model in `shared/manner.ts` (their names and the sample lines people hear are user-facing);
- log lines, `talkLog` reasons, code comments, test names, commit messages.

A tool's `saying` is spoken to the person: it follows the spoken-line rules and gets a key.

## Sources

- Microsoft Writing Style Guide: [Top 10 tips for style and voice](https://learn.microsoft.com/en-us/style-guide/top-10-tips-style-voice), [Writing tips for global communications](https://learn.microsoft.com/en-us/style-guide/global-communications/writing-tips)
- Apple Human Interface Guidelines: [Writing](https://developer.apple.com/design/human-interface-guidelines/writing)
- Google Material Design: [Writing](https://m1.material.io/style/writing.html), [UX writing best practices (M3)](https://m3.material.io/foundations/content-design/style-guide/ux-writing-best-practices)
- GOV.UK: [Writing to GOV.UK standards](https://guidance.publishing.service.gov.uk/writing-to-gov-uk-standards/writing-guidelines/)
- Nielsen Norman Group: [Tooltip guidelines](https://www.nngroup.com/articles/tooltip-guidelines/), [Placeholders in form fields are harmful](https://www.nngroup.com/articles/form-design-placeholders/), [Error-message guidelines](https://www.nngroup.com/articles/error-message-guidelines/), [Designing empty states](https://www.nngroup.com/articles/empty-state-interface-design/), [Confirmation dialogs](https://www.nngroup.com/articles/confirmation-dialog/)
- Shopify Polaris: [Common actions](https://polaris.shopify.com/patterns/common-actions/best-practices), [Empty state](https://polaris.shopify.com/components/layout-and-structure/empty-state)
- GitHub Primer: [Content](https://primer.style/product/getting-started/foundations/content)
- Atlassian Design System: [Error messages](https://atlassian.design/foundations/content/designing-messages/error-messages)
- i18next: [Plurals](https://www.i18next.com/translation-function/plurals)
