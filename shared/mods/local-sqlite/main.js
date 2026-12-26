import { View, div } from "gpui-kit";
import { spaces } from "herdr";

export default class SQLitePlaceholder extends View {
  render() {
    const space = spaces().find(s => s.active);
    const panel = div().p(16);
    if (space?.machine) return panel.child("Open the SQLite reader in a local workspace.");
    if (space?.tabs.find(t => t.active)?.panes > 1) return panel.child("Use the database icon to open SQLite in its own tab.");
    return panel.child("SQLite needs the updated WebKit host. Close any overlay. If this persists, quit Herdr WebKit (⌘Q) and reopen it from Applications.");
  }
}
