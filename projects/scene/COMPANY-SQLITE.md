# Clay Company storage

The [Company service](server/company.mjs) owns the exclusive runtime SQLite connection through [Node’s built-in driver](https://nodejs.org/api/sqlite.html). Three.js, Godot and Unity share the same roster and timeline through the host page. Switching views never starts work.

## How to keep this document current

1. Append a migration in [company-store.mjs](server/company-store.mjs). Preserve earlier entries so an existing database can upgrade. The array position determines the SQLite user version.
2. Run `pnpm company:schema` in Herdr Catalog. It runs every migration in memory, reads the resulting SQLite catalog and replaces only the generated SQL below.
3. Update the behavior and recovery notes by hand. Add a test for upgrading from the previous version. Run `pnpm test` to check for schema drift, migration failures and dispatch regressions. To check only the generated block, run `pnpm company:schema:check`.

## Ownership and access

| Component | Responsibility |
| --- | --- |
| [Company profile](company.json) | Project order, roster sizes, roles, teams and the concurrency limit. |
| Clay board and Inbox | The board seeds the site store once. Human decisions remain in Inbox. |
| Company service | Validate the local request, token, revision, ticket and capacity. Own worker processes and commit each transition. |
| SQLite | Keep the timeline, job records and current answers in `private/company/company.sqlite` relative to the catalog root. |
| Herdr | Read snapshots via `GET /api/company`. Subscribe to `GET /api/company/events` for changes. Confirm launches and submit typed commands via `POST /api/company`. |

**Direct connection for the service.** Use the existing API for renderers and clients. The service owns the live roster connection. An unrestricted SQL tool would allow an agent to bypass assignment rules or read another project’s answers. If another client needs [MCP tools](https://modelcontextprotocol.io/specification/latest/server/tools), expose project-scoped operations through the same service. Start with a roster summary and job status. Require authorization and the same confirmation flow before adding launch or stop tools. No SQLite MCP server is required or installed by this project.

## Active Sites and the orchestrator

For an explicit request such as “Start a new epic called Garden Studio, with survey, framing and inspection milestones”, run the following from Herdr Catalog. Check for a matching site before creation. These are examples, and the create and status commands write to the current checkout.

```sh
node scripts/sites.mjs list
node scripts/sites.mjs create garden-studio "Garden Studio" "Survey" "Framing" "Inspection"
node scripts/sites.mjs status garden-studio 1 active
node scripts/sites.mjs list
```

The [CLI](../../scripts/sites.mjs) creates one site and up to twelve ordered milestones in one transaction. Omit milestones to start with **Define scope**. A milestone number starts at 1. Mark a milestone `done` only on verified completion. Other states are `open`, `active` and `blocked`. Creation never approves or starts a worker. The operator can drag a template to a site and confirm placement. Launching a job requires the separate dashboard flow.

The [site store](server/sites.mjs) uses `private/company/sites.sqlite` so the orchestrator can create an epic while the runtime holds its exclusive roster lock. Back up the databases together with the service stopped. Version 2 imports the catalog’s `herdr/data/state.json` once, on first use. It preserves v1 site slots and their milestones, the original ticket IDs, dates and sample marker. A sample board remains sample data. Subsequent edits to the seed JSON and the native board do not synchronize back into this database. Keep the original project order stable.

Each site maps to a goal. An ordered milestone maps to an effort with one or more tickets. The CLI creates one ticket per new milestone. For a multi-ticket milestone, run `node scripts/sites.mjs ticket <ticket-id> <status>` for each verified change. The same transaction recalculates the floor. A blocked ticket blocks the floor and all tickets must finish to complete it. The creation date anchors the Gantt estimate.

Command Center reads the roster and milestone counts from `/api/company`. Every construction site shows milestone progress, including the three imported landmarks. Finished floors have glass and green lights. Amber means active and red means blocked. Counts summarize finished efforts, which require every underlying ticket to be done. Estimated dates alone never advance the structure. Roster replay hides current progress because past milestone states are not recorded.

Gantt and both graphs poll the same-origin `GET /api/company/overview` with `x-clay-company: 1`. It returns the board, roster revision and explicitly placed or tasked agents. Unassigned roster seats, credentials, worker answers and command tokens are excluded. Visible panels refresh every five seconds, and the city also polls when no roster event was emitted. The native board, standalone samples and external sessions have separate data sources.

The [settings guide](../../SETTINGS.md) covers the separate preferences database and JSON export. PA selection has its own revision. It never creates a job event. Run `pnpm company:schema` after changes to either the roster or site migrations to regenerate both structures below.

## SQLite reader

Choose the database icon beside New Web Tab in Herdr WebKit, or open [the local reader](http://127.0.0.1:5186/?view=sqlite). Choose a store and table, switch between **Rows** and **Schema**, and use **Refresh** to reload counts and records. Each page contains 25, 50 or 100 rows.

The same-origin [reader endpoint](server/sqlite-reader.mjs) accepts only GET requests with `x-clay-company: 1`. It opens existing site and settings files read-only. It uses the service’s connection for the active roster or a read-only file connection before startup. Opening the reader never initializes rosters or recovers jobs. Missing or unavailable stores are omitted. Schema lists the visible columns only.

- **Active Sites** shows site names, milestones and ticket identifiers with status. Keep site and milestone titles public.
- **Company** shows timeline, job and result metadata. Answers, event labels, command IDs and JSON payloads stay private.
- **Settings** shows revision metadata. Use the settings export to review preferences.

The reader accepts no SQL, file paths or edits. WebKit also exposes PA message numbers, status, attempts and timestamps. Message text, leases and the speech cache remain private. See the [Command Center plan](COMMAND-CENTER-PLAN.md).

## Reading the records

- **events** is the ordered timeline. Each revision captures a complete roster for fast playback. `at_ms` is Unix time in milliseconds. A worker has an ID, display name, team, role, zero-based project index and status, with optional library template ID, ticket and commit range. IDs are local to a roster. The most recent event restores assignments. Version 2 adds a time index. Older events stay on disk and the API selects a time window without a frame count limit.
- **jobs** records each attempted launch. Its start and latest revisions point to events. A worker can hold only one working or stopping job. A job stores its project ID, ticket, any pinned commit range and a copy of the [configuration](company.json) used for dispatch. The initial claim commits before the CLI is called. The three-slot limit applies to active jobs across the roster.
- **results** holds the latest filtered CLI answer or generic error for each worker with its originating job. A new job, move or roster reset clears the corresponding answer. The timeline excludes answers. Treat the whole database as private. Filtering cannot guarantee removal of sensitive text.
- **Retries** use the same command ID with the original action and parameters. The server compares a digest, returns the current state for a duplicate and rejects a different command reusing that ID. A fresh command must match the current revision. Session tokens and CLI process handles stay in memory.

## Agent Library assignments

The Company response includes `templates`, a list of ID and name pairs from the [validated catalog](../../shared/mods/clay-library/catalog.json). Restart the server after editing the catalog. A missing or invalid library disables new placements while the roster and stop command remain available.

After the operator confirms a drop, send an `assign` command with the current revision and a fresh command UUID. Project indexes begin with [company.json](company.json) and continue with the immutable site slots.

```json
{
  "action": "assign",
  "template": "pr-reviewer",
  "project": 0,
  "revision": 12,
  "commandId": "9bef679c-7231-4c1c-a457-fb2b47839a56"
}
```

The service resolves the role, workflow or experiment by ID. It prefers an idle seat matching the role, then another free seat. Within each group it prefers the destination project. It protects the owner, reserves the reviewer for PR reviews, and skips prior placements, jobs, tickets and answers. No available seat returns HTTP 409 without changing the roster.

A successful assignment creates one `assign` event. Its worker snapshot retains the `template` ID and the display name in `role` for playback, including after a server restart. Moving the worker keeps the assignment. Resetting or resizing the roster releases all placements and clears current answers. The event contains no library brief and starts no process. Any subsequent launch still requires a separate read-only ticket command and PR reviewers require two local commits. Workflow and experiment names label the seat only.

## Live updates and replay

1. Bootstrap with a same-origin `GET /api/company` and the `x-clay-company: 1` header. Keep the returned token in memory. Use a fresh bootstrap when the server changes.
2. Open `GET /api/company/events` with `fetch` so both `x-clay-company` and `x-clay-token` can be set as headers. Never put the token in the URL. The local service checks the client address, host, port and browser provenance. The stream cannot submit commands.
3. The server sends the fixed SSE message `data: refresh` on connection, after each committed revision and on a storage error. A comment keeps the connection alive every 15 seconds. No roster, ticket, answer, token or command content appears in the stream. A disconnected or stalled tab can reconnect and catch up.
4. On refresh, read `GET /api/company` with the same headers plus `x-clay-after` set to the last applied revision. Keep local frames at or above `first` and append the new ones. A changed token requires replacing the local history. Periodic reads also pick up changes to board files, player exports and time boundaries that do not create a Company revision.

Replay includes every event from the earlier of 24 hours ago and yesterday at 22:00 in the server’s local time zone. The page filters that set to the rolling 24 hours or yesterday at 22:00 through today at 07:00. Calendar boundaries follow local daylight-saving transitions. One preceding frame preserves the roster when the window starts during a quiet period. Live state remains available even if there were no events in either window. The database reads requested revisions on demand, so restarting the server does not truncate a busy night to 500 frames.

## Startup, shutdown and recovery

Run the catalog on one machine with one Company server. The database uses [exclusive locking](https://www.sqlite.org/pragma.html#pragma_locking_mode), a write-ahead log and full synchronization. Another server cannot take ownership while this connection is open. Close the first server before opening the same catalog on another port. Keep the database and its sidecar files together and outside Git. For a file backup, wait for jobs to finish, stop the server cleanly and copy the private directory to protected storage.

On first open, migrations and import run in one transaction. An empty timeline imports `private/company/history.local.json` when available and preserves the source. Historical frames cannot reconstruct missing job results. Invalid input rolls back. Correct the input and restart. A newer schema requires a newer catalog.

After an unclean exit, active claims become interrupted. Check for a surviving process and inspect its work before authorizing a new attempt. There is no automatic relaunch. If a write fails, new assignments and launches lock. You can still stop an active worker. The roster shows the last successfully committed state, which may lag a cancellation. Check disk space and permissions, then restart and reconcile interrupted jobs.

This version runs inside the development server. The browser can close while the server runs. Durable scheduling, automatic checkpoint resumption and enforcement of monetary budgets are separate future work.

## Generated structure

The following SQL comes from a fresh in-memory database. It contains no live rows.

<!-- begin schema -->
### Company schema version 2

```sql
CREATE TABLE events (
  revision INTEGER PRIMARY KEY CHECK (revision > 0),
  at_ms INTEGER NOT NULL,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  workers_json TEXT NOT NULL CHECK (json_type(workers_json) = 'array'),
  command_id TEXT UNIQUE,
  command_digest TEXT,
  CHECK ((command_id IS NULL) = (command_digest IS NULL))
) STRICT;
CREATE TABLE jobs (
  start_revision INTEGER PRIMARY KEY REFERENCES events(revision),
  last_revision INTEGER NOT NULL REFERENCES events(revision),
  worker TEXT NOT NULL,
  project TEXT NOT NULL,
  ticket TEXT NOT NULL,
  git_range TEXT,
  profile_json TEXT NOT NULL CHECK (json_type(profile_json) = 'object'),
  status TEXT NOT NULL CHECK (status IN ('working','stopping','cancelled','failed','done','interrupted')),
  CHECK (last_revision >= start_revision)
) STRICT;
CREATE TABLE results (
  worker TEXT PRIMARY KEY,
  start_revision INTEGER NOT NULL UNIQUE REFERENCES jobs(start_revision),
  answer TEXT NOT NULL CHECK (length(answer) <= 6000)
) STRICT;
CREATE UNIQUE INDEX active_worker ON jobs(worker) WHERE status IN ('working','stopping');
CREATE INDEX events_by_time ON events(at_ms);
```

### Active Sites schema version 2

```sql
CREATE TABLE milestones (
        site TEXT REFERENCES sites(id) NOT NULL, ordinal INTEGER NOT NULL,
        title TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','active','blocked','done')), effort TEXT,
        PRIMARY KEY(site,ordinal)
      ) STRICT;
CREATE TABLE site_context (
          id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL CHECK(json_valid(data))
        ) STRICT;
CREATE TABLE site_tickets (
          id TEXT PRIMARY KEY, effort TEXT NOT NULL REFERENCES milestones(effort),
          title TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','active','blocked','done')),
          details TEXT NOT NULL
        ) STRICT;
CREATE TABLE sites (
        slot INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, title TEXT NOT NULL, created TEXT NOT NULL
      , metadata TEXT NOT NULL DEFAULT '{}') STRICT;
CREATE UNIQUE INDEX milestone_effort ON milestones(effort);
```
<!-- end schema -->
