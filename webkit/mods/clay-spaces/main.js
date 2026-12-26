import { Background, PathBuilder, View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, appHome, checking, exec, home, layout, machines, notify, panes, props, readTextFile, run, setShared, shared, spaces, terminals, theme, updates } from "herdr";
import { version } from "./version.js";
import { spaceRenames } from "./migration.js";
import { choices, destination, localWork } from "./spaces.js";

const leadKey = "clay.orchestrator";
const launchKey = "clay.companyLaunch";

/** @type {Record<"dark" | "light", Record<"ink" | "outline" | "start" | "end" | "hover" | "pressed", `#${string}`>>} */
const leadColors = {
  dark:  { ink:"#eed7ff", outline:"#b98dcc", start:"#4b275b", end:"#411e4a", hover:"#562c62", pressed:"#5d3469" },
  light: { ink:"#522764", outline:"#87569b", start:"#f1eafa", end:"#fcf7fc", hover:"#eee0f5", pressed:"#e6d4f0" },
};

// GPUI's bg() accepts a solid color. Fade the path into that fill before
// the right corners so it follows the button width and native hover state.
/** @param {`#${string}`} color @param {number} height @param {number} radius */
function leadGradient(color, height, radius) {
  const path = PathBuilder.fill().move_to(radius, 0).line_to("100%", 0)
    .line_to("100%", height).line_to(radius, height)
    .arc_to(radius, radius, 0, false, true, 0, height - radius)
    .line_to(0, radius).arc_to(radius, radius, 0, false, true, radius, 0).close().build();
  const wash = Background.linear_gradient(90, color, Background.stop(`${color}00`, .78));
  return window.paint_path(path, wash).absolute().top(0).left(0).size_full();
}

export default class ClaySpaces extends View {
  config = /** @type {Record<string,any>} */ ({ toolbox: false });
  reading = false;
  launch = "";
  hostBuild = "";
  /** @param {unknown} _props @param {import("gpui-kit").AsyncContext} cx */
  init(_props, cx) {
    if (checking()) return;
    if (props()?.nativePreview && shared("layout") === "clay") {
      cx.spawn(async ctx => {
        try {
          const stamp = await exec("/usr/bin/printenv", ["HERDR_WEBKIT_BUILD"]);
          if (stamp.code === 0 && /^[0-9a-f]{6}$/.test(stamp.stdout.trim())) {
            this.hostBuild = stamp.stdout.trim();
            ctx.notify();
          }
        } catch { /* Older builds provide only the Herdr release. */ }
        try {
          const result = await exec("/usr/bin/printenv", ["HERDR_WEBKIT_LAUNCH"]);
          const tag = result.stdout.trim();
          if (result.code === 0 && /^\d+\.\d+\.\d+$/.test(tag) && localStorage.getItem(launchKey) !== tag) {
            this.launch = tag;
            ctx.notify();
          }
        } catch { /* A missing launch tag leaves the restored tabs alone. */ }
      });
    }
    /** @param {import("gpui-kit").AsyncContext} tick */
    const load = tick => {
      if (this.reading) return;
      this.reading = true;
      tick.spawn(async ctx => {
        try {
          const text = await readTextFile(appHome() + "/clay-data/workspace.local.json");
          const next = JSON.parse(text || "{}");
          if (JSON.stringify(next) !== JSON.stringify(this.config)) {
            this.config = next;
            ctx.notify();
          }
        } catch { /* Keep the last readable configuration during an edit. */ }
        finally { this.reading = false; }
      });
    };
    load(cx);
    cx.timer.every(5000, load);
  }

  // Only a restored, local WebKit workspace can perform the one-time migration.
  renamed = new Set();
  /** @param {import("herdr").SpaceInfo[]} all @param {string} folder */
  migrate(all, folder) {
    if (!props()?.nativePreview || checking() || shared("layout") !== "clay" ||
        !machines().some(m => !m.name && m.layout === "ready")) return;
    for (const change of spaceRenames(all, folder)) {
      if (this.renamed.has(change.id)) continue;
      this.renamed.add(change.id);
      const key = "clay.renamed." + change.id;
      try { if (localStorage.getItem(key) === change.name) continue; }
      catch { /* The in-memory set still protects this mount. */ }
      run("space.rename", change);
      try { localStorage.setItem(key, change.name); } catch { /* Session only. */ }
    }
  }

  pending = "";
  until = 0;

  /** @param {import("herdr").SpaceInfo | undefined} current */
  openOnLaunch(current) {
    if (!this.launch || !current || shared("layout") !== "clay") return;
    if (!current.machine && !machines().some(m => !m.name && m.layout === "ready")) return;
    const tag = this.launch;
    this.launch = "";
    // A mod reload creates a new sessionStorage. Remember only the last
    // handled launch, including remote starts, before dispatching any command.
    try {
      if (localStorage.getItem(launchKey) === tag) return;
      localStorage.setItem(launchKey, tag);
    } catch { return; }
    if (!current.machine) this.openView("Company", "local-company");
  }

