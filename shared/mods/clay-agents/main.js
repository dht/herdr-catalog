import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, appHome, checking, exec, window, focused, layout, layoutOptions, panes, props, run, setAgentOrder, setShared, shared, spaces, terminals, theme } from "herdr";
import { age, hideCompleted, pruneSnapshot, previewKey, childSummary, descendants, focusAction, spaceOverview, treeRows, withActivity } from "./model.js";

/** @typedef {import("./model.js").Entry} Entry */
/** @typedef {Record<string, `#${string}`>} Palette */

/** @param {Entry} item */
function hint(item) {
  return [item.label, item.assignment, item.stage, item.app, item.space, item.internal ? "Show details" : item.address, item.status === "unknown" ? "No status reported" : item.status]
    .filter(Boolean).join(" · ");
}

/** @param {Entry} item @param {Palette} t @param {number} size */
function icon(item, t, size) {
  const program = item.program;
  if (!program?.icon) return div().text_size(size * 0.8).font_medium().child(item.app[0]);
  return program.tint ? svg(program.icon).size(size).flex_none().text_color(t.foreground)
    : image(program.icon).size(size).flex_none();
}

/** @param {Entry} item @param {Palette} t */
function dot(item, t) {
  const slot = h_flex().size(12).flex_none().items_center().justify_center();
  if (item.status === "working") return slot.child(
    svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900));
  if (item.status === "unknown") return slot.child(div().size(5).rounded_full().bg(t.dim).opacity(0.55));
  const color = item.status === "idle" ? "#9da0a6" : t[item.status] ?? t.dim;
  return slot.child(div().size(8).rounded_full().bg(color));
}

const selection = "clay.agent.preview";

/** @typedef {{id:string,hidden?:boolean,children?:LayoutNode[]}} LayoutNode */
/** @param {LayoutNode} node @returns {boolean} */
function activityHidden(node) {
  return node?.id === "clay-activity" ? !!node.hidden : !!node?.children?.some(activityHidden);
}

/** The tree and TLDR run in separate mod instances. Only share an opaque
 * selection. Each view uses its own fresh, read-only activity snapshot.
 * @param {ReturnType<typeof spaceOverview>} model @param {string} space
 * @param {ReturnType<typeof focused>} focus @param {number} sampledAt */
function navigation(model, space, focus, sampledAt) {
  const context = JSON.stringify([space, focus?.tab, focus?.pane, focus?.shown, focus?.agent, focus?.terminal]);
  const saved = shared(selection);
  if (saved) {
    let choice;
    try { choice = JSON.parse(String(saved)); } catch { /* clear below */ }
    const child = model.entries.get(choice?.address);
    if (choice?.context === context && choice.key && choice.key === previewKey(child, model.entries)) {
      model.selected = child;
    } else if (!checking() && (choice?.context !== context || child || !choice.at || sampledAt >= choice.at)) {
      // A poll started before the click may not contain the new child yet.
      setShared(selection, "");
    }
  }
  return (/** @type {Entry} */ item) => {
    if (item.internal) {
      const key = previewKey(item, model.entries);
      if (key) {
        setShared(selection, JSON.stringify({address: item.address, created: item.created, key, context, at: Date.now()}));
        if (activityHidden(/** @type {LayoutNode} */ (layout())))
          run("layout.show", {id: "clay-activity"});
      }
      return;
    }
    if (shared(selection)) setShared(selection, "");
    const action = focusAction(item);
    if (action) run(action.command, { terminal: action.terminal });
  };
}

/** Draw continuous guides from row edge to row edge without font-dependent spacing.
 * @param {Palette} t @param {boolean[]} guides @param {number} width */
function branches(t, guides, width) {
  const visible = guides.slice(-Math.max(3, Math.min(6, Math.floor((width - 138) / 16))));
  return visible.map((more, i) => {
    const last = i === visible.length - 1;
    return div().relative().w(16).h(28).flex_none().opacity(0.65)
      .when(more || last, el => el.child(div().absolute().left(8).top(0).w(1).h(more ? 28 : 15).bg(t.dim)))
      .when(last, el => el.child(div().absolute().left(8).top(14).w(8).h(1).bg(t.dim)));
  });
}

function workGroup() {
  try { return JSON.parse(String(shared("clay.work") || "{}")); }
  catch { return {}; }
}

