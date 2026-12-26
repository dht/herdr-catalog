import { View, div } from "gpui-kit";
export default class UnityPlaceholder extends View {
  render() {
    return div().p(16).child("Unity playback needs a single pane in a local macOS tab. Close overlays to resume.");
  }
}
