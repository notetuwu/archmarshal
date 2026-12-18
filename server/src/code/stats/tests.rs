// Tests of the Stats tab's count: what's left out, with git and without (node_modules and the like always, at any
// depth, and what the person names), and how a file's lines are split into code, comments and blank.
use super::langs::lang_of;
use super::lines::{Lines, count_lines};
use super::list::Leave;
use super::*;
use crate::base::task;
use std::path::Path;

fn tree(base: &Path) -> (String, String) {
    let (plain, repo) = (base.join("plain"), base.join("repo"));
    for r in [&plain, &repo] {
        for f in [
            "src/a.ts",
            "src/vendor/v.ts",
            "vendor/b.ts",
            "docs/old/c.md",
            "docs/new/d.md",
            "node_modules/x/i.js",
            "packages/p/node_modules/y/i.js",
            "data.csv",
        ] {
            let p = r.join(f);
            std::fs::create_dir_all(p.parent().expect("a folder")).expect("dirs");
            std::fs::write(p, "one\ntwo\n").expect("write");
        }
    }
    // (No .gitignore: node_modules is left out all the same.)
    let ok = std::process::Command::new("git").arg("-C").arg(&repo).args(["init", "-q"]).status();
    assert!(ok.is_ok_and(|s| s.success()), "git init");
    (crate::base::files::text(plain), crate::base::files::text(repo))
}
async fn count(root: &str, exclude: &str) -> (u64, bool, Vec<String>) {
    let leave: Leave = search::globs_of(&json!(exclude));
    let c = count::count(root.into(), Default::default(), leave, Signal::new()).await.ok().expect("counted");
    let mut folders: Vec<String> =
        c.folders.iter().map(|f| if f.name.is_empty() { ".".into() } else { f.name.clone() }).collect();
    folders.sort();
    (c.sum.files, c.git, folders)
}
fn names(v: &[&str]) -> Vec<String> {
    v.iter().map(|s| s.to_string()).collect()
}

#[test]
fn what_is_left_out() {
    task::run(async {
        let d = tempfile::tempdir().expect("a folder");
        let (plain, repo) = tree(d.path());
        for (r, git) in [(&plain, false), (&repo, true)] {
            // node_modules is never counted, at any depth.
            assert_eq!(count(r, "").await, (6, git, names(&[".", "docs", "src", "vendor"])));
            // What's named is left out: a folder anywhere, one at the top, a path, a kind of file.
            assert_eq!(count(r, "vendor").await, (4, git, names(&[".", "docs", "src"])));
            assert_eq!(count(r, "./vendor").await.0, 5, "src/vendor stays");
            assert_eq!(count(r, "docs/old, *.csv").await, (4, git, names(&["docs", "src", "vendor"])));
        }
        // Everything left out is nothing, and doesn't count the folder as one without git.
        assert_eq!(count(&repo, "*").await.0, 0);
        assert_eq!(count(&format!("{repo}/src"), "*.ts").await.0, 0);
    });
}

#[test]
fn lines_by_kind() {
    let (_, c) = lang_of("a.ts");
    let text = b"// one\n\ncode(); // two\n/* three\n four */\n/* five */ x\n/* six */\n";
    assert_eq!(count_lines(text, c), Lines { code: 2, comment: 4, blank: 1 });
    let (_, py) = lang_of("a.py");
    let text = b"\"\"\"doc\nmore\n\"\"\"\nx = '''\ntext\n'''\n# c\n";
    assert_eq!(count_lines(text, py), Lines { code: 3, comment: 4, blank: 0 });
    assert_eq!(count_lines(b"a\r\n\xA0\r\nb", c), Lines { code: 2, comment: 0, blank: 1 });
    assert_eq!(count_lines(b"", c), Lines::default());
    assert_eq!(lang_of("Dockerfile.dev").0, "Dockerfile");
    assert_eq!(lang_of("x.weird").0, ".weird");
    assert_eq!(lang_of("x.Toolongending1").0, "Other");
    assert_eq!(lang_of(".bashrc").0, "Other");
}
