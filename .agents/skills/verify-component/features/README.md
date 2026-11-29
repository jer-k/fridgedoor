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

## Features

### Carousel

- [Previous and Next controls](carousel/controls.md) exercises the initial
  bound and moves one photo in each direction.
