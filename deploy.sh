#!/bin/bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

# Review/pull the intended revision first; never discard changes or switch branches here.
if [[ -n "$(git status --porcelain --untracked-files=normal)" ]]; then
  echo 'Commit or stash reviewed repository changes before deploying.' >&2
  exit 1
fi
docker compose config --quiet
# Compose rebuilds Next with .env.local at startup; recreate when source/env alone changed.
docker compose up -d --force-recreate triplink-next
