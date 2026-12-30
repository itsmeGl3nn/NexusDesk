#!/usr/bin/env bash
set -euo pipefail

# Called only from the protected main job. The Supabase ref must match the
# public build's fixed rewrite. Never accept a deployment target from a PR.
ref=gtnxotjiycufmqywlyrw
[[ "$PUBLIC_URL" == "https://nexusdesk-ebon.vercel.app" ]]
[[ "$GITHUB_REF" == refs/heads/main && "$GITHUB_EVENT_NAME" == push ]]
current_head() {
  local head
  head=$(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha)
  [[ "$head" == "$GITHUB_SHA" ]] || { echo "Superseded on main"; exit 1; }
}
deployment_id() {
  curl --fail --silent --show-error --max-time 15 \
    -H "Authorization: Bearer $VERCEL_TOKEN" \
    "https://api.vercel.com/v13/deployments/${1#https://}?teamId=$VERCEL_ORG_ID" |
    jq -er --arg project "$VERCEL_PROJECT_ID" \
      'select(.projectId == $project and .target == "production" and .readyState == "READY") | .id | select(startswith("dpl_"))'
}
# CLI 68.3.0 looks up /v2/user for both commands, which project tokens cannot read.
route_production() {
  local path=$1
  curl --fail --silent --show-error --max-time 120 --request POST \
    -H "Authorization: Bearer $VERCEL_TOKEN" -H 'Content-Type: application/json' \
    --data '{}' --output /dev/null \
    --write-out 'Vercel traffic update returned HTTP %{http_code}\n' \
    "https://api.vercel.com/$path?teamId=$VERCEL_ORG_ID"
}
wait_for_domain() {
  for attempt in {1..12}; do
    if [[ "$(deployment_id "$PUBLIC_URL")" == "$1" ]]; then return 0; fi
    sleep 5
  done
  echo "Could not confirm deployment $1 on the public domain" >&2
  return 1
}

case "$1" in
  stage)
    current_head
    : "${VERCEL_TOKEN:?}" "${VERCEL_ORG_ID:?}" "${VERCEL_PROJECT_ID:?}"
    previous=$(deployment_id "$PUBLIC_URL")
    url=$(vercel deploy --cwd tmp/site --prebuilt --prod --skip-domain --yes --token "$VERCEL_TOKEN")
    [[ "$url" =~ ^https://[a-z0-9-]+\.vercel\.app$ && "$url" != "$PUBLIC_URL" ]]
    candidate=$(deployment_id "$url")
    [[ "$candidate" != "$previous" && "$(deployment_id "$PUBLIC_URL")" == "$previous" ]]
    printf 'previous=%s\ncandidate=%s\nurl=%s\n' "$previous" "$candidate" "$url" >> "$GITHUB_OUTPUT"
    echo "Revision $GITHUB_SHA, prior $previous, staged $candidate" >> "$GITHUB_STEP_SUMMARY"
    ;;
  backend)
    current_head
    : "${SUPABASE_ACCESS_TOKEN:?}"
    supabase migration list --remote="$ref" --output-format json | node scripts/verify-release.mjs history before
    supabase db push --remote="$ref" --yes
    supabase migration list --remote="$ref" --output-format json | node scripts/verify-release.mjs history after
    current_head
    supabase functions deploy nexusdesk --workdir tmp/edge --remote="$ref" --use-api --yes
    ;;
  promote)
    current_head
    [[ "$(deployment_id "$PUBLIC_URL")" == "$PREVIOUS" ]]
    [[ "$(deployment_id "$STAGED_URL")" == "$CANDIDATE" ]]
    route_production "v10/projects/$VERCEL_PROJECT_ID/promote/$CANDIDATE"
    wait_for_domain "$CANDIDATE"
    echo "Confirmed $CANDIDATE on the public domain" >> "$GITHUB_STEP_SUMMARY"
    ;;
  recover)
    # A timed-out promotion may still complete. Never overwrite another release.
    for attempt in {1..12}; do
      live=$(deployment_id "$PUBLIC_URL")
      if [[ "$live" == "$CANDIDATE" ]]; then
        route_production "v1/projects/$VERCEL_PROJECT_ID/rollback/$PREVIOUS"
        wait_for_domain "$PREVIOUS"
        echo "Restored $PREVIOUS" >> "$GITHUB_STEP_SUMMARY"
        exit 0
      fi
      [[ "$live" == "$PREVIOUS" ]] || { echo "Unrelated deployment owns the domain"; exit 1; }
      sleep 5
    done
    echo "Prior deployment still owns the domain" >> "$GITHUB_STEP_SUMMARY"
    ;;
  *) exit 2 ;;
esac
