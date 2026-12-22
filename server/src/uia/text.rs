// The tree as words for the model: one line per control — its number in brackets, what it is, its words, its
// state. This is the point of the whole thing: a window that reads as a few hundred words costs a local model a
// fraction of a second and almost no tokens, where its picture costs about two seconds (own/screen).
use super::node::{Node, Tree};
use crate::base::js;

const NAME: usize = 80;
const VALUE: usize = 60;
/// The whole tree at most, in characters (a window more than that is cut, and the cut is said).
const BUDGET: usize = 12_000;

/// `places`: with where each is (from the window's top left) and how big, for arranging things.
pub fn render(tree: &Tree, places: bool) -> String {
    let mut head =
        format!("window \"{}\" ({}{})", tree.title, tree.exe, if tree.foreground { ", in front" } else { "" });
    if tree.pid > 0 {
        head.push_str(&format!(", pid {}", tree.pid));
    }
    let mut used = head.len();
    let mut out = vec![head];
    for (i, n) in tree.nodes.iter().enumerate() {
        let mut line = format!("{}{}", "  ".repeat(n.depth as usize), line_of(n));
        // (A big area, a canvas say, always says where it is and how big: drawing in it is done by its pixels.)
        let big = i > 0 && n.w * n.h >= 60_000;
        if places || big {
            let (x, y) = tree.nodes.first().map_or((0, 0), |w| (w.x, w.y));
            line.push_str(&format!(" @{},{} {}x{}", n.x - x, n.y - y, n.w, n.h));
        }
        if used + line.len() > BUDGET {
            out.push(format!("… ({} more controls not shown)", tree.nodes.len() - i));
            break;
        }
        used += line.len() + 1;
        out.push(line);
    }
    out.join("\n")
}

pub fn line_of(n: &Node) -> String {
    let mut s = format!("[{}] {}", n.id, n.kind);
    if n.name.is_empty() {
        if !n.class.is_empty() {
            s.push_str(&format!(" class={}", js::cut(&n.class, 40)));
        }
    } else {
        s.push_str(&format!(" \"{}\"", js::cut(&js::one_line(&n.name), NAME)));
    }
    // (A password's value is never read (read.rs) and never shown, even if one ever got in.)
    if let Some(v) = &n.value {
        if !n.password {
            s.push_str(&format!(" = \"{}\"", js::cut(&js::one_line(v), VALUE)));
        }
    }
    match n.toggle {
        Some(1) => s.push_str(", on"),
        Some(0) => s.push_str(", off"),
        Some(2) => s.push_str(", indeterminate"),
        _ => {}
    }
    match n.expand {
        Some(0) => s.push_str(", collapsed"),
        Some(1) => s.push_str(", expanded"),
        _ => {}
    }
    if n.focused {
        s.push_str(", focused");
    }
    if !n.enabled {
        s.push_str(", disabled");
    }
    if n.offscreen {
        s.push_str(", out of sight");
    }
    if n.password {
        s.push_str(", password");
    }
    s
}
