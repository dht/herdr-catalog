# Clay desktop development

- Target only the custom Herdr WebKit client (`local.herdr.webkit`). Keep the stock Herdr app, its profile, and its linked UI sources unchanged. Use `./herdr-app-webkit/run-webkit status` or `ls` for this client.
- Edit the custom layout in `layouts/clay/webkit.json`. Put mod edits under `webkit/mods/<mod>/`. Copy a missing file from `shared/mods/<mod>/` before editing it. The older client follows links into the shared directory. New WebKit files override that baseline at installation.
- Keep host changes in `projects/herdr-tabs/native/`. Run `./build-webkit.sh --check` to compare the signed package and installed UI. Run `./build-webkit.sh` to rebuild, verify, back up and install the custom app and profile together. Use `./build-webkit.sh --watch` for ongoing development or `./build-webkit.sh --ui-only` once. When a watcher is already active, let it apply the edit, then check the result. Report pending files if installation is blocked. A catalog test or packaged app alone cannot verify a live profile.
- For subagent visibility in an interactive WebKit Codex session, the parent can run `python3 -B webkit/mods/clay-agents/children.py --bind` before delegating. Keep all metadata private. A child must never bind itself or another terminal. Never infer ownership from a title.

## Herdr WebKit work tracking

For ad hoc Scratchpad integration requests, use the sibling Scratchpad checkout's `skills/scratchpad-todo/SKILL.md` and its serialized helper. Add the request under **Herdr WebKit** in that single root `TODO` as work starts. Include the remaining live check when only source or simulations pass. Leave formal tickets and Inbox decisions in Clay. Keep unrelated projects separate.

## Clay PA for agents

- When a user authorizes a spoken Clay update, use the `clay-pa` skill in this checkout. Send only an approved public English sentence through standard input to `node skills/clay-pa/scripts/queue.mjs`. Keep private details and user conversation out of the queue. A child with read-only access should hand the approved update to its parent.
- A queue receipt confirms submission only. Check the WebKit SQLite viewer under **PA queue** for playback or dismissal. Do not start playback, contact a provider or authorize charges on the user's behalf.
