# Archmarshal

One chat for your local apps. Archmarshal runs on your computer and puts your AI models, your apps and your work in one window. It shares one set of AI settings with every app, carries one theme into all of them, and lets the chat use the tools each app adds.

**[Download for Windows, macOS or Linux](https://github.com/notetuwu/archmarshal/releases/latest)**

![A project: its files, the code and the chat that changed it](docs/screenshots/project.webp)

## What it does

- **One chat, any model.** Your Claude plan through Claude Code, API keys for Gemini, Anthropic, OpenAI and OpenRouter, or models on this computer (Ollama, Strata, Basalt, LM Studio, llama.cpp and others).
- **Projects.** Several chats work in the same folder at the same time, each in its own copy if you like. Pin the projects you use most and switch between them; a small mark shows which chats are busy, done or waiting for you.
- **A code editor beside the chat.** Files, search, source control, problems and browser tabs for your dev server. You see every step the model takes, and choose what it may do without asking.
- **A terminal** at the bottom of every page: your shells, WSL, and SSH to other computers.
- **Apps inside it.** Apps such as the [trip planner](https://github.com/notetuwu/trip-planner) open in Archmarshal and use its models, keys and theme. The chat can use their tools. How an app plugs in is in [docs/apps.md](docs/apps.md).
- **Drive.** Your own files, shared by link. A folder somebody shares with you becomes a drive of yours.
- **Mail.** Gmail with the chat beside it, to sum up, sort and write.
- **Deep research** on the web through a SearXNG search engine running on your computer.
- **Voice.** Dictate, or have a spoken conversation. Speech is turned into text on this computer.
- **Your theme.** Presets, your own background picture and colours picked from it, font, corners and layout, carried into every app.
- **No AI, if you like.** Switch chats, projects and models off and keep the apps, Drive and Mail.

| | |
|---|---|
| ![A chat](docs/screenshots/chat.webp) | ![Source control with a file's changes](docs/screenshots/changes.webp) |
| ![The terminal under the code](docs/screenshots/terminal.webp) | ![The theme settings](docs/screenshots/theme.webp) |

## Install

Download the newest version from [Releases](https://github.com/notetuwu/archmarshal/releases/latest):

| | File | Then |
|---|---|---|
| **Windows** | `…-windows-x64-setup.exe` (installer) or `…-windows-x64-portable.zip` | Run the installer, or unzip and run `Archmarshal.exe`. |
| **macOS** | `…-macos-arm64.zip` (Apple Silicon) or `…-macos-x64.zip` (Intel) | Unzip and move Archmarshal to Applications. |
| **Linux** | `…-linux-x64.tar.gz` | Unpack and run `archmarshal/archmarshal`. |

It opens in a window of its own (Edge, Chrome or Chromium in app mode, otherwise your browser) and quits when that window is closed and no chat is working. Your chats and settings stay on your computer: in `%APPDATA%\Archmarshal`, `~/Library/Application Support/Archmarshal` or `~/.local/share/archmarshal` (the portable Windows copy keeps them in the `data` folder next to it).

**Updates:** Settings → Updates shows when a new version is out, installs it with one click, and lists what changed in each version.

> [!NOTE]
> Archmarshal isn't code-signed yet. Windows may show "Windows protected your PC": click **More info → Run anyway**. On macOS, right-click the app → **Open** the first time.

## From the source

The server is written in Rust and the page in TypeScript (React, built by Vite). Needs the Rust toolchain ([rustup](https://rustup.rs), stable) and a C compiler (for libwebp and AWS-LC, built from source by Cargo), and Node.js 22 or newer to build the page.

```sh
npm install      # the page's packages
npm run dev      # the page with live reload and the server rebuilt on each change, with data of its own (data-dev/)
npm start        # the built page and the release program, at http://localhost:8787
npm run check    # the server: cargo fmt --check, cargo check, cargo test
```

`npm run package` builds the installable app for the system it runs on (into `release/`): the program, and the built page beside it; on Windows also the installer when Inno Setup is installed. Releases are built by GitHub: push a version tag (`git tag v0.2.0 && git push origin v0.2.0`) and [the release workflow](.github/workflows/release.yml) builds Windows, macOS and Linux, and publishes each as soon as it is built, with the changes since the last version, taken from the commit messages.

How the interface is built, for Archmarshal and its apps: [docs/ui.md](docs/ui.md). How the code is laid out and kept (files of at most 200 lines, Prettier and cargo fmt): [docs/code.md](docs/code.md).

## Support

If you like it, you can buy me a coffee.

<a href="https://www.buymeacoffee.com/notetwo" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="32"></a>
