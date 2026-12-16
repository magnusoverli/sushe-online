#!/usr/bin/env bash
set -euo pipefail
compose=(docker compose -p "smoke-${GITHUB_RUN_ID:-$$}" -f docker-compose.recovery-test.yml)
trap '"${compose[@]}" down --volumes' EXIT
# The app depends on successful provisioning and migrations. Never rebuild or
# pull here: the caller supplies the release candidate and database images.
"${compose[@]}" up --no-build --pull never -d --wait --wait-timeout 120 app
"${compose[@]}" exec -T app node -e '
  fetch("http://localhost:3000/ready", {signal: AbortSignal.timeout(5000)})
    .then(response => process.exit(response.status === 200 ? 0 : 1))'
