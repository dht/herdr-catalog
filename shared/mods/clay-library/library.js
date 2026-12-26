/** @typedef {{id:string, kind:string, name:string, tags:string[], brief:string}} Template */
export const filters = [["all", "All"], ["role", "Roles"], ["workflow", "Workflows"], ["experiment", "Experiments"]];

/** @param {unknown} text @param {number} max */
function valid(text, max) {
  return typeof text === "string" && !!text.trim() && text.length <= max &&
    !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(text);
}

/** Only plain display text is supported. Reject extra fields such as launch commands.
 * @param {string | null} json @returns {Template[]} */
export function parseCatalog(json) {
  const rows = JSON.parse(json || "null");
  const seen = new Set();
  if (!Array.isArray(rows) || rows.length > 150) throw Error("Expected up to 150 templates.");
  for (const row of rows) {
    if (!row || Object.keys(row).length !== 5 || typeof row.id !== "string" ||
        !/^[a-z][a-z0-9-]{0,47}$/.test(row.id) || seen.has(row.id) ||
        !filters.slice(1).some(([kind]) => kind === row.kind) ||
        !valid(row.name, 60) || !valid(row.brief, 480) || !Array.isArray(row.tags) ||
        !row.tags.length || row.tags.length > 8 || !row.tags.every((/** @type {unknown} */ v) => valid(v, 32))) {
      throw Error("Invalid or duplicate template.");
    }
    seen.add(row.id);
  }
  return rows;
}

/** @param {string} s */
function normalize(s) {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Prefer exact words and prefixes, then adjacent text, then ordered letters.
 * @param {string} field @param {string} word */
function score(field, word) {
  if (field === word) return 100;
  if (field.startsWith(word)) return 90;
  if (field.includes(" " + word)) return 80;
  if (field.includes(word)) return 68;
  if (word.length < 2) return 0;
  let cursor = 0, gaps = 0;
  for (const char of word) {
    const pos = field.indexOf(char, cursor);
    if (pos < 0) return 0;
    if (cursor) gaps += pos - cursor;
    cursor = pos + char.length;
  }
  return Math.max(1, 52 - gaps * 3);
}

/** @param {Template[]} catalog @param {string} query @param {string} kind
 * @param {string[]} favorites @param {string[]} recent */
export function search(catalog, query, kind = "all", favorites = [], recent = []) {
  const phrase = normalize(query.slice(0, 128));
  const words = phrase.split(" ").filter(Boolean);
  const matches = [];
  for (const item of catalog) {
    if (kind !== "all" && item.kind !== kind) continue;
    const name = normalize(item.name);
    const keywords = [...item.tags, item.kind].map(normalize);
    const scores = words.map(word => Math.max(score(name, word),
      ...keywords.map(tag => score(tag, word) * 0.7)));
    if (scores.includes(0)) continue;
    const rank = scores.reduce((sum, value) => sum + value, 0) + (name === phrase ? 250 : 0);
    matches.push({item, rank, pinned: Number(favorites.includes(item.id)), recency: recent.indexOf(item.id)});
  }
  // Stable sort keeps the catalog author's order for equal matches.
  return matches.sort((a, b) => b.rank - a.rank || b.pinned - a.pinned ||
    (a.recency < 0 ? Infinity : a.recency) - (b.recency < 0 ? Infinity : b.recency)).map(match => match.item);
}
