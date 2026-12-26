import { View, div, image } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { purposes, chooseFlavor } from "./purposes.js";
import { commandCenterFocused, watchFocus } from "./focus.js";
import { widgets } from "./widgets.js";
import { openApp } from "./open-app.js";
import { avatarFor } from "./avatars.js";
import { Connections } from "./connections.js";
import * as herdr from "herdr";
import { filters, parseCatalog, search } from "./library.js";

/** @typedef {Record<string,`#${string}`>} Palette */
/** @typedef {import("./library.js").Template} Template */
/** @typedef {ReturnType<typeof purposes>[number] & {gridTitle?:string}} Purpose */
/** @typedef {import("gpui-kit").AsyncContext} Async */
/** @typedef {import("gpui-kit").Context} Context */
// Only the WebKit host can arm a drag from a library row.
const { appHome, checking, readTextFile, theme, beginLibraryDrag } =
  /** @type {typeof herdr & {beginLibraryDrag?: (id: string) => void}} */ (herdr);
const path = "/mods/clay-library/catalog.json";
// The installer embeds the same reviewed catalog as a first-frame snapshot.
// Switching tabs never has to wait on filesystem reads or provider discovery.
function initialCatalog() {
  try { return parseCatalog("__WEBKIT_AGENT_CATALOG__"); }
  catch { return []; }
}

// Retain search text and preferences independently as the active tab changes.
/** @param {boolean} agents */
function pane(agents) {
  const preference = agents ? "clay.library." : "clay.apps.";
  let mode = "list";
  try { if (localStorage.getItem(preference + "view") === "grid") mode = "grid"; }
  catch { /* A missing preference uses the list. */ }
  const input = InputState.new({placeholder: agents ? "Search agents or tags…" : "Search apps or tags…"});
  const state = {agents, preference, mode, input, focused:false, selected:"", filter:"all"};
  input.on("change", (_e, ctx) => { state.selected = ""; ctx.notify(); });
  input.on("focus", (_e, ctx) => { state.focused = true; ctx.notify(); });
  input.on("blur", (_e, ctx) => { state.focused = false; ctx.notify(); });
  return state;
}

/** @param {Palette} t @param {string} id @param {string} label */
function action(t, id, label) {
  return h_flex().id("library-" + id).role("button").accessibility_label(label)
    .cursor_pointer().items_center().justify_center().rounded(6).flex_none()
    .text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground));
}

/** @param {boolean} grid @param {`#${string}`} ink */
function viewIcon(grid, ink) {
  const icon = v_flex().gap(grid ? 2 : 3);
  for (let i = 0; i < (grid ? 2 : 3); i++) {
    icon.child(h_flex().items_center().gap(2)
      .child(div().size(grid ? 6 : 3).rounded(1).bg(ink))
      .child(div().w(grid ? 6 : 9).h(grid ? 6 : 2).rounded(1).bg(ink)));
  }
  return icon;
}

export default class Library extends View {
  started = false;
  /** @type {ReturnType<typeof pane>} */
  state;
  columns = 3;
  /** @type {Template[]} */
  catalog = initialCatalog();
  connections = new Connections();
  /** @type {Map<string,string>} */
  flavors = new Map();
  hovered = "";
  swipe = {id:"", at:0, delta:0, locked:false};
  loading = false;
  failed = false;

  /** @param {unknown} _props @param {Async} cx */
  init(_props, cx) {
    watchFocus(cx);
    this.agents = pane(true);
    this.apps = pane(false);
    this.state = commandCenterFocused() ? this.agents : this.apps;
    this.reload(cx);
    if (this.state.agents) this.startAgents(cx);
  }

  /** @param {Async} cx */
  startAgents(cx) {
    if (this.started) return;
    this.started = true;
    this.connections.init(cx);
  }

  /** @param {Async} cx */
  reload(cx) {
    if (checking() || this.loading) return;
    this.loading = true;
    cx.spawn(async ctx => {
      try {
        this.catalog = parseCatalog(await readTextFile(appHome() + path));
        this.failed = false;
        this.agents.selected = "";
      } catch {
        this.failed = true;
      }
      this.loading = false;
      ctx.notify();
    });
  }

