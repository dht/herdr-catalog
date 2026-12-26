import { div } from "gpui-kit";
import { Editor, EditorState, TextView, h_flex, v_flex, h_resizable, resizable_panel } from "gpui-base";
import { pickFiles, readTextFile, settings, theme } from "herdr";

const welcome = `# Markdown

Choose **Open file** or drop a Markdown file here.

Use **Split** to compare the original text with its preview. This viewer is read-only.

## A quick example

| View | What you see |
| --- | --- |
| Source | Markdown with line numbers |
| Preview | Formatted text |
| Split | Both views with a movable divider |

\`\`\`js
const greeting = "Hello · שלום";
\`\`\`

> Open a Web tab to run an interactive HTML interface.
`;

function action(t, label, click, active = false) {
  return h_flex().id(label).role("button").tab_stop(true).accessibility_label(label)
    .cursor_pointer().flex_none().items_center().rounded(6).px(10).py(6)
    .text_color(active ? t.accent_foreground : t.foreground).bg(active ? t.accent : t.raised)
    .when(!active, el => el.hover(s => s.bg(t.hover))).child(label).on_click(click);
}

export class Markdown {
  mode = "Preview";
  width = 0;
  revision = 0;
  request = 0;

  constructor() {
    this.show(welcome);
  }

  show(text) {
    const t = theme();
    const editor = EditorState.new({ language: "markdown", readonly: true, soft_wrap: true, value: text,
      syntax: { heading: t.ansi4, strong: t.ansi5, code: t.ansi2, link: t.ansi6, quote: t.muted } });
    this.editor?.release();
    this.editor = editor;
    // Disable image syntax (including reference images) before the native parser
    // sees it. Raw HTML and automatic URL opening are disabled independently.
    this.preview = text.replace(/!\[/g, "﹗[");
    this.revision++;
    this.link = null;
  }

  close() {
    this.request++;
    this.editor.release();
  }

  load(cx, path) {
    const request = ++this.request;
    this.loading = true;
    this.error = "";
    cx.notify();
    cx.spawn(async cx => {
      try {
        const file = path ?? (await pickFiles({ prompt: "Open Markdown" }))[0];
        if (!file || request !== this.request) return;
        if (!/\.(md|markdown|mdown|mkd|mdx|txt)$/i.test(file)) throw Error("Choose a Markdown or text file.");
        const text = await readTextFile(file);
        if (request !== this.request) return;
        if (text === null) throw Error("File no longer available.");
        if (text.includes("\0")) throw Error("Cannot preview binary data.");
        if (text.length > 400000) throw Error("File exceeds 400,000 characters.");
        this.show(text);
        this.path = file;
      } catch (error) {
        if (request === this.request) this.error = (error?.message || "Cannot read this file.") + " Previous view retained.";
      } finally {
        if (request === this.request) { this.loading = false; cx.notify(); }
      }
    });
  }

  render() {
    const t = theme();
    const wide = this.width >= 600;
    const mode = this.mode === "Split" && !wide ? "Preview" : this.mode;
    const root = v_flex().id("markdown").size_full().min_h(0).overflow_hidden()
      .text_size(13).text_color(t.foreground).bg(t.background)
      .on_drop((e, cx) => { if (e.paths[0]) this.load(cx, e.paths[0]); })
      .on_size_change((size, cx) => { this.width = size.width / Number(settings().zoom); cx.notify(); });
    root.child(h_flex().items_center().flex_wrap().flex_none().gap(6).p(10)
      .child(action(t, "Open file", (_, cx) => this.load(cx)))
      .when(Boolean(this.path), el => el.child(action(t, "Reload", (_, cx) => this.load(cx, this.path))))
      .child(div().flex_1().min_w(0).px(6).truncate().text_color(t.muted).child(this.loading ? "Opening…" : this.path || "Example"))
      .children((wide ? ["Source", "Preview", "Split"] : ["Source", "Preview"]).map(name =>
        action(t, name, (_, cx) => { this.mode = name; cx.notify(); }, mode === name))));
    if (this.error) root.child(div().px(14).py(6).text_color(t.ansi1).child(this.error));
    if (this.link) root.child(h_flex().px(12).pb(8).items_center().gap(6)
      .child(div().flex_1().min_w(0).truncate().child(this.link))
      .when(/^https?:\/\/[^\s\\/@]+(?:[/?#][^\s\\]*)?$/i.test(this.link), el => el.child(
        action(t, "Open in browser", (_, cx) => cx.open_url(this.link))))
      .child(action(t, "Dismiss", (_, cx) => { this.link = null; cx.notify(); })));
    const source = () => Editor.new(this.editor).size_full();
    const preview = () => div().size_full().px(wide ? 28 : 12).py(12).text_size(15).child(
      TextView.markdown("preview-" + this.revision, this.preview).raw_html(false)
        .on_link_click((url, cx) => { this.link = url; cx.notify(); }).selectable(true).scrollable(true).size_full());
    return root.child(div().flex_1().min_h(0).w_full().overflow_hidden().child(
      mode === "Split" ? h_resizable("markdown-split").size_full()
        .child(resizable_panel().size(this.width * 0.46).size_range(200).child(source()))
        .child(resizable_panel().size_range(200).child(preview()))
        : mode === "Source" ? source() : preview()));
  }
}
