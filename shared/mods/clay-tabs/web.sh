#!/bin/sh
set -eu
# Resolve the Clay mod link so the desktop launch works from any space folder.
cd -P "$(dirname "$0")"
exec node ../../../projects/herdr-tabs/web.mjs