  /** @param {Context} cx */
  showAll(cx) {
    if (this.agents.input.value()) this.agents.input.set_value("");
    this.agents.filter = "all";
    this.agents.selected = "";
    this.hovered = "";
    if (!this.catalog.length || this.failed) this.reload(cx);
    cx.notify();
  }

  /** @param {Palette} t */
  viewChooser(t) {
    const controls = h_flex().flex_none().gap(2).p(2).rounded(8).bg(t.surface);
    for (const mode of ["list", "grid"]) {
      const current = this.state.mode === mode;
      const gallery = !this.state.agents && mode === "grid";
      const label = gallery ? "Open gallery · Grid view" : mode === "grid" ? "Grid view" : "List view";
      controls.child(action(t, "view-" + mode, label).tooltip(label).aria_selected(current)
        .w(27).h(24).bg(current ? t.selected : t.surface)
        .child(viewIcon(mode === "grid", current ? t.accent : t.muted))
        .on_click((_e, cx) => {
          if (gallery) {
            // Reopen the full gallery even when a search has hidden every card.
            if (this.state.input.value()) this.state.input.set_value("");
            this.state.filter = "all";
          } else if (this.state.mode === mode) return;
          this.state.mode = mode;
          this.hovered = "";
          try { localStorage.setItem(this.state.preference + "view", mode); } catch { /* Session only. */ }
          cx.notify();
        }));
    }
    return controls;
  }

  /** @param {Purpose} purpose */
  flavor(purpose) {
    const key = this.state.preference + "flavor." + purpose.id;
    if (!this.flavors.has(key)) {
      let saved = "";
      try { saved = localStorage.getItem(key) || ""; }
      catch { /* Storage is optional. */ }
      this.flavors.set(key, saved);
    }
    return chooseFlavor(purpose, this.flavors.get(key));
  }

  /** @param {Purpose} purpose @param {number} direction @param {Context} cx */
  cycle(purpose, direction, cx) {
    const {id, flavors} = purpose;
    const current = this.flavor(purpose);
    const index = flavors.findIndex(item => item.id === current.id);
    const next = flavors[(index + direction + flavors.length) % flavors.length];
    const key = this.state.preference + "flavor." + id;
    this.flavors.set(key, next.id);
    this.state.selected = id;
    try { localStorage.setItem(key, next.id); } catch { /* Session only. */ }
    cx.notify();
  }

  /** @param {Purpose} purpose @param {import("gpui-kit").ScrollWheelEvent} event
   * @param {Context} cx @param {boolean} [control] */
  wheel(purpose, event, cx, control = false) {
    const {x, y} = event.delta;
    const horizontal = Math.abs(x) > Math.abs(y);
    // Only the flavor control reserves a normal vertical wheel. The rest
    // of the card lets the library scroll unless Shift is pressed.
    if (!horizontal && !control && !event.modifiers?.shift) return;
    const delta = horizontal ? x : y;
    if (!delta || purpose.flavors.length < 2 || event.touch_phase === "cancelled") return;
    cx.stop_propagation();
    if (event.delta_lines) {
      this.cycle(purpose, -Math.sign(delta), cx);
      return;
    }
    const now = Date.now(), swipe = this.swipe;
    // One change per trackpad gesture, even during momentum.
    if (swipe.id !== purpose.id || event.touch_phase === "started" || now - swipe.at > 220 ||
        swipe.delta * delta < 0) {
      Object.assign(swipe, {id:purpose.id, delta:0, locked:false});
    }
    swipe.at = now;
    swipe.delta += delta;
    if (swipe.locked || Math.abs(swipe.delta) < 26) return;
    swipe.locked = true;
    this.cycle(purpose, -Math.sign(swipe.delta), cx);
  }

