import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, appHome, checking, exec, props, readTextFile, run, shared, terminals, theme, window, writeTextFile } from "herdr";
import { gantt } from "./gantt.js";
import { Details } from "./details.js";
import { byEffort, indexBoard, liveSessions, readState, snapshot } from "./board.js";

/** @typedef {Record<string, `#${string}`>} Palette */
/** @typedef {import("gpui-kit").AsyncContext} Async */
/** @typedef {ReturnType<typeof indexBoard>} Board */
/** @typedef {import("./board.js").Ticket} Ticket */
/** @typedef {ReturnType<typeof liveSessions>} Links */
/** @param {Palette} t @param {string} id @param {string} name @param {string} tip */
function button(t, id, name, tip) {
  return h_flex().id(id).role("button").accessibility_label(tip).cursor_pointer().tooltip(tip)
    .h(28).items_center().justify_center().px(7).rounded(6).text_color(t.muted)
    .hover(s => s.bg(t.hover).text_color(t.foreground)).child(name);
}

/** @param {Palette} t @param {string} status */
function mark(t, status) {
  const token = status === "active" ? "working" : status;
  return div().size(7).rounded_full().flex_none().bg(t[token] || t.dim);
}

/** @param {Palette} t @param {string} name @param {string} path */
function launch(t, name, path) {
  return button(t, "view-" + name, name + " ↗", "Open " + name + " in the browser · requires the Scenes server")
    .on_click((_e, cx) => cx.open_url("http://localhost:5173/" + path));
}

/** Same centered viewBox in both states. Match the slot to the first text line.
 * @param {Palette} t @param {boolean} open */
function chevron(t, open) {
  return h_flex().size(18).flex_none().items_center().justify_center()
    .child(svg("mods/workspace-chrome/chevron-" + (open ? "down" : "right") + ".svg")
      .size(14).text_color(t.muted));
}

/** @type {Record<string, [string, string, string]>} */
const serverStates = {
  checking: ["…", "Checking Scenes server", ""],
  stopped: ["Start", "Start Scenes server on localhost:5173", "start"],
  running: ["Stop", "Stop Scenes server · clears Orbit results and disconnects browser views", "stop"],
  starting: ["Starting…", "Starting Scenes server", ""],
  stopping: ["Stopping…", "Stopping Scenes server", ""],
  busy: ["In use", "Scenes is running · finish active Orbit jobs before stopping", ""],
  occupied: ["Port busy", "Another server is using localhost:5173", ""],
  error: ["Retry", "Check Scenes server again · run pnpm dev in Scratchpad for diagnostics", "status"],
};

/** @param {Palette} t @param {ClayBoard} board */
function serverButton(t, board) {
  const [label, tip, action] = serverStates[board.sceneState];
  const color = board.sceneState === "error" || board.sceneState === "occupied" ? t.blocked
    : board.sceneState === "running" || board.sceneState === "busy" ? t.done : t.accent;
  const control = h_flex().id("scene-server").role("button").accessibility_label(tip).tooltip(tip)
    .h(26).px(8).rounded(6).items_center().bg(t.surface).text_color(color).font_medium().child(label);
  if (action) control.cursor_pointer().hover(s => s.bg(t.hover))
    .on_click((_e, cx) => board.scenes(action, cx));
  return control;
}

/** @param {Palette} t @param {ClayBoard} board */
function actions(t, board) {
  const row = h_flex().size_full().items_center().justify_center().gap(1).px(6).pt(10).text_size(11.5);
  row.child(launch(t, "Scenes", "?view=scenes"))
    .child(h_flex().id("scene-list").role("button").accessibility_label("Show or hide scene shortcuts")
      .tooltip("Show or hide scene shortcuts").cursor_pointer().size(28).flex_none().rounded(6)
      .items_center().justify_center().hover(s => s.bg(t.hover)).child(chevron(t, board.showScenes))
      .on_click((_e, cx) => { board.showScenes = !board.showScenes; cx.notify(); }))
    .child(serverButton(t, board));
  return row;
}

export default class ClayBoard extends View {
  /** @type {Details | null} */
  activity = null;
  filter = "all";
  showScenes = false;
  sceneState = "checking";
  sceneRequest = 0;
  timeline = { folded: new Set(), selection: "", filter: "all" };
  /** @type {Board | null} */
  board = null;
  /** @type {Set<string>} */
  expanded = new Set();
  text = "";
  error = "";
  saving = false;
  reading = false;
  saved = "";

