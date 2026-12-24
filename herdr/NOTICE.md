The initial `layouts/clay/layout.json` is a copy of the Herdr desktop app's
`layouts/main.json` from version 0.1.21. The [Apache 2.0 license](LICENSE)
came with the app. Clay changes the theme, adds an active-space status
bar, and starts the side panel on Changes. The `clay-tabs` mod adapts the 0.1.21 `sheet-tabs/main.js` and uses its
`sidebar.js` unchanged under the same license. It adds a layout setting
for panel button visibility. The original installed mods stay in Herdr.

The Dark 2026 palette is mapped from Microsoft Visual Studio Code 1.151.0,
[Dark 2026](https://github.com/microsoft/vscode/blob/main/extensions/theme-defaults/themes/2026-dark.json)
and its inherited Dark Modern terminal foreground. The 16 ANSI colors use
VS Code’s dark terminal defaults. Herdr takes opaque colors, so terminal
selection and sidebar hover and selection are composited over their backgrounds.

Slack Purple is a custom palette inspired by Slack’s aubergine sidebar.
