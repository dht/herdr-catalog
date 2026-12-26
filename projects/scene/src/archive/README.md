# Archived web views

Decision Flow, Inbox, OpenUI demo and their common decision desk were removed from navigation and production bundles. The browser regression harness imports these modules directly. Older bookmarks lead to Scenes. The CLI, decision API and private request records remain in their original locations.

To restore a view, register its dynamic import from this directory in [entry.tsx](../entry.tsx), remove the corresponding legacy redirect, update navigation and run the route tests. The [native Inbox archive](../../../../archive/clay-inbox/native/README.md) covers the desktop version.
