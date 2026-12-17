// How the installed program finds its data folder, and asks a copy that runs already to open its window.
use super::installed::{data_folder, window_opened};
use crate::base::serve::{Server, listen_free};
use crate::base::{Rc, json, reply, task};

#[test]
fn the_data_folder() {
    let home = tempfile::tempdir().unwrap();
    let system = data_folder(home.path());
    assert!(system.ends_with("Archmarshal") || system.ends_with("archmarshal"));
    assert!(!system.starts_with(home.path()), "the system's place, with no data folder beside the program");
    std::fs::create_dir(home.path().join("data")).unwrap();
    assert_eq!(data_folder(home.path()), home.path().join("data"), "the portable copy's");
}

#[test]
fn a_running_copy_opens_its_window() {
    task::run(async {
        let (l, port) = listen_free(20_200, 300).await.unwrap();
        let _s = Server::start(
            l,
            Rc::new(|req| {
                Box::pin(async move {
                    let ok = req.method() == "POST" && req.path() == "/api/desktop/window";
                    reply::json(if ok { 200 } else { 400 }, &json!({ "ok": ok }))
                })
            }),
        );
        let asked = crate::base::heavy(move || window_opened(port).ok()).await.unwrap();
        assert_eq!(asked, Some(true));
        drop(_s);
    });
    // (Nobody there: it starts itself.)
    let free = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    assert!(window_opened(free).is_err());
}
