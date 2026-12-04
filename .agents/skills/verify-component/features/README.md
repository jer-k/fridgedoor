# Effect UI component verification map

Use the matching feature recipe to verify the user path in the Workbench.
Follow [verify-component](../SKILL.md) for launch, diagnostics and cleanup.

## Baseline preconditions

- Run `instance.ts launch` and require `instance.ts doctor` to pass.
- Confirm the case appears in `cases.ts`. Use a fresh Chromium context from
  `browser.ts open` to start with that case's declared props and state.
- Set `verify=.agents/skills/verify-component/scripts` from the repo root for
  the commands below. Read any feature-specific requirements before driving.

## Driving conventions

- Use the real controls by ARIA role and exact accessible name.
- Follow the documented order and check the state after every action.
- Label the artifacts for each step. Capture the DOM through the live ARIA
  snapshot, then use DevTools entries and Models to inspect the same action.
- If a check fails, preserve that result and continue other independent
  checks. Report where the journey failed and retain the evidence on cleanup.

## Probes

Run `probe.ts all <Component/case>` when checking a case's accessibility,
touch targets, device layouts and log health. Run the suite with
`--all-cases` when a change can affect several cases. Use
`log-health --gesture` for gesture-driven components. Keep the run directory
and cite the case, rule and evidence for any finding.

Axe findings are unaccepted by default. For an explicitly accepted
finding, create `allowlists/<Component>/<case>.a11y.json` under this feature
map. Store an array of entries, each with an exact axe rule ID in `rule`,
the node's exact `target` array copied from `axe.json`, and a `reason`
describing why the finding is accepted. The comparison includes the full
selector path, including frame or shadow DOM selectors where present.
Accepted findings appear as warnings and remain in the full axe evidence.
Record one entry per accepted rule and target pair.

For an accepted `target-indeterminate` finding, use
`allowlists/<Component>/<case>.targets.json`. Each entry must have the exact
`frame` array and `target` selector from the finding, plus a `reason`. The
top document's frame array is `["top"]`. For an inaccessible frame use its
last frame-path segment as `target`. A missed hit fails even if the control
has an accepted indeterminate finding.

## Features

### Carousel

- [Previous and Next controls](carousel/controls.md) exercises the initial
  bound and moves one photo in each direction.

- [Device and health probes](carousel/probes.md) records the Carousel and Pager baseline.

### Tasks

- [Board](tasks/board.md) covers completion, undo, skip, preset views and overdue markers.
- [Task editor](tasks/task-editor.md) covers schedule payloads, validation, cancel and delete.
- [Task conflict](tasks/task-conflict.md) covers the blocked save and versioned retry.
- [View editor](tasks/view-editor.md) covers filter validation, selection and delete fallback.
- [Device and health probes](tasks/probes.md) records the task cases across device sizes.
