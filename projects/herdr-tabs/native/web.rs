// This host-only renderer uses the existing mod tab as a marker. Normal
// clients still see a valid mod. No browser URL is stored in the core.
use super::*;
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use std::ffi::{c_char, c_void, CString};

unsafe extern "C" {
    fn herdr_web_sync(parent: *mut c_void, current: *const c_char, ids: *const *const c_char, count: usize);
    fn herdr_web_place(parent: *mut c_void, id: *const c_char, x: f64, y: f64, w: f64, h: f64, kind: u8);
}

fn parent(window: &Window) -> Option<*mut c_void> {
    let handle = HasWindowHandle::window_handle(window).ok()?;
    match handle.as_raw() {
        RawWindowHandle::AppKit(handle) => Some(handle.ns_view.as_ptr()),
        _ => None,
    }
}

// Keep in sync with the pane kinds in WebPane.m. Never take a URL from props.
fn pane_kind(n: &Node) -> Option<u8> {
    let Content::Mod { name, props } = n.content()? else { return None };
    match name.as_str() {
        "local-webkit" => Some(0),
        "local-godot" => Some(1),
        "local-unity" => Some(2),
        "local-scenes" => Some(3),
        "local-company" => Some(4),
        "local-gantt" => Some(5),
        "local-sqlite" => Some(6),
        "local-studio" => match props.get("mode")?.as_str()? {
            "short-post" => Some(7),
            "long-form" => Some(8),
            "thread" => Some(9),
            "poster" => Some(10),
            "pattern" => Some(11),
            "adjust" => Some(12),
            "crop" => Some(13),
            "tone" => Some(14),
            "noise" => Some(15),
            "narration" => Some(16),
            "announcement" => Some(17),
            "shot" => Some(18),
            "storyboard" => Some(19),
            "profile" => Some(20),
            "turnaround" => Some(21),
            _ => None,
        },
        _ => None,
    }
}

// Tab::with_pane wraps even an unsplit pane in a row.
fn page_node(tab: &Tab) -> Option<&Node> {
    let blocks = tab.root.visible_blocks();
    match blocks.as_slice() {
        [pane] if pane_kind(pane).is_some() => Some(*pane),
        _ => None,
    }
}

impl AppWindow {
    pub(super) fn native_page(&self) -> Option<&Node> {
        if !self.overlays.is_empty() || self.drag.is_some() || self.pane_drag.is_some()
            || self.float_drag.is_some() || self.model.active_space()?.machine.is_some() {
            return None;
        }
        if !self.shows_tab() { return None; }
        page_node(self.model.active_tab()?)
    }

    pub(super) fn sync_web_tabs(&self, window: &Window) {
        let Some(view) = parent(window) else { return };
        let current = self.native_page().and_then(|n| CString::new(n.id.as_str()).ok());
        let ids: Vec<_> = self.model.tabs().filter_map(page_node)
            .filter_map(|pane| CString::new(pane.id.as_str()).ok()).collect();
        let pointers: Vec<_> = ids.iter().map(|id| id.as_ptr()).collect();
        // SAFETY: main-thread frame callback, borrowed AppKit handle and C
        // strings stay alive throughout the synchronous call.
        unsafe {
            herdr_web_sync(view, current.as_ref().map_or(std::ptr::null(), |id| id.as_ptr()),
                pointers.as_ptr(), pointers.len());
        }
    }

    pub(super) fn show_web_tab(&self, n: &Node) -> bool {
        self.native_page().is_some_and(|root| std::ptr::eq(root, n))
    }
}

pub(super) fn content(n: &Node) -> AnyElement {
    let kind = pane_kind(n).expect("native preview pane");
    let id = CString::new(n.id.as_str()).ok();
    canvas(|_, _, _| (), move |b, _, window, _| {
        let (Some(id), Some(view)) = (id.as_ref(), parent(window)) else { return };
        let points = |p: Pixels| f64::from(f32::from(p));
        // SAFETY: the window and id outlive this paint call. The native
        // side copies the key and attaches a child to this window alone.
        unsafe {
            herdr_web_place(view, id.as_ptr(), points(b.origin.x), points(b.origin.y),
                points(b.size.width), points(b.size.height), kind);
        }
    }).size_full().into_any_element()
}

#[cfg(test)]
mod tests {
    use super::{Content, Node, Tab, page_node};

    #[test]
    fn studio_accepts_only_fixed_modes() {
        for (mode, expected) in [("poster", Some(10)), ("turnaround", Some(21)), ("https://localhost", None)] {
            let pane = Node::block("p", Content::Mod {
                name: "local-studio".into(), props: serde_json::json!({"mode":mode})
            });
            assert_eq!(super::pane_kind(&pane), expected);
        }
    }

    #[test]
    fn resolves_single_pane_inside_tab_row() {
        for name in ["local-webkit", "local-godot", "local-unity", "local-scenes", "local-company", "local-gantt", "local-sqlite", "local-markdown"] {
            let pane = Node::block("p", Content::Mod { name: name.into(), props: serde_json::Value::Null });
            let mut tab = Tab::with_pane("t", "test", pane);
            let expected = (name != "local-markdown").then_some("p");
            assert_eq!(page_node(&tab).map(|n| n.id.as_str()), expected);
            tab.root.children_mut().unwrap().push(crate::model::pane("p2", "t2"));
            assert!(page_node(&tab).is_none());
        }
    }
}
