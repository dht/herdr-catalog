import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, appHome, checking, exec, run, settings, spaces, shared, theme, window } from "herdr";

/** @param {number} bytes */
function storage(bytes) {
  if (bytes >= 1e12) return (bytes / 1e12).toFixed(2) + " TB";
  if (bytes >= 1e9) return (bytes / 1e9).toFixed(1) + " GB";
  return Math.floor(bytes / 1e6) + " MB";
}

/** @typedef {Record<string, `#${string}`>} Palette */

export default class ClayStatus extends View {
  /** @type {{free:number,total:number} | null} */
  disk = null;
  loading = false;
  density = "wide";

  /** @param {unknown} _props @param {import("gpui-kit").AsyncContext} cx */
  init(_props,cx) {
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(60000,ctx => {
      if (window()?.visible !== false) this.refresh(ctx);
    });
  }

  /** @param {import("gpui-kit").Context} cx */
  refresh(cx) {
    if (this.loading || checking()) return;
    this.loading = true;
    cx.spawn(async ctx => {
      try {
        const file = appHome() + "/mods/clay-usage/disk.py";
        const result = await exec("/usr/bin/python3", ["-I","-B",file], {timeout:5000});
        const {free,total} = JSON.parse(result.stdout);
        if (result.code !== 0 || !Number.isFinite(free) || !Number.isFinite(total) ||
            total <= 0 || free < 0 || free > total) throw Error("Disk unavailable");
        this.disk = {free,total};
      } catch {
        this.disk = null;
      } finally {
        this.loading = false;
        ctx.notify();
      }
    });
  }

  /** @param {Palette} t */
  storageBadge(t) {
    const data = this.disk;
    const free = data ? 100 * data.free / data.total : null;
    const amount = data ? storage(data.free) : "—";
    const description = data ? amount + " free of " + storage(data.total) :
      this.loading ? "Reading disk…" : "Disk unavailable";
    const label = "Mac startup disk · " + description;
    const wide = this.density === "wide";
    const low = free != null && free <= 10;
    const badge = h_flex().id("mac-free-space").role("button").h(22).gap(6).items_center().flex_none()
      .cursor_pointer().accessibility_label(label).tooltip(label + " · Click to refresh")
      .text_color(low ? t.blocked : t.muted).hover(s => s.text_color(t.foreground))
      .on_click((_event,cx) => this.refresh(cx));
    if (wide && free != null) badge.child(div().h(4).w(30).bg(t.border).rounded(2).overflow_hidden()
      .child(div().h(4).w(`${free}%`).rounded(2).bg(low ? t.blocked : t.done)));
    return badge.child(data ? (wide ? "Mac " : "") + amount + " free" : "Mac —");
  }

  render() {
    const t = /** @type {Palette} */ (theme());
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
    const label = grouped ? "Toolbox" : space && space.id === work?.selected ? work.label : space?.name;
    const local = agents().filter(a => grouped
      ? a.space === target.id || (a.space === source?.id && tabs.some(tab => tab.id === a.tab))
      : a.space === space?.id);
    const wide = this.density === "wide";
    const compact = this.density === "compact";
    /** @param {"working" | "blocked" | "done"} status */
    const badge = status => {
      const group = local.filter(a => a.status === status);
      const label = group.length + " " + status;
      const item = h_flex().gap(5).flex_none().items_center().text_color(group.length ? t[status] : t.dim)
        .accessibility_label(label).tooltip(label)
        .child(div().size(6).rounded(3).bg(group.length ? t[status] : t.border))
        .child(compact ? String(group.length) : label);
      if (!group.length) return item;
      const target = group[(group.findIndex(a => a.focused) + 1) % group.length];
      return item.id(status).cursor_pointer().hover(s => s.text_color(t.foreground))
        .on_click(() => run("agent.focus", { terminal: target.address }));
    };
    return h_flex().id("clay-status").size_full().items_center().overflow_hidden()
      .on_size_change(({width},cx) => {
        const available = width / (Number(settings().zoom) || 1);
        const next = available >= 580 ? "wide" : available >= 410 ? "narrow" : "compact";
        if (next !== this.density) {this.density = next;cx.notify();}
      })
      .gap(wide ? 16 : 8).px(wide ? 14 : 8).bg(t.chrome).text_size(wide ? 12 : 11).text_color(t.muted)
      .child(div().id("commands").cursor_pointer().text_color(t.accent)
        .on_click(() => run("app.palette")).child("Clay"))
      .child(div().flex_1().min_w(0).truncate().child(label || "No space"))
      .child(this.storageBadge(t))
      .child(badge("working"))
      .child(badge("blocked"))
      .child(badge("done"))
      .child(div().id("toggle-library").role("button").cursor_pointer()
        .accessibility_label("Toggle agent library").tooltip("Show or hide agent library")
        .text_color(t.accent).on_click(() => run("layout.toggle", {id: "clay-library"})).child("Library"));
  }
}
