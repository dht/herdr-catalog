import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { appHome, checking, exec, props, spaces, theme } from "herdr";

// The native host replaces this view in supported, single-pane local tabs.
// On older hosts offer a user-initiated browser launch, never a URL from props.
const routes = new Map([
  ["post", ["short-post", "long-form", "thread"]],
  ["image", ["poster", "pattern", "adjust", "crop"]],
  ["audio", ["tone", "noise", "narration", "announcement"]],
  ["video", ["shot", "storyboard"]],
  ["character", ["profile", "turnaround"]],
]);

function localRoute() {
  const space = spaces().find(s => s.active);
  if (!space || space.machine != null) return;
  const mode = props()?.mode;
  for (const [page, modes] of routes) {
    if (modes.includes(mode)) return "http://127.0.0.1:5186/studio/" + page + "#" + mode;
  }
}

export default class Studio extends View {
  busy = false;
  error = "";

  /** @param {import("gpui-kit").Context} cx */
  open(cx) {
    const url = localRoute();
    if (!url || this.busy || checking()) return;
    this.busy = true;
    this.error = "";
    cx.notify();
    cx.spawn(async ctx => {
      try {
        const result = await exec("/usr/bin/python3",
          ["-IB", appHome() + "/clay-data/company.py", "start"], {timeout:10000});
        if (result.code !== 0 || !["running", "busy"].includes(result.stdout.trim())) {
          this.error = "The local Studio server is unavailable. Check port 5186 and try again.";
        } else if (localRoute() === url) {
          ctx.open_url(url);
        }
      } catch {
        this.error = "Could not open Studio. Check the local server and try again.";
      } finally {
        this.busy = false;
        ctx.notify();
      }
    });
  }

  render() {
    const t = /** @type {Record<string, `#${string}`>} */ (theme());
    const canOpen = !!localRoute();
    return v_flex().size_full().items_center().justify_center().p(20).gap(10).text_color(t.foreground)
      .child(div().font_semibold().text_size(16).child("Studio"))
      .child(div().max_w(420).text_center().whitespace_normal().text_color(t.muted).child(canOpen
        ? "Install the latest Herdr WebKit app and fully quit and reopen it. Studio uses a single pane with overlays closed."
        : "Choose an app from the App Library in a local space."))
      .when(canOpen, el => el.child(div().id("studio-browser").role("button").cursor_pointer()
        .rounded(6).px(12).py(6).bg(t.accent).text_color(t.accent_foreground)
        .accessibility_label("Open Studio in browser").on_click((_e, cx) => this.open(cx))
        .child(this.busy ? "Opening…" : "Open in browser")))
      .when(!!this.error, el => el.child(div().max_w(420).whitespace_normal().child(this.error)));
  }
}
