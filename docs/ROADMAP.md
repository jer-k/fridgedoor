# Fridgedoor today and what comes next

**26 December 2026** · Checked against [main at 4edec5a5](https://github.com/jer-k/fridgedoor/tree/4edec5a5c912b65eca5eb75bd10d5984ab5124ee).

One household can plan the week on a phone and follow it on a shared wall
display. A dinner can become a shopping list, a calendar appointment can
have a departure checklist, and a chore checked off on the wall updates
the same task on everyone’s screens.

## At a glance

- **Calendar sync** works in both directions for eligible Google events. iCloud and other CalDAV calendars are read-only.
- **Reminders** work while the app is open. Background Web Push has a prototype outside `main`.
- **Photos** can follow a Fridgedoor album across displays. Google Photos and iCloud Photos require a manual export or selection.

[Household features](#household-features) · [Calendar support](#calendar-support) · [Displays and photos](#displays-and-photos) · [Engineering](#engineering) · [Unmerged work](#unmerged-work) · [Possible next steps](#possible-next-steps)

## Household features

### Setup and Today

- [Guided setup](admin.md) covers the household name, members, time zone and optional calendars. Each member has a name and colour. A member is a person on the board, with no separate login.
- A [household time zone](household-time-zone.md) keeps Today, Calendar, Tasks and Meals on the same day across devices. Leave it unset to follow each device’s clock.
- **Today** brings together the next appointment, agenda, leave-by time, chores, dinner and optional reward progress. Filter by person or [reorder, hide and resize widgets](displays.md#customize-today) on each display.
- Pin [announcements](announcements.md), count down to [special dates](countdowns.md) and start a [kitchen timer](kitchen-timers.md) on one device and pause, resume or dismiss it on another. A private Node installation can enable [weather](weather.md) for the household’s chosen location.
- [Reminders](reminders.md) cover upcoming events, when to leave and chores due. Each display controls quiet hours, exceptions, snooze and dismissal. Allowed reminders can wake the dim clock or screensaver.

### Chores, stars and money

- Save **Tasks** views by person or time of day. Reorder chores, set deadlines and schedule repeats on fixed dates or relative to completion. Assign one shared checkbox or one per person. Overdue open one-offs and current cycles carry forward.
- [My routine](task-routines.md) walks a person through the day’s steps. **Streaks** shows personal and household progress. The board supports [complete, skip and undo](task-completions.md) with checks against changes on another device.
- [Star review](household-star-review.md) lets someone award or remove a star for a completed personal task. Shared and skipped chores are excluded. Members can set [reward goals](rewards-ui.md), check balances, redeem stars and review past redemptions.
- Set weekly [allowances](allowances.md), approve or decline chore bonuses and record payments made elsewhere. Money and stars have separate balances.

### Meals and shopping

- Plan one [dinner](dinners.md) per date. Save recipes with portions, prep time, ingredients and ordered steps. Search by name or ingredient and see tonight’s plan on Today.
- [Review groceries](meal-groceries.md) for a single meal or [the week](dinners.md#weekly-groceries). Pick a destination, omit pantry items, review duplicates and add the approved lines together.
- Paste several items into a [shared list](lists.md), save a reusable template, shop by aisle and restore checked items. Changes appear on other open displays.

## Calendar support

**Agenda, Day, Week, Month and People** share date navigation and person
filters. Week shows three days on phones. People groups events by owner
and separates shared work. Turn on **Show chores** to check off dated work
alongside appointments. Day and Week mark deadlines on the grid. Month
shows completion counts and opens Agenda for the selected date.

| Source                                             | What works today                                                                                                                                                              | Where editing stops                                                                                                                                                                                               |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Local calendars](../README.md#calendar)           | Create, edit and remove timed or all-day events. Use repeat presets and edit one occurrence, this and following, or the whole series.                                         | Advanced rules and imported events have editor restrictions. The editor blocks changes that would discard individual exceptions.                                                                                  |
| [Google Calendar](google-setup.md)                 | Poll for changes. An administrator can approve multiple secondary calendars individually. Pick the destination to create, edit, move, resize or delete eligible appointments. | Read-only by default. Primary calendars, guests, locked events and special event types are excluded. Repeats support one occurrence or a whole eligible series. Individual exceptions block whole-series changes. |
| [iCloud and other CalDAV servers](caldav-setup.md) | Discover collections and mirror events, exceptions and removals. The iCloud preset uses an app-specific password.                                                             | Edit at the provider. Fridgedoor reads the changes on refresh.                                                                                                                                                    |
| [ICS](ics-subscriptions.md)                        | Subscribe to a feed, refresh it, import a file into a local calendar or publish a calendar feed over HTTP.                                                                    | A subscription is read-only. File import copies data once and creates no ongoing connection.                                                                                                                      |

- [Move or resize](moving-events.md) by dragging in Day or Week or entering an exact time. Review the proposed schedule before saving. [Google writes](calendar-api.md#http-and-editor-behavior) check the provider version and can require a fresh review after a conflict.
- Set [travel minutes](calendar-travel.md) on timed events, including read-only calendars. Today shows when to leave. [Departure preparation](departure-preparation.md) links personal chores to a particular departure. Travel time is entered manually.
- The main demo and PR Previews use a [fictional calendar snapshot](cloudflare.md#google-test-calendar-in-public-demos) with 792 occurrences through 29 April 2027. Refresh the sample before then to keep upcoming dates populated.

## Displays and photos

[Pair a display](display-pairing.md) with a temporary code, then name it,
check its last contact and manage it from a phone. Choose Today, Calendar
or Tasks as the home page and Standard or Wall as the layout. Each browser
has its own [appearance and wall settings](displays.md), including colour
palettes, a scheduled dim clock, automatic return to Today and a screensaver.
On supported devices, launch from the home screen in a standalone window.

| Photo source                                                         | Where the photos live                             | How the wall gets updates                                                                                                                                                                        |
| -------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Built-in slideshow                                                   | Bundled with the app                              | Enable the screensaver and choose its timing.                                                                                                                                                    |
| [Browser collection](displays.md#use-private-photos-on-this-browser) | One browser on an opted-in private install        | Review an exported JPEG folder or selected files, save and approve playback. Import again to replace the snapshot.                                                                               |
| [Household albums](household-photos.md)                              | Display copies on a protected private Node server | Upload from a phone or desktop and assign an album to paired walls. Each wall needs a photo code and separate approval the first time. Membership and shuffle changes then follow automatically. |

Keep the originals. The shared library holds up to 200 photos across 32
albums. A wall can optionally retain up to 32 slides for 15 minutes after
its last successful check. An offline wall can keep showing those slides
until expiry. The app still needs a connection to load.

## Engineering

- [Node and Docker](docker.md) support SQLite and Postgres. [Cloudflare](cloudflare.md) supports Durable Object SQLite or Hyperdrive Postgres. Private photos and live weather require a private Node installation.
- The [typed HTTP API](domain-map.md) also powers [MCP tools](mcp.md). Live updates, version checks, safe retries and [outage recovery](read-outages.md) keep open screens in sync. Sensitive operations such as private photo access stay outside MCP.
- **Access is household-wide.** [Protected administration](admin.md#what-remains-open) guards selected changes. Keep the app and MCP on a trusted network. Once an administrator enables a Google calendar, anyone with access to the household API or MCP can publish supported changes there.
- The web app uses Effect UI and the [Orchard component library](component-library.md). Reusable packages cover calendar logic and layouts, paging, carousels, lightboxes, drag and drop, and Storybook rendering. [CI](ci.md) covers both databases, Chromium and WebKit, accessibility, Workers and Docker.
- [Calendar tests](calendar-provider-testing.md) exercise synthetic providers, with separate [Radicale checks](caldav-setup.md), [private read checks](calendar-private-verification.md) and [supervised Google round trips](google-roundtrip.md). [Bounded calendar models](../.agents/skills/verify-calendar/SKILL.md) cover permissions, delivery, series, splits and mirror updates. Other [verification guides](../.agents/skills) cover pairing, reminders, task completion, rewards, meals and outage recovery. Live provider checks run separately from synthetic tests.

## Unmerged work

| Work              | Current evidence                                                                                                              | Next decision                                                                                                                         |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Web Push          | Local branch `feat/web-push-notifications` at `a7aee867` targets opted-in paired browsers on private Node.                    | Reconcile with current pairing and reminder behavior, then test real phone delivery, quiet hours and revocation with the page closed. |
| Schedule scanning | [Draft #219](https://github.com/jer-k/fridgedoor/pull/219) explores extracting schedules from images in a browser playground. | Measure date and time accuracy on representative examples and require review before creating events.                                  |

## Possible next steps

The [household customization plan](household-customization.md) starts with
separate Settings routes, including Photos, then covers feature switches,
shared dashboard pages and navigation for each display.

Suggested order, with no release dates attached.

1. **Finish background reminders.** Start with the existing Web Push work. Verify that a snoozed or completed chore cannot produce a duplicate alert on another tab or after reconnecting.
2. **Test on actual household devices.** Run a phone photo upload through the native picker, leave a wall running overnight, disconnect it and revoke its album. Check daylight-saving transitions, memory use, wake behavior and offline expiry.
3. **Expand calendar coverage.** Verify a real iCloud account when one is available. Test Google destination choice with two approved calendars. For CalDAV writes, start with a disposable server and require stale edits and deletes to preserve remote changes.
4. **Strengthen private installs.** Protect stored Google refresh tokens and CalDAV passwords, including backup and restore. Decide which shared actions need member permissions before adding invitations or wider network access.
5. **Make photo updates easier.** Consider HEIC import and better large-batch recovery. Investigate direct cloud albums only if a supported browser flow can follow membership changes without an always-on companion device.

Other candidates include breakfast and lunch planning, combining
compatible ingredient quantities, a custom repeat editor, serving calendars
over CalDAV and a read-only offline view of the last confirmed day. The [component conversion
checklist](component-library-conversion.md) tracks remaining UI cleanup.

When a feature lands, move it to the relevant section above, link its guide
and record any limits. Keep implementation details in the [domain map](domain-map.md).
The [original calendar plan](history/calendar-roadmap.md) preserves earlier design decisions.
