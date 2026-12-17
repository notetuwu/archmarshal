// Names a guest's upload is refused under: files that do something just by lying in a folder, without being opened, and
// programs and code. Those needn't be opened by the owner either: an installer loads a "version.dll" beside it, Python a
// "json.py", npm a "package.json", and Windows warns of none of them. In a zip they lie still, so that's how to send them.
// (Anything else is theirs to add, and guest.ts marks every upload as come from the internet.)

/** Windows' Explorer reads these as it shows the folder, and fetches the icon they name, from another computer too
 *  (which hands that computer a hash of the owner's password). */
const EXPLORER =
  /^(desktop\.ini|autorun\.inf)$|\.(lnk|url|website|scf|pif|library-ms|searchconnector-ms|search-ms|settingcontent-ms|theme|themepack|deskthemepack)$/i;
/** Files Archmarshal's own data folder is known by (store.ts's ownData), which is never shared: put beside a
 *  "settings.json", one of them would close the folder to everyone it's shared with. */
const OURS = /^(running|remote|google|drive-shares)\.json$/i;
/** Read by an AI working in the folder as its owner's instructions. */
const AGENTS =
  /^(claude|claude\.local|agents?|agents\.override|gemini|qwen|crush|warp|conventions|copilot-instructions|skill)\.md$/i;
/** Programs, what programs load from beside them, scripts; connections, disks and Office files that can hold programs. */
const RUNS = new RegExp(
  `\\.(${[
    "exe com scr msi msp mst msix msixbundle appx appxbundle appinstaller application appref-ms bat cmd cpl dll ocx sys drv ax xll wll gadget hta reg inf msc chm",
    "ps1 psm1 psd1 ps1xml pssc cdxml vbs vbe vb js jse mjs cjs jsx ts tsx mts cts ws wsf wsh wsc sct jar class jnlp",
    "py pyw pyc pyd pyz pyzw pth _pth egg whl ipynb rb pl pm php phar lua tcl r rs go sh bash zsh fish csh ksh command action workflow scpt applescript",
    "so dylib node elf run appimage deb rpm apk pkg dmg desktop service",
    "rdp wsb diagcab diagpkg iso img vhd vhdx one onepkg docm dotm xlsm xltm xlam xlsb pptm potm ppam ppsm sldm slk iqy oqy rqy dqy",
    "config manifest local csproj vbproj fsproj vcxproj sln slnx props targets code-workspace gradle kts cmake mk",
  ]
    .join(" ")
    .split(" ")
    .join("|")})$|\\.so\\.[\\d.]+$`,
  "i",
);
/** What tools read and run in the folder they're started in. */
const BUILDS =
  /^((gnu)?makefile|dockerfile|containerfile|justfile|rakefile|gemfile|procfile|vagrantfile|jenkinsfile|cmakelists\.txt|(docker-)?compose(\..+)?\.ya?ml|package(-lock)?\.json|npm-shrinkwrap\.json|[jt]sconfig(\..+)?\.json|deno\.jsonc?|composer\.json|pnpm-(lock|workspace)\.yaml|yarn\.lock|cargo\.toml|pyproject\.toml|pipfile|setup\.cfg|tox\.ini|pytest\.ini|requirements.*\.txt|pom\.xml|build\.xml|taskfile\.ya?ml)$/i;
/** Characters that turn the reading direction: "photo", one of these and "gpj.exe" reads as "photoexe.jpg". */
const DECEIVES = /[‎‏‪-‮⁦-⁩]/;

/** Why a guest may not upload under this name, or "". */
export function refusedName(name: string): string {
  if (name.length > 200 || Buffer.byteLength(name) > 250) return "That file name is too long.";
  if (name.startsWith(".")) return "Files whose name starts with a dot can't be uploaded.";
  if (EXPLORER.test(name) || AGENTS.test(name) || OURS.test(name)) return "Files with this name can't be uploaded.";
  if (RUNS.test(name) || BUILDS.test(name))
    return "Programs and code can't be uploaded as they are. Put them in a zip file.";
  if (/\s{4}/.test(name)) return "That file name holds a long gap that hides how it ends.";
  if (DECEIVES.test(name)) return "That file name holds characters that hide what it is.";
  return "";
}

/** A folder no guest adds to, wherever it is under the share (`inside`, spelled as on the disk): .git, .vscode, .claude
 *  and the like (what's in them is run by programs), and a project's installed packages. */
export const refusedFolder = (inside: string) =>
  inside.split("/").some((x) => x.startsWith(".") || x.toLowerCase() === "node_modules");

/** Why a guest may not give a folder this name (making it, or renaming one to it), or "": the folders above, and names
 *  that hide what they are. */
export function refusedFolderName(name: string): string {
  if (name.length > 200 || Buffer.byteLength(name) > 250) return "That folder name is too long.";
  if (refusedFolder(name)) return "Folders whose name starts with a dot, or node_modules, can't be made here.";
  if (OURS.test(name)) return "Folders with this name can't be made here.";
  if (/\s{4}/.test(name) || DECEIVES.test(name)) return "That folder name holds characters that hide what it is.";
  return "";
}
