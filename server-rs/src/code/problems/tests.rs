// Tests of the Problems tab's list of files: by their endings, without what git ignores or the heavy folders.
use super::*;
use crate::base::task;

#[test]
fn files_by_ending() {
    task::run(async {
        let d = tempfile::tempdir().expect("a folder");
        for f in ["a.ts", "b/c.TSX", "d.py", ".ts", "node_modules/x.ts", "e.md"] {
            let p = d.path().join(f);
            std::fs::create_dir_all(p.parent().expect("a folder")).expect("dirs");
            std::fs::write(p, "x").expect("write");
        }
        let root = crate::base::files::text(d.path());
        let req = Rc::new(
            Req::within(
                &format!("/api/code/x/problems/files?root={}&exts=ts,%20tsx,,toolongext", js::encode(&root)),
                Default::default(),
                None,
            )
            .expect("a request"),
        );
        let r = handle(&req).await.ok().flatten().expect("an answer");
        assert_eq!(r.status(), 200);
        assert_eq!(ext("b/c.TSX"), "TSX");
        assert_eq!(ext(".ts"), "");
        assert_eq!(ext("x/.ts"), "");
    });
}
