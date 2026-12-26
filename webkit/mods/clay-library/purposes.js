/** @typedef {import("./library.js").Template} Template */
/** @typedef {{id:string, name:string, kind:string, tags:string[], flavors:Template[]}} Purpose */

// The first available flavor owns the card's ID and portrait. Display order and
// defaults stay stable when the flat catalog is reordered.
/** @type {[string, string[]][]} */
const groups = [
  ["Review a PR", ["pr-reviewer", "contract-review"]],
  ["Define scope", ["grill-with-docs", "examples-first"]],
  ["Implement", ["superpowers-inspired", "devin-style", "direct"]],
  ["Size a team", ["roster-size", "parallelism-limit"]],
  ["Plan work", ["orchestrator", "critical-path"]],
  ["Trace behavior", ["explorer", "history-trace"]],
  ["Patch a package", ["builder", "backport"]],
  ["Verify behavior", ["tester", "invariant-tests"]],
  ["Hand off work", ["morning-review", "restart-brief"]],
  ["Test context", ["persistent", "context-compression"]],
  ["Select tools", ["mcp-scope", "tool-ablation"]],
];

/** @param {string} name @param {Template[]} flavors @returns {Purpose} */
function card(name, flavors) {
  const { id, kind } = flavors[0];
  const tags = [...new Set(flavors.flatMap(item => [item.name, ...item.tags]))];
  return { id, name, kind, tags, flavors };
}

/** @param {Template[]} catalog @returns {Purpose[]} */
export function purposes(catalog) {
  const remaining = new Map(catalog.map(item => [item.id, item]));
  const cards = [];
  for (const [name, ids] of groups) {
    const flavors = [];
    for (const id of ids) {
      const item = remaining.get(id);
      if (!item) continue;
      flavors.push(item);
      remaining.delete(id);
    }
    if (flavors.length) cards.push(card(name, flavors));
  }
  // User-added templates remain available even without a declared group.
  for (const item of remaining.values()) cards.push(card(item.name, [item]));
  return cards;
}

/** @param {Purpose} purpose @param {string} [savedId] @returns {Template} */
export function chooseFlavor(purpose, savedId) {
  return purpose.flavors.find(item => item.id === savedId) ?? purpose.flavors[0];
}
