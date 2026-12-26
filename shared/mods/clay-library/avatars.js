// Local DiceBear portraits. Each SVG carries the artist, source and license.
// Roles use Adventurer, workflows use Bottts, experiments use Fun Emoji.
const portraits = new Map([
  ["role", new Map([
    ["pr-reviewer", 0], ["orchestrator", 3], ["explorer", 11], ["builder", 13], ["tester", 8],
  ])],
  ["workflow", new Map([
    ["grill-with-docs", 2], ["superpowers-inspired", 4], ["direct", 6], ["morning-review", 9],
  ])],
  ["experiment", new Map([
    ["roster-size", 3], ["persistent", 4], ["mcp-scope", 0],
  ])],
]);

/** Custom templates use a stable member of their family, independent of sort and search.
 * @param {Pick<import("./library.js").Template, "kind" | "id">} item
 */
export function avatarFor(item) {
  const kind = portraits.has(item.kind) ? item.kind : "role";
  const family = portraits.get(kind);
  let portrait = family.get(item.id);
  if (portrait === undefined) {
    let index = 0;
    for (const char of item.id) index = (index * 31 + char.charCodeAt(0)) >>> 0;
    portrait = Array.from(family.values())[index % family.size];
  }
  return "mods/clay-library/avatar-" + kind + "-" + portrait + ".svg";
}
