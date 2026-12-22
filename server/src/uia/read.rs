// The tree of a window, from Windows UI Automation: its controls in reading order (the control view, what a screen
// reader sees), each a Node with its words, place and state. All of it happens inside one `heavy` call, on one
// thread with COM started for it (ComGuard) and the DPI awareness of the screen capture: no COM object leaves. A
// window that shows nothing as text (a game, a canvas) gives an empty tree, and the caller says so.
use super::list::Win;
use super::node::{MAX_DEPTH, MAX_NODES, MAX_SEEN, Node, Tree, kind_word};
use crate::base::*;
use std::collections::HashMap;
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance};
use windows::Win32::UI::Accessibility::*;

/// A window's tree and the controls themselves, side by side (node i's element is elems[i]). The elements are COM
/// and never leave the walk that made them; only the tree does.
pub struct Walk {
    pub tree: Tree,
    pub elems: Vec<IUIAutomationElement>,
}

fn ui<T>(r: windows::core::Result<T>, what: &str) -> Res<T> {
    r.map_err(|e| fail!("Reading the window failed ({what}): {e}"))
}

/// The window's controls, walked. `all`: controls out of sight too (a collapsed panel's).
pub fn walk(win: &Win, all: bool) -> Res<Walk> {
    super::aware(|| walk_inner(win, all))
}

/// The keyboard's focus to the window itself (front.rs).
pub fn focus(win: &Win) {
    unsafe {
        if let Ok(a) = CoCreateInstance::<_, IUIAutomation>(&CUIAutomation, None, CLSCTX_INPROC_SERVER)
            && let Ok(el) = a.ElementFromHandle(HWND(win.hwnd as *mut _))
        {
            let _ = el.SetFocus();
        }
    }
}

struct Props {
    kind: String,
    name: String,
    class: String,
    rect: RECT,
    enabled: bool,
    focused: bool,
    offscreen: bool,
    password: bool,
}
fn props(el: &IUIAutomationElement) -> Res<Props> {
    unsafe {
        Ok(Props {
            kind: kind_word(ui(el.CurrentControlType(), "control type")?.0).to_string(),
            name: String::from_utf16_lossy(&ui(el.CurrentName(), "name")?),
            class: el.CurrentClassName().map(|b| String::from_utf16_lossy(&b)).unwrap_or_default(),
            rect: ui(el.CurrentBoundingRectangle(), "place")?,
            enabled: el.CurrentIsEnabled().map(|b| b.as_bool()).unwrap_or(false),
            focused: el.CurrentHasKeyboardFocus().map(|b| b.as_bool()).unwrap_or(false),
            offscreen: el.CurrentIsOffscreen().map(|b| b.as_bool()).unwrap_or(false),
            password: el.CurrentIsPassword().map(|b| b.as_bool()).unwrap_or(false),
        })
    }
}

/// What a control says now (its words, value, tick and unfolding), to see whether it changed.
pub fn says(el: &IUIAutomationElement, password: bool) -> String {
    let (value, toggle, expand, _) = states(el, password);
    format!("{value:?} {toggle:?} {expand:?}")
}

/// What it says and what it can do: the value (never a password's), a tick, an unfolding, a scroll.
fn states(el: &IUIAutomationElement, password: bool) -> (Option<String>, Option<i32>, Option<i32>, bool) {
    unsafe {
        let (mut value, mut toggle, mut expand) = (None, None, None);
        if let Ok(t) = el.GetCurrentPatternAs::<IUIAutomationTogglePattern>(UIA_TogglePatternId) {
            toggle = t.CurrentToggleState().ok().map(|s| s.0);
        }
        if let Ok(e) = el.GetCurrentPatternAs::<IUIAutomationExpandCollapsePattern>(UIA_ExpandCollapsePatternId) {
            expand = e.CurrentExpandCollapseState().ok().map(|s| s.0);
        }
        if !password && let Ok(v) = el.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId) {
            value = v.CurrentValue().ok().map(|b| String::from_utf16_lossy(&b));
        }
        if let Ok(r) = el.GetCurrentPatternAs::<IUIAutomationRangeValuePattern>(UIA_RangeValuePatternId) {
            value = r.CurrentValue().ok().map(|f| js::num(f));
        }
        let scrollable = el.GetCurrentPatternAs::<IUIAutomationScrollPattern>(UIA_ScrollPatternId).is_ok();
        (value, toggle, expand, scrollable)
    }
}

