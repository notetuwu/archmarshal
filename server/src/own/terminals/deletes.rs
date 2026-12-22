// Whether a command deletes something, by what it says: such a one is always asked of the person, in every mode, Bypass
// too (command.rs). A reading of the text, and a generous one: a harmless command that only mentions it is asked too. A
// script that's run from a file can't be seen into, nor one that hides its words; an encoded one is asked for that.
use crate::base::*;

pub fn deletes(command: &str) -> bool {
    let words = re!(
        r"(?i)(^|[\s;|&({`'\x22/\\])(rm|del|erase|rd|rmdir|ri|unlink|shred|rimraf|remove-item|remove-itemproperty|clear-content|clear-recyclebin|clear-disk|format-volume|remove-partition|diskpart|sdelete|cipher)(\.exe)?($|[\s;|&)}'\x22])"
    );
    let calls = re!(
        r"(?i)(\.delete\w*\s*\(|::delete\w*\s*\(|deletefile|deletedirectory|sendtorecyclebin|invokeverb\(\s*['\x22]?delete|rmtree|os\.remove|os\.unlink|(rm|unlink|rmdir)sync|\s-delete\b|/mir\b|/purge\b|--delete\b|/move\b)"
    );
    let git = re!(
        r"(?i)\bgit\b.*\b(clean|reset\s+--hard|checkout\s+(--\s+)?\.|restore\s+\.|branch\s+-d|stash\s+(drop|clear))"
    );
    let encoded = re!(r"(?i)\s-(e|ec|en|enc|enco\w*)\s+[a-z0-9+/=]{16,}");
    [words, calls, git, encoded].iter().any(|r| r.is_match(command))
}

#[test]
fn deleting_is_seen() {
    for c in [
        "Remove-Item C:\\x -Recurse",
        "rm -rf build",
        "cmd /c del /q *.txt",
        "cd x; rd /s /q y",
        "[IO.File]::Delete('a')",
        "Get-ChildItem | ForEach-Object { $_.Delete() }",
        "Get-ChildItem *.log | ri",
        "find . -name x -delete",
        "robocopy a b /MIR",
        "Clear-RecycleBin -Force",
        "git clean -fd",
        "powershell -enc SQBFAFgAIAAoAE4AZQB3AC0A",
        "python -c \"import shutil; shutil.rmtree('x')\"",
    ] {
        assert!(deletes(c), "{c}");
    }
    for c in [
        "Get-ChildItem",
        "git status",
        "Get-Process | Sort-Object WS",
        "echo form",
        "Start-Process taskmgr",
        "npm run build",
        "dir model",
    ] {
        assert!(!deletes(c), "{c}");
    }
}
