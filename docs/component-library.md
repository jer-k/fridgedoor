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

Use `Input` with `kind: "numeric"` to request a whole-number keypad for
fields such as portions and prep minutes. Use `decimal` for amounts with a
fraction. Both keep the exact text, including an empty draft, leading zeros
and pasted characters. Validate the value on the page. Use `NumberInput`
when people should also be able to step the value up and down.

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

## Avatar

Use `small` beside a name and `medium` for a standalone avatar. When the
name is already visible, set `decorative: true` so screen readers announce
the name once. The avatar itself has no action.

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

Use a Badge for a status or count. Use a Button for an action. Make the
label meaningful on its own because the icon is decorative. Use neutral
for facts and counts, accent for progress or success, warning for something
that needs attention soon and danger for a failure or urgent problem.

Short labels stay together beside other content when space permits.
Labels wrap at spaces first. Even a single word can break across lines
when it would otherwise spill out of the badge.

## Button

Use the default secondary variant for everyday actions. Reserve primary
for the main action, quiet for low-emphasis choices and danger for a
destructive action. Choose the options by what the user will do.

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

Pass a heading ref as `titleRef` on a titled `Card` to focus the heading
with `HtmlCommand.focus` when the action that opened a dialog disappears.
The heading stays out of the Tab order. Turn on `focusTitle` in the Card
story and press the action to try it.

## Check Row

Use [CheckRow](../apps/web/src/components/ui/check-row.ts) inside a `List`
when tapping the title or detail should toggle the item. If the title opens
an editor, use a `ListRow` with a separate `Checkbox`. Put a secondary action
such as Move in `trailing` so pressing it leaves the check state alone.

The 24px square sits 12px from the text. The whole checkbox control
provides the touch target, at least 44px tall or 56px on the wall. The list
has a divider between rows. Set `separated` on the first completed item
to add 12px above its divider when unfinished items precede it.

Use `detail` for context such as the assignee. Set `detailBeside` to keep
it on the title line when space allows. Use `state` for a visible and
spoken status and `stateTone: "warning"` for a status that needs attention.
The default accessible name combines the title and detail.

- Use `loading` on the item being saved. A spinner replaces the square
  without moving the label. The checkbox sets `aria-busy` and defaults to
  “Saving…” as its accessible description. Pass `state` to show a custom
  status alongside the spinner. Clear `loading` on success or failure.
- Use `disabled` for items that cannot be changed, such as a skipped chore
  or a sibling row waiting for another item to save.

Both states use native `disabled` so the browser skips the checkbox during
keyboard navigation and blocks repeat presses. A separate trailing action
controls its own availability.

## Checkbox

Use a `Checkbox` in a `Field` with `kind: "checkbox"` for a single setting.
The label toggles the box. For a separate action in a `ListRow`, give the
box its own accessible `label` so checking it leaves the row closed.
Use `CheckRow` when pressing the whole row should toggle the item.

Use `CheckboxGroup` in a `Field` with `kind: "group"` for independent choices.
The group returns selected values in option order. Disable one option on
the option itself or the whole set on the Field.

Groups default to `layout: "stacked"`, one choice per line. Use
`layout: "inline"` for related choices such as weekdays. Choices wrap
onto new lines as the available space changes. A long label wraps within
its choice and the square stays aligned with its first line. Editing or
translating a label never switches the group's layout.

Checkbox and Check Row share a 24px square with a 1.5px border and the same
checkmark. Keyboard changes appear immediately. Reduced motion removes
the scale animation.

## Chips

Use chips when seeing the choices together helps someone make a quick
selection. For example, Today lets you filter chores by person, and the
task editor lets you pick repeat days.

