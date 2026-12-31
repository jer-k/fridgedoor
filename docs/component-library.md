# Component library

`apps/web/src/components/ui/` is the app's shared component library. Build
UI from it rather than styling raw elements. `button.ts` is the pattern
every other component copies. The Storybook page **Library/Overview** shows
everything it holds. The [Orchard design system](design-system.md) explains
how to choose components, [space groups and draw borders](design-system.md#margins-padding-and-borders),
and review a screen at both densities.

**Every change to this folder needs Jeremy's explicit approval first**,
including new components, new options and token changes. Only a new icon file
doesn't. If a screen needs something the library lacks, report the gap
instead of changing or overriding a component.

## Building a component

1. Write `components/ui/<name>.ts`. Build on the Effect UI kit where it has
   the part, and draw it as a plain view function, `Name(h, options)`.
2. Style it with theme utilities in string literals, written out in full.
   The app scans TypeScript under `apps/web/src/` for Tailwind classes.
   A computed name such as `` `gap-icon${x}` `` generates nothing.
   A word such as `hidden` in a comment generates that utility too, so
   check that no app class has the same name.
3. There is no preflight reset. Set each element's box sizing, margin,
   border, background, font, color and appearance yourself.
4. Add `test/components/ui/<name>.cases.ts` with cases, a `<Name>Showcase`
   and a `showcase` export, plus a scene test and, for one story,
   `<name>.stories.ts` titled `App/Components/UI/<Name>`.

The overview finds showcases, and lint and Storybook match by folder.
Keep Tailwind utilities beside the markup. If the theme lacks a token,
describe the gap and propose a token for review.

## Layout utilities

Start with `Stack`, `Row` or `Grid`. If a layout needs specific geometry,
put Tailwind classes on the wrapper you own. Use the shared scale for
padding, margins, gaps, typography, colors, borders, radii and shadows.
Keep control sizes in the component that owns the control.

| Layout need                            | Allowed example                             |
| -------------------------------------- | ------------------------------------------- |
| An icon beside text that can shrink    | `grid grid-cols-[auto_minmax(0,1fr)] gap-3` |
| A column spanning the remaining tracks | `col-[2/-1]`                                |
| An overlay above the safe area         | `bottom-[env(safe-area-inset-bottom)]`      |
| A readable maximum line length         | `max-inline-[65ch]`                         |

Use these values for the geometry of the layout. Keep shared components
intact. For example, put a width on the form wrapper and let its buttons
use their own sizing. A new appearance or control size needs a library
review.

## Reviewing a component

Open **App → Components → UI** just below **Foundations**. Move one story
at a time from its existing Library group. Keep the showcase in
**Library/Overview** so the full inventory stays available during review.

Write or update the [component guide](#storybook-guides) as part of each
review. Check its advice against a real screen and the closest alternative.
Add a row to [Choosing a component](design-system/foundations.md#choosing-a-component)
when the review clarifies a choice people face.

Show the variants together when they fit. Reuse the component cases and
use Controls to try different content and states. Check the narrowest
layout, both themes and wall density. Capture the Storybook canvas for
review, including any state that takes an interaction to reach.

Review the implementation alongside the screenshots. Check which tokens
set spacing, borders and typography. As each component comes up for review,
replace its dedicated component and example stylesheets with Tailwind
utilities, preserving the appearance and behavior. If a rule still needs CSS,
report what it does and why it must stay. Keep the rule in place until
reviewed. Don't move selectors to a shared file or weaken lint to remove it.
Wait for Jeremy's review before moving to the next component.

## Closed API

A component takes options that name intent, such as `variant`, and returns a
finished `View.Element`, which has no `.class()` or `.style()`. It takes no
`class`, `className` or `style`. To place one, wrap it in your own element.
To change how it looks, ask Jeremy to approve a new option.

A kit part is applied through `part`:

```ts
Button(h, { label: "Settings", part: dialog.trigger });
Button(h, { label: "More", part: (element) => menu.trigger({ element }) });
```

`part` receives a plain `<button>` builder that already has the `id`, `key`,
`describedBy` and `disabled` options, since a part reads them. The button then
writes its own attributes and replaces `class`. A part handles the press, so
`part` excludes `onPress` and `pending`. A part's service requirements stay
in the result's type.

`pending` keeps the button's width, name and focus, and sends no press. The
element it submits or commands should still ignore repeat requests, and
announce progress in a `role="status"` element.

A disabled `Button` uses native `disabled`. Tab skips it and it cannot
submit, reset or activate a trigger. Let the browser handle focus when
an action becomes unavailable. Use `pending` only while a request is in
progress. Test native availability with `toBeDisabled()` and check
`aria-busy` for pending work.

A button that opens a dialog with `part: dialog.trigger` says so itself. When
`onPress` sends the message that opens one, add `opensDialog: true`.

For icon-only actions, `keepFocusWhenDisabled` uses `aria-disabled` to
preserve a keyboard position, for example when a date navigator reaches
its last month. For a disclosure, pass `expanded` and `controls` and choose
the icon for each state, such as `chevronUp` while the section is open.

For a fresh draft on each activation of a Button, pass
`part: pressWithId((id) => Message.ClickedAddMember({ id }))`. This makes a
UUID when someone presses the button. Keep that ID for the life of the draft,
including retries. A Button whose custom part opens a dialog can set
`opensDialog: true` and name that dialog with `controls`.

On a submit button, use `controls` to name a mounted panel that submitting
will focus, such as the current recipe when a save needs review. Remove
the reference once the panel closes.

See the [Input guide](design-system/input.md) for keyboard choices,
read-only values and validation.

Use `Input` with `kind: "numeric"` to request a whole-number keypad for
fields such as portions and prep minutes. Use `decimal` for amounts with a
fraction. Both keep the exact text, including an empty draft, leading zeros
and pasted characters. Validate the value on the page. Use
[Number Input](design-system/number-input.md) when people should also be
able to step the value up and down.

For codes that must stay out of the model, pass `formOnly: { name, resetKey }`
to `Input` instead of `value` and `onInput`. Only the native form holds the
entry. Read it on submit and wrap it in `Redacted` before sending a message.
Keep the key stable through edits and local validation. Change it when the
entry should be cleared. This is a visible code field with spelling,
autocorrection and autocomplete off. Use synthetic values for tests.

## Tokens

`components/ui/theme.css` maps the Orchard variables into Tailwind with
`@theme inline`, so nested `data-theme`, `data-palette` and `data-density`
retheme their contents. Tailwind's default colors, type, radius, shadow and
motion scales are removed. Propose a new token only when no existing one fits.

| Kind   | Utilities                                                                                                                                                                                                                                         |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Color  | `canvas`, `surface`, `tint`, `ink`, `muted`, `line`, `accent`, `accent-hover`, `accent-surface`, `on-accent`, `control`, `focus`, `warning`, `warning-surface`, `danger`, `danger-surface`, `danger-surface-hover`, `fill`, `fill-hover`, `scrim` |
| Type   | `text-metadata`, `text-caption`, `text-label`, `text-action`, `text-body`, `text-heading`, `text-subtitle`, `text-title`, `text-display`                                                                                                          |
| Family | `font-sans` (Figtree), `font-serif` (Fraunces, headings only)                                                                                                                                                                                     |
| Weight | `font-normal` 400, `font-semibold` 600, `font-heading` 560                                                                                                                                                                                        |
| Size   | `min-h-target`, `min-h-control-hit`, `gap-icon` (6px), `px-control-pad-x`, `py-control-pad-y`, `min-w-label`                                                                                                                                      |
| Radius | `rounded-inner` 6px, `rounded-control` 8px, `rounded-card` 16px, `rounded-dialog` 20px, `rounded-pill`                                                                                                                                            |
| Shadow | `shadow-panel`, `shadow-popup`                                                                                                                                                                                                                    |

Use `inner` for a selected segment inside its `control` track. A dialog
keeps its own larger radius when the surrounding card is compact.

## Alert

See the [Alert guide](design-system/alert.md) for tone and placement.
For a live update, pass `live: true` and leave `message` undefined until
the result arrives. Static alerts require a message. Use `action` for one
recovery control.

## Avatar

See the [Avatar guide](design-system/avatar.md) for sizes and fallbacks.
Use `decorative: true` when the name is already visible.

Pass a photo URL as `src` to fill the circle with a centered crop. The name
still labels the avatar. Initials appear while the photo loads and when the
URL is blank or fails to load. For repeated photos of the same size and
name under one parent, give each avatar a stable `key`.

`size-avatar-small` scales with the surrounding text and caption size.
`size-avatar-medium` follows the target size and grows with body text on
wide wall displays. `tracking-normal` keeps the initials independent of
heading letter spacing. `bg-member-tint` mixes 22% of the member color with
the surface and falls back to the accent for missing or invalid colors.

## Badge

Pass a `label`, an optional `icon` and a `tone` that defaults to `neutral`.
See the [Badge guide](design-system/badge.md) for tone and wrapping.

## Button

See the [Button guide](design-system/button.md) for choosing a variant,
label or icon. The default variant is `secondary`.

```ts
Button(h, { label: "Save", type: "submit", variant: "primary" });
Button(h, { label: "Add calendar", icon: plus, iconOnly: true, part: dialog.trigger });
Button(h, { label: "Open tasks", href: AppRoute.Tasks.href() });
```

An action renders a native button. Use `icon` or `trailingIcon` alongside a
visible label. For a familiar action, `iconOnly: true` requires an `icon` and
uses `label` as its accessible name. Keep words visible for destructive
actions and for the main action.

With `href`, Button renders a native link. The browser can copy its address
or open it in another tab. Use `newTab: true` to open a new tab and include
that detail in the accessible name. Links support primary, secondary and
quiet variants. They exclude press handlers, kit parts, form actions,
disabled and pending states.

The [control sizes](#density) distinguish the visible face from the
area that accepts a press. A standard Button has a 36px face and
a 44px target. `border-y-button-inset` adds 4px of transparent border above
and below the face. `rounded-button-hit` keeps the visible corners at the
control radius. `px-button-pad-x` and `py-button-pad-y` set the label padding
independently of form fields.

## Card focus

Pass a heading ref as `titleRef` on a titled [Card](design-system/card.md) to focus the heading
with `HtmlCommand.focus` when the action that opened a dialog disappears.
The heading stays out of the Tab order. Turn on `focusTitle` in the Card
story and press the action to try it.

## Check Row

The [Check Row guide](design-system/check-row.md) covers completion,
feedback and row layout. Place `CheckRow` inside a `List`. Pass a separate
action in `trailing`, supporting text in `detail` and a spoken status in
`state`. Use `loading` for the item being saved and `disabled` when an
item is unavailable.

## List Row

Use `ListRow` inside `List` when pressing the title opens the item or
the row is for reading. The [List Row guide](design-system/list-row.md)
covers leading and trailing controls and how wide actions wrap.

## Checkbox

See the [Checkbox guide](design-system/checkbox.md) for single and multiple
choices. Use `Checkbox` in a Field with `kind: "checkbox"` or give a
standalone box an accessible `label`. Use `CheckboxGroup` with
`kind: "group"`. Groups return selected values in option order and accept
`layout: "stacked"` (default) or `layout: "inline"`.

## Switch

Use [Switch](design-system/switch.md) inside a Field with `kind: "switch"`.
The caller supplies `checked` and handles `onToggle`. Field owns the label,
hint, error and disabled state. Use [Checkbox](design-system/checkbox.md)
when a separate Save button applies the change.

## Radio Cards

Use `RadioCards` in a Field with `kind: "group"`. Pass the current
`value` or `null` for no selection. Give each option a unique value and
a label. Update the value in response to `onSelect`. See the
[Radio Cards guide](design-system/radio-cards.md) for when to show details
and when to use Select.

## Tabs

Give [Tabs](design-system/tabs.md) a stable `key`, a group `label` and
a unique value for each tab. Pass the selected `value`, update it in
`onSelect` and render that tab’s content in `panel`. Keep drafts that
must survive a panel change in the parent. Only the active panel draws
its contents. An optional `action` wraps below the strip when necessary.

## Segmented Control

Use `Tabs` when each option opens its own panel. In [Lists](../apps/web/src/pages/lists.ts),
the selected tab determines which list to load. Use `SegmentedControl`
when a choice immediately changes how the current panel displays its
content. In [Groceries](../apps/web/src/lists/components/shopping-aisles.ts), the
item order changes while the list stays open. Keep that control inside
the panel it affects. See **With tabs** in the Segmented Control story.

Give `SegmentedControl` a stable `key`, an accessible `label` and options
with unique values. Pass the active `value` and update it in response to
`onSelect`. Set `disabled` on unavailable options. See the
[Segmented Control guide](design-system/segmented-control.md) for view
switching, wrapping and keyboard navigation.

## Chips

See the [Chips guide](design-system/chips.md) for choosing between a filter,
a switch and a checkbox group. Pass a Field or a `label` and stable `key`.
Use `accessibleLabel` to name emoji and expand abbreviated labels.

- `Chips` takes a single `value` or `null` and reports the choice via `onSelect`.
- `MultiChips` takes `values` and passes the selected values to `onChange`
  in option order.

An option can have one icon, avatar or color dot. For example, a person
can use `{ value: member.id, label: member.name, dot: member.color }`.

## Empty State

Give `EmptyState` a title and, when helpful, a message, decorative icon or
one action. The [Empty State guide](design-system/empty-state.md) covers
empty lists, searches and placement inside a card.

## Field guidance

See the [Field guide](design-system/field.md) for labels, layout and shared guidance.

Use `invalid: true` when the existing hint already explains what to enter.
The control exposes its invalid state without an extra error message. Use
`error` when there is a new message to announce.

For related inputs, put the shared hint on a `kind: "group"` Field. Wrap
the inputs with `group.group(...)` and give each inner Field its own
label and `memberOf: group`. Each input keeps its label and any local
description, inherits the disabled state and references the shared hint.

## Select

Use `Select` inside a Field with `kind: "popup"`. Pass a unique string
value for each option. Use `null` for an unanswered field. An empty
string is a real choice, such as “Use device time zone” in
[household settings](../apps/web/src/household/components/household-time-zone-settings.ts).
Update the field’s value in `onSelect`. Choosing the current value again
closes the list without sending another change.

Pass a button `ref` when an editor needs to focus the trigger with
`HtmlCommand.focus`. Try **Side by side** in the
[Select guide](design-system/select.md) and press **Focus second select**.

## Separator

Use `Separator(h)` between stacked groups or pass `orientation: "vertical"`
inside a single row. A horizontal separator can take a short `label`, such
as “or”. Let the parent set the gap. See the
[Separator guide](design-system/separator.md) for examples.

## Typed dates

See the [Date Input guide](design-system/date-input.md) for date order,
range limits and keyboard navigation.

Give each `DateInput` its own `DateDraft` alongside the committed ISO date.
Start a new editor with `emptyDateDraft`. Keep the draft sent by `onDraft`,
including through a discard question, and reset it when `onChange` commits
a day or clears an optional field. Closing the picker keeps the exact text.
Choosing a day replaces the text even when that day was already selected.

Use the same `{ draft, value, locale, required, min, max }` for the input
and `checkDate`. Pass the returned `error` to its popup `Field`. For every
save, including Enter or a direct action that might precede blur, read
`checkDate` from the current model. An undefined value blocks saving.
Set `attempted: true` on the draft so the field explains its date order and
limits. Only an empty optional box resolves to `null`. Otherwise use the
returned ISO date. Compare resolved dates for discard, and include any
unresolved edits. Closing with Cancel or Discard drops the draft.

## Popups

A `Menu`, `Select`, `Popover`, `DateInput` or `TimeInput` leaves one
[small gap](../apps/web/src/components/ui/internal/spacing.ts) between the
trigger and the popup. The positioner takes that gap in CSS pixels for
both the offset and edge clearance. Use `shadow-popup` to distinguish the
popup from a card of the same color. `Dialog`, `ConfirmDialog` and
`Toast` keep `shadow-panel`.

`Menu` and `Popover` cap their width at 20em so the panel grows with its
text. `Select` can match a wider trigger. `DateInput` and `TimeInput` size
to their calendar or time columns and actions. All five stay within the
space available on screen.

See the [Menu guide](design-system/menu.md) for placement, grouping and keyboard interaction.
Use [Popover](design-system/popover.md) for a short explanation or settings that apply immediately.

A `Menu` can show which of a few values is current, beside its actions. The
`title` names the group, and `titleHidden` keeps it from being drawn. The
check shares the action icon column when present and otherwise sits at the
end. Picking the current choice again only closes the menu.

A finger picks the `Menu` item it went down on, even if a live update has moved
the menu by the time it lifts. Nothing is picked if that item has gone or was
off. The item is known by its `key`, so a `key` names one action: don't give
"Undo" the `key` that "Skip" had.

```ts
items: [
  {
    key: "view",
    title: "View",
    titleHidden: true,
    current: model.view,
    choices: [
      { key: "person", label: "By person", onPress: PickedView({ view: "person" }) },
      { key: "time", label: "By time of day", onPress: PickedView({ view: "time" }) },
    ],
  },
  { key: "add", label: "Add view", onPress: ClickedAddView() },
];
```

## Confirm Dialog

See the [Confirm Dialog guide](design-system/confirm-dialog.md) for when to
ask and how to label the two actions. Pass a question as `title`, its
consequence as `message` and the action as `confirm`. Set `pending` while the
request runs. On failure, clear `pending`, supply `error` and keep `open` true.

## Dialog focus

See the [Dialog guide](design-system/dialog.md) for form and read-only
layouts, nested tasks and dismissal.

Use `focusTitle: true` to start on the title when the panel opens for reading.
To start on a safe action instead, including after a tap, use the second
argument of `actions(close, initialFocus)`. For example, give Cancel
`part: (button) => initialFocus(close(button))`. Choose only one target.
Without either, keyboard users start on the first control and touch users
can read the dialog without opening the on-screen keyboard.

Pass an `h2` ref as `titleRef` to focus the Dialog heading with
`HtmlCommand.focus` after changing steps. This leaves the opening focus
and Tab order alone. Try “Focus title” in the Dialog story’s `titleRef` case.

## Dialog descriptions

Use `description` for the message read with the title. It scrolls with the
content, so long names leave room for the controls. Pass a string or a list
such as `["Move ", { strong: name }, " to Friday?"]`. Each name uses its own
text direction. Keep links and controls in `children`.

## Choosing an editor

Use an inline control when a change applies immediately. Use a
[Dialog](design-system/dialog.md) for a simple edit such as renaming a list
and a [Confirm Dialog](design-system/confirm-dialog.md) for a decision.
Give multi-field create and edit forms their own route and
[Page](design-system/page.md).

`Sheet` is deprecated. Only the [Task editor](../apps/web/src/tasks/components/task-editor.ts)
and [Event editor](../apps/web/src/calendars/components/event-editor.ts) still use it.
Move each to a dedicated page during its screen audit and remove its lint
exception. After both migrations, remove Sheet, its gesture implementation,
its workbench fixtures and the temporary lint rule.

## Closing a Dialog

An outside click or tap requests the same close as Escape. Only the top
dialog responds. In `ConfirmDialog` this means Cancel, or Keep editing when
asked to discard a draft. A pending confirmation stays open.

Handle unsaved changes in `Dialog`’s `onClose` so every way out protects the
draft. Reserve `keepOpenOnOutsidePress` for a decision the user must make
before continuing.

A `Dialog` closes with what it showed last: title, description,
content, buttons and height. A page can clear its draft in the same step as it
closes. Two things still need the page's help:

- The page has to keep drawing the overlay with `open: false`. One that stops
  drawing it takes it off the screen at once.
- An overlay closed while a dialog is open over it closes with what the page
  draws now. This is how "Discard" closes an editor and its question together,
  and a page that wants the editor's content to stay has to keep it. An editor
  closed after its question has gone keeps its content like any other.

`ConfirmDialog` keeps nothing. A component that draws two of these at once
gives each an `id`, or the second keeps nothing either.

## Color picker

See the [Color Picker guide](design-system/color-picker.md) for usage,
layout and keyboard behavior. `ColorPicker(h, { key, value, onSelect })`
supplies its own “Color” field. Pass the saved string unchanged, including
the original case or short hex notation. Update the draft only on
`onSelect`. Set `disabled` to disable both the palette and device chooser.

## Density

Use the default for everyday actions. The table shows Button sizes in CSS pixels at the
default root size. A control can grow to accommodate its content.

| Action   | Minimum face | Minimum hit area | Side padding | Vertical padding | Label | Icon |
| -------- | -----------: | ---------------: | -----------: | ---------------: | ----: | ---: |
| Compact  |           32 |               32 |           12 |                6 |    14 |   16 |
| Standard |           36 |               44 |           12 |                6 |    16 |   20 |
| Wall     |           56 |               56 |           24 |               10 |    22 |   28 |

Request `size: "compact"` on a secondary Button in a dense desktop toolbar.
A compact scope uses
`data-density="compact"`. Compact sizing requires a viewport at least
64rem wide, a fine pointer with hover and no coarse pointer. Touch devices
and smaller screens keep standard targets. Wall sizing takes precedence.
Text actions, icon-only actions and links share these heights. An icon-only
action has a square face and hit area with no label padding.

Card spacing is independent of input. A standard Card has 16px padding
and a 12px gap. `density: "compact"` gives a Card 12px padding and an 8px
gap. Both use 24px padding and a 12px gap on the wall. Page sections use
24px between them, increasing to 32px on the wall. The base spacing unit
stays at 0.25rem.

Under `data-density="wall"` or `.app[data-wall]`, content type holds its
first size up to 1280px wide and reaches its second at 1920px. Standard
type stays the same. Button text follows the control sizes above.

| Type     | metadata | caption | label | body  | heading | subtitle | title | display |
| -------- | -------- | ------- | ----- | ----- | ------- | -------- | ----- | ------- |
| Standard | 12       | 14      | 14    | 16    | 20      | 24       | 36    | 56      |
| Wall     | 16–20    | 18–23   | 18–23 | 22–28 | 28–36   | 34–43    | 48–61 | 76–97   |

See [Page](design-system/page.md) for column widths and spacing between sections.
Use [Page Header](design-system/page-header.md) for the page’s title and main actions.
Use [Section](design-system/section.md) for related cards with a shared title and optional action.
Choose [Heading](design-system/heading.md) levels from the page outline.
Use the default size for a group and `subtitle` for a larger section heading.

Use `Text` with `size: "label"` for short semibold labels. Keep
`size: "metadata"` for supplementary details such as a timestamp.

See the [Chips guide](design-system/chips.md#anatomy-and-spacing) for
the separate wall sizes of the face, avatar and tap area.

### Progress captions

Use [Progress](design-system/progress.md) with `valueHidden: true` when nearby text already explains the
result, as for a reached reward goal. The bar keeps its numeric value and
`aria-valuetext`, including custom `valueText`. Set `labelHidden` independently
when the label also repeats nearby text. With both hidden, only the track
takes up space. Both captions are visible by default.

## Motion

| Token                             | Value                                |
| --------------------------------- | ------------------------------------ |
| `duration-press`                  | 120ms                                |
| `duration-menu`, `-menu-exit`     | 160ms, 120ms                         |
| `duration-dialog`, `-dialog-exit` | 240ms, 180ms                         |
| `ease-out`                        | `cubic-bezier(0.23, 1, 0.32, 1)`     |
| `transition-press`                | `scale`, `background-color`, `color` |
| `animate-spin`, `animate-busy`    | spinner, and its still replacement   |

Name the properties a transition moves; never `transition: all`. Put movement
behind `motion-safe:`. Short fades may stay. `hover:` applies only on devices
that hover.

## Icons

See the [Icon guide](design-system/icon.md) for sizing and accessible names.

Each icon is one file in `components/ui/icons/` exporting an `IconGlyph`, so
pages bundle only what they import:

```ts
import { plus } from "#components/ui/icons/plus";

Button(h, { label: "Add dinner", icon: plus });
Icon(h, { icon: plus, label: "Add" });
```

`Icon` is decorative unless labelled. Numeric sizes use `em`. The
`control` size follows the current button size. The shapes come from
[Lucide](../apps/web/public/licenses/lucide-isc.txt). To add one, add a file.

## Layout and text

Use these instead of page CSS that only spaces, lines up or styles text. The
space around a piece belongs to whatever holds it, so put it inside a `Stack`,
`Row` or `Grid` with a gap. None draws a margin, padding or surface.

```ts
Stack(h, { element: h.ul, children: items });
Row(h, { grow: "first", children: [title, remove] });
Grid(h, { minColumn: "medium", children: stats });
Heading(h, { level: 2, id: "groceries", children: ["Groceries"] });
Text(h, { size: "caption", tone: "muted", children: ["Added by Kit"] });
HiddenText(h, { element: h.p.attr("role", "status"), children: [model.announcement] });
```

| Piece        | Draws                       | Options                                        |
| ------------ | --------------------------- | ---------------------------------------------- |
| `Stack`      | one column                  | `gap`, `element`                               |
| `Row`        | a line that wraps           | `gap`, `align`, `justify`, `grow`, `element`   |
| `Grid`       | equal columns               | `minColumn`, `gap`, `element`                  |
| `Heading`    | a serif heading, `h2`–`h6`  | `level`, `size`, `id`                          |
| `Text`       | text in the library's sizes | `size`, `tone`, `strong`, `numbers`, `element` |
| `HiddenText` | words only read out         | `element`                                      |

`gap` is `2xsmall` 2px, `xsmall` 4px, `small` 8px, `medium` 12px, `large` 16px, `xlarge` 24px, `2xlarge` 32px or `3xlarge` 48px.
These gaps use the same scale on a wall. A `Row` defaults to 8px between
related items. A [Stack](design-system/stack.md) or `Grid` defaults to 12px.
Stack children stretch to fill the column by default. Put a button in a `Row` to
keep its own width.

See [Hidden Text](design-system/hidden-text.md) for inline context and live
status messages. Keep the status element mounted while its text changes.

See the [Row guide](design-system/row.md) for alignment and wrapping.
`grow` counts child elements, so a `HiddenText` at that end takes it. A
growing child that would be narrower than 7rem, first or last, goes on another
line from what's beside it. Only a word wider than the growing child splits.

See the [Grid guide](design-system/grid.md) for choosing a column width.
`minColumn` is `narrow` 7rem, `medium` 11rem or `wide` 26rem,
and never wider than the grid. Few items stretch across the row.

`element` is the builder to draw on: `h.ul`, a `form` with its submit handler,
a `section` with `aria-labelledby`, or one with a ref and a mount. The piece
writes its class, so give it none. A `ul` or `ol` also gets `role="list"`. A
piece with the `hidden` attribute isn't drawn. `Text` defaults to `p` and the
others to `div`.

Text and elements you put inside a piece keep their browser margins, so use
`Heading` and `Text` rather than a bare `h.h2` or `h.p`. A helper that passes
children on to a piece types them as `ReadonlyArray<View.Content<M, R>>`.

## Storybook guides

Storybook opens on [Foundations](design-system/foundations.md). Each
second-level heading matches a topic in the [Foundations story](../apps/web/test/components/ui/docs/foundations.cases.ts).
The chooser comes first. Links below the horizontal rule appear at the end.

1. Write `docs/design-system/<name>.md` following the [Chips guide](design-system/chips.md).
   Start with the purpose in one sentence. Under **When to use**, name a
   household task and a preset to try. Under **When to avoid**, explain
   the nearest alternative and link to its guide when available.
2. Use the same remaining headings in order. **Anatomy and spacing** explains
   layout and tap areas. **Variants and states** explains which to choose.
   **Interaction and accessibility** covers keyboard, focus and announcements
   where relevant. Link the implementation, cases and Foundations at the end.
3. Attach `<name>.mdx` beside the story, following [Chips](../apps/web/test/components/ui/chips.mdx).
   Import the Markdown with `?raw`. The [guide template](../apps/web/test/components/ui/docs/guide.mdx)
   inserts the interactive story before **Anatomy and spacing**. Keep usage
   guidance in the Markdown and API details here.
4. Register the guide in the [guide map](../apps/web/test/components/ui/docs/spec.ts),
   the [index](design-system.md#how-to-use-this-spec) and the
   [guide tests](../e2e/storybook/guides.ts). Link the guide from the chooser.
   Storybook resolves guide links locally and file links on GitHub.

Use inline Canvas rendering for Effect UI so the example grows with its
content and responds to Controls. Take presets from existing cases and key
stateful examples by preset so the previous example’s state stays behind.
Check the individual story and its guide in both development and static builds.

## Showcases and stories

Use Tailwind utilities directly on example wrappers. Storybook and the
workbench load [showcase.css](../apps/web/test/components/ui/showcase.css),
which imports the app theme and adds `*.cases.ts`, `*.stories.ts` and
`showcase.ts` under `test/components/ui/` to the scan. Classes used only
in examples stay out of the app build. Use the shared spacing and type
scale. A custom grid template can live beside the examples it arranges,
as in [Alert](../apps/web/test/components/ui/alert.cases.ts). Keep the
component itself free of overrides.

Each `<name>.cases.ts` exports `showcase: Showcase` from
`test/components/ui/showcase.ts`: a group (Layout, Actions, Forms, Overlays,
Feedback or Display), a display name, and a component with no required props
that draws every variant and state. `library.cases.ts` collects them; a test
fails for a cases file without one. A story varies one component through
Controls.

The overview draws every showcase on one page, so they share its landmarks
and headings. `library.play.test.ts` fails when a showcase breaks either rule:

- Give each named landmark, such as a titled `Card` or a toolbar's `nav`, a
  name no other showcase uses. Invent a new title; don't reuse "Tonight".
- The overview heads each component at level 2. Start a showcase's own
  headings at level 3, and skip no level after that. A component that is
  always an `h1`, like `PageHeader`, may stay one.

## Lint

- `fridgedoor/no-raw-controls`: outside `components/ui/`, no `h.button`,
  `h.input`, `h.select`, `h.textarea` or `h.h1`. Older files are listed in
  `rawControlFiles` in `oxlint.config.ts`. Remove a file when it converts;
  a test fails for an entry that no longer violates.
- `fridgedoor/no-kit-controls`: outside `components/ui/`, no value imports
  of the Effect UI kit's controls or `Field`. Overlays, behavior and types
  stay allowed. Older files are listed in `kitControlFiles`, which works
  like `rawControlFiles`.
- `fridgedoor/no-arbitrary-tailwind` applies to app source outside
  `apps/web/src/components/ui/`. Pages, features and other wrappers can use
  custom [layout utilities](#layout-utilities) for their own geometry.
  Arbitrary properties, selectors, CSS variables and visual values such as
  `p-[13px]`, `text-[17px]` and `bg-[#228855]` are rejected there.
  Inside the component library, prefer Orchard tokens and use Tailwind
  expressions for details such as popup sizing and scroll shadows.
  Changes there still need Jeremy’s approval.
- `fridgedoor/no-library-restyle`: outside `components/ui/`, no chaining onto
  a library component, no `class`, `className` or `style` options, no styling
  inside `part` or on the builder given as `element`, no new `IconGlyph`, and no imports from
  `components/ui/internal/`, which holds what library components share. For
  `element`, it follows names, helpers and kit parts in the same file. It
  can't see into an imported helper, a method, a parameter or spread options.

- `fridgedoor/no-sheet-imports` prevents new app consumers of the deprecated
  Sheet. See [Choosing an editor](#choosing-an-editor).

- `fridgedoor/dialog-footer-buttons`: a `Dialog` or `Sheet` ends with at most
  two buttons. Pair an exit such as "Cancel" with one `primary` or `danger`
  action. Put a destructive action on the left and the safe choice on the
  right. Otherwise put the secondary action on the left and the primary
  action on the right. Any other button, such as "Restore defaults" or
  "Refresh", goes in the content. The rule also reads dialogs built straight
  on the kit, and says nothing about order when it can't read which button is
  the main one. Older files are listed in `dialogFooterFiles`, which works
  like `rawControlFiles`.

## Old CSS sits below the library

[`legacy-layer.ts`](../apps/web/legacy-layer.ts) puts every stylesheet outside
`components/ui/` in the `legacy` cascade layer, below Tailwind's `theme` and
`utilities`. A library utility beats an older rule whatever its specificity. An
older rule that matches a library element still applies to properties the
library leaves unset. Stylesheets in `components/ui/` aren't wrapped, so keep
their rules inside `@layer utilities`: an unlayered rule there beats every
utility. See [What to remove when pages convert](component-library-conversion.md).

The app loads `theme.css` first. Storybook and the workbench load it through
`showcase.css`. In all three, a component's own rules come after the utilities
and win over them.
