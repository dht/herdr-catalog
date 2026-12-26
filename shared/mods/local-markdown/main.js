import { View } from "gpui-kit";
import { Markdown } from "./markdown.js";
export default class MarkdownTab extends View {
  init() { this.document = new Markdown(); }
  render() { return this.document.render(); }
  async close() { this.document.close(); }
}
