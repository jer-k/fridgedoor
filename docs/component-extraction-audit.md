# Orchard components outside the library

**Start with App Navigation.** It serves all six primary destinations. Its layout also determines whether people can reach the last control on a phone. Review the navigation and its clearance together before changing individual page margins.

This is a source audit at `f43b09d4`. It covers the 161 TypeScript files and 32 stylesheets outside `apps/web/src/components/`. The review traced imports, view helpers, repeated markup, CSS selectors and existing Storybook cases. The stylesheets contain 2,127 lines, including 720 in [styles.css](../apps/web/src/styles.css). Those counts include layout and interaction rules that may need to stay. The review cases below still need browser checks.

## What belongs in shared app components

These three pieces have a common job across screens. Put their presentation in [components/](../apps/web/src/components/), with no feature imports. Keep routing, queries, writes, browser subscriptions and return focus in the owning shell or feature. None requires a new base component to start.

### 1. App Navigation

[AppShell](../apps/web/src/components/app-shell/app-shell.ts) builds six links, the brand and an optional [page hold](../apps/web/src/components/app-shell/wall-hold.ts). [Global styles](../apps/web/src/styles.css) switch between a sticky sidebar, a fixed bottom bar on portrait phones and top navigation on the wall. The [shell story](../apps/web/test/components/app-shell/app-shell.stories.ts) is the integration example.

- Extract `AppNavigation` with the labelled navigation landmark, brand, native text links, current-page state, focus treatment and responsive layout. Pass in destinations, current state, layout, density and optional hold content. Density and wall layout can vary independently.
- Keep URL construction in the shell. Active Calendar and Lists links preserve their locations. Meals leaves an open recipe. Preserve member filters, board view and density where applicable. Keep hold state, idle behavior, inert content, the single main landmark and safe areas with the shell.
- Keep the bar height and content clearance in sync. The bottom bar has one, two or three rows. Its height affects main padding, focus scroll margins and the floating task error. Check the broad app focus selector before removing any local outline. Dialog scrolling is separate.
- **Review** all six current links, keyboard focus, hold on and off, narrow portrait with enlarged text, short landscape, desktop and wall. In the app, tab to the last action, open a dialog and trigger a task error. Nothing should disappear behind the bar. Reuse [smoke](../e2e/web/smoke.spec.ts), [household](../e2e/web/household.spec.ts) and [task](../e2e/web/tasks.spec.ts) coverage.

### 2. Display wake control

[Wall Night Clock](../apps/web/src/components/wall-night-clock.ts) and the [photo screensaver](../apps/web/src/displays/components/demo-screensaver.css) both cover the display with a button and draw a focus ring around “Wake display”. The [shell](../apps/web/src/components/app-shell/app-shell.ts) binds different wake handlers.

Share the label, full-screen hit area and focus treatment. Accept the bound button as Wall Night Clock does today. Keep the dim clock’s low brightness and timer clearance, and the photo label’s opaque backing for contrast. Leave slideshow selection, photo precedence, body scroll lock, keyboard capture and wake gesture consumption with their current owners. Test that the waking tap never activates a control underneath. Check a short clock with finished timers and both light and dark photos.

### 3. Member and calendar color marks

[Member settings](../apps/web/src/household/components/household-settings.ts) and [Calendar settings](../apps/web/src/calendars/components/calendar-settings.ts) both draw the same bordered circle using the global `.member-colour` class. Start with those two. Each caller supplies a resolved color and a visible name. Preserve Calendar’s fallback for invalid feed colors. The mark is decorative.

[Tasks](../apps/web/src/tasks/components/task-board.ts) uses a smaller inline dot. [People](../apps/web/src/calendars/components/people-view.css) distinguishes a round member mark from a square calendar mark. Compare them with the settings pair before extending the helper. Check pale colors, forced colors, long names and wall text. Keep [Avatar](design-system/avatar.md) for initials and photos, and [Color Picker](design-system/color-picker.md) for choosing a color.

## Reuse Orchard before extracting more

**Page spacing is the largest adoption gap.** [Page](design-system/page.md) has no production callers at this revision. The shell picks widths by looking inside `.app-main` for page-specific classes.

