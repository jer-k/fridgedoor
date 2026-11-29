---
name: verify-component
description: Verify Effect UI components through their workbench cases. Use when you need to reproduce a visible behavior, drive a component like a user, or capture browser and DevTools evidence for a change.
---

# Verify an Effect UI component

## Launch

From the repo root on Linux, use the pinned Node and pnpm versions. Run
`pnpm install` if dependencies are missing and `pnpm exec playwright install chromium`
if the Playwright browser is missing.

```sh
verify=.agents/skills/verify-component/scripts
node "$verify/instance.ts" launch
```

The launch check verifies that Vite owns both listeners, serves the Workbench
document, and answers DevTools `list_sessions`. Ports default to 5180 and 4776,
with a dedicated Vite cache. For different ports use
`node "$verify/instance.ts" launch --port 5181 --devtools-port 4777`.
The checkout has one verification instance at a time. Launch, stop, open
and close share a Linux `flock` lock that releases when its owner exits.
Run each verification journey serially so the case and checkpoint stay
consistent across commands.
The Vite log path is printed on launch and recorded in `.verify/instance.json`.

## Doctor

```sh
node "$verify/instance.ts" doctor
```

Doctor checks the recorded PID, both listener owners using Linux `ss`, the
Workbench HTTP response, and DevTools MCP. It warns about a dirty tree and
reports both SHAs as a warning if HEAD moved since launch. Vite serves the
live working tree. Failed checks exit nonzero. Run doctor before driving and
after a surprising result. Opening a case waits for the Workbench mount
marker and uses the page's DevTools control connection to identify its roots.
Those roots must all appear as connected in `list_sessions` and the set must
stay stable for one second. Doctor checks the recorded case's session IDs.

## Drive

```sh
node "$verify/cases.ts"
node "$verify/cases.ts" --json
```

Case IDs come from the running Workbench index, including cases exported by
packages. Read the [feature map](features/README.md), then follow the matching
recipe. For an unmapped feature, get the route from the case list and the
roles and accessible names from an ARIA snapshot. Open a fresh case for each
journey. Use exact ARIA names, including `--name ''` for a role with no name.
A swipe uses coordinates within the named target. `key` uses the current
focus. `open --bare` hides the DevTools overlay and keeps message recording.

## Evidence

Show the real user action and the resulting state. Use browser input, record
the command and result, and capture the live ARIA snapshot and screenshot.
Use the DevTools chain and Model to show how the action reached its consumer
and changed state. For effects beyond the screen, inspect the observable
result at its boundary. Preserve the same user path when a step fails and
report the first divergence with evidence.

Each open creates `.verify/runs/<short-sha>-<UTC timestamp>/<Component>/<case>/`.
The label uses HEAD at open time. The directory's `run.json` records the full
SHA, dirty status, case ID, viewport name and dimensions, and UTC timestamp.
Get its absolute path with `node "$verify/browser.ts" run-dir`. Browser and
log outputs require an open case. Relative paths resolve from the run
directory and absolute paths must also stay inside it. Symlinked parent
directories must resolve within the run. Output files cannot be symlinks
or hardlinks. The recorder reserves `run.json` and `actions.jsonl` and
records browser commands and results in `actions.jsonl`. Capture DevTools evidence
while the case is still open. The capture files contain sessions, entries,
instances and Models. Use `chain` and `entry` for the action's causal links
and payloads. Capture after each checkpoint you need to prove.

Carousel Time travel paints the selected slide, but the track stays at
offset zero because the track mount sets `--carousel-movement`
imperatively. Use `log.ts state` for the recorded selection and a live
screenshot for visual position.

## Cleanup

Run both commands after every attempt, including failed attempts. Confirm
the recorded PIDs and listeners are gone and the named evidence still exists.

```sh
node "$verify/browser.ts" close
node "$verify/instance.ts" stop
```

Run the `ss` command printed by `stop` to check the two selected ports.
Close waits for the Chromium worker and its descendants to exit. If the
socket fails, it verifies process identities before signalling them directly.
Stop verifies the recorded Vite process identity before signalling it and its
descendants. Both preserve `.verify/runs/`.

## Helpers

