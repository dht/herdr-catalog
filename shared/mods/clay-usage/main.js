import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, checking, exec, layout, theme, window } from "herdr";

function balance(value) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const [whole, fraction] = Number(value).toFixed(2).split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "." + fraction;
}

function duration(seconds) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes >= 1440) return Math.floor(minutes / 1440) + "d " + Math.floor(minutes % 1440 / 60) + "h";
  return minutes < 60 ? minutes + "m" : Math.floor(minutes / 60) + "h " + minutes % 60 + "m";
}

export default class CodexUsage extends View {
  init(_props, cx) {
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(60000, cx => {
      if (window()?.visible !== false) this.refresh(cx);
    });
  }

  refresh(cx) {
    if (this.loading || checking()) return;
    this.loading = true;
    cx.spawn(async cx => {
      try {
        const file = appHome() + "/mods/clay-usage/usage.py";
        const result = await exec("/usr/bin/python3", [file], { timeout: 5000 });
        if (result.code !== 0) throw new Error("Usage reader unavailable");
        this.data = JSON.parse(result.stdout);
        this.failed = false;
      } catch {
        this.failed = true;
        this.data = null;
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  render() {
    const t = /** @type {Record<string, `#${string}`>} */ (theme());
    const data = this.data;
    const now = Math.floor(Date.now() / 1000);
    const used = data?.reset > now ? data.used : null;
    const label = data?.minutes === 300 ? "5 hours" : data?.minutes === 10080 ? "Weekly" : "";
    const percent = used == null ? "—" : Number(used.toFixed(1)) + "%";
    const amount = data?.unlimited ? "Unlimited" : balance(data?.credits);
    const age = data?.observed ? now - data.observed : null;
    const hint = age == null ? "Click to refresh" :
      "Local Codex snapshot · " + (age < 60 ? "just now" : duration(age) + " ago") + " · Click to refresh";
    const color = used >= 90 ? t.blocked : t.accent;
    const bar = div().w_full().h(5).rounded(3).bg(t.border).overflow_hidden()
      .child(div().h(5).rounded(3).bg(color).w(`${Number(used ?? 0)}%`));
    const root = /** @type {{children?: {id: string, size?: {px?: number}}[]}} */ (layout());
    const width = root?.children?.find(c => c.id === "sidebar")?.size?.px ?? 536;
    const card = v_flex().id("clay-usage").size_full().justify_center().gap(7)
      .border_t(1).border_color(t.border).text_size(12).text_color(t.muted)
      .cursor_pointer().tooltip(hint).on_click((_event, cx) => this.refresh(cx));
    if (width < 160) return card.px(6).items_center().text_size(11)
      .child("AI").child(percent).child(bar);
    const row = (left, right) => h_flex().w_full().items_center().justify_between().gap(6)
      .child(div().truncate().child(left)).child(div().text_color(t.foreground).child(right));
    const detail = used == null ? (this.failed ? "Reader unavailable" :
      this.loading ? "Reading usage…" : "No current limit data") :
      label + " · resets in " + duration(data.reset - now);
    return card.px(16)
      .child(row("Codex", used == null ? "—" : percent + " used"))
      .child(bar)
      .child(div().text_size(11).truncate().child(detail))
      .child(row("Credits", amount));
  }
}