  /** @param {unknown} _props @param {Async} cx */
  init(_props, cx) {
    const part = props()?.part;
    if (checking()) return;
    if (part === "activity") {
      this.activity = new Details();
      cx.timer.every(400, tick => {
        const key = shared("clay.agent.preview");
        if (!key) this.activity?.clear();
        else if (window()?.visible !== false) this.activity?.poll(String(key), tick);
      });
      return;
    }
    if (part === "sidebar" && !props()?.nativePreview) {
      this.scenes("status", cx);
      cx.timer.every(5000, tick => {
        if (window()?.visible !== false) this.scenes("status", tick);
      });
    }
    this.reload(cx);
    cx.timer.every(2000, tick => {
      if (window()?.visible !== false) this.reload(tick);
    });
  }

  close() { this.activity?.scroll.release(); }

  /** @param {string} action @param {Async} cx */
  scenes(action, cx) {
    if (checking() || props()?.nativePreview || this.sceneState === "starting" || this.sceneState === "stopping") return;
    const id = ++this.sceneRequest;
    if (action !== "status") {
      this.sceneState = action === "start" ? "starting" : "stopping";
      cx.notify();
    }
    cx.spawn(async ctx => {
      let next = "error";
      try {
        const script = appHome() + "/clay-data/scenes.py";
        const result = await exec("/usr/bin/python3", ["-I", "-B", script, action], { timeout: action === "status" ? 3000 : 10000 });
        const state = result.stdout.trim();
        if (result.code === 0 && ["running", "stopped", "busy", "occupied"].includes(state)) next = state;
      } catch { /* Keep command output and paths out of the sidebar. */ }
      if (id !== this.sceneRequest) return;
      if (this.sceneState === next) return;
      this.sceneState = next;
      ctx.notify();
    });
  }

  /** @param {Async} cx */
  reload(cx) {
    if (this.reading) return;
    this.reading = true;
    cx.spawn(async ctx => {
      try {
        const text = await readTextFile(appHome() + "/clay-data/state.json");
        if (!text) throw Error("No state");
        if (this.text === text && !this.error) return;
        this.board = indexBoard(readState(text));
        this.text = text;
        this.error = "";
        ctx.notify();
      } catch {
        if (!this.error) {
          this.error = this.board ? "Showing last good data · Check state.json" : "Cannot load state.json";
          ctx.notify();
        }
      } finally { this.reading = false; }
    });
  }

  /** @param {Async} cx */
  refresh(cx) {
    if (checking() || this.saving) return;
    this.reload(cx);
    this.saving = true;
    const status = snapshot(agents(), Date.now());
    cx.spawn(async ctx => {
      const path = appHome() + "/clay-data/status.local.json";
      try {
        const previous = await readTextFile(path);
        await writeTextFile(path, JSON.stringify(status, null, 2) + "\n", previous);
        const now = new Date(status.at);
        this.saved = "Saved " + [now.getHours(), now.getMinutes()].map(n => String(n).padStart(2, "0")).join(":");
      } catch {
        this.saved = "Snapshot failed";
      } finally {
        this.saving = false;
        ctx.notify();
      }
    });
    cx.notify();
  }

  /** @param {Palette} t @param {string} id @param {string} title */
  disclosure(t, id, title) {
    const open = this.expanded.has(id);
    return h_flex().id("toggle-" + id).role("button").accessibility_label((open ? "Collapse " : "Expand ") + title).items_start()
      .gap(5).cursor_pointer().tooltip(title).rounded(6).py(6).px(4).hover(s => s.bg(t.hover))
      .on_click((_e, cx) => {
        if (open) this.expanded.delete(id);
        else this.expanded.add(id);
        cx.notify();
      })
      .child(chevron(t, open))
      .child(div().flex_1().min_w(0).whitespace_normal().line_height("18px").font_medium().child(title));
  }

  /** @param {Palette} t @param {Ticket} ticket @param {Board} data */
  ticket(t, ticket, data) {
    const block = v_flex().gap(3).child(this.disclosure(t, ticket.id, ticket.title).child(mark(t, ticket.status).mt(5.5)));
    if (!this.expanded.has(ticket.id)) return block;
    const body = v_flex().pl(14).gap(5).text_size(12).text_color(t.muted);
    body.child(div().text_color(t.accent).child("Ticket · " + ticket.status))
      .child(div().whitespace_normal().child("Done when · " + ticket.doneWhen))
      .child(div().whitespace_normal().child("Next · " + ticket.next));
    for (const session of data.sessions.filter(s => s.ticket === ticket.id)) {
      body.child(h_flex().gap(6).items_center().child(mark(t, session.status))
        .child(div().flex_1().truncate().child(session.title + " · " + session.status)));
    }
    return block.child(body.pb(6));
  }