  /** @param {string} name @param {string} folder */
  open(name, folder) {
    const action = destination(spaces(), name, folder);
    if (!action) return;
    const { command, args } = action;
    // A second click can arrive while Core is still creating the first tab.
    if (command === "space.new") {
      if (this.pending === name && Date.now() < this.until) return;
      this.pending = name;
      this.until = Date.now() + 1500;
    }
    run(command, args);
  }

  // A shortcut to a live root terminal. A recycled address must never acquire it.
  lead() {
    const local = new Set(spaces().filter(s => !s.machine).map(s => s.id));
    const live = terminals();
    const candidates = agents().filter(a => local.has(a.space) && a.pane &&
      (a.app === "codex" || a.program?.key === "codex")).flatMap(a => {
        const term = live.find(t => t.address === a.address && t.state === "live" && !t.parent);
        return Number.isSafeInteger(term?.created_ms) ? [{agent:a, created:term.created_ms}] : [];
      });
    let pin = /** @type {any} */ (this.config)?.orchestrator;
    try {
      const saved = localStorage.getItem(leadKey);
      if (saved != null) pin = JSON.parse(saved);
    } catch { /* Use the profile default if local storage is unavailable. */ }
    return {current:candidates.find(c => c.agent.focused), target:candidates.find(c =>
      c.agent.address === pin?.address && c.created === pin?.created_ms)};
  }

  /** @param {import("gpui-kit").ClickEvent} event @param {import("gpui-kit").Context} cx */
  orchestrate(event, cx) {
    const {current, target} = this.lead();
    const clear = event.modifiers?.alt;
    if (!clear && !event.modifiers?.shift && target) {
      setShared("clay.agent.preview", "");
      run("pane.focus", {terminal:target.agent.address});
      return;
    }
    if (!clear && !current) {
      notify({title:"Select a local Codex session, then click Orchestrator to pin it."});
      return;
    }
    try {
      localStorage.setItem(leadKey, JSON.stringify(clear ? null :
        {address:current.agent.address, created_ms:current.created}));
      cx.notify();
      notify({title:clear ? "Orchestrator shortcut cleared" : "Current Codex session pinned as Orchestrator"});
    } catch { notify({title:"Could not save the Orchestrator shortcut"}); }
  }

  /** @param {string} name @param {string} mod */
  openView(name, mod) {
    const current = spaces().find(s => s.active);
    const local = mod !== "clay-board";
    if (local && current?.machine) {
      notify({ title: "Select a local space to open " + name });
      return;
    }
    const existing = current?.tabs.find(tab => tab.panes === 1 && (local || tab.name === name)
      && panes().some(p => p.tab === tab.id && p.mod === mod));
    if (existing) {
      run("tab.select", { id: existing.id });
      return;
    }
    const key = [current?.id, mod, name].join("/");
    if (this.pending === key && Date.now() < this.until) return;
    this.pending = key;
    this.until = Date.now() + 1000;
    const part = name === "Epics" ? "Goals" : name;
    run("tab.new", local ? { name: mod === "local-company" ? "Command Center" : name, mod } : { name, mod, props: { part } });
  }

