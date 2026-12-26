// These are launch destinations. A space is only created when its button is pressed.
export const names = ["Main", "Toolbox"];
const legacy = new Map([["Main", "Life"], ["Toolbox", "Meta"]]);

/** @param {import("herdr").SpaceInfo[]} all @param {string} name @param {string} folder */
function candidates(all, name, folder) {
  const local = all.filter(s => s.machine == null && s.named && s.folder.replace(/\/+$/, "") === folder);
  const exact = local.filter(s => s.name === name);
  const alias = legacy.get(name);
  return exact.length || !alias ? exact : local.filter(s => s.name === alias);
}

/**
 * @param {import("herdr").SpaceInfo[]} all
 * @param {string} name
 * @param {string} folder
 */
export function findSpace(all, name, folder) {
  const matches = candidates(all, name, folder);
  return matches.find(s => s.active) ?? matches[0];
}

/**
 * @param {import("herdr").SpaceInfo[]} all
 * @param {string} name
 * @param {string} folder
 */
export function destination(all, name, folder) {
  const space = findSpace(all, name, folder);
  if (space?.active) return null;
  if (space) return { command: "space.select", args: { id: space.id } };
  return { command: "space.new", args: { name, folder, machine: "" } };
}

// Plain Home shells stay accessible in the picker, outside the two launch buttons.
/** @param {import("herdr").SpaceInfo} space @param {string} home */
function isHome(space, home) {
  return space.machine == null && !space.named && space.folder.replace(/\/+$/, "") === home;
}

/**
 * @param {import("herdr").SpaceInfo[]} all
 * @param {string} folder
 * @param {string} home
 */
export function choices(all, folder, home) {
  const primary = names.map(name => ({ name, space: findSpace(all, name, folder), fixed: true }));
  const active = all.find(s => s.active);
  if (active && !isHome(active, home) && !primary.some(choice => choice.space?.id === active.id))
    primary.push({ name: active.name, space: active, fixed: false });
  return primary.map(choice => ({ ...choice, selected: active ? choice.space?.id === active.id : choice.name === "Main" }));
}

/** Group only local Home agent tabs. An explicit mapping must match even if stale.
 * @param {import("herdr").SpaceInfo[]} all
 * @param {import("herdr").AgentInfo[]} agents
 * @param {Record<string,any>[]} terminals
 * @param {Record<string,any>} config
 * @param {string} [home]
 */
export function localWork(all, agents, terminals, config, home) {
  const homes = home ? all.filter(s => isHome(s, home)) : [];
  const tools = home ? candidates(all, "Toolbox", home + "/projects") : [];
  const mapping = config?.toolbox ?? config?.meta;
  const source = mapping === undefined
    ? (homes.length === 1 ? homes[0] : undefined)
    : homes.find(s => s.id === mapping?.source);
  const target = mapping === undefined
    ? (tools.length === 1 ? tools[0] : undefined)
    : tools.find(s => s.id === mapping?.target);
  const tabs = source && target ? source.tabs.filter(tab => agents.some(a =>
    a.tab === tab.id && a.space === source.id)).map(t => t.id) : [];
  /** @type {Record<string, string>} */
  const links = {};
  for (const term of terminals) {
    if (term.state !== "live" || !/^t[0-9]+$/.test(term.address) || !Number.isFinite(term.created_ms)) continue;
    const link = Array.isArray(config?.links) && config.links.find((/** @type {any} */ row) =>
      row?.address === term.address && row.created_ms === term.created_ms);
    if (typeof link?.ticket === "string" && /^[a-z][a-z0-9-]{0,63}$/.test(link.ticket)) links[term.address] = link.ticket;
  }
  const grouped = Boolean(tabs.length && (target.active || (source.active &&
    source.tabs.some(t => t.active && tabs.includes(t.id)))));
  return { source: source?.id ?? "", target: target?.id ?? "", tabs, grouped, links };
}
