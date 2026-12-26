// Use only Herdr's live metadata. Never inspect command arguments or screen text.
/** @typedef {Record<string, any>} Terminal */
/** @typedef {{ address: string, created: number, parent?: string, owner?: string, children: Entry[],
 * agent: boolean, listed?: boolean, internal?: string, status: string, program: import("herdr").Program, pane?: string,
 * assignment?: string, stage?: string, label: string, purpose: string, summary: string, app: string, space?: string }} Entry */

/** @param {string} value */
const clean = value => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";

// OMP prefixes live titles with π, a spinner and/or a private-use icon.
// Only remove this signature, preserving ordinary Pi names and π notation.
// Both native mods load their own modules. tests/agents-titles covers parity.
const piDecoration = /^(?:π|Pi)\s+(?:[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏](?:\s+\p{Co})?|(?:>\s+)?\p{Co})(?:\s+|$)/u;
/** @param {string} value */
const displayName = value => clean(value).replace(piDecoration, "");

/** @param {string} app @param {string} status @param {string} context */
function activity(app, status, context) {
  const where = context ? " in " + context : "";
  switch (status) {
    case "working": return app + " is working" + where + ".";
    case "idle": return app + " is idle" + where + ".";
    case "blocked": return app + " needs attention" + where + ".";
    case "done": return app + " finished its last task" + where + ".";
    default: return context ? app + where : "No task description reported.";
  }
}

/** @param {Entry} a @param {Entry} b */
function oldest(a, b) {
  const id = (/** @type {string} */ address) => Number(address.match(/\d+$/)?.[0] ?? 0);
  return a.created - b.created || id(a.address) - id(b.address) ||
    (a.address < b.address ? -1 : a.address > b.address ? 1 : 0);
}

/**
 * @param {Terminal[]} terminals
 * @param {import("herdr").AgentInfo[]} agents
 * @param {import("herdr").PaneInfo[]} panes
 * @param {import("herdr").TabInfo[]} tabs
 * @param {ReturnType<typeof import("herdr").focused>} focus
 */
export function overview(terminals, agents, panes, tabs, focus) {
  const live = new Map(terminals.filter(t => t.state === "live").map(t => [t.address, t]));
  const listed = new Map(agents.map(a => [a.address, a]));
  const attached = new Map(panes.filter(p => p.terminal).map(p => [p.terminal, p]));
  const named = new Map(tabs.filter(t => t.named).map(t => [t.id, displayName(t.name)]));
  /** @type {Map<string, Entry>} */
  const entries = new Map();
  for (const address of new Set([...live.keys(), ...listed.keys(), ...attached.keys()])) {
    const term = live.get(address);
    const a = listed.get(address);
    const p = attached.get(address);
    const program = a?.program ?? p?.program ?? term?.program;
    const state = a?.status ?? p?.status ?? term?.status;
    const status = state === "error" ? "blocked" : state || "unknown";
    const agent = term?.internal !== "task" && Boolean(a || program?.agent || state || term?.report?.app);
    const app = program?.name || a?.app || term?.report?.app || (agent ? "Agent" : "Terminal");
    const liveTitle = clean(a?.title || p?.title || term?.title).replace(/^[✋⏳•●\uFE0F ]+/u, "");
    const title = liveTitle.replace(piDecoration, "");
    const detail = title !== address && title.toLowerCase() !== app.toLowerCase()
      && !/^(?:~?\/|\S+@\S+:)/.test(title) ? title : "";
    const project = (p?.cwd || term?.last_cwd || term?.cwd || "").split("/").filter(Boolean).pop();
    const tab = named.get(a?.tab ?? p?.tab);
    const label = clean(term?.labels?.["clay.purpose"]) || displayName(a?.pane_name || p?.name)
      || (tab === app && title !== liveTitle && detail ? detail : tab)
      || displayName(term?.name) || detail || term?.template || app;
    const words = label.split(/\s+/);
    const purpose = words.length > 1 ? words.slice(0, 4).join(" ")
      : label + " " + (project && project !== label ? project : agent ? "session" : "terminal");
    const context = [project, p?.branch].filter(Boolean).join(" · ");
    const summary = clean(term?.labels?.["clay.summary"]) ||
      (detail && detail !== purpose ? detail : words.length > 4 ? label : "") ||
      activity(app, status, context);
    entries.set(address, {
      address, created: Number.isFinite(term?.created_ms) ? term.created_ms : Infinity,
      parent: term?.parent, children: [], agent, listed: Boolean(a), status, program, internal: term?.internal,
      owner: term?.owner, pane: p?.pane || a?.pane || term?.ownerPane,
      assignment: term?.assignment, stage: term?.stage,
      label, purpose, summary, app, space: a?.space_name
    });
  }

  // Link once, even when a child also has its own pane. Break malformed cycles.
  const ordered = [...entries.values()].sort(oldest);
  // Resolve each chain first. Even an earlier child pointing into a later cycle
  // must terminate. Promote the oldest member of each malformed loop.
  const linked = new Set();
  for (const item of ordered) {
    const chain = [];
    const seen = new Set();
    let next = item;
    while (next && !linked.has(next)) {
      if (seen.has(next)) {
        const loop = chain.slice(chain.indexOf(next)).sort(oldest);
        loop[0].parent = undefined;
        break;
      }
      chain.push(next);
      seen.add(next);
      next = entries.get(next.parent);
    }
    for (const entry of chain) linked.add(entry);
  }
  const roots = [];
  for (const item of ordered) {
    const parent = entries.get(item.parent);
    parent?.children.push(item);
    if (!item.agent) continue;
    let owner = parent;
    while (owner && !owner.agent) owner = entries.get(owner.parent);
    if (!owner) roots.push(item);
  }
  const selected = entries.get(focus?.shown ?? focus?.agent ?? focus?.terminal);
  const panel = panes.find(p => p.pane === focus?.pane);
  return { entries, roots, selected, fallback: displayName(panel?.name) || panel?.mod || named.get(focus?.tab) || "No focused terminal" };
}

