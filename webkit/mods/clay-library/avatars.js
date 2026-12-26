// One offline portrait per purpose, shared across the two views and all flavors.
const portraits = new Set([
  "pr-reviewer",
  "grill-with-docs",
  "superpowers-inspired",
  "roster-size",
  "orchestrator",
  "explorer",
  "builder",
  "tester",
  "morning-review",
  "persistent",
  "mcp-scope",
  "write-post",
  "create-image",
  "edit-image",
  "sound-design",
  "voice-design",
  "create-video",
  "character-sheet"
]);

/** @param {{id: string}} purpose */
export function avatarFor(purpose) {
  const id = portraits.has(purpose.id) ? purpose.id : "explorer";
  return "mods/clay-library/avatar-" + id + ".png";
}
