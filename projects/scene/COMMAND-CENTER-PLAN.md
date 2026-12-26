# Command Center and SQLite

The Three.js scene stays the default. Robots represent roster seats. A site represents an epic. The read-only SQLite viewer is an inspection tool. The service owns writes and supplies each view with the same board and assignment data.

## What works today

| State | Owner and behavior |
| --- | --- |
| Sites, milestones, tickets | [sites.sqlite](server/sites.mjs) imports the seed board once. A ticket update recomputes its milestone atomically. Stable site slots preserve assignments. |
| Roster, assignments, jobs, results | [company.sqlite](server/company-store.mjs) holds the roster event stream and real dispatched work. The Company server has an exclusive runtime connection. Jobs remain separate from assigning an idle seat. |
| Views | The city uses the Company snapshot. Work tree, Gantt, Work graph and Spatial graph use [the overview](src/companyOverview.ts). Both WebKit endpoints return the same boardRevision from SQLite titles, milestones, tickets and board context. It changes independently of the roster. Visible city tabs poll every 1.8 seconds and refresh on focus or with the SQLite button. Each workbench displays the first twelve milestone blocks. Its progress bar and details include every milestone. Select the site or robot to see linked jobs and ticket titles. Parked robots represent idle seats. |
| PA | [pa-queue.sqlite](server/pa-queue.mjs) is a separate private queue so other processes can submit while the roster is locked. The reader exposes metadata only. Claims expire after 90 seconds. The latest 128 played or dismissed rows are retained for up to 24 hours, pruned on queue operations. |
| App settings and library | Provider preferences live in settings SQLite. Keep the reviewed [catalog](../../webkit/mods/clay-library/catalog.json), [purpose groups](../../webkit/mods/clay-library/purposes.js), apps and artwork under version control. The assignment stores the chosen ID and role. A dropped card cannot run its own text. |
| Ad hoc work | Scratchpad’s root TODO owns these tasks. The native tab rereads that file. Parallel agents serialize one-task edits. Formal tickets remain in Clay and human decisions in Inbox. |

No new copy of the task list or editable copy of a graph is needed. Native sidebar activity currently has more information than the Company roster. An idle placeholder, an unrelated terminal, a completed turn and a completed ticket mean different things.

## Proposed changes in order

1. **Keep historical board revisions.** The current content fingerprint handles live refresh. Add append-only site events with time, site, milestone or ticket ID, event type and previous and new status. Increment the revision inside the write transaction. Include board and roster revisions in both endpoints. A change notification can invalidate views, with polling for external CLI writes and missed events. On reconnect fetch the latest snapshot. Keep historical milestone bars hidden during replay until a baseline and events cover the selected timestamp.
2. **Map sites to spaces.** Add a site membership table with a primary key on site and logical space. Use Main and Toolbox as stable logical keys. Keep existing sites explicitly unclassified until assigned. Display those in an unassigned section to avoid silently losing or misclassifying work. Allow an explicit shared site in both spaces. Capture the effective space from the active local tab, including grouped Home agents in Toolbox. Never infer it from a task title. Pass the verified scope to the native page and scoped read endpoints. Filter descendants, assignments and history together. Keep a visible-index to original-slot mapping for picking and drops. Validate the original site and membership again on writes. Include a true empty scene for zero matching sites.
3. **Observe live work without inventing assignments.** Have one WebKit publisher consume verified terminal generations and [parent-child lifecycle records](../../webkit/mods/clay-agents/children.py). Publish a compact snapshot on changes and a heartbeat every five seconds. Authenticate the local producer. Use opaque instance and parent keys, source, effective space, public stage, observed time and generation. Exclude prompts, titles, paths, command lines, transcripts and provider identifiers. Store snapshots behind a separate activity revision. Mark a missing heartbeat stale after 20 seconds and retire stale rows after a short grace period. Preserve explicit completion separately from idle. Clear a binding if the process generation changes.
4. **Bind work explicitly.** Record a verified instance-to-site or instance-to-ticket association when launched by the orchestrator or confirmed by a person. A child may inherit a verified parent association only in the same space. Show unbound work separately. Prevent a dispatched job and its observed process from becoming two robots. The roster retains launch and stop authority. Observation never launches a job, changes a ticket or grants authorization.
5. **Persist scheduling intent.** Add optional planned start and finish dates, actual transition times and explicit dependency edges to milestones. Validate date order and reject cycles. Preserve estimated dates for unscheduled work with an estimate label. If a template changes, keep the historical ID, label and catalog version on existing assignments. Store overrides or favorites in settings only if cross-device synchronization is needed.

## What each view answers

| View | Question | Source |
| --- | --- | --- |
| Three.js | Where are the people and how far has the work progressed? | Keep robots, deck and sign targets. Show completed milestones divided by all milestones on each site. Never count time elapsed as progress. |
| Work tree | What belongs to this site? | Site → ordered milestone → ticket, plus explicitly assigned agents. Show blocked and reopened work. |
| Gantt | When is work expected or actually completed? | Use the same IDs, recorded dates and dependency edges. Derive display ranges at render time. |
| Work graph | Which items are related or blocked? | Current hierarchy, sessions, attention and assignments. Add typed dependency edges as they become available. |
| Spatial graph | Where is activity concentrated? | Use the same graph with stable site clusters, recent verified activity and visible stale state. Positions and camera changes are presentation preferences. |

## Verification before rollout

Use a stopped-service backup and temporary copies of the user databases for migration tests. Preserve original slots, imported sample markers and job history. Check simultaneous CLI and roster writes, rollback and reopening. Exercise zero, one, two and many visible sites, shared projects, stale process reuse, nested children, transferred work and disconnects. Confirm a blocked or reopened ticket changes the meter and tree without changing unrelated projects. Compare the IDs and revisions across all five views. Test cancellation of a robot move, successful confirmation and stale placement rejection. Check that PA failure, interruption and dismissal never produce a played timestamp. Keep private text and leases out of the SQLite viewer.