/** @param {Palette} t @param {ReturnType<typeof spaceOverview>} model @param {number} width @param {(item:Entry)=>void} open */
function card(t, { selected, fallback, entries }, width, open) {
  const rail = width < 185;
  const panel = v_flex().id("focus-card").size_full().relative().px(rail ? 4 : 9).pt(9).gap(4)
    .border_t(1).border_color(t.border).text_color(t.muted).text_size(11.5);
  if (!selected) return panel.tooltip(fallback).child(div().truncate().child(rail ? "—" : fallback));

  const children = descendants(selected);
  const totals = childSummary(children);
  const badge = h_flex().relative().size(rail ? 32 : 40).flex_none()
    .items_center().justify_center().child(icon(selected, t, rail ? 26 : 36))
    .child(div().absolute().top(0).right(0).rounded_full().p(2).bg(t.chrome).child(dot(selected, t)));
  const parent = selected.internal && entries.get(selected.parent);
  const limit = Math.max(0, Math.min(7, Math.floor((width - 48 - totals.length * 6) / 16)));
  if (parent) {
    const kind = selected.internal === "agent" ? "Subagent" : "Background process";
    const status = kind + " · " + selected.status;
    const since = age(selected.created);
    const name = parent.internal ? parent.label : parent.app + " · " + parent.address;
    const back = "Return to parent " + name;
    const button = h_flex().id("preview-parent").role("button").accessibility_label(back)
      .cursor_pointer().tooltip(back).rounded(5).px(5).h(22).items_center().text_color(t.foreground)
      .hover(s => s.bg(t.hover)).on_click(() => open(parent))
      .child(div().truncate().child(rail ? "←" : "← Parent · " + name));
    panel.tooltip([selected.label, status, since, totals, back].filter(Boolean).join("\n"));
    if (rail) return panel.items_center().child(badge).child(button);
    panel.child(div().absolute().right(8).top(9).child(badge))
      .child(div().mr(45).font_semibold().text_size(16).line_height("20px")
        .text_color(t.foreground).truncate().child(selected.label))
      .child(div().mr(45).truncate().text_color(t.foreground).child(status))
      .when(!!since, el => el.child(div().truncate().child(since)))
      .child(button);
  } else {
    const description = selected.summary;
    panel.tooltip([hint(selected), description, totals].filter(Boolean).join("\n"));
    if (rail) return panel.items_center().child(badge).when(!!totals, el => el.child(String(children.length)));
    panel.child(div().absolute().right(8).top(9).child(badge))
      .child(div().mr(45).font_semibold().text_size(16).line_height("20px")
        .text_color(t.foreground).whitespace_normal().max_h(40).overflow_hidden().child(selected.purpose))
      .child(div().mr(45).whitespace_normal().text_size(14).line_height("19px")
        .max_h(57).overflow_hidden().child(description));
  }
  if (!totals) return panel;
  return panel.child(h_flex().gap(4).items_center()
      .child(div().flex_1().min_w(0).truncate().child(totals))
      .children(children.slice(0, limit).map(child =>
        h_flex().id("dot-" + child.address).role("button").accessibility_label(hint(child)).size(12).flex_none().items_center().justify_center()
          .cursor_pointer().tooltip(hint(child)).on_click(() => open(child)).child(dot(child, t))))
      .when(children.length > limit, el => el.child("+" + (children.length - limit))));
}

export default class ClayAgents extends View {
  /** @type {Map<string, boolean>} */
  folds = new Map();

  /** @type {Record<string,any>[]} */
  activity = [];
  sampledAt = 0;
  pending = false;

  /** @param {unknown} _props @param {import("gpui-kit").AsyncContext} cx */
  init(_props, cx) {
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(5000, tick => this.refresh(tick));
  }

  /** @param {import("gpui-kit").AsyncContext} cx */
  refresh(cx) {
    if (this.pending || window()?.visible === false || checking()) return;
    this.pending = true;
    const started = Date.now();
    cx.spawn(async ctx => {
      try {
        const file = appHome() + "/mods/clay-agents/activity.py";
        const result = await exec("/usr/bin/python3", ["-B", file], {timeout: 4500});
        const rows = result.code === 0 ? JSON.parse(result.stdout) : [];
        this.activity = Array.isArray(rows) ? rows : [];
      } catch {
        this.activity = [];
      } finally {
        this.sampledAt = started;
        this.pending = false;
        ctx.notify();
      }
    });
  }

