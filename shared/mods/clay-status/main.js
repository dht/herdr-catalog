import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, run, spaces, shared, theme } from "herdr";

export default class ClayStatus extends View {
  render() {
    const t = /** @type {Record<string, `#${string}`>} */ (theme());
    const all = spaces();
    const space = all.find(s => s.active);
    let work;
    try { work = JSON.parse(String(shared("clay.work") || "{}")); }
    catch { work = null; }
    const source = all.find(s => s.id === work?.source && !s.machine);
    const target = all.find(s => s.id === work?.target && !s.machine);
    const tabs = source?.tabs.filter(tab => Array.isArray(work.tabs) && work.tabs.includes(tab.id)) ?? [];
    const grouped = work?.grouped && tabs.length && target &&
      (space === target || (space === source && tabs.some(tab => tab.active)));
    const local = agents().filter(a => grouped
      ? a.space === target.id || (a.space === source.id && tabs.some(tab => tab.id === a.tab))
      : a.space === space?.id);
    const badge = (status, label) => {
      const group = local.filter(a => a.status === status);
      const item = h_flex().gap(5).items_center().text_color(group.length ? t[status] : t.dim)
        .child(div().size(6).rounded(3).bg(group.length ? t[status] : t.border))
        .child(group.length + " " + label);
      if (!group.length) return item;
      const target = group[(group.findIndex(a => a.focused) + 1) % group.length];
      return item.id(status).cursor_pointer().hover(s => s.text_color(t.foreground))
        .on_click(() => run("agent.focus", { terminal: target.address }));
    };
    return h_flex().size_full().items_center().overflow_hidden().gap(16).px(14)
      .bg(t.chrome).text_size(12).text_color(t.muted)
      .child(div().id("commands").cursor_pointer().text_color(t.accent)
        .on_click(() => run("app.palette")).child("Clay"))
      .child(div().flex_1().min_w(0).truncate().child(grouped ? "Meta" : space?.name || "No space"))
      .child(badge("working", "working"))
      .child(badge("blocked", "blocked"))
      .child(badge("done", "done"))
      .child(div().id("toggle-library").role("button").cursor_pointer()
        .accessibility_label("Toggle agent library").tooltip("Show or hide agent library")
        .text_color(t.accent).on_click(() => run("layout.toggle", {id: "clay-library"})).child("Library"));
  }
}