  /** @param {import("gpui-kit").Context} cx */
  render(cx) {
    const t = /** @type {Record<string, `#${string}`>} */ (theme());
    const all = spaces();
    if (this.launch) this.openOnLaunch(all.find(s => s.active));
    const root = /** @type {{children?: {id: string, children?: {id: string, size?: {px?: number}}[], size?: {px?: number}}[]}} */ (layout());
    const workspace = root?.children?.find(c => c.id === "clay-workspace") ?? root;
    const width = workspace?.children?.find(c => c.id === "sidebar")?.size?.px ?? 536;
    const narrow = width < 185;
    const folder = home() + "/projects";
    this.migrate(all, folder);
    const work = localWork(all, agents(), terminals(), this.config, home());
    const visible = work.grouped ? all.map(s => ({ ...s, active: s.id === work.target })) : all;
    const options = choices(visible, folder, home());
    const selected = options.find(choice => choice.selected && choice.fixed);
    const serialized = JSON.stringify({ ...work, selected: selected?.space?.id, label: selected?.name });
    if (!checking() && shared("clay.work") !== serialized) setShared("clay.work", serialized);
    const buttons = options.map(({ name, space, fixed, selected: active }) => {
      const purpose = fixed ? (name === "Main" ? "Current projects and tickets" : "Skills, tools and infrastructure for Main")
        + " · ~/projects" : name + " · " + space.folder;
      return h_flex().id("space-" + (space?.id || name)).role("button").aria_selected(active)
        .accessibility_label(name).tooltip(purpose).cursor_pointer()
        .flex_1().min_w(0).h(30).items_center().justify_center().rounded(7).font_medium()
        .bg(active ? t.accent : t.surface).text_color(active ? t.accent_foreground : t.muted)
        .when(!active, el => el.hover(s => s.bg(t.hover).text_color(t.foreground)))
        .on_click(() => {
          if (fixed) this.open(name, folder);
          else if (!active) run("space.select", { id: space.id });
        }).truncate().child(narrow ? name[0] : name);
    });
    const native = props()?.nativePreview;
    const views = native ? [["Orchestrator", "lead"], ["Company", "local-company"]]
      : [["Epics", "clay-board"], ["Gantt", "clay-board"]];
    const lead = native ? this.lead().target : null;
    if (native && !checking()) {
      const pin = lead ? JSON.stringify({address: lead.agent.address, created_ms: lead.created}) : "";
      if (shared("clay.orchestrator.pin") !== pin) setShared("clay.orchestrator.pin", pin);
    }
    const colors = native ? leadColors[cx.theme().appearance] : null;
    const stack = width < 96;
    const compact = width < (native ? 230 : 220);
    const gap = narrow ? 3 : 7;
    // Stay within the existing 116px sidebar block, including the 36px space row.
    const rowHeight = native ? 54 : 60;
    const actionHeight = stack ? (rowHeight + gap) / views.length - gap : rowHeight;
    const navigation = (stack ? v_flex() : h_flex()).h(rowHeight).flex_none().gap(gap);
    for (const [name, mod] of views) {
      const label = mod === "local-company" ? "Command Center" : name;
      const key = label.toLowerCase().replace(" ", "-");
      const icon = name === "Epics" ? "company" : name.toLowerCase();
      const primary = mod === "lead";
      const selected = !primary && all.find(s => s.active)?.tabs.some(tab => tab.active && tab.panes === 1
        && (native || tab.name === name) && panes().some(p => p.tab === tab.id && p.mod === mod));
      const tip = primary ? (lead ? "Focus Orchestrator" : "Pin the current Codex session") +
        " · Shift-click to reassign · Option-click to clear the shortcut" : "Open or focus " + label;
      const vertical = width < (native ? 340 : 440);
      const labelSize = !vertical ? 14 : native && width < 260 ? 11 : 12;
      const radius = stack ? 5 : 9;
      const action = (vertical ? v_flex() : h_flex()).id("open-" + key).role("button")
        .accessibility_label(label).when(!primary, el => el.aria_selected(!!selected)).tooltip(tip)
        .cursor_pointer().h(actionHeight).min_w(0).rounded(radius).items_center().justify_center()
        .when(stack, el => el.w_full()).when(!stack, el => el.flex_1())
        .gap(vertical ? 2 : 8).bg(primary ? colors.end : selected ? t.selected : t.surface)
        .text_color(primary ? colors.ink : t.foreground)
        .hover(s => s.bg(primary ? colors.hover : t.hover))
        .when(primary, el => el.relative().border(1).border_color(colors.outline)
          .active(s => s.bg(colors.pressed)).child(leadGradient(colors.start, actionHeight - 2, radius - 1)))
        .on_click((event, cx) => primary ? this.orchestrate(event, cx) : this.openView(name, mod))
        .child(svg("mods/clay-spaces/" + icon + ".svg").size(stack ? 12 : primary ? 23 : 19)
          .text_color(primary ? colors.ink : t.accent))
        .when(!compact, el => el.child(div().text_size(labelSize).font_semibold().child(label)));
      navigation.child(action);
    }
    const host = native ? updates().app.version : "";
    const details = "Herdr " + host + (this.hostBuild ? " · " + this.hostBuild : "") + " · WebKit UI " + version;
    const compactBuild = this.hostBuild && width >= 162 ? this.hostBuild + " · UI " + version : "UI " + version;
    return v_flex().size_full().bg(t.chrome).justify_center().px(narrow ? 2 : 12).gap(native ? 4 : 8)
      .text_size(12.5).text_color(t.foreground)
      .when(native, el => el.child(div().id("webkit-version").h(14).w_full().flex_none()
        .text_center().line_height("14px").text_size(width < 54 ? 9 : 10.5).font_family("Menlo")
        .text_color(t.muted).accessibility_label(details).tooltip(details)
        .child(stack ? version : width < (this.hostBuild ? 300 : 238) ? compactBuild : details)))
      .child(navigation)
      .child(h_flex().w_full().min_w(0).bg(t.surface).rounded(9).p(3).gap(3).children(buttons));
  }
}
