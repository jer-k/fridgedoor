# Component library

`apps/web/src/components/ui/` is the app's shared component library. Build
UI from it rather than styling raw elements. `button.ts` is the pattern
every other component copies. The Storybook page **Library/Overview** shows
everything it holds.

## Building a component

1. Write `components/ui/<name>.ts`. Build on the Effect UI kit where it has
   the part, and draw it as a plain view function, `Name(h, options)`.
2. Style it with theme utilities in string literals, written out in full.
   Tailwind finds classes by scanning the source text of `components/ui/`,
   and only there: `` `gap-icon${x}` `` generates nothing, and Tailwind
   classes do nothing elsewhere in the app. A word such as `hidden` in a
   comment generates that utility too, so check that no app class has the
   same name.
3. There is no preflight reset. Set each element's box sizing, margin,
   border, background, font, color and appearance yourself.
4. Add `test/components/ui/<name>.cases.ts` with cases, a `<Name>Showcase`
   and a `showcase` export, plus a scene test and, for one story,
   `<name>.stories.ts` titled `Library/<Group>/<Name>`.

Adding a component edits no shared file. The overview finds showcases, and
lint and Storybook match by folder. CSS that utilities can't express goes in
`components/ui/<name>.css`, imported by `<name>.ts`, inside
`@layer utilities`.

## Closed API

A component takes options that name intent, such as `variant`, and returns a
finished `View.Element`, which has no `.class()` or `.style()`. It takes no
`class`, `className` or `style`. To place one, wrap it in your own element.
To change how it looks, add an option to the library.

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

## Tokens

`components/ui/theme.css` maps the Orchard variables into Tailwind with
`@theme inline`, so nested `data-theme`, `data-palette` and `data-density`
retheme their contents. Tailwind's default colors, type, radius, shadow and
motion scales are removed. Add a token here only when no existing one fits.

| Kind   | Utilities                                                                                                                                                                                                                                         |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Color  | `canvas`, `surface`, `tint`, `ink`, `muted`, `line`, `accent`, `accent-hover`, `accent-surface`, `on-accent`, `control`, `focus`, `warning`, `warning-surface`, `danger`, `danger-surface`, `danger-surface-hover`, `fill`, `fill-hover`, `scrim` |
| Type   | `text-caption`, `text-body`, `text-heading`, `text-subtitle`, `text-title`, `text-display`                                                                                                                                                        |
| Family | `font-sans` (Figtree), `font-serif` (Fraunces, headings only)                                                                                                                                                                                     |
| Weight | `font-normal` 400, `font-semibold` 600, `font-heading` 560                                                                                                                                                                                        |
| Size   | `min-h-target`, `gap-icon` (0.45em), `px-inset` (1.05em), `min-w-label`                                                                                                                                                                           |
| Radius | `rounded-inner` 8px, `rounded-control` 12px, `rounded-card` 20px, `rounded-pill`                                                                                                                                                                  |
| Shadow | `shadow-panel`                                                                                                                                                                                                                                    |

`inner` is concentric inside a `control` corner with 4px of padding.

## Density

Density comes from tokens, never from a prop or variant. Under
`data-density="wall"` or `.app[data-wall]`, type sizes, the target size
(44px to 56px) and the spacing unit (4px to 5.33px, so `gap-3` goes from
12px to 16px) grow. A nested `data-density="standard"` restores them.

| Type     | caption | body | heading | subtitle | title | display |
| -------- | ------- | ---- | ------- | -------- | ----- | ------- |
| Standard | 14      | 16   | 20      | 24       | 36    | 56      |
| Wall     | 18      | 22   | 28      | 34       | 48    | 76      |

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

`Icon` is decorative unless labelled, and sized in `em`. The shapes come from
[Lucide](../apps/web/public/licenses/lucide-isc.txt). To add one, add a file.

## Showcases and stories

Each `<name>.cases.ts` exports `showcase: Showcase` from
`test/components/ui/showcase.ts`: a group (Layout, Actions, Forms, Overlays,
Feedback or Display), a display name, and a component with no required props
that draws every variant and state. `library.cases.ts` collects them; a test
fails for a cases file without one. A story varies one component through
Controls.

