#!/usr/bin/env bash
set -euo pipefail

if [[ ! "$PR_NUMBER" =~ ^[1-9][0-9]*$ ||
      ! "$CLOUDFLARE_WORKERS_SUBDOMAIN" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ||
      "$APP_PREVIEW_URL" != "https://pr-$PR_NUMBER-fridgedoor.$CLOUDFLARE_WORKERS_SUBDOMAIN.workers.dev" ||
      "$MCP_PREVIEW_URL" != "https://pr-$PR_NUMBER-fridgedoor-mcp.$CLOUDFLARE_WORKERS_SUBDOMAIN.workers.dev" ]]; then
  echo "::error::Refusing to probe URLs outside PR $PR_NUMBER's Previews."
  exit 1
fi

id=$(cat /proc/sys/kernel/random/uuid)
name="MCP routing probe $id"
members="$APP_PREVIEW_URL/api/members"
member="$members/$id"
probe_file=$(mktemp)

cleanup() {
  local status version
  status=$(curl -sS --max-time 10 -o "$probe_file" -w '%{http_code}' "$member") || return 1
  if [[ "$status" == 404 ]]; then return 0; fi
  [[ "$status" == 200 ]] || return 1
  version=$(jq -er --arg id "$id" --arg name "$name" \
    'select(.id == $id and .name == $name) | .version | strings | select(length > 0)' "$probe_file") || return 1
  status=$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' -X DELETE \
    --url-query "version=$version" "$member") || return 1
  [[ "$status" == 204 || "$status" == 404 ]]
}

finish() {
  local status=$?
  if ! cleanup; then
    echo "::error::Could not remove MCP routing probe member $id from the app Preview."
    status=1
  fi
  rm -f "$probe_file"
  exit "$status"
}
trap finish EXIT

create_body=$(jq -cn --arg id "$id" --arg name "$name" '{id: $id, name: $name, colour: "blue"}')
curl -fsS --max-time 10 -H 'Content-Type: application/json' --data "$create_body" "$members" |
  jq -e --arg id "$id" --arg name "$name" '.id == $id and .name == $name' >/dev/null

payload=$(jq -cn --arg id "$id" '{
  jsonrpc: "2.0", id: 1, method: "tools/call",
  params: {
    name: "members_get", arguments: {memberId: $id},
    _meta: {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": {name: "fridgedoor-ci", version: "1"},
      "io.modelcontextprotocol/clientCapabilities": {}
    }
  }
}')
for attempt in $(seq 1 24); do
  if curl -fsS --max-time 10 "$MCP_PREVIEW_URL/mcp" \
    -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
    -H 'MCP-Protocol-Version: 2026-07-28' -H 'MCP-Method: tools/call' -H 'MCP-Name: members_get' \
    --data "$payload" |
    jq -e --arg id "$id" --arg name "$name" \
      '.result | .isError != true and .structuredContent.id == $id and .structuredContent.name == $name' >/dev/null; then
    exit 0
  fi
  if [[ "$attempt" != 24 ]]; then sleep 5; fi
done
echo "::error::The MCP Preview at $MCP_PREVIEW_URL could not read the probe member from its app Preview."
exit 1
