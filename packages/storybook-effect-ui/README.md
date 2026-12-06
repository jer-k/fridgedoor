# @fridgedoor/storybook-effect-ui

A Storybook 11 framework for Effect UI components. It pairs Storybook's Vite
builder with a renderer that mounts components through `BrowserHost`. Configure
themes, CSS and toolbar globals in your project's `.storybook/preview.ts`.

## Install

Use Node 22.12 or later. Install the framework and its peer dependencies in
your Storybook project.

```sh
pnpm add -D @fridgedoor/storybook-effect-ui effect@^4.2.0 vite@^8.4.0 \
  storybook@11.0.2 @storybook/builder-vite@11.0.2
```

## Compatibility

The package check covers Effect 4.2.0, Storybook and builder-vite 11.0.2,
Vite 8.4.0 and TypeScript 7.0.2 with `skipLibCheck`. Keep `storybook` and
`@storybook/builder-vite` on the same version when upgrading.

## Setup

Set the framework and story globs in `.storybook/main.ts`.

```ts
// .storybook/main.ts
import type { StorybookConfig } from "@fridgedoor/storybook-effect-ui/node";

const config: StorybookConfig = {
  framework: { name: "@fridgedoor/storybook-effect-ui", options: {} },
  stories: ["../test/**/*.stories.ts"],
};

export default config;
```

The framework preset also turns off the onboarding checklists, the
Interactions panel and the Backgrounds toolbar. Set
`core.disableWhatsNewNotifications` in the app's main config to turn off the
"what's new" notifications as well. Run `pnpm exec storybook dev -p 6006`
to start Storybook or `pnpm exec storybook build` to build the static site.

If your TypeScript project checks dependency declarations, Storybook's own
declarations also need React types. Add `@types/react` or enable
`skipLibCheck`.

## Writing stories

A story's `component` comes from one of two helpers:

- `headlessStory(Component, view)` takes a headless component and a view of its
  parts. The view receives the render's args and toolbar globals.
- `componentStory(Component, { target })` takes an HTML component. Set `target`
  when it wraps the component under story, as an example or demo does.

`fromCase(Cases["name"])` reuses a Case's component, props and Layer, so a
story can start from a test fixture.

```ts
import { headlessStory, type Meta, type StoryObj } from "@fridgedoor/storybook-effect-ui";

const meta: Meta<MonthGridProps> = {
  title: "Calendar/Month",
  component: headlessStory(MonthGrid, (h, grid) => MonthMarkup(h, grid)),
  parameters: {
    effect: {
      presets: { Household: householdMonth, Empty: emptyMonth },
      eventArgs: { PressedDay: ({ day }) => ({ selectedDay: day }) },
    },
  },
};

export default meta;

export const Month: StoryObj<MonthGridProps> = {};
```

Controls come from the props Schema's JSON Schema. Literal unions get radios or
selects, booleans and numbers get their own controls (numbers keep their
bounds), strings get text, and objects and arrays are edited as JSON. A string
prop that starts as a UTC timestamp gets a date control. Storybook revives
timestamp text as a `Date`, which a text control would show blank. The
renderer turns revived Dates and date-control milliseconds back into ISO text,
then decodes every prop through its Schema, or else through its canonical
JSON form. Invalid args show Storybook's error screen with `Cause.pretty`.

An arg change reaches the mounted component through `setProps`, so the
component is not remounted. A new story, component, Layer or `key` does
remount it.

### `parameters.effect`

| Option       | Purpose                                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `presets`    | Named sets of args. A `preset` select fills the other controls and clears args that other presets set.                 |
| `layer`      | Services around the mount, given as a Layer or as a function of the args. A new Layer remounts the story.              |
| `key`        | A value computed from the args. A change of key remounts the story, for components that read props only in `init`.     |
| `actions`    | `"component"` (the default) logs the events of the first instance of the target. `"all"` logs every instance's events. |
| `eventArgs`  | Arg updates by event tag. A controlled component then behaves as it would under a parent that owns its state.          |
| `globalArgs` | Args filled from toolbar globals, given as `{ arg: global }`. These args are hidden from Controls.                     |

Options set on a story are merged over the meta's.

## Actions and DevTools

The Actions panel logs events emitted by the target component. Set
`parameters.effect.actions` to `"all"` to see events from every mounted
component. Use `eventArgs` to turn events into updates to controlled props.

The renderer provides a `MessageLog` to each mount. That log reports `Failed`
entries to Storybook's error screen and sends the target's events to the
Actions panel. When the DevTools Vite plugin's overlay is on the page,
`BrowserHost` fans the same log out to DevTools as well. Both rely on Effect UI
APIs marked unstable, including `BrowserHost.mountEffect`, `MessageLog`
entries and the identity of `component.definition`. The framework also
uses unstable `storybook/internal` APIs for types and core events. Check
compatibility when upgrading either peer, including within the ranges
above.

## Verify the npm package

From the repository root, run the same check as CI. It packs the framework,
lints the tarball, and uses npm to install it in a temporary consumer where
TypeScript, Storybook and Chromium exercise it. The consumer runs only its own
binaries and installs the Chromium its own Playwright needs.

```sh
pnpm --filter @fridgedoor/storybook-effect-ui verify:package
```

Pass an absolute `.tgz` path as the final argument to keep the verified tarball.
The preview server listens on port 6173. Set `CONSUMER_PORT` to use another
port, for example when two checkouts run the check at once.
See the repository's [release guide](https://github.com/jer-k/fridgedoor/blob/main/docs/releasing.md).
