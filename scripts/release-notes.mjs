// Writes the release notes for a version tag: "What's new" from the commit messages since the previous version, then
// how to download and run it. Used by the release workflow:  node scripts/release-notes.mjs v0.2.0 > notes.md
import { execFileSync } from "node:child_process";
import { LOG_FORMAT, isNews, parseCommits, writtenNotes } from "./changelog.mjs";

const REPO = "notetuwu/archmarshal";
const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const tag = process.argv[2] || git("describe", "--tags", "--abbrev=0");

let previous = "";
try {
  previous = git("describe", "--tags", "--abbrev=0", `${tag}^`);
} catch {
  /* the first release */
}

const commits = parseCommits(git("log", LOG_FORMAT, previous ? `${previous}..${tag}` : tag)).filter(isNews);

const version = tag.replace(/^v/, "");
// Written by hand when there is (docs/release-notes/<version>.md), else one line per change.
const whatsNew = writtenNotes(process.cwd(), version)?.trim() || commits.map((c) => `- ${c.subject}`).join("\n");
const date = (() => {
  try {
    return git("log", "-1", "--format=%cs", tag);
  } catch {
    return "";
  }
})();

process.stdout.write(`## What's new in ${version}${date ? ` <sub>${date}</sub>` : ""}

${whatsNew || "Small fixes."}

---

## Download

| | File | Then |
|---|---|---|
| **Windows** | \`…-windows-x64-setup.exe\` (installer) or \`…-windows-x64-portable.zip\` | Run the installer, or unzip and run \`Archmarshal.exe\`. Already installed? It offers the update itself (Settings → Updates). |
| **macOS** | \`…-macos-arm64.zip\` (Apple Silicon) or \`…-macos-x64.zip\` (Intel) | Unzip and move Archmarshal to Applications. |
| **Linux** | \`…-linux-x64.tar.gz\` | Unpack and run \`archmarshal/archmarshal\`. |
| *Voice input* | \`…-voice.zip\`, \`…-voice.tar.gz\` | Not to download by hand: the app gets the one it needs when you pick a voice model (Settings → Voice). |

> [!NOTE]
> Archmarshal isn't code-signed yet. Windows may show "Windows protected your PC": click **More info → Run anyway**. On macOS, right-click the app → **Open** the first time (or allow it under System Settings → Privacy & Security).

It opens in a window of its own (Edge, Chrome or Chromium in app mode; else your browser). For the chat you need a model: [Claude Code](https://claude.com/claude-code) signed in, a local model server such as [Ollama](https://ollama.com), or an API key (Settings → Online models).
${previous ? `\n**All changes:** https://github.com/${REPO}/compare/${previous}...${tag}\n` : ""}`);
