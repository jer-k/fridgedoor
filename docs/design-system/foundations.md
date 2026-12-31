# Foundations

Switch **Standard** to **Wall** in the toolbar to see how spacing, type and
touch targets adapt to reading distance. Try a different palette in light
and dark themes to compare the colors across the examples.

## Choosing a component

Start with the task. A person might read “Late”, choose whose chores to see,
or mark a chore done. Each action needs a different cue.

| What someone wants to do                           | Use                                           |
| -------------------------------------------------- | --------------------------------------------- |
| See a status or count, such as “Late”              | [Badge](badge.md)                             |
| Understand a problem and retry                     | [Alert](alert.md)                             |
| Check how current a page is and retry a refresh    | [Read Outage Notice](read-outage-notice.md)   |
| Confirm a brief result without moving focus        | [Toast](toast.md)                             |
| Recognize a household member                       | [Avatar](avatar.md)                           |
| Set a member or calendar color                     | [Color Picker](color-picker.md)               |
| Find a group of related items                      | [Card](card.md)                               |
| Tell where one group ends and the next begins      | [Separator](separator.md)                     |
| Save a change or open an editor                    | [Button](button.md)                           |
| Confirm removal of a saved item                    | [Confirm Dialog](confirm-dialog.md)           |
| Protect a draft when closing an editor             | [Discard Question](discard-question.md)       |
| Enter a date on a form                             | [Date Input](date-input.md)                   |
| Pick a time of day                                 | [Time Input](time-input.md)                   |
| Rename a list and choose Save or Cancel            | [Dialog](dialog.md)                           |
| Create or edit an item with several fields         | A [dedicated page](page.md)                   |
| Learn why a list has no items                      | [Empty State](empty-state.md)                 |
| Add the first household member from Tasks          | [First Run](first-run.md)                     |
| See where content will appear as it loads          | [Skeleton](skeleton.md)                       |
| Name a form control and explain what to enter      | [Field](field.md)                             |
| Compare related items in equal columns             | [Grid](grid.md)                               |
| Keep a label and action or control groups together | [Row](row.md)                                 |
| Keep a group of items in one column                | [Stack](stack.md)                             |
| Arrange a page header and sections in one column   | [Page](page.md)                               |
| Name a page and group its main actions             | [Page Header](page-header.md)                 |
| Scan upcoming events by day                        | [Agenda](agenda.md)                           |
| See how soon the next event starts                 | [Up Next Card](up-next-card.md)               |
| Inspect one event or a selected day’s schedule     | [Calendar Details](calendar-details.md)       |
| Read details beneath an event title                | [Event Card](event-card.md)                   |
| Move to the next or previous day, week or month    | [Date Navigator](date-navigator.md)           |
| Jump to a specific day in Calendar                 | [Mini Month](mini-month.md)                   |
| Compare events and chores across a month           | [Month Grid](month-grid.md)                   |
| Compare start times and find gaps in a day or week | [Time Grid](time-grid.md)                     |
| Swipe between adjacent calendar periods            | [Calendar Pager](calendar-pager.md)           |
| Check off today’s chores and see how many are done | [Chore Progress Card](chore-progress-card.md) |
| Finish linked chores before leaving for an event   | [Preparation Items](preparation-items.md)     |
| Arrange slim and wide widgets on Today             | [Dashboard Grid](dashboard-grid.md)           |
| Check the time on a dimmed wall display            | [Wall Night Clock](wall-night-clock.md)       |
| Group related cards under one title                | [Section](section.md)                         |
| Find a section by name                             | [Heading](heading.md)                         |
| Read a sentence, detail, name or changing value    | [Text](text.md)                               |
| Hear an update without moving focus                | [Hidden Text](hidden-text.md)                 |
| Recognize a familiar action or status              | [Icon](icon.md)                               |
| Enter a name, search term or amount                | [Input](input.md)                             |
| Write a note or instructions on several lines      | [Textarea](textarea.md)                       |
| Adjust a whole number in steps                     | [Number Input](number-input.md)               |
| Open an item or use a separate row action          | [List Row](list-row.md)                       |
| Offer secondary actions or switch views            | [Menu](menu.md)                               |
| Read a detail or adjust a setting beside a button  | [Popover](popover.md)                         |
| See how much of a goal is complete                 | [Progress](progress.md)                       |
| Turn “Show chores” on or off immediately           | [Switch](switch.md)                           |
| Include an option when saving a form               | [Checkbox](checkbox.md)                       |
| Choose several assignees                           | [Checkbox group](checkbox.md)                 |
| Mark a whole shopping list row done                | [Check Row](check-row.md)                     |
| Filter Today or Calendar by one person             | [Member Picker](member-picker.md)             |
| Filter a list by status                            | [Chips](chips.md)                             |
| Pick repeat days from a familiar set               | [MultiChips](chips.md)                        |
| Compare a few choices and pick one                 | [Radio Cards](radio-cards.md)                 |
| Pick a form value from a list                      | [Select](select.md)                           |
| Change the order or view of the same items         | [Segmented Control](segmented-control.md)     |
| Open a different panel on the same page            | [Tabs](tabs.md)                               |