/** Drop only finished child agents. Keep running descendants under their nearest
 * visible ancestor, preserving creation order and all real top-level tabs.
 * @param {ReturnType<typeof overview>} model
 * @param {Set<string>} [addresses] Limit a one-time prune to the captured children. */
export function hideCompleted(model, addresses) {
  const roots = new Set(model.roots);
  const hidden = new Set([...model.entries.values()].filter(e =>
    !roots.has(e) && e.agent && e.parent && (e.status === "done" || e.status === "completed")
      && (!addresses || addresses.has(e.address))));
  if (!hidden.size) return;
  for (const entry of model.entries.values()) entry.children = [];
  for (const entry of [...model.entries.values()].sort(oldest)) {
    let parent = model.entries.get(entry.parent);
    while (hidden.has(parent)) parent = model.entries.get(parent.parent);
    if (hidden.has(entry)) {
      if (model.selected === entry) model.selected = parent;
      continue;
    }
    if (parent) {
      entry.parent = parent.address;
      parent.children.push(entry);
    }
  }
  for (const entry of hidden) model.entries.delete(entry.address);
}

/** Apply a snapshot of completed children of this space. Store only opaque
 * identities bound to the original terminal generation, never labels or events.
 * @param {ReturnType<typeof overview>} model @param {unknown} saved */
export function pruneSnapshot(model, saved) {
  const previous = new Set(Array.isArray(saved) ? saved : []);
  const hidden = new Set();
  const completed = [];
  for (const entry of model.entries.values()) {
    if (entry.internal !== "agent") continue;
    const key = previewKey(entry, model.entries);
    if (!key) continue;
    if (entry.status === "done" || entry.status === "completed") {
      completed.push(key);
      if (previous.has(key)) hidden.add(entry.address);
    } else if (entry.status === "working" || entry.status === "blocked" || entry.status === "idle") {
      previous.delete(key); // A resumed child can complete again.
    }
  }
  if (hidden.size) hideCompleted(model, hidden);
  return {completed, hidden: hidden.size, retained: [...previous]};
}

/** @param {Entry} entry @returns {Entry[]} */
export function descendants(entry) {
  return entry.children.flatMap(child => [child, ...descendants(child)]);
}

/** Resolve membership from the actual tab or agent first. Unattached children
 * inherit from the nearest assigned parent. Hide unknown roots and other spaces.
 * @param {Terminal[]} terminals
 * @param {import("herdr").AgentInfo[]} agents
 * @param {import("herdr").PaneInfo[]} panes
 * @param {import("herdr").SpaceInfo[]} spaces
 * @param {ReturnType<typeof import("herdr").focused>} focus
 * @param {{grouped?:boolean, target?:string, source?:string, tabs?:string[]}} [work]
 */
