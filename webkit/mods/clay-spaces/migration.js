// Rename existing local destinations by ID, without selecting or recreating a tab.
/** @param {import("herdr").SpaceInfo[]} spaces @param {string} folder */
export function spaceRenames(spaces, folder) {
  const local = spaces.filter(s => !s.machine && s.named && s.folder.replace(/\/+$/, "") === folder);
  return [["Life", "Main"], ["Meta", "Toolbox"]].flatMap(([previous, name]) => {
    const matches = local.filter(s => s.name === previous);
    return matches.length === 1 && !local.some(s => s.name === name)
      ? [{ id: matches[0].id, name }] : [];
  });
}
