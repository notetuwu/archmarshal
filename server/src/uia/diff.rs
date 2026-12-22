// Only what changed since the last read: the follow-up call of a chain costs almost nothing when the tree is sent
// whole every time, so the second and later reads of one window carry only the added, the gone and the changed.
// Controls are matched by their signature (kind, words, class, and which one of its kind it is), so a control that
// was there before is recognised even when the numbers moved; it keeps its number too (node.rs, keep_numbers).
use super::node::{Node, Tree};
use super::text::line_of;
use crate::base::js;

pub fn render(old: &Tree, new: &Tree) -> String {
    let mut out = vec![format!("changed in \"{}\" since the last read:", new.title)];
    let mut used: Vec<bool> = vec![false; old.nodes.len()];
    let mut kept = 0;
    for n in &new.nodes {
        let at = old.nodes.iter().enumerate().position(|(i, o)| !used[i] && o.sig == n.sig);
        match at {
            Some(i) => {
                used[i] = true;
                let changes = changed(&old.nodes[i], n);
                if changes.is_empty() {
                    kept += 1;
                } else {
                    out.push(format!("~ [{}] {}: {}", n.id, n.words(), changes.join("; ")));
                }
            }
            None => out.push(format!("+ {}", line_of(n))),
        }
    }
    for (i, o) in old.nodes.iter().enumerate() {
        if !used[i] {
            out.push(format!("- [{}] {} (was there before)", o.id, o.words()));
        }
    }
    out.push(format!("({kept} unchanged; desktop_read with full:true shows the whole tree.)"));
    out.join("\n")
}

/// What happened to a control that was there before and is still (its words may have changed: then it's two).
fn changed(old: &Node, new: &Node) -> Vec<String> {
    let mut out = vec![];
    if old.value != new.value {
        out.push(format!("value {} → {}", shown(old.value.as_deref()), shown(new.value.as_deref())));
    }
    if old.toggle != new.toggle {
        out.push(format!("tick {}", on_off(new.toggle)));
    }
    if old.expand != new.expand {
        out.push(format!("{}", if new.expand == Some(0) { "collapsed" } else { "expanded" }));
    }
    if old.enabled && !new.enabled {
        out.push("disabled".into());
    }
    if !old.enabled && new.enabled {
        out.push("enabled".into());
    }
    if old.offscreen && !new.offscreen {
        out.push("appeared".into());
    }
    if !old.offscreen && new.offscreen {
        out.push("left the view".into());
    }
    if !old.focused && new.focused {
        out.push("focused".into());
    }
    out
}

fn shown(v: Option<&str>) -> String {
    match v {
        Some(v) => format!("\"{}\"", js::cut(&js::one_line(v), 40)),
        None => "—".into(),
    }
}
fn on_off(t: Option<i32>) -> String {
    match t {
        Some(1) => "on".into(),
        Some(2) => "indeterminate".into(),
        _ => "off".into(),
    }
}
