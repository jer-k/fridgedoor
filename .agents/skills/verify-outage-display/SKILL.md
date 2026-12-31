---
name: verify-outage-display
description: Model and replay retention of household screen content during a failed refresh.
---

# Verify outage display

Run `pnpm verify:model outage-display`. The model tests exhaust the
finite state spaces and check each deliberate break. The replay runs the
shell and Today with their real query cache and an injectable clock.

| Property         | Rule                                                    | Broken                                        |
| ---------------- | ------------------------------------------------------- | --------------------------------------------- |
| RequestedContent | A displayed result belongs to the requested key.        | `foreign` shows a result from an earlier key. |
| PermanentHidden  | A permanent error hides its saved content.              | `permanent` displays it.                      |
| NoticeMatches    | Retained content and a notice appear together.          | `hidden` omits the notice.                    |
| Oldest           | The notice reports the oldest displayed failed read.    | `newest` reports the newest one.              |
| Recovered        | Successful reads clear the notice.                      | `stuck` keeps it.                             |
| BriefQuiet       | A reconnect before the deadline leaves the probe quiet. | `immediate` probes on the first disconnect.   |

## Results

| Config  | Distinct states | Local WASM time |
| ------- | --------------: | --------------: |
| Display |             450 |          203 ms |
| Probe   |               6 |           22 ms |

Both queues exhausted. The Today trace records the rendered dinner, an
independent calendar error, the notice, and the change of date. It rejects
a corrupted observation that displays yesterday's dinner after midnight.
The probe trace rejects a probe before the second tick. Each test allows
two hidden steps for state changes that occur between captured frames.

## Fault coverage

| Property         | Fault                                                    | Replay or assertion                            |
| ---------------- | -------------------------------------------------------- | ---------------------------------------------- |
| RequestedContent | Keep the previous day's result while new arguments load. | Mounted Today with a hung read at midnight.    |
| PermanentHidden  | Show the saved result after a permanent failure.         | Calendar month and board regressions.          |
| NoticeMatches    | Suppress the notice with retained content.               | Mounted Today and the four Playwright screens. |
| Oldest           | Report the newest failing read.                          | Mixed timestamp unit test.                     |
| Recovered        | Continue showing the notice after success.               | Mounted Today and Playwright recovery.         |
| BriefQuiet       | Send a probe on the first disconnect.                    | Test-clock probe trace.                        |

## Bounds

Display has two keys, two independently read sections and two timestamps.
Each section models its last stored result. The installed cache can keep
more keys until eviction. Probe uses two abstract ticks for its ten-second
deadline. The probe replay advances the clock through a brief loss and repeated
disconnects. The mounted Today replay verifies a failed read, midnight,
and recovery.

## Coverage record

The fingerprint follows the source paths listed in
`apps/web/test/components/app-shell/outage-display-spec.ts`. Review behavior and rerun
the tests before replacing it.

The task board now uses a single Add action for both empty and populated
boards. The same failed-read guard still controls board rendering, and
the editor's inline title validation leaves the read cache untouched.

Calendar selects Agenda’s timetable layout and Today embeds Agenda in its
card. Both pass through the same reads, dates and outage notices as before.

The revised dialog action order, Month Grid layout, task avatars and
skipped preparation rows leave retained reads and retry handling unchanged.

Read Outage Notice keeps its status region mounted through recovery.
The replay locates the notice by its class alongside the new utilities.

**Covered fingerprint:** `sha256:5cf64f2d3f4f7d3c6332c90edf06704ec4b81b7457860786910d8015f031777d`