## Lint

- `fridgedoor/no-raw-controls`: outside `components/ui/`, no `h.button`,
  `h.input`, `h.select`, `h.textarea` or `h.h1`. Older files are listed in
  `rawControlFiles` in `oxlint.config.ts`. Remove a file when it converts;
  a test fails for an entry that no longer violates.
- `fridgedoor/no-arbitrary-tailwind`: no arbitrary values, properties or
  variants. `components/ui/` may read the variables the kit measures, as in
  `w-(--anchor-width)`, and use `data-[…]:` and `aria-[…]:` variants.
- `fridgedoor/no-library-restyle`: outside `components/ui/`, no chaining onto
  a library component, no `class`, `className` or `style` options, no styling
  inside `part`, and no new `IconGlyph`.

## What to remove when pages convert

Tailwind's utilities are in a cascade layer. Every other stylesheet in the
app and packages is unlayered, so any of its rules that matches a library
element wins, whatever its specificity. The ones that matter first:

- `.app :is(a, button, input):focus-visible` draws an accent outline at
  -3px, which is invisible on a primary button.
- `[data-task-board] button { font: inherit }` and its focus rule.
- `.editor-panel` rules for buttons, legends, headings, paragraphs and
  focus, and `.editor-field` inputs and selects.
- `.app-nav[data-density="wall"] + .app-main` sizes every control.
- The Carousel, Pager and Lightbox themes style any `button` inside their
  root, for `:disabled` and, in Pager, focus.

Remove or narrow a rule when the last raw element it styles converts. These
rules select by element, so they can reach library elements:

