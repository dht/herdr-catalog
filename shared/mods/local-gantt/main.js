import { View, div } from "gpui-kit";
import { spaces } from "herdr";

export default class GanttPlaceholder extends View {
  render() {
    const space = spaces().find(s => s.active);
    const tab = space?.tabs.find(t => t.active);
    const panel = div().p(16);
    if (space?.machine) return panel.child("Switch to a local space on this Mac, then open Gantt.");
    if (tab && tab.panes > 1) return panel.child("Open Gantt in its own tab using the sidebar.");
    return panel.child("Gantt is waiting for WebKit. Close any overlay. If this persists after an update, quit Herdr WebKit (⌘Q) and reopen it from Applications.");
  }
}
