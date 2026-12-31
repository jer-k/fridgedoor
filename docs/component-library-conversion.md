# What to remove when pages convert

When a shared component takes over a control, remove the old control's CSS
and its last stylesheet import in the same change. Check the app, workbench
and Storybook for other users first. A class name can be built at runtime,
and a token can be read through another token.

[The library guide](component-library.md#old-css-sits-below-the-library)
explains the cascade. A rule in the legacy layer can still affect a library
element when the library leaves a property unset. Check broad selectors
against the rendered markup, especially inside cards and dialogs.

See the [component extraction audit](component-extraction-audit.md) for the
review order, source files and behavior to preserve as pages convert.

## What still uses page CSS

- [The app shell and task board](../apps/web/src/styles.css) handle navigation,
  focus outlines, space above the bottom bar, member lists, task columns and
  drag targets. The portrait phone rule sets a scroll margin so focused
  controls clear the bottom bar. Dialog content scrolls separately.
- [Orchard](../apps/web/src/components/orchard.css) supplies fonts, palettes
  and density values for the [library theme](../apps/web/src/components/ui/theme.css)
  and the app. Check both standard and wall density before removing a token.
- [Calendar](../apps/web/src/calendars/components/calendar.css) styles the page heading.
  Agenda, mini month, the month and time grids and People's event tiles own
  their layout and interaction areas. Event details use the shared Dialog.
- [Lists](../apps/web/src/lists/components/lists.css) still styles list headings.
  [Meals](../apps/web/src/meals/components/recipes.css) draws focus outlines for
  recipe summaries, reviews and errors.

The [component package](../packages/components/src/) ships layout rules and
optional default themes for its own consumers. Check those consumers before
removing a rule, even if the app uses a different theme.

## When to drop a lint exception

Remove a file from [`rawControlFiles`](../oxlint.config.ts) when its last
raw control or page heading is gone. The [exception test](../tools/oxlint/fridgedoor/rules/raw-control-files.test.ts)
checks that every listed file still needs the exception.

Besides the Calendar views above, the remaining exceptions cover the
[Calendar heading](../apps/web/src/pages/calendar.ts) that receives focus
after a review, the [full-screen wake buttons](../apps/web/src/components/app-shell/app-shell.ts),
the [palette preview radios](../apps/web/src/displays/components/appearance-settings.ts)
and the [task title button](../apps/web/src/tasks/components/task-board.ts) inside the
drag handle. Check keyboard focus and touch targets before replacing them.
