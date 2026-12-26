import { View, div } from "gpui-kit";
export default class WebPlaceholder extends View {
  render() {
    return div().p(16).child("WebKit preview needs a single pane in a local macOS tab. Close overlays to resume.");
  }
}