  /** @param {Palette} t @param {Purpose} purpose @param {boolean} current */
  row(t, purpose, current) {
    const grid = this.state.mode === "grid";
    const {id, name, flavors} = purpose;
    const flavor = this.flavor(purpose);
    const multiple = flavors.length > 1;
    const agents = this.state.agents;
    const appGrid = grid && !agents;
    const hint = !agents ? "Open in a new WebKit tab · " : beginLibraryDrag ? "Drag onto a site in Command Center · " : "";
    const label = name + " · " + flavor.name;
    const frame = div().id("library-card-" + id).relative().w_full().flex_none().h(appGrid ? 76 : grid ? 104 : 54)
      .when(multiple, el => el
        .on_hover((over, cx) => {
          if (over === (this.hovered === id)) return;
          this.hovered = over ? id : "";
          cx.notify();
        })
        .on_scroll_wheel((e, cx) => this.wheel(purpose, e, cx)));
    const button = action(t, "item-" + id, label).aria_selected(current)
      .size_full().min_w(0).rounded(8).bg(current ? t.selected : t.surface)
      .border(1).border_color(current ? t.accent : t.surface)
      .tooltip(hint + label + " · " + flavor.tags.join(" · "))
      .when(agents && !!beginLibraryDrag, el => el.on_mouse_down("left", () => {
        if (commandCenterFocused()) beginLibraryDrag?.(flavor.id);
      }))
      .on_click((_e, cx) => {
        if (commandCenterFocused() !== agents) return;
        this.state.selected = id;
        if (!agents) {
          this.hovered = "";
          openApp(id, flavor.id);
        }
        cx.notify();
      });
    const avatar = image(avatarFor(purpose)).size(grid && agents ? 40 : 34).flex_none();
    const title = div().w_full().font_semibold().text_color(t.foreground).child(appGrid ? purpose.gridTitle ?? name : name);
    const subtitle = div().id("library-flavor-" + id).w_full().text_color(t.muted).text_size(11)
      .when(multiple, el => el.tooltip(flavor.name + " · Scroll to change flavor")
        .on_scroll_wheel((e,cx) => this.wheel(purpose, e, cx, true)))
      .child(flavor.name);
    if (grid) {
      // GPUI interprets a numeric line height as a font-size multiplier.
      button.flex_col().px(appGrid ? 1 : 2).gap(appGrid ? 1 : 2).child(avatar);
      title.text_size(11.5);
      for (const caption of [title, subtitle]) {
        caption.text_center().flex_none();
        button.child(appGrid ? caption.line_height("14px").h(14).truncate()
          : caption.whitespace_normal().line_height("13px").max_h(26).overflow_hidden());
      }
    } else {
      button.px(8).gap(8).child(avatar)
        .child(v_flex().flex_1().min_w(0).gap(3)
          .when(multiple && this.hovered === id, el => el.pr(50))
          .child(title.truncate()).child(subtitle.truncate()));
    }
    frame.child(button);
    if (multiple && this.hovered === id) {
      for (const direction of [-1, 1]) {
        const prev = direction < 0;
        const caption = (prev ? "Previous" : "Next") + " flavor for " + name;
        const arrow = action(t, (prev ? "prev-" : "next-") + id, caption)
          .absolute().top(appGrid ? 11 : grid ? 14 : 15).w(grid ? 20 : 23).h(24).bg(t.raised)
          .text_size(18).text_color(t.foreground).tooltip(caption)
          .on_mouse_down("left", (_e,cx) => cx.stop_propagation())
          .on_scroll_wheel((e, cx) => this.wheel(purpose, e, cx, true))
          .on_click((_e, cx) => { cx.stop_propagation(); this.cycle(purpose, direction, cx); })
          .child(prev ? "‹" : "›");
        if (grid && prev) arrow.left(2);
        else arrow.right(grid ? 2 : prev ? 30 : 5);
        frame.child(arrow);
      }
    }
    return frame;
  }