```sh
node "$verify/browser.ts" open CarouselExample/photo --bare --viewport "tablet portrait"
node "$verify/browser.ts" expect --role button --name "Previous photo" --disabled
node "$verify/browser.ts" click --role button --name "Next photo"
node "$verify/browser.ts" expect --role status --name '' --text Glacier
node "$verify/browser.ts" expect --role tab --name Glacier --attr aria-selected=true
node "$verify/browser.ts" expect --role button --name "Previous photo" --enabled
node "$verify/browser.ts" key ArrowRight
node "$verify/browser.ts" media reduced-motion reduce
node "$verify/browser.ts" media reduced-motion no-preference
node "$verify/browser.ts" swipe --role group --name Photos --distance=-0.45 --input touch --rest
node "$verify/browser.ts" clock install
node "$verify/browser.ts" clock run 160
node "$verify/browser.ts" settle --role region --name "Photo carousel"
node "$verify/browser.ts" snapshot --aria --path checkpoint.aria.txt
node "$verify/browser.ts" screenshot --path checkpoint.png

node "$verify/log.ts" sessions --json
node "$verify/log.ts" instances --out case-instances.json
node "$verify/log.ts" entries --instance 1 --tag PressedControl --field step=1 --json
press=$(node "$verify/log.ts" entries --tag PressedControl --field step=1 --first --seq)
slide=$(node "$verify/log.ts" caused "$press" --tag RequestedSlide --seq)
node "$verify/log.ts" expect-entry "$press" --message _tag=PressedControl --message step=1 --event RequestedIndex.reason=button --event RequestedIndex.index=1 --out control.json
node "$verify/log.ts" expect-state --path /CarouselExample --model index=1
node "$verify/log.ts" expect-state --path '/CarouselExample/Carousel[photos]' --props index=1 --model 'intent={"from":0,"index":1,"step":1}'
node "$verify/log.ts" expect-state --instance 0 --at "$slide" --model index=1 --out accepted.json
node "$verify/log.ts" count --json
node "$verify/log.ts" find '[aria-label="Photo carousel"]' --json
node "$verify/log.ts" entry 7 --out action.json
node "$verify/log.ts" chain 8 --out chain.json
node "$verify/log.ts" diff 8 --json
node "$verify/log.ts" state 1 --at 8 --json
node "$verify/log.ts" capture --out checkpoint
```

Flags are command-specific. Rejected flags show the command's accepted flags.
Use the IDs returned in the
current run for entry and instance arguments. The browser worker preserves
the page, focus, clock and media across commands. Its private `browser.ts
--serve <socket>` invocation is started by `open`. Viewports are `tablet
portrait` (default), `tablet landscape` and `wall display`, shared with E2E.
Swipe supports `touch` (default) and `mouse` and takes a signed horizontal
fraction of the target width. `--rest` pauses before release. `clock install`
installs and pauses Playwright's clock. `settle` uses that clock and a target
that signals settling with `data-settling`. Gesture, reduced-motion and
settle helpers live in `e2e/support` so E2E and the skill drive the same input.

Log commands read the isolated instance's MCP endpoint. Assertions and
captures require an open case. Read commands can run without one. With
several connected roots in the open case, add `--session <id>` to select one
of that case's roots for an inspection or assertion. Capture includes every
recorded root and selects the Models that were mounted at each root's
checkpoint. `entries --first` selects the earliest retained match. Its `--field`
filter accepts top-level numbers, booleans and strings. Quote a numeric or
boolean string as JSON. `caused` selects the first descendant with the given
entry or message tag, following causal links across instances. Both lookups
can print only the entry number with `--seq` and still save the row with
`--out`.

The expect commands take repeatable `path=value` checks with dotted paths
(including numeric array indices). Values can be bare strings or JSON,
including quoted strings, booleans, numbers, arrays, objects and null.
Event checks with the same tag must match one emitted event. Select the
state by exact instance path or instance number. Add `--at` to assert historical
state at a retained entry in that session. The instance must be mounted at
that entry. On a mismatch the commands report expected and found values and exit
nonzero. `--out` saves the inspected frame or state even on a mismatch.
`--json` prints the JSON result even when `--out` is supplied.

Use pstack's `maintain-verification-skill` to keep the feature map aligned
with the live Workbench as the components change.