- `allowances/allowance-settings.css`: `:is(.allowance-settings, .allowance-dialog) :is(h2, h3, p, ul, ol)`, `.allowance-candidate input`, `.allowance-row > *`, `:is(.allowance-settings, .allowance-dialog) :is(button, input, select, summary, [tabindex]):focus-visible`
- `announcements/today-announcements.css`: `.today-announcements-header h2`, `.today-announcements[data-compact] h2`, `.announcements-panel button:active`, `.announcements-panel .announcements-panel-header h2`, `.announcements-panel button[aria-disabled="true"]`, `.announcements-panel textarea`, `.announcements-panel textarea:focus-visible`
- `calendar/calendar-settings.css`: `.settings-panel.calendar-settings h2`, `.settings-panel.calendar-settings > p`, `.settings-panel.calendar-settings > p:empty`, `.calendar-settings-details p`, `.calendar-settings-form h3`, `.calendar-settings :is(input, select)`, `.calendar-settings input[type="color"]`, `.calendar-settings :is(button, input, select):focus-visible`
- `calendar/calendar.css`: `.calendar-page h1`, `.calendar-feedback p`, `.calendar-feedback button`, `.calendar-jump-header h2`
- `calendar/event-editor.css`: `.event-editor-field :is(input, select, textarea)`, `.event-editor-field textarea`, `.event-editor-checkbox input`, `.event-editor :is(input, select, textarea):focus-visible`
- `calendar/event-preparation-editor.css`: `.event-preparation-editor :is(h3, p)`, `.event-preparation-editor form p`, `.event-preparation-editor select`
- `calendar/event-travel-editor.css`: `.event-travel-editor :is(h3, p)`, `.event-travel-editor input`, `.event-travel-editor input:focus-visible`
- `calendar/month-view.css`: `.calendar-month-status p`
- `calendar/schedule-review.css`: `.schedule-review .event-editor-field select`, `.schedule-loss input`, `.schedule-actions button[aria-disabled="true"]`
- `components/calendar-details.css`: `.calendar-details > h2`, `.calendar-details > p`
- `components/chore-progress-card.css`: `.chore-progress-header h2`
- `components/date-navigator.css`: `.fd-date-navigator-step svg`, `.fd-date-navigator-step:dir(rtl) svg`, `.fd-date-navigator-controls button[data-disabled]`
- `components/event-card.css`: `.fd-event-card > :is(h2, p)`
- `components/gallery-look.css`: `:where([data-carousel-root], [data-pager-root], [data-lightbox-root]) :where(button:disabled)`
- `components/section-header.css`: `.section-header__action > :is(button, a[href])`
- `components/time-grid.css`: `.fd-time-grid[data-calendar-root][data-view] button`, `.fd-time-grid [data-part="timed-group"] > span`, `.fd-time-grid[data-calendar-root][data-view] button[data-selected]`, `.fd-time-grid[data-calendar-root][data-view] button:hover`, `.fd-time-grid [data-part="timed-group"]:hover > span`
- `components/wall-night-clock.css`: `.wall-night-wake:focus-visible > span`
- `countdowns/countdown-settings.css`: `.countdown-settings button:focus-visible`, `.countdown-conflict button`
- `display/appearance-settings.css`: `.appearance-form legend`, `.appearance-choice > input`, `.appearance-message p`
- `display/demo-screensaver.css`: `.demo-screensaver-wake span`, `.demo-screensaver-wake:focus-visible span`
- `display/display-settings.css`: `.display-settings h2`, `.display-settings :is(select, button, input):focus-visible`, `.display-settings-field :is(select, input)`, `.display-settings :is(select, button, input):disabled`, `.display-settings-switch > span`, `.display-settings-switch > span::before`, `.display-settings-switch[data-checked] > span`, `.settings-panel.display-settings > p`
- `display/private-photo-settings.css`: `.private-photo-actions button`, `.private-photo-actions button[aria-disabled="true"]`
- `display/screensaver-settings.css`: `.screensaver-timing span`, `.screensaver-timing input[aria-invalid="true"]`, `.screensaver-timing input[aria-invalid="true"] + span`
- `display/today-layout-editor.css`: `.today-layout-header h2`, `.today-layout-header p`, `.today-layout-visible input`, `.today-layout-editor button[aria-disabled="true"]`, `.today-layout-editor:has(.today-layout-footer > :first-child:not(.today-layout-status)) .today-layout-header p`
- `household/household-time-zone.css`: `.household-time-zone-form select`, `.household-time-zone-form > p`, `.household-time-zone-feedback > p`, `.household-time-zone-form :is(select, button):focus-visible`
- `household/named-displays.css`: `.named-display-content p`, `.named-displays p`, `.named-display-idle input`, `.named-displays :is(select, h3):focus-visible`
- `household/recognition-settings.css`: `.recognition-header h2`, `.recognition-content h3`
- `household/rewards-settings.css`: `.rewards-settings .editor-field :is(input, select)`, `.rewards-settings :is(button, input, select):focus-visible`, `.rewards-settings :is(h3, h4, p, dl, dd, ol, ul)`, `.rewards-celebration > span`, `:is(.rewards-settings, .rewards-confirm) h2`
- `kitchen-timers/kitchen-timers.css`: `.kitchen-timer-form > button`
- `lists/lists.css`: `.lists-page :is(h1, h2)`, `.lists-page h1`, `.lists-page h2`, `.lists-page p`, `.lists-form label`, `.lists-form :is(input, textarea, select)`, `.lists-form textarea`, `.lists-form textarea:focus-visible`, `.lists-page :is(button:disabled, button[aria-disabled="true"])`, `.lists-aisle h3`, `.lists-shopping :is(p, li, label)`
- `meals/meals.css`: `.meals-day h3`, `.meals-day p`, `.meals-editor .editor-field :is(input, select, textarea)`, `.meals-editor .editor-field span`, `.meals-editor textarea`, `.meals-editor textarea:focus-visible`
- `meals/recipes.css`: `.meals-library-panel .recipe-search input`, `.recipe-card h3`, `.meals-library-panel :is(button, input):focus-visible`, `.recipe-panel > h2`, `.recipe-content h3`, `.recipe-content h4`, `.recipe-panel .editor-field label`, `.recipe-panel legend`, `.recipe-step-fields > button`
- `meals/weekly-groceries.css`: `.weekly-groceries .weekly-groceries-header h2`, `.weekly-groceries .weekly-groceries-header p`, `.weekly-groceries h3`, `.weekly-groceries h4`, `.weekly-groceries-line-actions input`, `.weekly-groceries-footer p`, `.weekly-groceries-footer > p`
- `pages/settings.css`: `.admin-page h1`, `.admin-page :is(input, button):focus-visible`, `.admin-page button:is(:disabled, [aria-disabled="true"])`, `.setup-choice span`, `.setup-choice span + span`
- `reminders/reminders.css`: `.reminder-toggle input`
- `rewards/rewards-progress.css`: `.rewards-progress :is(h2, h3, p, ul)`, `.rewards-progress :is(h2, h3)`, `.rewards-progress-catalog li > span`, `.rewards-progress-reached span`, `.rewards-progress-reached[data-celebrating] span`
- `styles.css`: `[data-task-board] button`, `[data-task-board] button:focus-visible`, `.app-nav a`, `.app-nav a[aria-current="page"]`, `.app :is(a, button, input):focus-visible`, `.app-nav[data-density="wall"] a`, `.app[data-wall] .app-nav a`, `.onboarding h2`, `.settings-panel h2`, `.onboarding p`, `.settings-panel > p`, `.app-nav[data-density="wall"] + .app-main :is(a, button, input, select, textarea, [tabindex]):not( [role="dialog"] *, [role="alertdialog"] * )`, `.app:not([data-wall]) .app-nav a`, `.app:not([data-wall]) .app-nav a:focus-visible`, `.app .app-nav[data-density="wall"] a`, `.editor-panel :is(button, legend)`, `[data-part="task-header"] h1`, `[data-part="task-toast"] button`, `[data-part="task-toast"] p`, `.editor-panel h2`, `.editor-panel legend`, `.editor-panel p`, `.editor-field input`, `.editor-field select`, `:is( .editor-field, .event-editor-field, .event-preparation-editor, .display-settings-field, .weather-settings, .lists-form ) select:not([multiple], [size])`, `.editor-panel :is(button, input, select):focus-visible`, `.editor-checkbox input`, `[data-task-grip] span`
- `tasks/task-routine.css`: `.routine-person > span`, `.routine-members h3`, `.routine-finished h3`, `.routine-current h3`, `.routine-current button`, `.routine-panel button:is(:disabled, [aria-disabled="true"])`, `.routine-next p`, `.routine-finished li p`
- `tasks/task-streaks.css`: `.task-streaks :is(h2, h3, p, dl, dd)`, `.task-streak-people h3`
- `today/today-departure.css`: `.today-preparation-details p`, `.today-preparation-details > a`
- `today/today.css`: `.today-overview h1`, `.today-dashboard[data-density="wall"] .today-overview h1`, `.today-supporting > *`, `.today-tonight h2`, `.today-chore-message p`, `.today-agenda > h2`, `.today-chores .today-feedback > h2`, `.today-feedback > p`, `.today-countdown h2`
- `weather/today-weather.css`: `.today-weather p`, `.today-weather-credit a`
- `weather/weather-settings.css`: `.weather-fields label`, `.weather-settings form p`, `.weather-settings :is(input, select, button)`, `.weather-settings :is(input, select, button):disabled`, `.weather-settings :is(input, select, button):focus-visible`
- `packages/components/src/carousel/default.css`: `:where([data-carousel-root]) :where(button:disabled)`
- `packages/components/src/dashboard-grid/base.css`: `:where([data-dashboard-grid] button[data-dashboard-resize])`
- `packages/components/src/dashboard-grid/default.css`: `:where([data-dashboard-grid] button[data-dashboard-resize])`, `:where([data-dashboard-grid] button[data-dashboard-resize]):focus-visible`, `:where([data-dashboard-grid] button[data-dashboard-resize][aria-disabled="true"])`
- `packages/components/src/lightbox/base.css`: `[data-lightbox-photo] > svg`
- `packages/components/src/lightbox/default.css`: `:where([data-lightbox-root]) :where(button:disabled)`
- `packages/components/src/pager/default.css`: `:where([data-pager-root]) :where(button:disabled)`, `:where([data-pager-root]) :where(button):focus-visible`
- `packages/components/src/swipe-actions/base.css`: `[data-swipe-actions-viewport] > [data-part="actions"] > *`