| Current layout                                                                                                                              | Next step                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Settings](../apps/web/src/pages/settings.ts) and [Admin](../apps/web/src/pages/admin.ts) share a 42rem limit and a separate header margin. | Pilot Page at reading width with the planned Settings routes. Compare the first section gap and wall density before removing the old margin. Preserve guided setup focus and delayed loading placeholders.                                     |
| Lists uses 54rem, Today and Calendar use 65rem, Calendar week uses 70rem, wall Today and Calendar use 88rem, and Meals uses 100rem.         | Keep these limits during navigation work. Review them with each screen. Full width alone would change the layout. Keep safe areas and outer gutters in one place.                                                                              |
| [Calendar](../apps/web/src/pages/calendar.ts) draws its own page title.                                                                     | [Page Header](../apps/web/src/components/ui/page-header.ts) supports a focusable ID. Calendar also uses an Effect ref and a review-specific focus attribute. Prove return focus after review and error dismissal before replacing the heading. |
| [Lists](../apps/web/src/lists/components/shared-list-panel.ts) has a custom empty state.                                                    | Compare with [Empty State](design-system/empty-state.md). Keep the existing heading where it names a section. Empty State renders a paragraph and adds vertical padding. Avoid a second card in the nested case.                               |

### Repeated controls and feedback

- **Return focus to a heading.** [Recognition](../apps/web/src/tasks/components/recognition-settings.ts), [Rewards](../apps/web/src/rewards/components/rewards-settings.ts) and Settings recreate heading styles around an Effect ref. [Heading](../apps/web/src/components/ui/heading.ts) accepts a focusable ID. [Card](../apps/web/src/components/ui/card.ts) accepts a title ref. Check whether either fits the existing focus sequence before proposing a new option. Compare the actual weights and spacing with Orchard before changing typography.
- **Scroll a member roster.** The global `.member-roster` rule has one owner in [Household settings](../apps/web/src/household/components/household-settings.ts). Its negative margins offset the scroll padding. Review the three-row height, bottom fade and focus ring there. Keep it separate from the decorative color mark.
- **Expand a settings card.** [Allowances](../apps/web/src/allowances/components/allowance-settings.ts), [Rewards](../apps/web/src/rewards/components/rewards-settings.ts), [Displays](../apps/web/src/displays/components/named-displays.ts) and [Photos](../apps/web/src/photos/components/library-admin.ts) use a quiet chevron in a Card action. Document one Card and Button example with a labelled toggle, expanded state and associated panel. Photos also has refresh and upload feedback. Rewards can offer Resume while collapsed. Reassess the need for a shared toggle after Settings gets routes.
- **Resolve a conflicting edit.** [Appearance](../apps/web/src/displays/components/appearance-settings.ts), [Screensaver](../apps/web/src/displays/components/screensaver-settings.ts) and [Today layout](../apps/web/src/displays/components/today-layout-editor.ts) offer saved and local choices. Use Alert, Row and Button with the secondary action on the left and confirmation on the right. [Night schedule](../apps/web/src/displays/components/night-schedule-settings.ts) only offers the saved version. Keep draft comparison and retry rules local. Keep both layout choices visible while the list scrolls at 320×500 and 320×568.
- **Move an item.** [Widget order](../apps/web/src/displays/components/today-layout-editor.ts) and [recipe steps](../apps/web/src/meals/components/recipe-fields.ts) both use paired chevrons. Compare a small pair of labelled Buttons at the first, middle and last positions. Preserve focus on the moved item. [Aisles](../apps/web/src/lists/components/shopping-aisles.ts) use words and the [task board](../apps/web/src/tasks/components/task-board.ts) also supports moving between groups. Keep drag, order and persistence local.
- **Change a reminder.** [ReminderSwitch](../apps/web/src/reminders/components/reminder-settings.ts) is defined in reminder settings but its only caller is the [Calendar exception editor](../apps/web/src/calendars/components/event-reminder-exception-editor.ts). Compose Field and Switch at the caller and remove the cross-feature import.
- **Show a failed read or write.** Calendar already shares [status and retry helpers](../apps/web/src/calendars/components/calendar-status.ts) across its views. Elsewhere reuse Alert, Text and Button. Preserve live announcements and cached content. The task board’s `task-toast` is a fixed, dismissible Alert. Compare [Danger Toast](design-system/toast.md) for repeated failures, dismissal and phone clearance before replacing it. Keep one announcement per failure.

## What to review inside each feature

These pieces merit focused examples even when they stay in their feature. Give each one a story or a preset in the existing story. Move a view to shared components only when its inputs can stand alone without importing the feature.