**Tabs or Segmented Control?** Use Tabs to choose **which list** is open
(Groceries or Errands). Use [Segmented Control](segmented-control.md)
to choose **how to show that list** (List or By aisle). Try the two
together in **With tabs**.

When people might wonder whether they can pick more than one option, show
checkboxes. Use chips for multiple choices only when the set makes that
behavior clear, as with “Repeat on” and the days of the week.

## Spacing

Use a small gap for related actions, a medium gap between a heading and its
content, and a large gap between cards. Let the parent layout set the gap
once. One unit measures a quarter of a rem at both reading distances.
Wall layouts give a [card](card.md) more padding and page sections more space.
The bars show the actual gap between two items in a Row.
Use the names below for the `gap` option on Row, Stack and Grid.

## Layout

The shell sets page margins and safe areas. The usual gutter is
`clamp(1rem, 3vw, 3rem)`. Narrow layouts can reclaim space. Reading pages
cap the column at 168 spacing units (672px at the default text size).

Select **Show measurements** and compare the [Card layout](../../apps/web/src/components/ui/card.ts)
at both densities. Shading marks padding, stripes mark the gap and a dashed box
marks the hit area. **Compact** shrinks the action only on wide desktops
without touch input. Wall mode keeps the same layout for both.

## Borders

Give a group one outer border and separate repeated rows with a single inset
divider. Use a stronger border for interactive edges. Keep the focus ring
visible even when the control is selected. The examples show a 1px line,
a 1px control border and a 3px focus outline with a 2px offset.

## Touch targets

Measure the whole interactive area, including invisible padding. The
`--fd-orchard-target-size` token sets a 44px standard or 56px wall target.
Text, icon-only and link Buttons share a 36px face inside a 44px target.
[Compact desktop buttons](../component-library.md#density) use a 32px face
and target. The dashed square around the [checkbox](../../apps/web/src/components/ui/checkbox.ts)
shows how a smaller visible control can keep a generous hit area. Check the
[chip exception](../component-library.md#density) when laying out adjacent rows.

## Typography

Use Fraunces for headings and Figtree for labels and body text. A page gets
a title, a section gets a subtitle and a card gets a heading. Save display
type for a readout such as a clock. A tablet in standard mode keeps the
phone’s type scale. Choose label for short semibold text and metadata for
secondary details such as an update time. Keep essential text at 14px or
larger. Each sample shows its theme utility, font, weight,
size, line height and letter spacing.

## Colors

Pair ink with canvas or surface, and on-accent with accent. Reinforce a
color change with a label or check so people can recognize the state in
any palette. Copy a CSS variable with the Copy button. A ratio compares
the two named colors on a surface. Translucent colors include an alpha
channel in their hex value. Decorative lines and backdrops are shown for
reference.

## Corners

Use the card radius for grouped content, the dialog radius for an overlay,
the control radius for an input and the
inner radius for a selection inside a [segmented control](segmented-control.md).
Use a pill for a compact, rounded label.

## Elevation

A Card rests on the page with a border. A dialog uses the panel shadow.
Use the deeper popup shadow when a menu floats above a panel of the same
color.

## Motion

Compare a pointer press with opening the menu from the keyboard. The
keyboard opens it immediately. The values below are the theme defaults.
With reduced motion, movement drops out while short fades can remain.

## Interaction states

Hover over the primary button, tab to it and hold Space to see the pressed
state. Release to register a press. Tab skips the disabled button.
A pending button keeps its accessible name and focus while the request
runs. Pressing it again has no effect.

## Accessibility

Check normal text against its background at [4.5 to 1](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html).
Check identifying control edges against adjacent colors at [3 to 1](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).
Use the keyboard to check the focus ring stays visible. At 200% zoom,
confirm long labels wrap and actions remain reachable. Try the checkbox
at its edges and check that neighboring targets never overlap.

## Icons

The [icon library](../../apps/web/src/components/ui/icons) uses a 24-unit
grid and a 2-unit stroke. An icon on its own defaults to 1.2em. Button
glyphs are 16px in compact mode, 20px at standard density and 28px on a wall.
Use familiar symbols for common actions. Give an icon button a name that
explains what will happen, such as “Edit Kit”. Keep a visible label when
the action would be hard to guess.

---

[Sizing rules and trade-offs](rules.md) · [Orchard variables](../../apps/web/src/components/orchard.css) · [Theme tokens](../../apps/web/src/components/ui/theme.css) · [Visual review](../../AGENTS.md#visual-review-for-ui-changes)
