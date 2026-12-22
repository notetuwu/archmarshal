// A drive somebody shared: the link that's pasted, and what's refused.
use crate::base::*;
use crate::drive::remote::*;

#[test]
fn a_link_for_apps() {
    let t = "A".repeat(43);
    let ok = parse_link(&format!(" https://pc.tail1.ts.net:8443/app#{t}\n")).unwrap();
    assert_eq!(ok, ("https://pc.tail1.ts.net:8443".to_string(), t.clone()));
    assert!(parse_link(&format!("http://127.0.0.1:5300/app#{t}")).is_ok(), "a copy on this computer");
    for bad in [
        format!("http://pc.tail1.ts.net:8443/app#{t}"),
        format!("https://pc.tail1.ts.net:8443/s#{t}"),
        format!("https://me:pw@pc.tail1.ts.net/app#{t}"),
        "https://pc.tail1.ts.net:8443/app#short".into(),
        "hello".into(),
    ] {
        assert!(parse_link(&bad).is_err(), "{bad}");
    }
}

#[test]
fn one_that_is_gone() {
    task::run(async {
        let _data = crate::store::testing::folder();
        forget_remotes();
        // (Nothing listens there.)
        let e = add_remote(&format!("http://127.0.0.1:9/app#{}", "A".repeat(43))).await.unwrap_err();
        assert_eq!(e.status, Some(409));
        assert!(remotes().is_empty());
        assert!(!remove_remote("r1").unwrap() && !change_remote("r1", Some("x"), None).unwrap());
    });
}