  render() {
    const t = /** @type {Palette} */ (theme());
    const root = /** @type {{children?: {id: string, children?: {id: string, size?: {px?: number}}[], size?: {px?: number}}[]}} */ (layout());
    const workspace = root?.children?.find(c => c.id === "clay-workspace") ?? root;
    const width = workspace?.children?.find(c => c.id === "sidebar")?.size?.px ?? 536;
    const rail = width < 185;
    const list = agents();
    const all = spaces(), focus = focused();
    const model = spaceOverview(withActivity(terminals(), list, this.activity), list, panes(), all, focus, workGroup());
    const space = all.find(s => s.active)?.id;
    const key = "clay.agent.pruned." + space;
    const saved = shared(key);
    const {completed, hidden, retained} = pruneSnapshot(model, saved);
    const show = shared("clay.showCompleted") !== false;
    if (!show) hideCompleted(model);
    const open = navigation(model, space, focus, this.sampledAt);
    if (props()?.part === "focus") return card(t, model, width, open);

    if (!checking() && Array.isArray(saved) && retained.length < saved.length) setShared(key, retained);
    const folded = layoutOptions()?.helpers === "folded";
    /** @type {string[]} */
    const order = [];
    const tree = v_flex().id("agent-tree").flex_1().min_h(0).gap(0).px(rail ? 3 : 8)
      .overflow_y_scrollbar().mode("hover");
    const rows = treeRows(model.roots, entry => !rail && (this.folds.get(entry.address) ?? folded));
    for (const { entry, closed, guides } of rows) {
      const active = entry.address === model.selected?.address;
      const branch = entry.children.length > 0;
      const nested = guides.length > 0;
      const height = nested ? 28 : 34;
      if (entry.agent && !entry.internal) order.push(entry.address);
      const row = h_flex().id("entry-" + entry.address).role("button").aria_selected(active)
        .accessibility_label(hint(entry)).h(height).flex_none().items_center().gap(0)
        .px(rail ? 0 : 6).rounded(7).cursor_pointer().tooltip(hint(entry))
        .when(active, el => el.bg(t.selected).font_medium())
        .when(!active, el => el.hover(s => s.bg(t.hover)))
        .on_click(() => open(entry));
      if (rail) row.justify_center().gap(3);
      else {
        row.children(branches(t, guides, width));
        const toggle = h_flex().relative().w(16).h(height).flex_none().items_center().justify_center();
        if (branch) {
          const label = closed ? "Show children" : "Hide children";
          toggle.id("fold-" + entry.address).role("button").accessibility_label(label).tooltip(label)
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_event, cx) => {
              cx.stop_propagation();
              this.folds.set(entry.address, !closed);
              cx.notify();
            }).child(svg("mods/workspace-chrome/chevron-" + (closed ? "right" : "down") + ".svg").size(11))
            .when(!closed, el => el.child(div().absolute().left(8).bottom(0).w(1).h(height / 2 - 7).bg(t.dim).opacity(0.65)));
        } else if (nested) {
          toggle.child(div().absolute().left(0).top(14).w(10).h(1).bg(t.dim).opacity(0.65));
        }
        row.child(toggle);
      }
      row.child(h_flex().size(16).flex_none().items_center().justify_center().child(icon(entry, t, nested ? 14 : 16)));
      if (!rail) {
        const child = entry.internal === "agent";
        const stage = entry.stage || entry.status;
        row.child(div().mx(6).flex_1().min_w(0).truncate()
          .text_color(nested && !active ? t.muted : t.foreground)
          .child(child && entry.assignment ? entry.label + " · " + entry.assignment : entry.label));
        if (child && width >= 310) {
          row.child(div().mr(5).text_size(10.5).font_medium().text_color(t[entry.status] || t.muted).child(stage));
        } else if (!entry.agent && width > 220) {
          row.child(div().mr(5).text_size(10).text_color(t.dim).child("task"));
        }
      }
      tree.child(row.child(dot(entry, t)));
    }
    setAgentOrder(order);
    if (!model.roots.length && !rail) tree.child(div().px(8).text_color(t.dim).child("No active sessions"));
    return v_flex().size_full().bg(t.chrome).text_size(12.5).text_color(t.foreground)
      .pt(5)
      .child(tree)
      .when(show && completed.length > 0, el => {
        const count = completed.length - hidden;
        const label = "Prune " + count + " completed subagent" + (count === 1 ? "" : "s");
        const actions = (rail ? v_flex() : h_flex()).flex_none().items_center().gap(4).px(rail ? 2 : 10).py(3);
        if (!rail) actions.child(div().flex_1().text_size(11).text_color(t.muted).truncate()
          .child(hidden ? hidden + " pruned" : count + " completed"));
        if (hidden) actions.child(h_flex().id("restore-subagents").role("button")
          .accessibility_label("Restore pruned subagents").tooltip("Restore pruned subagents")
          .h(24).px(6).rounded(5).items_center().text_color(t.accent).cursor_pointer()
          .hover(s => s.bg(t.hover)).on_click(() => setShared(key, [])).child(rail ? "↶" : "Restore"));
        if (count) actions.child(h_flex().id("prune-subagents").role("button")
          .accessibility_label(label).tooltip(label + " from this space · Restore anytime")
          .size(26).rounded(5).items_center().justify_center().cursor_pointer()
          .hover(s => s.bg(t.hover)).on_click(() => setShared(key, completed))
          .child(svg("mods/workspace-chrome/archive.svg").size(16).text_color(t.foreground)));
        return el.child(actions);
      })
      .when(rail, el => el.child(h_flex().id("expand-sidebar").h(28).flex_none()
        .justify_center().items_center().cursor_pointer().tooltip("Expand sidebar")
        .on_click(() => {
          const saved = shared(JSON.stringify(["sidebar.width", shared("layout")]));
          run("layout.resize", { id: "sidebar", px: typeof saved === "number" && saved >= 185 ? saved : 536 });
        }).child("»")));
  }
}
