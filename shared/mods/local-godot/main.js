import { View, div } from "gpui-kit";
export default class GodotPlaceholder extends View {
  render() {
    return div().p(16).child("Godot playback needs a single pane in a local macOS tab. Close overlays to resume.");
  }
}