  /** @param {Palette} t @param {Purpose[]} results @param {Purpose} choice */
  results(t, results, choice) {
    const grid = this.state.mode === "grid";
    const list = v_flex().id("library-results-" + this.state.mode).flex_1().min_h(0).gap(4)
      .overflow_y_scrollbar().mode("hover");
    if (grid) {
      for (let i = 0; i < results.length; i += this.columns) {
        const line = h_flex().w_full().flex_none().gap(4);
        for (let j = 0; j < this.columns; j++) {
          const item = results[i + j];
          const cell = div().flex_1().min_w(0);
          if (item) cell.child(this.row(t, item, choice === item));
          line.child(cell);
        }
        list.child(line);
      }
    } else {
      for (const item of results) list.child(this.row(t, item, choice === item));
    }
    if (!choice) {
      const empty = !this.catalog.length;
      list.child(div().py(8).whitespace_normal().text_color(t.muted)
        .child(!this.state.agents ? "No matching apps. Try a shorter search." :
          !empty ? "No agents match these filters." : this.loading ? "Loading agents…" :
          this.failed ? "Agent catalog unavailable." : "The agent catalog is empty."));
      if (this.state.agents && (!empty || !this.loading)) {
        const caption = empty ? "Reload agents" : "Show all agents";
        list.child(action(t, "show-all", caption).h(30).bg(t.surface).text_color(t.accent)
          .child(caption).on_click((_event, cx) => this.showAll(cx)));
      }
    }
    return list;
  }

  /** @param {Context} cx */
  render(cx) {
    const t = /** @type {Palette} */ (theme());
    const agents = commandCenterFocused();
    const state = agents ? this.agents : this.apps;
    if (state !== this.state) {
      this.state = state;
      this.hovered = "";
      this.swipe.id = "";
      if (agents) this.startAgents(cx);
    }
    const query = state.input.value();
    const groups = agents ? purposes(this.catalog) : widgets;
    // Index purpose names and flavor keywords together with the shared fuzzy search.
    const searchable = groups.map(p => ({ ...p.flavors[0], ...p }));
    const byId = new Map(groups.map(item => [item.id, item]));
    const results = search(searchable, query, state.filter).map(item => byId.get(item.id));
    const choice = results.find(item => state.selected === item.id) ?? results[0];
    const appGrid = !agents && state.mode === "grid";
    const root = v_flex().id(agents ? "agent-library" : "app-library").size_full().min_h(0)
      .px(appGrid ? 4 : state.mode === "grid" ? 6 : 10).pb(appGrid ? 4 : 8).gap(appGrid ? 4 : 8)
      .bg(t.chrome).text_color(t.foreground).text_size(12.5)
      .child(h_flex().h(36).pt(6).flex_none().items_center().gap(6)
        .child(div().text_size(15).font_semibold().child(agents ? "Agent library" : "App library"))
        .child(div().flex_1().text_color(t.muted).text_size(11)
          .accessibility_label(results.length + (agents ? " purpose" : " app") + (results.length === 1 ? "" : "s")).child(String(results.length)))
        .child(this.viewChooser(t))
        .when(agents, row => row.child(action(t, "reload", "Reload catalog").size(26).text_size(16)
          .tooltip("Reload " + appHome() + path).child("↻").on_click((_e, cx) => this.reload(cx)))))
      .child(h_flex().h(34).flex_none().items_center().px(8).rounded(8).border(1)
        .border_color(state.focused ? t.accent : t.border).bg(t.input)
        .child(Input.new(state.input).flex_1().h_full().text_size(12.5).text_color(t.foreground))
        .when(!!query, el => el.child(action(t, "clear", "Clear search").size(22).child("×")
          .on_click((_e, cx) => { state.input.set_value(""); state.selected = ""; this.hovered = ""; state.input.focus(); cx.notify(); }))));
    if (agents) {
      const tabs = h_flex().gap(3).flex_none();
      for (const [key, name] of filters) {
        const current = key === state.filter;
        tabs.child(action(t, "filter-" + key, name).aria_selected(current).h(26).px(6).text_size(11)
          .bg(current ? t.selected : t.surface).text_color(current ? t.foreground : t.muted).child(name)
          .on_click((_e, cx) => { if (key === "all") return this.showAll(cx); state.filter = key; state.selected = ""; this.hovered = ""; cx.notify(); }));
      }
      root.child(tabs);
      if (this.failed) root.child(div().text_color(t.blocked).whitespace_normal()
        .child(this.catalog.length ? "Could not reload catalog.json. Showing the previous agents." : "Check catalog.json and reload."));
    }
    root.child(this.results(t, results, choice));
    if (agents) root.child(this.connections.render(t));
    return root;
  }
}
