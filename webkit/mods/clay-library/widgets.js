/** @typedef {import("./purposes.js").Purpose} Purpose */
/** @typedef {import("./library.js").Template} Template */

/** @param {string} id @param {string} name @param {string} gridTitle @param {string[]} tags
 * @param {[string, string, string][]} choices @returns {Purpose & {gridTitle:string}} */
function app(id, name, gridTitle, tags, choices) {
  const kind = "widget";
  const flavors = choices.map(([id, name, brief]) => ({ id, name, kind, tags, brief }));
  return { id, name, gridTitle, kind, tags: [...tags, ...flavors.map(f => f.name)], flavors };
}

export const widgets = [
  app("write-post", "Write a post", "Write", ["social", "writing", "article", "draft"], [
    ["short-post", "Short post", "Start with one idea. Add an example or a question for your readers."],
    ["long-form", "Long form", "Use the first line for your headline. Start the article on the next line."],
    ["thread", "Thread", "Leave a blank line between posts. The preview adds numbering for you."],
  ]),
  app("create-image", "Create image", "New image", ["design", "visual", "art"], [
    ["poster", "Poster", "Compose a poster with a headline and color palette."],
    ["pattern", "Pattern", "Build a repeating design from shapes and colors."],
  ]),
  app("edit-image", "Edit image", "Edit image", ["photo", "resize", "color"], [
    ["adjust", "Adjust", "Fine-tune the light and color in an image."],
    ["crop", "Crop", "Choose which part of the image to keep."],
  ]),
  app("sound-design", "Sound design", "Sound", ["audio", "synth", "effects"], [
    ["tone", "Tone", "Shape the pitch and duration of a tone."],
    ["noise", "Noise", "Explore textures made from filtered noise."],
  ]),
  app("voice-design", "Voice design", "Voice", ["speech", "spoken", "reading"], [
    ["narration", "Narration", "Prepare a script for a spoken reading."],
    ["announcement", "Announcement", "Draft a short announcement for listeners."],
  ]),
  app("create-video", "Create video", "Video", ["film", "movie", "seedance", "ark"], [
    ["shot", "Single shot", "Describe one continuous shot for Seedance."],
    ["storyboard", "Storyboard", "Plan a sequence of beats for one video."],
  ]),
  app("character-sheet", "Character sheet", "Character", ["studio", "design", "cast", "reference"], [
    ["profile", "Profile", "Collect traits, colors and reference images."],
    ["turnaround", "Turnaround", "Arrange front, side and back views."],
  ]),
];