- Use a `Switch` for an on/off setting such as “Show chores”.
- Use `SegmentedControl` to change how the same content is displayed.
- Use a [checkbox group](#checkbox) when it might be unclear that several
  options can be selected or when people need to review a longer list.
- Use a `Badge` to report a status or count.

### Selection behavior

- `Chips` allows one selection. The group has one Tab stop and arrow keys
  move the selection. Pass `null` before the first choice.
- `MultiChips` allows any number of selections, including none. Each chip
  has its own Tab stop. Space toggles it. The callback returns selected
  values in option order.

Give the group a Field or its own `label` and stable `key`. Use
`accessibleLabel` to expand abbreviations and name emoji. A chip can
include one icon, avatar or color dot. Keep the text short. For longer
choices, use radio cards or a [checkbox group](#checkbox).

Standard chips are 36px tall with 10px on each side of the content. An
avatar is 28px across and sits 3px inside the leading border. The tap area
extends 4px above and below the pill, filling the 8px gap between rows.
Labels wrap at spaces first and break within a word only when it cannot
fit. See [density](#density) for wall sizing and spacing.

## Field guidance

Use `invalid: true` when the existing hint already explains what to enter.
The control exposes its invalid state without an extra error message. Use
`error` when there is a new message to announce.

For related inputs, put the shared hint on a `kind: "group"` Field. Wrap
the inputs with `group.group(...)` and give each inner Field its own
label and `memberOf: group`. Each input keeps its label and any local
description, inherits the disabled state and references the shared hint.

Pass a button `ref` to `Select` when an editor needs to focus its trigger
with `HtmlCommand.focus`. The trigger keeps its own keyboard and popup
behavior. In the Select story, choose the pair layout and focus the second
select to try it.

## Typed dates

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
popup from a card of the same color. `Dialog`, `ConfirmDialog`, `Sheet` and
`Toast` keep `shadow-panel`.

A `Menu` can show which of a few values is current, beside its actions. The
`title` names the group, and `titleHidden` keeps it from being drawn. The
current choice has a check at its end, and picking it again only closes the
menu.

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

## Dialog focus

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

## Closing a Dialog or Sheet

Pass `saving: true` to `Sheet` while a write is in flight. The header Close
button dims and keeps focus without sending a close request. The editor
still decides how to handle Escape, Back, a swipe and its own actions.

A `Dialog` or `Sheet` closes with what it showed last: title, description,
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

Use `ColorPicker(h, { key, value, onSelect })` for a member or calendar
color. It includes its own “Color” field. Pass the saved string unchanged.
The eleven named swatches share one Tab stop. Arrow keys move and select.
A saved color outside the palette has its own checked swatch. The plus
opens the device color chooser. Only change the draft on `onSelect`.
Set `disabled` to disable both the swatches and the chooser.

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

Use `Text` with `size: "label"` for short semibold labels. Keep
`size: "metadata"` for supplementary details such as a timestamp.

`Chips` and `MultiChips` are the exception in size and type. On a wall a chip
is 44px tall with 20px text at every width, its avatar is 36px, and it takes
taps in a 56px tall area. Wrapped rows are 12px apart, so those areas don't
overlap. Leave at least 6px between a set of chips and a control above or
below it.

A chip for a person can draw their color as a `dot` in place of an `avatar`:

```ts
{ value: member.id, label: member.name, dot: member.color }
```

### Progress captions

Use `Progress` with `valueHidden: true` when nearby text already explains the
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
related items. A `Stack` or `Grid` defaults to 12px. A `Stack`'s
children are as wide as it is, buttons included. Put a button in a `Row` to
keep its own width.

`grow` counts child elements, so a `HiddenText` at that end takes it. A
growing child that would be narrower than 7rem, first or last, goes on another
line from what's beside it. Only a word wider than the growing child splits.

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

Storybook opens on **Foundations**. Each second-level heading in the
[Foundations guide](design-system/foundations.md) pairs its guidance with
the matching example from Library Overview. Keep the headings in the same
order as the examples. The links after the horizontal rule appear at the
bottom of the page.

Card and Segmented control each have a **Guide** entry beside the story. Write the
[design guidance](design-system.md#how-to-use-this-spec) in
`docs/design-system/`. The matching MDX file imports it as raw Markdown and
uses the [guide template](../apps/web/test/components/ui/docs/guide.mdx) to
place a live example before the first second-level heading. Keep the opening
paragraphs short and give the reader something to try. Guide links resolve
inside Storybook through the [guide map](../apps/web/test/components/ui/docs/spec.ts).
File links point to the source on GitHub.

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
- `fridgedoor/no-arbitrary-tailwind` allows custom [layout utilities](#layout-utilities)
  for grid tracks and placement, offsets, translation, dimensions, flex basis
  and aspect ratio. It rejects arbitrary CSS properties, selectors and visual
  values such as `p-[13px]`, `text-[17px]` and `bg-[#228855]`. Only
  `components/ui/` may use child and descendant variants (`*:` and `**:`),
  `data-[…]:` and `aria-[…]:` variants, or read measured kit variables for
  layout and transform origin, as in `w-(--anchor-width)`.
- `fridgedoor/no-library-restyle`: outside `components/ui/`, no chaining onto
  a library component, no `class`, `className` or `style` options, no styling
  inside `part` or on the builder given as `element`, no new `IconGlyph`, and no imports from
  `components/ui/internal/`, which holds what library components share. For
  `element`, it follows names, helpers and kit parts in the same file. It
  can't see into an imported helper, a method, a parameter or spread options.

- `fridgedoor/dialog-footer-buttons`: a `Dialog` or `Sheet` ends with at most
  two buttons: one way out, such as "Cancel", "Close" or "Back", then one
  `primary` or `danger` action. The way out comes first and the main action
  last, on the right. Any other button, such as "Restore defaults" or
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
