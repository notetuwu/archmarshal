// Names a guest's upload is refused under: files that do something just by lying in a folder, without being opened, and
// programs and code. Those needn't be opened by the owner either: an installer loads a "version.dll" beside it, Python a
// "json.py", npm a "package.json", and Windows warns of none of them. In a zip they lie still, so that's how to send them.
// (Anything else is theirs to add, and every upload is marked as come from the internet.)
use crate::base::*;
use regex::Regex;
use std::sync::LazyLock;

/// Windows' Explorer reads these as it shows the folder, and fetches the icon they name, from another computer too
/// (which hands that computer a hash of the owner's password).
fn explorer(n: &str) -> bool {
    re!(r"(?i)^(desktop\.ini|autorun\.inf)$|\.(lnk|url|website|scf|pif|library-ms|searchconnector-ms|search-ms|settingcontent-ms|theme|themepack|deskthemepack)$").is_match(n)
}
/// Files Archmarshal's own data folder is known by (store/'s own data), which is never shared: put beside a
/// "settings.json", one of them would close the folder to everyone it's shared with.
fn ours(n: &str) -> bool {
    re!(r"(?i)^(running|remote|google|drive-shares)\.json$").is_match(n)
}
/// Read by an AI working in the folder as its owner's instructions.
fn agents(n: &str) -> bool {
    re!(r"(?i)^(claude|claude\.local|agents?|agents\.override|gemini|qwen|crush|warp|conventions|copilot-instructions|skill)\.md$").is_match(n)
}
/// Programs, what programs load from beside them, scripts; connections, disks and Office files that can hold programs.
const RUNS_LIST: &[&str] = &[
    "exe com scr msi msp mst msix msixbundle appx appxbundle appinstaller application appref-ms bat cmd cpl dll ocx sys drv ax xll wll gadget hta reg inf msc chm",
    "ps1 psm1 psd1 ps1xml pssc cdxml vbs vbe vb js jse mjs cjs jsx ts tsx mts cts ws wsf wsh wsc sct jar class jnlp",
    "py pyw pyc pyd pyz pyzw pth _pth egg whl ipynb rb pl pm php phar lua tcl r rs go sh bash zsh fish csh ksh command action workflow scpt applescript",
    "so dylib node elf run appimage deb rpm apk pkg dmg desktop service",
    "rdp wsb diagcab diagpkg iso img vhd vhdx one onepkg docm dotm xlsm xltm xlam xlsb pptm potm ppam ppsm sldm slk iqy oqy rqy dqy",
    "config manifest local csproj vbproj fsproj vcxproj sln slnx props targets code-workspace gradle kts cmake mk",
];
static RUNS: LazyLock<Regex> = LazyLock::new(|| {
    let all = RUNS_LIST.join(" ").split(' ').collect::<Vec<_>>().join("|");
    crate::base::re::build(&format!(r"(?i)\.({all})$|\.so\.[\d.]+$"))
});
/// What tools read and run in the folder they're started in.
fn builds(n: &str) -> bool {
    re!(r"(?i)^((gnu)?makefile|dockerfile|containerfile|justfile|rakefile|gemfile|procfile|vagrantfile|jenkinsfile|cmakelists\.txt|(docker-)?compose(\..+)?\.ya?ml|package(-lock)?\.json|npm-shrinkwrap\.json|[jt]sconfig(\..+)?\.json|deno\.jsonc?|composer\.json|pnpm-(lock|workspace)\.yaml|yarn\.lock|cargo\.toml|pyproject\.toml|pipfile|setup\.cfg|tox\.ini|pytest\.ini|requirements.*\.txt|pom\.xml|build\.xml|taskfile\.ya?ml)$").is_match(n)
}
/// Characters that turn the reading direction: "photo", one of these and "gpj.exe" reads as "photoexe.jpg".
fn deceives(n: &str) -> bool {
    n.chars().any(|c| matches!(c, '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}'))
}
fn long_gap(n: &str) -> bool {
    re!(r"\s{4}").is_match(n)
}

/// Why a guest may not upload under this name, or "".
pub fn refused_name(name: &str) -> &'static str {
    if js::len(name) > 200 || name.len() > 250 {
        return "That file name is too long.";
    }
    if name.starts_with('.') {
        return "Files whose name starts with a dot can't be uploaded.";
    }
    if explorer(name) || agents(name) || ours(name) {
        return "Files with this name can't be uploaded.";
    }
    if RUNS.is_match(name) || builds(name) {
        return "Programs and code can't be uploaded as they are. Put them in a zip file.";
    }
    if long_gap(name) {
        return "That file name holds a long gap that hides how it ends.";
    }
    if deceives(name) {
        return "That file name holds characters that hide what it is.";
    }
    ""
}

/// A folder no guest adds to, wherever it is under the share (`inside`, spelled as on the disk): .git, .vscode, .claude
/// and the like (what's in them is run by programs), and a project's installed packages.
pub fn refused_folder(inside: &str) -> bool {
    inside.split('/').any(|x| x.starts_with('.') || x.to_lowercase() == "node_modules")
}

/// Why a guest may not give a folder this name (making it, or renaming one to it), or "": the folders above, and names
/// that hide what they are.
pub fn refused_folder_name(name: &str) -> &'static str {
    if js::len(name) > 200 || name.len() > 250 {
        return "That folder name is too long.";
    }
    if refused_folder(name) {
        return "Folders whose name starts with a dot, or node_modules, can't be made here.";
    }
    if ours(name) {
        return "Folders with this name can't be made here.";
    }
    if long_gap(name) || deceives(name) {
        return "That folder name holds characters that hide what it is.";
    }
    ""
}
