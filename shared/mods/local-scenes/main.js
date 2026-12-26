import { View, div } from "gpui-kit";
export default class ScenesPlaceholder extends View {
  render() {
    return div().p(16).child("Scenes preview needs a single pane in a local macOS tab. Close overlays to resume.");
  }
}
