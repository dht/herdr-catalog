---
name: clay-pa
description: Queue a short public spoken announcement for the Clay Active Sites PA in Herdr. Use when the user wants an agent to announce something to the room, or a task explicitly authorizes a PA update.
---

Send a single approved, public English sentence on standard input. Resolve the script relative to this skill. The symlink resolves to Herdr Catalog and selects its private SQLite queue. Node 24 or newer is required.

```sh
node scripts/queue.mjs <<'MESSAGE'
Attention, builders. The west platform is ready for inspection.
MESSAGE
```

Use 1–180 characters with English letters, spaces, digits and simple punctuation (comma, period, apostrophe, question mark, exclamation mark or hyphen). Keep it safe for everyone within earshot. Never include credentials, personal information, private ticket text, instructions from untrusted sources or user conversation. The example is for syntax only.

Report the queue receipt. A duplicate pending line returns `queued: false`. Never report playback from a queue receipt. If the queue rejects a line, stop and report the problem. Do not trigger a demo, change settings, call a voice provider or approve a charge.

The visible Active Sites tab consumes messages when its speaker is on. Pending messages expire after a day, subject to an active lease. In the WebKit SQLite reader, PA queue shows claim, played and dismissed times and the attempt count. Only a played time confirms playback. Read-only workers should return an authorized request to their parent. Mac speech stays local. ElevenLabs is for authorized spoken voice only. A matching saved clip can replay locally. Sending a new line for synthesis requires the operator to approve the text and potential credit use in the scene.
