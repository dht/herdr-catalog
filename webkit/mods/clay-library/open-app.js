import { notify, run, spaces } from "herdr";
import { widgets } from "./widgets.js";

/** @param {string} id @param {string} mode */
export function openApp(id, mode) {
  const app = widgets.find(item => item.id === id);
  if (!app?.flavors.some(item => item.id === mode)) return;
  const space = spaces().find(s => s.active);
  if (!space || space.machine != null) {
    notify({ title:"Select a local space to open " + app.name });
    return;
  }
  run("tab.new", { name:app.name, mod:"local-studio", props:{mode} });
}