export function spaceOverview(terminals, agents, panes, spaces, focus, work = {}) {
  const active = spaces.find(s => s.active);
  if (!active) return overview([], [], [], [], null);
  const tabSpace = new Map(spaces.flatMap(s => s.tabs.map(tab => /** @type {const} */ ([tab.id, s.id]))));
  const tabs = Array.isArray(work?.tabs) ? work.tabs.filter(id => tabSpace.get(id) === work.source) : [];
  const grouped = work?.grouped && tabs.length && spaces.some(s => s.id === work.target && !s.machine)
    && spaces.some(s => s.id === work.source && !s.machine) &&
    (active.id === work.target || (active.id === work.source && active.tabs.some(t => t.active && tabs.includes(t.id))));
  if (grouped) for (const tab of tabs) tabSpace.set(tab, work.target);
  const current = grouped ? work.target : active.id;
  const assigned = new Map(panes.filter(p => p.terminal).map(p => [p.terminal, tabSpace.get(p.tab)]));
  for (const a of agents) assigned.set(a.address, assigned.get(a.address) ?? tabSpace.get(a.tab) ?? a.space);
  const live = new Map(terminals.filter(t => t.state === "live").map(t => [t.address, t]));
  /** @param {Terminal} terminal */
  const belongs = terminal => {
    const seen = new Set();
    for (let t = terminal; t && !seen.has(t.address); t = live.get(t.parent)) {
      seen.add(t.address);
      const owner = assigned.get(t.address);
      if (owner) return owner === current;
      const tagged = t.labels?.["herdr.space"];
      if (tagged) {
        const prefix = t.address.slice(0, t.address.lastIndexOf("/") + 1);
        return (tabSpace.get(prefix + t.labels["herdr.tab"]) ?? prefix + tagged) === current;
      }
      if (assigned.has(t.parent)) return assigned.get(t.parent) === current;
    }
    return false;
  };
  return overview([...live.values()].filter(belongs), agents.filter(a => assigned.get(a.address) === current),
    panes.filter(p => tabSpace.get(p.tab) === current),
    spaces.flatMap(s => s.tabs).filter(t => tabSpace.get(t.id) === current), focus);
}

/** Codex children share a terminal. They should never become Herdr navigation targets.
 * @param {Terminal[]} terminals @param {import("herdr").AgentInfo[]} agents
 * @param {Terminal[]} records */
export function withActivity(terminals, agents, records) {
  const owners = new Map(agents.filter(a => [a.app, a.program?.key].includes("codex")).map(a => [a.address, a]));
  const additions = records.filter(r => owners.has(r.owner)).map(r => {
    const owner = owners.get(r.owner);
    const prefix = "codex:" + r.owner + ":";
    const agent = r.kind === "agent";
    return {
      address: prefix + r.id, parent: r.parent ? prefix + r.parent : r.owner,
      state: "live", created_ms: r.created_ms, name: r.name, status: r.status,
      program: agent ? owner.program : { name: "Background command", agent: false },
      internal: r.kind, owner: r.owner, ownerPane: owner.pane,
      assignment: agent && clean(r.assignment), stage: agent && clean(r.stage)
    };
  });
  return terminals.concat(additions);
}

/** @param {Entry[]} children */
export function childSummary(children) {
  const agents = children.filter(c => c.agent).length;
  const tasks = children.length - agents;
  return [agents ? agents + (agents === 1 ? " subagent" : " subagents") : "",
    tasks ? tasks + (tasks === 1 ? " task" : " tasks") : ""].filter(Boolean).join(" · ");
}


/** Only real terminals participate in Herdr navigation.
 * @param {Entry} entry */
export function focusAction(entry) {
  if (entry.internal || !entry.address) return null;
  // Stock sheet-side/agents.js checks agents() membership for children.
  const focus = entry.parent ? entry.listed : entry.pane;
  return { command: focus ? "pane.focus" : "terminal.peek", terminal: entry.address };
}

/** Bind an internal preview to the exact parent
 * chain. Never persist titles, prompts, command text or a copy of the activity.
 * @param {Entry} entry @param {Map<string,Entry>} entries */
export function previewKey(entry, entries) {
  const owner = entries.get(entry?.owner);
  if (!entry?.internal || !owner || owner.internal) return null;
  const chain = [];
  let next = entry;
  while (next !== owner) {
    if (!next?.internal || next.owner !== owner.address) return null;
    chain.push([next.address, next.created]);
    next = entries.get(next.parent); // overview has already broken malformed cycles
  }
  return JSON.stringify([owner.address, owner.created, chain]);
}

/** Creation is known, completion times are not. @param {number} created */
export function age(created, now = Date.now()) {
  if (!(created > 0 && created <= now)) return "";
  const minutes = Math.floor((now - created) / 60000);
  if (!minutes) return "Created just now";
  const elapsed = minutes < 60 ? minutes + "m" : minutes < 1440
    ? Math.floor(minutes / 60) + "h" : Math.floor(minutes / 1440) + "d";
  return "Created " + elapsed + " ago";
}

/** The final guide joins this row. Earlier guides span sibling subtrees.
 * @param {Entry[]} entries @param {(entry:Entry) => boolean} folded
 * @param {boolean[]} [guides]
 * @returns {{entry:Entry,closed:boolean,guides:boolean[]}[]} */
export function treeRows(entries, folded, guides = []) {
  return entries.flatMap(entry => {
    const closed = entry.children.length > 0 && folded(entry);
    const row = {entry, closed, guides};
    if (closed || !entry.children.length) return [row];
    return [row, ...entry.children.flatMap((child, index) =>
      treeRows([child], folded, [...guides, index < entry.children.length - 1]))];
  });
}
