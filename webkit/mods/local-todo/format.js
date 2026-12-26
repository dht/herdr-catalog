/** @param {string} text */
export function todoRows(text) {
  const rows = [];
  let blocked = false;
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const title = raw.trim();
    if (!title) continue;
    const item = /^([☐✔✘])\s+(.+)$/.exec(title);
    if (item) {
      const kind = item[1] === "✔" ? "done" : item[1] === "✘" ? "cancelled" : "open";
      rows.push({kind, blocked, mark:item[1], text:item[2]});
    } else if (!/^\s/.test(raw) && title.endsWith(":")) {
      blocked = title === "Next / Blocked:";
      rows.push({kind:"heading", blocked, mark:"", text:title.slice(0, -1)});
    } else {
      rows.push({kind:"note", blocked, mark:"", text:title});
    }
  }
  return rows;
}