  /** @param {Palette} t @param {Board} data */
  filters(t, data) {
    const group = h_flex().id("project-filters").gap(4).flex_none();
    for (const [key, label] of [["all","All"],["blocked","Blocked"],["active","Active"],["open","Open"]]) {
      const count = data.tickets.filter(item => item.status === key).length;
      const text = key === "all" ? label : label + " " + count;
      const selected = this.filter === key;
      group.child(h_flex().id("projects-" + key).role("button").accessibility_label(text).aria_selected(selected)
        .tooltip(key === "all" ? "Show all projects" : "Show " + label.toLowerCase() + " tickets")
        .cursor_pointer().items_center().justify_center().h(26).px(7).rounded(6).text_size(11).font_medium()
        .bg(selected ? t.selected : t.surface).text_color(selected ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).child(text)
        .on_click((_e,cx) => { this.filter = key; cx.notify(); }));
    }
    return group;
  }

  /** @param {Palette} t @param {Board} data @param {Links} links @param {boolean} sidebar */
  goals(t, data, links, sidebar) {
    const live = byEffort(data, links);
    const filter = sidebar ? this.filter : "all";
    const order = ["blocked", "active", "open"];
    return data.goals.flatMap(goal => {
      const tickets = data.tickets.filter(item => data.path(item.id)[0] === goal.id &&
        (filter === "all" || item.status === filter));
      if (filter !== "all" && !tickets.length) return /** @type {ReturnType<typeof div>[]} */ ([]);
      const next = order.map(status => tickets.find(item => item.status === status)).find(Boolean);
      const { done, total, fraction } = data.progress(goal.id);
      const open = this.expanded.has(goal.id);
      const card = v_flex().relative().flex_none().p(10).rounded(10).gap(6).bg(t.surface)
        .child(this.disclosure(t, goal.id, goal.codename || goal.title)
          .when(!!goal.emoji, el => el.pr(42).min_h(34)))
        .when(!!goal.emoji, el => el.child(h_flex().absolute().top(8).right(10).size(36)
          .items_center().justify_center().text_size(28).child(goal.emoji)))
        .when(!!goal.codename && (!sidebar || open), el => el.child(div().px(5).text_size(12).text_color(t.muted).whitespace_normal().child(goal.title)))
        .child(h_flex().items_center().gap(10).px(4).pb(3)
          .when(!!goal.kind, el => el.child(div().text_color(t.muted).text_size(10.5).child(goal.kind)))
          .child(div().flex_1().h(5).bg(t.border).rounded(3).overflow_hidden()
            .when(fraction > 0, el => el.child(div().h(5).w(`${100 * fraction}%`).bg(t.done).rounded(3))))
          .child(div().text_size(11).text_color(t.muted).child(total ? done + "/" + total + " tickets" : "No tickets")));
      if (sidebar && !open && next) {
        const state = next.status === "blocked" ? "Blocked" : next.status === "active" ? "Active" : "Open";
        const color = next.status === "blocked" ? t.blocked : t.accent;
        card.child(v_flex().id("next-" + goal.id).role("button").accessibility_label("Inspect " + next.title)
          .tooltip("Expand the ticket and its effort").cursor_pointer().rounded(6).p(6).gap(5)
          .bg(t.chrome).hover(s => s.bg(t.hover))
          .child(h_flex().gap(6).items_start()
            .child(div().text_size(11).font_semibold().text_color(color).child(state))
            .child(div().flex_1().min_w(0).text_size(12).font_medium().whitespace_normal().child(next.title)))
          .child(div().text_size(12).line_height("17px").whitespace_normal().text_color(t.muted).child(next.next))
          .on_click((_e, cx) => {
            for (const id of data.path(next.id)) this.expanded.add(id);
            cx.notify();
          }));
      }
      for (const effort of data.efforts.filter(e => e.goal === goal.id)) {
        const matches = tickets.filter(item => item.effort === effort.id);
        if (filter !== "all" && !matches.length) continue;
        const sessions = (live.get(effort.id) ?? []).filter(link => matches.some(item => item.id === link.ticket));
        if (!open && !sessions.length) continue;
        const progress = data.progress(effort.id);
        const group = v_flex().border_t(1).border_color(t.border).pt(4);
        if (open) group.child(this.disclosure(t, effort.id, effort.title).text_color(t.accent)
          .child(div().text_size(11).line_height("18px").child(progress.done + "/" + progress.total)));
        else group.child(div().px(4).text_size(11.5).text_color(t.muted).whitespace_normal().child(effort.title));
        for (const link of sessions) {
          const label = "Live · " + link.title + " · " + link.status;
          const tip = "Focus " + link.title + " · " + data.ticket.get(link.ticket).title + " · " + link.address;
          const indicator = link.status === "working"
            ? svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900)
            : link.status === "idle" ? div().size(8).rounded_full().bg("#9da0a6") : mark(t, link.status);
          group.child(h_flex().id("live-" + link.address).role("button").accessibility_label(tip)
            .gap(6).px(4).h(26).items_center().rounded(5).cursor_pointer().hover(s => s.bg(t.hover))
            .tooltip(tip).text_color(t.accent).text_size(12)
            .child(h_flex().size(12).flex_none().items_center().justify_center().child(indicator))
            .child(div().flex_1().min_w(0).truncate().child(label)).child("↗")
            .on_click((_e, cx) => {
              cx.stop_propagation();
              run(link.pane ? "pane.focus" : "terminal.peek", { terminal: link.address });
            }));
        }
        if (open && this.expanded.has(effort.id)) {
          group.child(v_flex().pl(10).children(matches
            .map(ticket => this.ticket(t, ticket, data))));
        }
        card.child(group);
      }
      return card;
    });
  }

  render() {
    const t = /** @type {Palette} */ (theme());
    const part = props()?.part;
    const sidebar = part === "sidebar";
    if (part === "activity") {
      const key = shared("clay.agent.preview");
      if (checking() || !this.activity) return div();
      if (key) return this.activity.render(t, String(key));
      this.activity.clear();
      // Selection also clears on focus changes and when a child disappears.
      run("layout.hide", {id: "clay-activity"});
      return div();
    }
    const timeline = part === "Gantt";
    const root = v_flex().size_full().min_h(0).bg(sidebar ? t.chrome : t.background)
      .text_color(t.foreground).text_size(sidebar ? 12.5 : 14);
    if (sidebar && !props()?.nativePreview) {
      root.child(div().h(46).flex_none().child(actions(t, this)));
      if (this.showScenes) {
        root.child(v_flex().px(12).gap(2).flex_none().text_size(12)
          .child(h_flex().child(launch(t, "Agent Studio", "?view=studio").flex_1()))
          .child(h_flex().child(launch(t, "City", "").flex_1()).child(launch(t, "Work graph", "?view=graph").flex_1()))
          .child(h_flex().child(launch(t, "Orbit", "?view=orbit").flex_1()).child(launch(t, "Decision Flow", "?view=flow").flex_1()))
          .child(h_flex().child(launch(t, "Solstice", "?view=effects").flex_1()).child(launch(t, "Spatial graph", "?view=spatial").flex_1())));
      }
    }
    const board = this.board;
    const panel = v_flex().flex_1().min_h(0).px(sidebar ? 12 : 28).pt(sidebar ? 6 : 24).gap(12);
    if (sidebar) {
      panel.child(h_flex().items_center().flex_none().h(32)
        .child(div().flex_1().font_semibold().text_size(15).child("Project work"))
        .when(!!board, el => el.child(div().text_size(11).text_color(t.muted)
          .child(board.sample ? "Sample data" : board.tickets.filter(item => item.status !== "done").length + " remaining"))));
      if (board) panel.child(this.filters(t, board));
    }
    if (this.error) panel.child(div().text_color(t.blocked).text_size(11).child(this.error));
    const list = v_flex().id(timeline ? "items-Gantt" : "items-Goals").flex_1().min_h(0).gap(10)
      .when(!timeline, el => el.overflow_y_scrollbar().mode("hover"));
    if (board && timeline) list.child(gantt(t, board, this.timeline));
    else if (board) {
      /** @type {Record<string,string>} */
      let links = {};
      try { links = JSON.parse(String(shared("clay.work") || "{}"))?.links ?? {}; }
      catch { /* Explicit ticket labels remain usable while shared state is unavailable. */ }
      const cards = this.goals(t, board, liveSessions(terminals(), agents(), links), sidebar);
      if (!cards.length) list.child(div().text_color(t.muted).child(this.filter === "all" ? "No epics yet" : "No " + this.filter + " tickets"));
      else list.children(cards);
    } else if (!this.error) list.child("Loading Clay…");
    if (sidebar) return root.child(panel.pb(10).child(list));
    const footer = h_flex().h(44).flex_none().items_center().border_t(1).border_color(t.border)
      .gap(5).text_size(11).text_color(t.muted)
      .child(div().flex_1().min_w(0).truncate().child([board ? board.sample ? "Sample data" : "Workspace" : "", this.saved].filter(Boolean).join(" · ")))
      .child(button(t, "sync", this.saving ? "Saving…" : "↻ Refresh", "Reload records and save local agent counts")
        .on_click((_e, cx) => this.refresh(cx)));
    return root.child(panel.child(list).child(footer));
  }
}