fn walk_inner(win: &Win, all: bool) -> Res<Walk> {
    let automation: IUIAutomation = unsafe {
        CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)
            .map_err(|e| fail!("Windows UI Automation couldn't be started: {e}"))?
    };
    let root = unsafe {
        ui(
            automation.ElementFromHandle(HWND(win.hwnd as *mut _)),
            &format!("the window \"{}\" isn't a window UI Automation can read", win.title),
        )?
    };
    let walker = ui(unsafe { automation.ControlViewWalker() }, "control view")?;
    let mut out = Walk {
        tree: Tree {
            title: win.title.clone(),
            exe: win.exe.clone(),
            pid: win.pid,
            hwnd: win.hwnd,
            foreground: win.foreground,
            at: js::now(),
            nodes: vec![],
            truncated: false,
            last_id: 0,
        },
        elems: vec![],
    };
    // (Each with its real depth, the depth it's shown at, and its parent's words.)
    let mut stack: Vec<(IUIAutomationElement, u16, u16, String)> = vec![(root, 0, 0, String::new())];
    let mut looked = 0;
    let mut seen: HashMap<(String, String, String), usize> = HashMap::new();
    while let Some((el, depth, shown, parent)) = stack.pop() {
        looked += 1;
        if out.tree.nodes.len() >= MAX_NODES || looked > MAX_SEEN {
            out.tree.truncated = true;
            break;
        }
        // (A control that went away while the window was being read is left out; the window itself must answer.)
        let p = match props(&el) {
            Ok(p) => p,
            Err(e) if depth == 0 => return Err(e),
            Err(_) => continue,
        };
        let area = (p.rect.right - p.rect.left) * (p.rect.bottom - p.rect.top);
        let hide = (p.offscreen && !all) || (depth > 0 && area == 0);
        let (mut under, mut words) = (shown, parent.clone());
        if !hide {
            let (mut value, toggle, expand, scrollable) = states(&el, p.password);
            if p.kind == "link" {
                value = None; // (its address: long, and the model clicks it by number)
            }
            let mut node = Node {
                id: out.tree.nodes.len() as u32 + 1,
                depth: shown,
                sig: String::new(),
                x: p.rect.left,
                y: p.rect.top,
                w: p.rect.right - p.rect.left,
                h: p.rect.bottom - p.rect.top,
                kind: p.kind,
                name: p.name,
                class: p.class,
                enabled: p.enabled,
                focused: p.focused,
                offscreen: p.offscreen,
                password: p.password,
                value,
                toggle,
                expand,
                scrollable,
            };
            if depth == 0 || !node.idle(&parent) {
                let k = seen.entry((node.kind.clone(), node.name.clone(), node.class.clone())).or_insert(0);
                node.sig = format!("{}|{}|{}#{}", node.kind, node.name, node.class, *k);
                *k += 1;
                (under, words) = (shown + 1, node.name.clone());
                out.tree.nodes.push(node);
                out.elems.push(el.clone());
            }
        }
        if depth < MAX_DEPTH {
            let mut kids = vec![];
            let mut next = unsafe { walker.GetFirstChildElement(&el) }.ok();
            while let Some(c) = next.filter(|_| kids.len() < MAX_NODES) {
                kids.push((c, depth + 1, under, words.clone()));
                next = unsafe { walker.GetNextSiblingElement(&kids.last().unwrap().0) }.ok();
            }
            for kid in kids.into_iter().rev() {
                stack.push(kid);
            }
        }
    }
    out.tree.last_id = out.tree.nodes.len() as u32;
    Ok(out)
}
