/** @typedef {{id:string,title:string}} Item */
/** @typedef {Item & {codename?: string, emoji?: string, kind?: string}} Goal */
/** @typedef {Item & {goal:string}} Effort */
/** @typedef {Item & {effort:string,status:string,doneWhen:string,next:string,phases?:string[],completedPhases?:number}} Ticket */
/** @typedef {Item & {ticket:string,status:string}} Session */
/** @typedef {Item & {target:string,status:string,kind:string,due?:string}} Request */
/** @typedef {{version:number,sample:boolean,goals:Goal[],efforts:Effort[],tickets:Ticket[],sessions:Session[],attention:Request[],history?:{at:string,added:string[]}[]}} State */

/** Basic shape checks for in-progress edits. The CLI applies the entire JSON Schema.
 * @param {string} text @returns {State} */
export function readState(text) {
  const data = JSON.parse(text);
  if (data?.version !== 1 || typeof data.sample !== "boolean") throw Error("Unknown version");
  /** @type {Record<string,string[]>} */
  const required = { goals: [], efforts: ["goal"], tickets: ["effort", "status", "next", "doneWhen"],
    sessions: ["ticket", "status"], attention: ["target", "kind", "status"] };
  const ids = new Set();
  for (const [group, keys] of Object.entries(required)) {
    if (!Array.isArray(data[group])) throw Error("Missing " + group);
    for (const row of data[group]) {
      if (!["id", "title", ...keys].every(key => typeof row?.[key] === "string" && row[key].trim())
        || ids.has(row.id)) throw Error("Invalid " + group);
      ids.add(row.id);
    }
  }
  const parsed = /** @type {State} */ (data);
  if (parsed.goals.some(g => (g.kind !== undefined && !["ongoing", "finite"].includes(g.kind)) ||
    [g.codename, g.emoji].some(value => value !== undefined && (typeof value !== "string" || !value.trim()))))
    throw Error("Invalid epic metadata");
  if (parsed.history && (!Array.isArray(parsed.history) || parsed.history.some(e => !Array.isArray(e?.added))))
    throw Error("Invalid history");
  if (parsed.tickets.some(t => t.phases !== undefined && (!Array.isArray(t.phases) || t.phases.some(p => typeof p !== "string"))))
    throw Error("Invalid phases");
  return parsed;
}

/** @param {State} data */
export function indexBoard(data) {
  const effort = new Map(data.efforts.map(e => [e.id, e]));
  const ticket = new Map(data.tickets.map(t => [t.id, t]));
  const goal = new Map(data.goals.map(g => [g.id, g]));
  const targets = new Map([...data.goals, ...data.efforts, ...data.tickets].map(item => [item.id, item]));
  if (data.efforts.some(e => !goal.has(e.goal)) || data.tickets.some(t => !effort.has(t.effort))
    || data.sessions.some(s => !ticket.has(s.ticket)) || data.attention.some(a => !targets.has(a.target)))
    throw Error("Missing parent");
  /** @param {string} id */
  const path = id => {
    const t = ticket.get(id);
    const e = effort.get(t?.effort ?? id);
    const g = goal.get(e?.goal ?? id);
    return [g?.id, e?.id, t?.id].filter(Boolean);
  };
  /** @param {string} id */
  const progress = id => {
    const items = data.tickets.filter(t => path(t.id).includes(id));
    const done = items.filter(t => t.status === "done").length;
    return { done, total: items.length, fraction: items.length ? done / items.length : 0 };
  };
  const queue = data.attention.filter(q => q.status === "open");
  return { ...data, path, progress, queue, targets, ticket };
}

/** Prefer explicit labels over local, creation-time-checked associations from clay-spaces.
 * @param {Record<string,any>[]} terminals @param {import("herdr").AgentInfo[]} agents
 * @param {Record<string,string>} [localLinks] */
export function liveSessions(terminals, agents, localLinks = {}) {
  const byAddress = new Map(agents.map(a => [a.address, a]));
  /** @type {Map<string,{ticket:string,address:string,pane?:string,title:string,status:string}>} */
  const linked = new Map();
  for (const t of terminals) {
    if (t.state !== "live" || !t.address || linked.has(t.address)) continue;
    const label = t.labels?.["clay.ticket"];
    const ticket = (typeof label === "string" && label.trim()) || localLinks?.[t.address];
    if (typeof ticket !== "string" || !ticket.trim()) continue;
    const agent = byAddress.get(t.address);
    linked.set(t.address, { ticket: ticket.trim(), address: t.address, pane: agent?.pane,
      title: agent?.program?.name || agent?.app || t.program?.name || "Terminal",
      status: agent?.status || t.status || "unknown" });
  }
  return [...linked.values()];
}

/** Place each live session once under its effort, including in a collapsed goal.
 * @param {ReturnType<typeof indexBoard>} data @param {ReturnType<typeof liveSessions>} links */
export function byEffort(data, links) {
  /** @type {Map<string,typeof links>} */
  const groups = new Map();
  for (const link of links) {
    const effort = data.ticket.get(link.ticket)?.effort;
    if (!effort) continue;
    if (!groups.has(effort)) groups.set(effort, []);
    groups.get(effort).push(link);
  }
  return groups;
}

/** Intentionally exclude paths, prompts, addresses and names from the saved snapshot.
 * @param {import("herdr").AgentInfo[]} agents @param {number} at */
export function snapshot(agents, at) {
  const counts = { working: 0, blocked: 0, idle: 0, done: 0 };
  for (const a of agents) if (Object.hasOwn(counts, a.status)) counts[a.status]++;
  return { at, counts };
}
