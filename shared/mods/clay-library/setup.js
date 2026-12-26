/** @typedef {{label:string, hint:string, url?:string, argv?:string[], copy?:string}} SetupAction */
/** @typedef {{id:string, name:string, status:string, server?:string, oauth?:boolean}} Service */

// Describe a single user action. No profile text becomes a URL, a command or a label.
// The probe sets oauth only for enabled servers at the expected provider endpoint.
/**
 * @param {string} provider
 * @param {Service} service
 * @param {boolean} available
 * @returns {SetupAction}
 */
export function setupAction(provider, service, available) {
  const id = service?.id;
  const status = service?.status;
  if (!["codex", "claude", "omp"].includes(provider) ||
      !["gmail", "google-calendar", "whatsapp", "slack", "atlassian"].includes(id) ||
      !["connected", "configured", "missing", "needs_auth", "unknown"].includes(status) ||
      typeof available !== "boolean") {
    return {label: "Unavailable", hint: "Refresh the service list."};
  }
  if (!available) {
    if (provider === "codex") return {label: "Get Codex", hint: "Install Codex CLI, sign in and refresh.",
      url: "https://developers.openai.com/codex/cli/"};
    if (provider === "claude") return {label: "Get Claude", hint: "Install Claude Code, sign in and refresh.",
      url: "https://code.claude.com/docs/en/setup"};
    return {label: "Get OMP", hint: "Install Oh My Pi and refresh.",
      url: "https://github.com/can1357/oh-my-pi#install"};
  }
  if (status === "connected") return {label: "Connected", hint: "Access verified."};

  if (id === "whatsapp") return {label: "Meta setup",
    hint: provider === "claude" ? "Set up WhatsApp Business in Meta, then configure a trusted MCP server in Claude Code."
      : "Choose WhatsApp → API Setup in Meta. Follow Scratchpad’s config/whatsapp.md for the local connector.",
    url: "https://developers.facebook.com/apps/"};

  if ((id === "slack" || id === "atlassian") && service.oauth === true &&
      (status === "configured" || status === "needs_auth")) {
    if (provider === "codex" && service.server === id) {
      return {label: "Sign in", hint: "Check the workspace and permissions in your browser.",
        argv: ["codex", "mcp", "login", id]};
    }
    if (provider === "omp" && (service.server === undefined || service.server === id)) {
      return {label: "Copy command", hint: "Paste into OMP to sign in. Review access in your browser.",
        copy: id === "slack" ? "/mcp reauth slack" : "/mcp reauth atlassian"};
    }
    if (provider === "claude") return {label: "Copy command",
      hint: "Paste into Claude Code. Select the server and authenticate.", copy: "/mcp"};
  }

  if (provider === "claude") return {label: "Connectors",
    hint: "Connect in Claude, then check /mcp in Claude Code with the same account.",
    url: "https://claude.ai/customize/connectors"};
  if (id === "gmail" || id === "google-calendar") {
    const app = id === "gmail" ? "Gmail" : "Google Calendar";
    return {label: "ChatGPT apps", url: "https://chatgpt.com/apps/",
      hint: provider === "omp"
        ? `Connect ${app} in ChatGPT. Set up Scratchpad’s read-only chatgpt bridge and run /mcp reload in OMP.`
        : `Connect ${app} in ChatGPT with the same account as Codex, then refresh.`};
  }
  if (id === "slack") return {label: "Slack setup", hint: "Review Slack MCP setup for your workspace.",
    url: "https://docs.slack.dev/ai/slack-mcp-server/connect-to-harnesses/"};
  return {label: "Atlassian setup", hint: "Review the official Atlassian MCP endpoint and sign-in steps.",
    url: "https://support.atlassian.com/atlassian-ai-gateway/docs/get-started-with-the-atlassian-remote-mcp-server/"};
}
