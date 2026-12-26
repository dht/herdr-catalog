# Archived Clay Inbox view

The former native Inbox, reply editor and evidence cards live in `inbox.js`. The companion patch restores the previous Inbox and Gantt button row, badge polling and the Inbox tab hooks. This replaces the Company and Scenes buttons in that row. The archive contains UI source only. Private records remain with the local Inbox service, and its CLI, decision handling and APIs continue to work independently.

To try the former layout on a separate branch, run these commands from the catalog root.

```sh
git apply --check archive/clay-inbox/native/navigation.patch
cp -n archive/clay-inbox/native/inbox.js shared/mods/clay-board/inbox.js
git apply archive/clay-inbox/native/navigation.patch
```

Rebuild or refresh the desired profile from that branch. The archived editor and reply handlers can also be tested without restoring anything.

```sh
node --test tests/native-inbox.test.mjs tests/inline-form.test.mjs
```
