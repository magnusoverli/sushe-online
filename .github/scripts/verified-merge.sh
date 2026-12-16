#!/usr/bin/env bash
# A squash changes the commit SHA. Compare the tested merge's tree and both
# parents instead. Missing GitHub metadata must cause a full validation run.
set -euo pipefail
repo="repos/$GITHUB_REPOSITORY"
pr=$(gh api "$repo/commits/$GITHUB_SHA/pulls" |
  jq -er --arg sha "$GITHUB_SHA" --arg repo "$GITHUB_REPOSITORY" '
    map(select(.merged_at and .merge_commit_sha == $sha and .base.ref == "main"
      and .head.repo.full_name == $repo)) | first | select(.)')
head=$(jq -er '.head.sha' <<<"$pr")
number=$(jq -er '.number' <<<"$pr")
run="$repo/actions/workflows/docker-build.yml/runs?event=pull_request&head_sha=$head"
merge=$(gh api "$run" |
  jq -er --arg prefix "PR #$number merge " --arg head "$head" '
    .workflow_runs | map(select(.head_sha == $head and (.display_title | startswith($prefix))))
    | first | select(.conclusion == "success") | .display_title
    | ltrimstr($prefix) | select(test("^[0-9a-f]{40}$"))')
tree=$(git rev-parse "$GITHUB_SHA^{tree}")
gh api "$repo/git/commits/$merge" |
  jq -e --arg tree "$tree" --arg base "$BASE" --arg head "$head" '
    .tree.sha == $tree and [.parents[].sha] == [$base, $head]' >/dev/null
echo "Reusing successful checks from PR #$number ($merge)."
