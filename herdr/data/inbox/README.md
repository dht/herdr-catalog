# Local decision inbox

Each request belongs to one asking session. The operator answers it in Herdr or the local Inbox view. A running requester waits for that answer, claims it once, and continues the original task. Closing the operator view does not change a decision. Stopped agents need to resume their session and recover the request.

Herdr renders approval, choice and free-text requests directly in the tab. The confirmation step checks that the pending request matches the reviewed version. As Herdr’s process API has no stdin, it passes typed replies through a temporary file inside the request’s private directory and removes that file after processing. Abrupt termination could leave a hidden `.reply-*` file in that directory. The file alone never settles a decision.

For a text request, the asking agent can supply a short `suggestion` as a proposed reply. The field is optional, accepts up to 4,000 Unicode characters, and must contain some non-whitespace text. Approvals and choices cannot carry a suggested reply.

```json
{
  "asker": "planner",
  "title": "How should we start the pilot?",
  "context": "The team can evaluate either one workflow or several.",
  "kind": "text",
  "suggestion": "Start with one workflow and review the results on Friday."
}
```

The suggestion appears as placeholder text. Focus the empty reply and press **Tab**, or click **Use suggestion**, to insert an editable draft. Shift-Tab and Tab with a nonempty draft retain normal navigation. Entering a draft never submits it. In Herdr, choose **Review reply** and **Confirm reply**. In the browser, choose **Send reply**. Existing requests without a suggestion use the ordinary placeholder.

The desktop Inbox starts with roughly one quarter of the space for incoming requests and three quarters for the preview. Drag the divider to resize. In the browser, double-click the divider or focus it and press Enter to reset. Arrow keys move the divider in small steps. Narrow screens favor readable minimum widths or one pane at a time.

The live inbox starts empty. The `attention` examples in [state.json](../state.json) remain separate. No sample action can settle a live question.

## Try a round trip

From the repository root use `pnpm inbox`, or `node scripts/inbox.mjs` for machine-readable JSON. Outside the checkout, `node ~/.config/herdr-app/clay-data/inbox/cli.mjs` is equivalent after linking Clay. The example runs both roles in one isolated subshell. Herdr and the local browser view continue to use the default records directory.

```sh
(
set -e
export CLAY_INBOX_DIR="$(mktemp -d)"
run_clay_inbox_demo() { node scripts/inbox.mjs "$@" ; }
receipt=$(run_clay_inbox_demo ask <<'JSON'
{
  "asker": "review-session",
  "title": "Which report should I prepare?",
  "kind": "choice",
  "context": "An executive brief takes one page. A technical review includes the methodology.",
  "options": ["Executive brief", "Technical review"],
  "evidence": {
    "metrics": [{"label":"Reviewed", "value":"9 of 12"}],
    "chart": [{"label":"Completed", "value":9}, {"label":"Open", "value":3}]
  }
}
JSON
)
id=$(printf '%s' "$receipt" | node -p "JSON.parse(require('node:fs').readFileSync(0, 'utf8')).id")
run_clay_inbox_demo list
run_clay_inbox_demo wait "$id" --asker review-session --timeout-ms 30000 &
listener=$!
# Operator action for this isolated example
printf '%s' '{"answer":"Executive brief"}' | run_clay_inbox_demo resolve "$id"
wait "$listener"
run_clay_inbox_demo ack "$id" --asker review-session
run_clay_inbox_demo get "$id"
)
```

## Commands

| Command | Behavior |
| --- | --- |
| `ask [--file path]` | Read a [request](request.schema.json) as JSON from stdin or a file. Return the record and generated UUID. |
| `count` | Count pending requests without reading their contents. |
| `list [--all] [--asker name]` | List pending records oldest first. Include resolved and acknowledged records with `--all`. |
| `get ID [--asker name]` | Read one record. An optional requester mismatch fails. |
| `resolve ID [--file path]` | Record the operator's `{"answer":"…"}` from stdin or a file. The first valid write wins. |
| `resolve ID --option-index N` | Choose a zero-based option directly. `--answer value` also works but may expose text in process listings. Prefer stdin for sensitive responses. |
| `wait ID --asker name [--timeout-ms N]` | Poll up to 60 seconds by default. Use 0 for one check or at most 86400000. Timeout exits 2 and leaves the request pending. Other failures exit 1. |
| `ack ID --asker name` | Atomically claim the resolved answer for this requester. A second claim fails. |

All requests need a stable, whitespace-free `asker`, a `title`, a `context` and a `kind`. A `ticket` slug is optional. Use `approval` for `approve` or `reject`, `choice` with 2–8 unique string options for an exact selection, and `text` for a nonempty answer up to 4,000 characters. Optional evidence accepts labeled metric strings and numeric chart points. Values are plain data.

## Delivery and recovery

The CLI creates private, Git-ignored `records/<uuid>/` directories. It writes each step to a temporary file and atomically hard-links it as `request.json`, `decision.json` or `ack.json`. A second writer cannot replace an existing step through the API. Use a local filesystem supporting hard links. A single completed claim prevents two listeners from acting on the same decision. This does not guarantee completion of a downstream action after a crash. Reconcile the original task and its effects before resuming an acknowledged record.

This is a trusted single-user queue. Identifiers prevent accidental cross-delivery and are not authentication. Local processes with file access can read and edit these records. Keep secrets and restricted data out of the queue. The CLI cannot launch a new agent, execute an answer, authorize other tools or override their permission checks.