**[People schedule](../apps/web/src/calendars/components/people-view.ts)**

Review next after the shared pieces. The [existing story](../apps/web/test/calendars/components/people-view.stories.ts) covers a Calendar view with its own [138-line stylesheet](../apps/web/src/calendars/components/people-view.css). Separate the column and event tile from overlap detection, repeated local times and chore grouping. Test shared and unknown owners, all-day events, conflicts, empty columns and detail focus return. Event Card displays details and does not supply the tile’s trigger.

**[Calendar details composition](../apps/web/src/calendars/components/day-agenda.ts)**

Agenda, [Month](../apps/web/src/calendars/components/month-view.ts) and [Time views](../apps/web/src/calendars/components/time-views.ts) assemble travel, preparation and edit actions. Share that wiring inside Calendar. Today uses read-only details. Keep [Chore List](../apps/web/src/calendars/components/chore-list.ts) local because its optional jump and independent checkbox serve two Calendar views.

**[Task board](../apps/web/src/tasks/components/task-board.ts)**

Isolate TaskRow and SlotControls from the board before tackling columns and drag feedback in global CSS. Check a long title, one and multiple assignees, carried and missed tasks, manual moves, menu focus and edit versus drag. A simple Check Row cannot represent all these actions.

**[Today dashboard](../apps/web/src/today/components/today-dashboard.ts)**

Group Tonight and Countdown around the existing SummaryCard and SummaryText helpers. Compare [Departure](../apps/web/src/today/components/today-departure.ts), which shares the name style. Keep the recipe link and countdown date distinct. Separate the masthead from widget placement. Preserve the difference between a silent weather placeholder and [announced loading](../apps/web/src/weather/components/today-weather.ts).

**[Rewards progress](../apps/web/src/rewards/components/rewards-progress.ts)**

Today and [My routine](../apps/web/src/tasks/components/task-routine.ts) already reuse one owner. Review its goal and balance display against [Rewards settings](../apps/web/src/rewards/components/rewards-settings.ts). Keep account reads, celebration, catalog expansion and retry focus with Rewards.

**[Dinner week](../apps/web/src/pages/meals.ts)**

Extract DinnerWeek and DinnerActions into Meals. Keep planned, empty and loading days aligned. Verify long names and reachable actions. [Recipe sections](../apps/web/src/meals/components/recipe-library.ts) already serve the library and recipe page. Keep them together.

**[Palette choice](../apps/web/src/displays/components/appearance-settings.ts)**

Keep the miniature theme preview with Display. [Radio Cards](../apps/web/src/components/ui/radio-cards.ts) accepts an icon, label and detail. It has no live preview slot. Check keyboard selection, forced colors and the selected mark before proposing a library change.

**[Timer rows](../apps/web/src/kitchen-timers/components/kitchen-timers.ts), [reminder rows](../apps/web/src/reminders/components/reminder-inbox.ts) and [announcements](../apps/web/src/announcements/components/today-announcements.ts)**

Keep separate compositions. A running timer should stay quiet, a due reminder needs Snooze and Dismiss, and an announcement may open an editor. Check wrapping and pending actions using existing Stack, Row, Text and Button.

**[List items](../apps/web/src/lists/components/list-items.ts), [template previews](../apps/web/src/lists/components/list-templates-dialog.ts) and [grocery review](../apps/web/src/meals/components/weekly-groceries.ts)**

Keep Check Row for direct completion. Preserve reading order in previews and explicit selection before sending groceries. A common list appearance does not imply the same action.

## How to work through the list

Take one item at a time using the [component review steps](component-library.md#reviewing-a-component). Reuse fixtures, include a usage guide and capture the interactive states in Storybook. Check both themes, 320px with enlarged text, short landscape, desktop and wall. Check real routes for behavior a fixture cannot prove. Review padding, borders, typography, keyboard focus and touch with the screenshots before moving on.

Five files outside the library still appear in [the raw control list](../oxlint.config.ts). They own the People event trigger, palette radios, Calendar heading, wake buttons and task title. Keep the existing owners until the replacement preserves their behavior. Moving a raw control to another file would require a lint exception. Keep the rule intact. Follow the [CSS cleanup checklist](component-library-conversion.md) and flag any missing base capability for review.

Leave the Task and Event editors on their existing Sheet migration path to dedicated routes. This audit proposes no changes to icons, type tokens or protected base components.
