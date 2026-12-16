#!/usr/bin/env bash
set -euo pipefail

export GITHUB_REPOSITORY=example/project
export GITHUB_SHA=release BASE=base
export merge=0123456789012345678901234567890123456789

git() {
  [[ "$*" == 'rev-parse release^{tree}' ]] || return 1
  echo tested
}

gh() {
  case "$2" in
    */commits/release/pulls)
      [[ "$scenario" != direct ]] || { echo '[]'; return; }
      echo '[{"merged_at":"today","number":7,"merge_commit_sha":"release","base":{"ref":"main"},
        "head":{"sha":"tip","repo":{"full_name":"example/project"}}}]'
      ;;
    */actions/workflows/docker-build.yml/runs\?event=pull_request\&head_sha=tip)
      local result=success
      if [[ "$scenario" == failed ]]; then result=failure; fi
      printf '{"workflow_runs":[{"display_title":"PR #7 merge %s","head_sha":"tip","conclusion":"%s"}]}\n' "$merge" "$result"
      ;;
    */git/commits/"$merge")
      [[ "$scenario" != unavailable ]] || return 1
      local tree=tested base=base
      if [[ "$scenario" == changed ]]; then tree=other; fi
      if [[ "$scenario" == stale ]]; then base=older; fi
      printf '{"tree":{"sha":"%s"},"parents":[{"sha":"%s"},{"sha":"tip"}]}\n' "$tree" "$base"
      ;;
    *) return 1 ;;
  esac
}
export -f gh git

script="$(dirname "$0")/verified-merge.sh"
scenario=valid bash "$script"
for case_name in direct failed changed stale unavailable; do
  if scenario="$case_name" bash "$script"; then
    echo "Unexpected reuse of checks: $case_name" >&2
    exit 1
  fi
done
