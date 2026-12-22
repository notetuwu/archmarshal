// What one control of a window is, as data of its own (read.rs makes them from UIA; the rest never touches COM):
// its kind, its words, where it is and what it says, and the signature that finds it again in a later tree of the
// same window — the numbers a model uses belong to one read, so actions and expectations are matched by signature.
use crate::base::js;
use std::collections::HashMap;

/// How many controls one window shows at most (a big window is cut, and the cut is said), and how deep.
pub const MAX_NODES: usize = 350;
pub const MAX_DEPTH: u16 = 60;
/// How many it looks at for that (a web page has many that say nothing).
pub const MAX_SEEN: usize = 4000;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Node {
    pub id: u32,
    pub depth: u16,
    pub kind: String,
    pub name: String,
    pub class: String,
    /// "kind|name|class#k", k being which one of its kind it is: found again in a later tree.
    pub sig: String,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub enabled: bool,
    pub focused: bool,
    pub offscreen: bool,
    /// A password field: its value is never read or shown.
    pub password: bool,
    pub value: Option<String>,
    pub toggle: Option<i32>,
    pub expand: Option<i32>,
    pub scrollable: bool,
}
impl Node {
    /// A box around other things that says nothing itself, or a word its parent says already: web pages are full of
    /// both. What's in a box is shown in its place.
    pub fn idle(&self, parent: &str) -> bool {
        let says =
            self.value.as_deref().is_some_and(|v| !v.is_empty()) || self.toggle.is_some() || self.expand.is_some();
        let a_box = matches!(self.kind.as_str(), "group" | "pane" | "custom" | "control" | "text" | "image");
        a_box && !says && !self.focused && (self.name.trim().is_empty() || (self.kind == "text" && self.name == parent))
    }
    /// The middle of its place, for the mouse.
    pub fn center(&self) -> (i32, i32) {
        (self.x + self.w / 2, self.y + self.h / 2)
    }
    /// What it is in a few words ("button \"OK\""), for the report of an action.
    pub fn words(&self) -> String {
        if self.name.is_empty() {
            self.kind.clone()
        } else {
            format!("{} \"{}\"", self.kind, js::cut(&js::one_line(&self.name), 40))
        }
    }
}

/// A window's controls, walked: what the words and the diff are made of. Kept per chat (state.rs) between the
// reads and the actions that point at its numbers.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Tree {
    pub title: String,
    pub exe: String,
    pub pid: i32,
    pub hwnd: isize,
    pub foreground: bool,
    pub at: i64,
    pub nodes: Vec<Node>,
    pub truncated: bool,
    /// The highest number given so far in this window.
    pub last_id: u32,
}
impl Tree {
    /// The same window as that one (its title may change, as a document's does): a diff only holds between two reads of one window.
    pub fn same_window(&self, other: &Tree) -> bool {
        self.pid == other.pid && self.hwnd == other.hwnd
    }
    /// Gives every control the number it had in the read before, and new ones numbers never used there: the model is
    /// told only what changed, so a number it knows must go on meaning the same control.
    pub fn keep_numbers(&mut self, before: &Tree) {
        let known: HashMap<&str, u32> = before.nodes.iter().map(|n| (n.sig.as_str(), n.id)).collect();
        let mut last = before.last_id;
        for n in &mut self.nodes {
            n.id = known.get(n.sig.as_str()).copied().unwrap_or_else(|| {
                last += 1;
                last
            });
        }
        self.last_id = last;
    }
    pub fn find(&self, id: u32) -> Option<&Node> {
        self.nodes.iter().find(|n| n.id == id)
    }
    /// That control of an earlier read in this one: by its signature, or, when its words changed (Paint's canvas is
    /// "Using Pencil tool on Canvas" once the pencil is picked), the one of its kind and class at the same place.
    pub fn again(&self, old: &Node) -> Option<&Node> {
        self.by_sig(&old.sig).or_else(|| {
            let same = |n: &&Node| {
                n.kind == old.kind && n.class == old.class && (n.x, n.y, n.w, n.h) == (old.x, old.y, old.w, old.h)
            };
            self.nodes.iter().find(same)
        })
    }
    /// The control of that signature in this tree, if it's here.
    pub fn by_sig(&self, sig: &str) -> Option<&Node> {
        self.nodes.iter().find(|n| n.sig == sig)
    }
}

/// The word for a UIA control type id (the ones that matter; anything else is a "control"). These are UIA's fixed
/// ids (UIA_*ControlTypeId); read.rs passes them on.
pub fn kind_word(t: i32) -> &'static str {
    match t {
        50000 => "button",
        50001 => "calendar",
        50002 => "checkbox",
        50003 => "combo",
        50004 => "edit",
        50005 => "link",
        50006 => "image",
        50007 => "list item",
        50008 => "list",
        50009 => "menu",
        50010 => "menu bar",
        50011 => "menu item",
        50012 => "progress",
        50013 => "radio",
        50014 => "scrollbar",
        50015 => "slider",
        50016 => "spinner",
        50017 => "status",
        50018 => "tab strip",
        50019 => "tab",
        50020 => "text",
        50021 => "toolbar",
        50022 => "tooltip",
        50023 => "tree",
        50024 => "tree item",
        50025 => "custom",
        50026 => "group",
        50027 => "thumb",
        50028 => "grid",
        50029 => "data item",
        50030 => "document",
        50031 => "split button",
        50032 => "window",
        50033 => "pane",
        50034 => "header",
        50035 => "header item",
        50036 => "table",
        50037 => "title bar",
        50038 => "separator",
        _ => "control",
    }
}
