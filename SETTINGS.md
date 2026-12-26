# Clay settings

Company and the Herdr sidebar share one local settings store per catalog checkout. Use the speaker controls in Company for the PA and the gear beside the MCP matrix for the active workspace’s providers. The CLI can change defaults, edit several fields together and restore inheritance. Run it from the catalog root with Node 24 or newer.

## Inspect and change a setting

```sh
pnpm settings get
```

Read the current `revision` before writing. These examples assume a new catalog at revision 0 and no intervening edits. Substitute your latest revision and the workspace ID shown in your settings.

```sh
pnpm settings set pa.volume 0.4 --revision 0
pnpm settings set providers codex,omp,claude --revision 1
pnpm settings workspace local codex,claude --revision 2
pnpm settings workspace local inherit --revision 3
```

Each successful write returns a snapshot with the next revision. A stale write fails with exit code 3 and leaves the newer settings intact. Read the current snapshot and reapply just the intended changes. For scripts, use `node scripts/settings.mjs get` for JSON without package-manager output.

## Edit several fields

1. Run `pnpm settings dump`. This **replaces** `private/clay-settings.json` with the current snapshot.
2. Edit that file. Preserve its revision and owner-only permissions. The import limit is 128 KiB.
3. Run `pnpm settings apply` to validate and commit all changes together. If the revision is stale, save your edits separately before dumping a fresh snapshot and merging them.

SQLite is authoritative. The JSON file updates only on `dump`. An import merges the supplied PA fields and individual workspace entries. A provider list replaces that entire list. Omitted keys keep their previous values. To remove an override use `"workspaces": {"local": null}`, or the `inherit` command above.

## Defaults and limits

| Field | Default | Accepted values |
| --- | --- | --- |
| `pa.voice` | `mac` | `mac` or `elevenlabs` for spoken announcements |
| `pa.voiceId` | `EXAVITQu4vr4xnSDxMaL` | 20 ASCII letters or digits |
| `pa.volume` | `0.65` | Number from 0 to 1 |
| `pa.minSeconds` | `120` | Whole seconds from 1 to 86400, at most the maximum |
| `pa.maxSeconds` | `300` | Whole seconds from 1 to 86400, at least the minimum |
| `providers` | `["codex","omp"]` | One or more distinct IDs from `codex`, `omp`, `claude` |
| `workspaces` | `{}` | Up to 256 entries keyed by workspace ID, each holding a `providers` list |

Workspace IDs allow 1–128 ASCII letters, digits and the characters `_.:/-`. Reserved object properties are rejected. Do not put keys, tokens or credentials in settings, exports or command arguments. Only the listed fields are accepted.

Changing a voice leaves the speaker off. Saving settings never generates a clip. See [Company PA](projects/scene/PA-VOICE.md) for playback and generation controls. Selecting an MCP provider changes its visibility in Herdr. It does not sign in or run a connection check.

## Storage and synchronization

- `private/clay-settings.sqlite` holds preferences separately from company jobs, events and audio. Both the database and JSON snapshot are Git-ignored, owned by the current user and created with mode `0600`. The private directory must be user-owned and free of group or world write access.
- The [settings module](projects/scene/server/settings.mjs) initializes schema version 1 on first use. One strict `settings` row holds `id = 1`, integer `revision` starting at 0 and a validated JSON object in `body`. Use `readSettings(root)` and `updateSettings(root, patch, expectedRevision)` with the catalog root. Writes check the revision inside a SQLite write transaction. A mismatch raises `SETTINGS_CONFLICT`.
- The local sidebar calls the catalog CLI through its profile link at `clay-data/settings.mjs`. It checks for changes on startup and every 30 seconds. Existing Herdr preferences migrate when the active workspace has no SQLite override. A stored override wins over older local preferences. If the CLI is unavailable, provider changes stay local to Herdr until synchronization succeeds.

Run `node --test projects/scene/test/settings.test.mjs tests/connections.test.mjs` to check the store, CLI and simulated sidebar without changing live preferences.
