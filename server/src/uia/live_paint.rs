// Drawing in Paint as a model does, on the real desktop: only when asked (UIA_PAINT=1), as it opens Paint.
use super::live::{chain, id};
use super::{com, list, text};
use crate::base::*;
use std::process::Command;
use std::time::Duration;

/// Drawing in Paint as a model would: the canvas named, strokes in its own pixels. Opens Paint (close it after):
/// UIA_PAINT=1 cargo test uia::live::drawing_in_paint -- --nocapture.
#[test]
fn drawing_in_paint() {
    if std::env::var("UIA_PAINT").is_err() {
        return;
    }
    let _data = crate::store::testing::folder();
    Command::new("mspaint.exe").spawn().unwrap();
    let win = (0..50)
        .find_map(|_| {
            std::thread::sleep(Duration::from_millis(300));
            list::open().ok()?.into_iter().find(|w| w.exe.eq_ignore_ascii_case("mspaint.exe"))
        })
        .expect("Paint opens");
    std::thread::sleep(Duration::from_millis(1500));
    let tree = com::tree(&win, false).unwrap();
    println!("{}", text::render(&tree, false).lines().filter(|l| l.contains('@')).collect::<Vec<_>>().join("\n"));
    let canvas = tree.nodes.iter().find(|n| n.name.contains("Canvas")).expect("a canvas").clone();
    let pencil = id(&tree, "button", "Pencil");
    let square = json!([[30, 30], [230, 30], [230, 230], [30, 230], [30, 30]]);
    let circle: Vec<Value> = (0..=40)
        .map(|i| {
            let a = i as f64 / 40.0 * std::f64::consts::TAU;
            json!([400.0 + a.cos() * 90.0, 130.0 + a.sin() * 90.0])
        })
        .collect();
    let r = chain(
        &win,
        &tree,
        json!([
            { "node": pencil, "do": "click" },
            { "node": canvas.id, "do": "draw", "strokes": [square, circle] },
        ]),
    );
    assert!(r.all_good(), "{:?}", r.failed);
    println!("canvas at {},{} {}x{}", canvas.x, canvas.y, canvas.w, canvas.h);
    std::thread::sleep(Duration::from_millis(std::env::var("UIA_LOOK").ok().and_then(|v| v.parse().ok()).unwrap_or(0)));
}
