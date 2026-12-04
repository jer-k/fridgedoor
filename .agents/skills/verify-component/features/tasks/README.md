# Task recipe setup

Follow the [baseline preconditions](../README.md#baseline-preconditions).
Define these functions in Bash and use the recipe blocks in order. The
recipes use `jq` and `rg` to check captured evidence. Each
`open` starts a fresh isolated instance. Run `cleanup` after a failed step
as well, after capturing the divergence.

```sh
verify=.agents/skills/verify-component/scripts
b() { node "$verify/browser.ts" "$@"; }
l() { node "$verify/log.ts" "$@"; }
open() {
  node "$verify/instance.ts" launch &&
    node "$verify/instance.ts" doctor &&
    b open "$1" --bare
}
last() { l entries --tag "$1" --json | jq -er '.rows | max_by(.seq).seq'; }
snap() {
  b snapshot --aria --path "$1.aria.txt" &&
    b screenshot --path "$1.png" &&
    l capture --out "$1"
}
cleanup() {
  b close
  node "$verify/instance.ts" stop
  ss -H -ltnp 'sport = :5180 or sport = :4776'
}
```

The editable board runs the production components, Commands and Query
invalidation against in-memory Workbench services. Schedule payloads come
from the actual submitted Command args. The case supplies sample occurrences
for the board. Deadline and recurrence calculations run on the API in the
deployed app.
