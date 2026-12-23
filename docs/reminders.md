# In-app reminders

Reminders are off until enabled for a display in Settings → Reminders. A
browser profile has its own Display ID, including on phones and tablets.
Tabs using the same ID share settings, snoozes and dismissals. Reminders
appear at the top of the open app.
On a private server, a paired browser can also opt into [Web Push](web-push.md).

- Upcoming timed events use a configurable lead time between 1 minute and
  24 hours. They expire when the event starts.
- Time to leave uses the event's existing travel minutes. A departure can
  be due the day before the event. It expires when the event starts.
- Chores appear when due while any completion slot remains unfinished.
  Chores without a time appear at 9 a.m., noon or 6 p.m. for morning,
  afternoon and evening. A chore without a part of day uses 9 a.m.
- Quiet hours follow the display's device clock and may run overnight.
  The household zone governs calendar and chore dates when configured.
  Without it, those schedules also use the display zone. In **Allow during
  quiet hours**, choose which enabled types can appear. In a timed event’s
  details, **Show during quiet hours** allows both reminders for its whole
  series. Turning quiet hours off suspends the type allowances and keeps
  the saved choices. Event exceptions still apply. An exception never
  enables a reminder type.
- The app checks every 20 seconds while active and refreshes after relevant
  household changes. A newly due allowed reminder can wake the dim clock
  or photo screensaver, even outside quiet hours. The normal idle interval
  starts again, and the same appearance cannot keep waking the display.
  When a snooze ends it can wake again. Hidden tabs pause the wake check.
  Failed reads and reads that exceed five seconds cannot wake the display.
- A snooze lasts ten minutes from when the server admits the action after
  waiting for competing writes. A dismissal hides that occurrence reminder
  on the current display. Completing a chore or cancelling or moving an
  event removes its old reminder. Editing an event's title leaves its
  reminder identity intact.

A dismissal belongs to the occurrence and its scheduled time. Restoring
the exact start of a moved occurrence restores its earlier action. A
new travel revision has its own departure reminder. An undated one-off
chore keeps the same dismissal through title edits and reordering. Removing
the task and creating another with its ID gives it a new identity.

Unfinished dated one-off chores and current after-completion cycles carry
over at midnight. An unfinished repeating occurrence becomes missed at
the end of its household-local day.

An action checks eligibility first, then checks that the display
settings and the reminder action version are still current when it
writes. A change to the occurrence or the clock after the eligibility
check can remove the item from subsequent reads. The write still
applies to the occurrence and scheduled time that were checked.
Old action retries only replay their original receipts. Receipts and
the most recent action per reminder are retained to make retries durable.

## HTTP API

All paths below begin with `/api/displays/:id/reminders`. Use the lowercase
UUID v4 Display ID from the target browser.

| Method and suffix          | Request and response                                                                                                                                                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /settings`            | Settings and revision. A display with no settings returns revision 0 and `enabled: false`.                                                                                                                                                                               |
| `PUT /settings`            | Replace `enabled`, `eventLeadMinutes` (number or null), `departures`, `chores` and `quietHours` (`{ start, end }` in HH:mm or null) using the observed `version`. Identical retries return the saved settings while that save is still current.                          |
| `GET`                      | Pass `timeZone` for the display's device zone. Returns `items`, the effective schedule `timeZone` and whether the display is in `quiet` hours. Each item contains `reminderId`, nullable `version`, `kind`, `title`, `dueAt`, nullable `expiresAt` and nullable `chore`. |
| `POST /:reminderId/action` | Pass the same `timeZone`, the item's observed `version`, `action` (`snooze` or `dismiss`) and a fresh lowercase UUID v4 `operationId`. Returns the accepted action, its revision and the original `snoozedUntil` (null for dismissal).                                   |

`quietExceptions` in settings contains the three booleans `event`, `departure`
and `chore`. All default to false. An older settings write may omit the field
to preserve the saved values. `quiet` remains true during the quiet interval,
even when the inbox has items. Actions on those items follow the same rule.

Each item includes `allowedDuringQuietHours`. It is also computed outside
quiet hours. A type allowance requires a quiet-hours schedule. For chores,
`appearedAt` is the start of the current appearance, including a returned
snooze. A carried undated chore keeps its initial appearance across local
midnights. For timed reminders, `appearedAt` is null. An unseen timed
reminder can wake the wall even when its lead threshold passed before the
screen dimmed. The display remembers timed reminders it has shown until
expiry. If the awake inbox could not load, the first successful covered
read may wake for an already due timed reminder once. Query `wakeOnly=true` to return
only actionable items eligible to wake the display. The browser uses this
read only while covered and visible, with reminders enabled and an enabled
type that could have a display or event exception. Checking every 20 seconds
also picks up household event flags. When none apply, the server can skip
occurrence and action queries.

The top-level `dueAt` is the reminder threshold. For events and departures,
`expiresAt` is the event start. For a chore, `chore` carries its scheduled
`day`, `partOfDay` and `dueAt`. A null day is undated. A null chore due
instant means there is no scheduled clock time, even if the reminder
appears at 9 a.m. Display these values in the inbox's effective zone.

Use the actual display zone. Ask the person at that display if needed.
The server does not store the browser clock zone. Snooze deadlines are
UTC instants with up to three fractional digits. Compare instants after
parsing them, since two timestamps may have different precision.

A conflict returns 409. Refetch and review before issuing a new write.
An exact action retry returns its saved receipt after restart, expiration
or a later action. Reusing an accepted UUID with different arguments
returns 409. The API serves reminder responses with `Cache-Control: no-store`.
