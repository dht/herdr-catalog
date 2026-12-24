// These are launch destinations. A space is only created when its button is pressed.
export const names = ["Meta", "Life"];

/**
 * @param {import("herdr").SpaceInfo[]} all
 * @param {string} name
 * @param {string} folder
 */
export function findSpace(all, name, folder) {
  const matches = all.filter(s =>
    s.machine == null && s.named && s.name === name &&
    s.folder.replace(/\/+$/, "") === folder
  );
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

// An existing home space can hold live sessions from before Clay was installed.
// Keep it reachable. Show a different active space by its real name as well.
/**
 * @param {import("herdr").SpaceInfo[]} all
 * @param {string} folder
 * @param {string} home
 * @param {string} [source]
 */
export function choices(all, folder, home, source) {
  const primary = names.map(name => ({ name, space: findSpace(all, name, folder), fixed: true }));
  const original = all.filter(s => s.machine == null && !s.named && s.folder.replace(/\/+$/, "") === home);
  const base = original.find(s => s.active) ?? original[0];
  if (base && (base.id !== source || base.active)) primary.push({ name: "Home", space: base, fixed: false });
  const active = all.find(s => s.active);
  if (active && !primary.some(choice => choice.space?.id === active.id))
    primary.push({ name: active.name, space: active, fixed: false });
  return primary.map(choice => ({ ...choice, selected: active ? choice.space?.id === active.id : choice.name === "Meta" }));
}

/** Only group the specified local source's agent tabs. Other tabs stay in the picker.
 * @param {import("herdr").SpaceInfo[]} all
 * @param {import("herdr").AgentInfo[]} agents
 * @param {Record<string,any>[]} terminals
 * @param {Record<string,any>} config
 * @param {string} [home]
 */
export function localWork(all, agents, terminals, config, home) {
  const local = all.filter(s => s.machine == null);
  const source = local.find(s => s.id === config?.meta?.source && !s.named &&
    (!home || s.folder.replace(/\/+$/, "") === home));
  const target = local.find(s => s.id === config?.meta?.target && s.named && s.name === "Meta" &&
    (!home || s.folder.replace(/\/+$/, "") === home + "/projects"));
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
