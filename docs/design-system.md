# Orchard design system

**Draft for review.** Orchard is the interface for a household using the same
information on phones, tablets and a wall display. Someone walking past the
display should be able to answer “What’s next?” Someone holding a phone in
one hand should be able to act on the answer.

Use this spec to decide what belongs together, how much space it needs and
how people know an action worked. The [component library](component-library.md)
documents the APIs. [Orchard](../apps/web/src/components/orchard.css) defines the
palettes and fonts. The [theme](../apps/web/src/components/ui/theme.css)
maps those choices to component tokens.

## How to use this spec

Start with [Choosing a component](design-system/foundations.md#choosing-a-component)
to match a task to a control. Read the component’s guide before building a
screen. For the same guidance beside a working example, run `pnpm storybook`
and open **Guide** beside the story.

| Guide                                                       | Try it in Storybook                                                                                               |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| [Foundations](design-system/foundations.md)                 | [Choose a component](http://localhost:6006/?path=/docs/foundations--guide) and compare spacing, type and targets. |
| [Agenda](design-system/agenda.md)                           | [Follow an overnight event across two days](http://localhost:6006/?path=/docs/app-components-agenda--guide).      |
| [Calendar Details](design-system/calendar-details.md)       | [Open an event or a day’s schedule](http://localhost:6006/?path=/docs/app-components-calendar-details--guide).    |
| [Calendar Pager](design-system/calendar-pager.md)           | [Browse adjacent calendar periods](http://localhost:6006/?path=/docs/app-components-calendar-pager--guide).       |
| [Chore Progress Card](design-system/chore-progress-card.md) | [Check off today’s chores](http://localhost:6006/?path=/docs/app-components-chore-progress-card--guide).          |
| [Dashboard Grid](design-system/dashboard-grid.md)           | [Arrange Today’s widgets](http://localhost:6006/?path=/docs/app-components-dashboard-grid--guide).                |
| [Date Navigator](design-system/date-navigator.md)           | [Step through days, weeks and months](http://localhost:6006/?path=/docs/app-components-date-navigator--guide).    |
| [Discard Question](design-system/discard-question.md)       | [Return to an unsaved draft](http://localhost:6006/?path=/docs/app-components-discard-question--guide).           |
| [Event Card](design-system/event-card.md)                   | [Compare times across a clock change](http://localhost:6006/?path=/docs/app-components-event-card--guide).        |
| [First Run](design-system/first-run.md)                     | [Compare member setup on two task boards](http://localhost:6006/?path=/docs/app-components-first-run--guide).     |
| [Member Picker](design-system/member-picker.md)             | [Filter by one person or everyone](http://localhost:6006/?path=/docs/app-components-member-picker--guide).        |
| [Mini Month](design-system/mini-month.md)                   | [Jump to a date in Calendar](http://localhost:6006/?path=/docs/app-components-mini-month--guide).                 |
| [Month Grid](design-system/month-grid.md)                   | [See a month of events and chores](http://localhost:6006/?path=/docs/app-components-month-grid--guide).           |
| [Preparation Items](design-system/preparation-items.md)     | [Check off chores before leaving](http://localhost:6006/?path=/docs/app-components-preparation-items--guide).     |
| [Read Outage Notice](design-system/read-outage-notice.md)   | [Retry a failed refresh](http://localhost:6006/?path=/docs/app-components-read-outage-notice--guide).             |
| [Time Grid](design-system/time-grid.md)                     | [Compare overlapping appointments by time](http://localhost:6006/?path=/docs/app-components-time-grid--guide).    |
| [Up Next Card](design-system/up-next-card.md)               | [Follow an event countdown](http://localhost:6006/?path=/docs/app-components-up-next-card--guide).                |
| [Wall Night Clock](design-system/wall-night-clock.md)       | [Wake a dimmed display](http://localhost:6006/?path=/docs/app-components-wall-night-clock--guide).                |
| [Alert](design-system/alert.md)                             | [Retry a failed save](http://localhost:6006/?path=/docs/app-components-ui-alert--guide).                          |
| [Avatar](design-system/avatar.md)                           | [Compare a photo and its fallback](http://localhost:6006/?path=/docs/app-components-ui-avatar--guide).            |
| [Badge](design-system/badge.md)                             | [Check a status beside long text](http://localhost:6006/?path=/docs/app-components-ui-badge--guide).              |
| [Button](design-system/button.md)                           | [Open a dialog from an icon](http://localhost:6006/?path=/docs/app-components-ui-button--guide).                  |
| [Card](design-system/card.md)                               | [Try a long heading beside an action](http://localhost:6006/?path=/docs/app-components-ui-card--guide).           |
| [Check Row](design-system/check-row.md)                     | [Move an item without checking it off](http://localhost:6006/?path=/docs/app-components-ui-check-row--guide).     |
| [Checkbox](design-system/checkbox.md)                       | [Compare inline and stacked choices](http://localhost:6006/?path=/docs/app-components-ui-checkbox--guide).        |
| [Chips](design-system/chips.md)                             | [Filter chores by person](http://localhost:6006/?path=/docs/app-components-ui-chips--guide).                      |
| [Color Picker](design-system/color-picker.md)               | [Choose a calendar color](http://localhost:6006/?path=/docs/app-components-ui-color-picker--guide).               |
| [Confirm Dialog](design-system/confirm-dialog.md)           | [Cancel a deletion](http://localhost:6006/?path=/docs/app-components-ui-confirm-dialog--guide).                   |
| [Date Input](design-system/date-input.md)                   | [Pick a date or type one](http://localhost:6006/?path=/docs/app-components-ui-date-input--guide).                 |
| [Dialog](design-system/dialog.md)                           | [Edit a dinner and add a recipe](http://localhost:6006/?path=/docs/app-components-ui-dialog--guide).              |
| [Empty State](design-system/empty-state.md)                 | [Try an empty search](http://localhost:6006/?path=/docs/app-components-ui-empty-state--guide).                    |
| [Field](design-system/field.md)                             | [Try labels, hints and errors](http://localhost:6006/?path=/docs/app-components-ui-field--guide).                 |
| [Grid](design-system/grid.md)                               | [Compare column widths and gaps](http://localhost:6006/?path=/docs/app-components-ui-grid--guide).                |
| [Heading](design-system/heading.md)                         | [Compare sizes and heading levels](http://localhost:6006/?path=/docs/app-components-ui-heading--guide).           |
| [Hidden Text](design-system/hidden-text.md)                 | [Check screen reader labels and updates](http://localhost:6006/?path=/docs/app-components-ui-hidden-text--guide). |
| [Icon](design-system/icon.md)                               | [Compare glyphs, sizes and labels](http://localhost:6006/?path=/docs/app-components-ui-icon--guide).              |
| [Input](design-system/input.md)                             | [Try single-line fields and keyboard options](http://localhost:6006/?path=/docs/app-components-ui-input--guide).  |
| [List Row](design-system/list-row.md)                       | [Try row actions and independent controls](http://localhost:6006/?path=/docs/app-components-ui-list-row--guide).  |
| [Menu](design-system/menu.md)                               | [Try actions and checked choices](http://localhost:6006/?path=/docs/app-components-ui-menu--guide).               |
| [Number Input](design-system/number-input.md)               | [Try limits, steps and paired fields](http://localhost:6006/?path=/docs/app-components-ui-number-input--guide).   |
| [Page](design-system/page.md)                               | [Compare full and reading widths](http://localhost:6006/?path=/docs/app-components-ui-page--guide).               |
| [Page Header](design-system/page-header.md)                 | [Try titles, actions and wrapping](http://localhost:6006/?path=/docs/app-components-ui-page-header--guide).       |
| [Popover](design-system/popover.md)                         | [Try inline settings and dismissal](http://localhost:6006/?path=/docs/app-components-ui-popover--guide).          |
| [Progress](design-system/progress.md)                       | [Compare counts, captions and goal states](http://localhost:6006/?path=/docs/app-components-ui-progress--guide).  |
| [Radio Cards](design-system/radio-cards.md)                 | [Compare choices and try the arrow keys](http://localhost:6006/?path=/docs/app-components-ui-radio-cards--guide). |
| [Row](design-system/row.md)                                 | [Try wrapping, spacing and grouped controls](http://localhost:6006/?path=/docs/app-components-ui-row--guide).     |
| [Section](design-system/section.md)                         | [Compare a title, detail and group action](http://localhost:6006/?path=/docs/app-components-ui-section--guide).   |
| [Segmented Control](design-system/segmented-control.md)     | [Switch views with arrow keys](http://localhost:6006/?path=/docs/app-components-ui-segmented-control--guide).     |
| [Select](design-system/select.md)                           | [Choose a reward or browse time zones](http://localhost:6006/?path=/docs/app-components-ui-select--guide).        |
| [Separator](design-system/separator.md)                     | [Separate groups or label alternatives](http://localhost:6006/?path=/docs/app-components-ui-separator--guide).    |
| [Skeleton](design-system/skeleton.md)                       | [Compare placeholders with loaded content](http://localhost:6006/?path=/docs/app-components-ui-skeleton--guide).  |
| [Stack](design-system/stack.md)                             | [Compare vertical gaps and container elements](http://localhost:6006/?path=/docs/app-components-ui-stack--guide). |
| [Switch](design-system/switch.md)                           | [Toggle a setting by label or keyboard](http://localhost:6006/?path=/docs/app-components-ui-switch--guide).       |
| [Tabs](design-system/tabs.md)                               | [Open a panel and scroll the tab strip](http://localhost:6006/?path=/docs/app-components-ui-tabs--guide).         |
| [Text](design-system/text.md)                               | [Compare sizes, tones and numeric alignment](http://localhost:6006/?path=/docs/app-components-ui-text--guide).    |
| [Textarea](design-system/textarea.md)                       | [Try growing notes and long pasted lists](http://localhost:6006/?path=/docs/app-components-ui-textarea--guide).   |
| [Time Input](design-system/time-input.md)                   | [Pick a time in 12- and 24-hour clocks](http://localhost:6006/?path=/docs/app-components-ui-time-input--guide).   |
| [Toast](design-system/toast.md)                             | [Post a result and replace a saving state](http://localhost:6006/?path=/docs/app-components-ui-toast--guide).     |

See [Orchard’s sizing and interaction rules](design-system/rules.md) for the reasons behind the defaults and how they compare with other libraries.

Keep each decision in one place. Define values in the theme, describe
their purpose here and use the same cases in Storybook and tests. When
a layout depends on its surroundings, include a real screen in the review.
For example, a label can fit its button while the last row sits behind
the phone navigation.

## Start with the task

- **Make the current context visible.** Keep the six labeled destinations
  in a consistent order. Mark the current page and show which date, person
  or list an action will affect.
- **Put the action beside its subject.** In Members, the plus belongs to
  the heading and each pencil belongs to one person. Align the pencils so
  the same action is easy to find down the list.
- **Show the result where the person acted.** When someone chooses a
  palette, move the check to its preview. Distinguish a preview from a
  saved change. If saving fails, keep the choice and offer a retry.

## Build the page

| What a person sees                   | Use                                                | Example                         |
| ------------------------------------ | -------------------------------------------------- | ------------------------------- |
| Where they are and the main action   | One `PageHeader` with an `h1`                      | Calendar and Add event          |
| A group of related cards             | `Section` with a subtitle                          | Shared in Settings              |
| One independently named group        | `Card` with a heading and optional action          | Members and Add member          |
| Repeated peers                       | `List` and `ListRow` with aligned trailing actions | Household members               |
| Another view of the same information | `SegmentedControl`                                 | Groceries in a list or by aisle |
| Distinct panels on the same page     | `Tabs`                                             | Groceries or Errands            |

Use the same visual role for a filled and empty state. “No lists yet” and
the active list name are both subtitles. Give the empty state one clear
way to start. A failed read needs an explanation and recovery action before
someone can rely on an empty state.

## Margins, padding and borders

The [shell](../apps/web/src/styles.css) owns the page width, outer gutters,
top inset and clearance for navigation and safe areas. Align notices, the
page heading and the first group to the same edge. Keep page margins out of
individual cards. Wall navigation already leaves space above the content.

Let the parent set the gap with `Stack`, `Row` or `Grid`. Use the relationship
between items to choose it. One unit is 0.25rem at either reading distance.
At the default 16px root, the [gap scale](component-library.md#layout-and-text)
runs from 2px to 48px. Use the component defaults for these common pairs.

| Relationship                     | Standard | Wall |
| -------------------------------- | -------: | ---: |
| Icon and button text             |      6px |  6px |
| Label and description            |      4px |  4px |
| Related actions or repeated rows |      8px |  8px |
| Card heading and content         |     12px | 12px |
| Card padding                     |     16px | 24px |
| Cards in one section             |     16px | 16px |
| Page sections                    |     24px | 32px |

- Give an independent group one surface and a 1px `line` border. Use 16px
  corners on cards, 8px on controls and 6px on inner selections. Dialogs
  keep 20px corners. Reserve pill shapes for controls such as chips.
- Choose a compact Card when repeated groups need less space. Its 12px
  padding and 8px gap keep the same border and corners. On a wall, both
  Card variants use the wall spacing.
- Inside a group, use space first. For shared columns, follow the
  [dinner plan](../apps/web/src/meals/components/meals.css) and use a single
  `--fd-orchard-line` divider between rows. Keep dividers inside the inset.
- Use `--fd-orchard-control-border` for control boundaries. Reserve the same
  space in selected, unselected and error states so content stays still.
  Focus must remain visible on a selected control.
- Measure **between tap areas**. Leave at least two units between the
  Members header action and the first edit button. A segmented control is
  a single choice group whose options can share an edge.

## Type, icons and color

Use **Fraunces 560** for headings and **Figtree** for reading and controls
(400 regular, 600 emphasis). Choose the heading level from the page outline
and its size from its role. Use `title` for the page, `subtitle` for a
section or active list, `heading` for a card, `body` for reading and
`caption` for supporting detail. Choose `label` for short semibold labels.
Reserve `metadata` for supplementary information such as an update time. Save `display` for a prominent readout.
The [density scale](component-library.md#density) sets the sizes. A standard
tablet keeps the same 36px title as a phone at the default text setting.

Keep button labels to one or two words when possible. Omit context the
heading already supplies. Use a quiet [Button](component-library.md#button) with
`iconOnly: true` when the symbol is clear. Give it a complete accessible
name such as “Edit Kit”. Keep the main
action, Save, Cancel, Discard and destructive actions in words. Use the
existing [Lucide glyphs](component-library.md#icons) for arrows and
checkmarks. Hide decorative glyphs from assistive technology.

Use at most one green primary button per screen or dialog. A dialog
footer has at most two actions. Put the secondary action on the left and
the primary action on the right. For a destructive choice, put **Delete**
or **Discard** on the left and the safe choice on the right. Give the safe
choice initial focus. If more actions compete for attention, separate the decisions. Disabled buttons leave the
tab order by default. Use `pending` for an action in progress.

Use `canvas` for the page, `surface` for groups, `ink` for content and
`muted` for supporting text. Pair `accent` with `on-accent`. Keep warning
and danger colors tied to their meanings across palettes. Add a label,
shape or checkmark wherever color communicates state.

## When space runs out

Let actions move below a heading and let complete options move to another
row before splitting a label. Allow an unusually long name to wrap within
the available width. Keep every action reachable by touch and keyboard.
The last control must scroll clear of fixed navigation.

At standard density a Button can look 36px tall and still reserve 44px for
taps. Wall controls keep at least 56px. Request [compact controls](component-library.md#density)
for secondary desktop actions when a tighter layout helps. They use a
32px target only on sufficiently wide screens with a fine, hovering pointer
and no coarse pointer. Keep the default for primary actions. Check
the [chip hit areas](component-library.md#density) separately. Wall density
can appear on a narrow screen. Screen width alone never selects a type role.

## Review a change

| Check                    | Passing example                                                                                                                                  | Regression coverage                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Narrow and enlarged text | At 320px the five Calendar views fit in two rows at normal wall size. At 200% text each common label stays whole and arrow keys still select it. | [Calendar](../e2e/web/household.spec.ts) and [layout](../e2e/web/components/ui/layout.spec.ts) |
| Long and repeated labels | The first and last letters remain visible beside aligned actions. Tapping Edit operates on the intended member.                                  | [Members](../e2e/web/household.spec.ts)                                                        |
| Density changes          | At 1279px and 1280px in wall mode the list name stays on the subtitle scale.                                                                     | Compare the active and empty Lists screens in both sizes.                                      |
| Selection and focus      | One check follows the chosen palette. Focus stays visible and the preview remains legible in light and dark.                                     | [Appearance](../e2e/web/display-appearance.spec.ts)                                            |
| End of page              | The final control scrolls above the phone navigation at enlarged text sizes.                                                                     | [Navigation](../e2e/web/smoke.spec.ts)                                                         |

Review the story and the actual screen in portrait and landscape. Try empty,
loading, failed and conflicting updates where relevant. Follow the
[visual review checklist](../AGENTS.md#visual-review-for-ui-changes) for evidence.

When an existing pattern falls short, document the failing example, proposed
rule and affected screens. Get Jeremy’s approval for the specific shared
component or token change. Update the rule, component example and closest
regression check together.
