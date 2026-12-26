import { spaces, panes } from "herdr";

// Herdr tracks live reads for this view until it unloads. Subscribe to both
// snapshots even when restoration has not yet supplied a selected tab.
/** @param {import("gpui-kit").AsyncContext} _cx */
export function watchFocus(_cx) {
  spaces();
  panes();
}

// Each space remembers its own selected tab. Use the shown local space and
// native pane identity so the library's own keyboard focus never changes mode.
export function commandCenterFocused() {
  const space = spaces()?.find(s => s.active);
  if (!space || space.machine != null) return false;
  const tab = space.tabs.find(t => t.active);
  if (!tab || tab.panes !== 1) return false;
  return panes()?.some(p => p.tab === tab.id && p.mod === "local-company") ?? false;
}
