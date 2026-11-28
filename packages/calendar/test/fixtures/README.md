# Synthetic calendar exports

These fixtures use made-up calendars, events, and identifiers. They model common
Google Calendar, iCloud and Outlook export structures, including provider
extensions, time-zone definitions, alarms and recurrence exceptions.

To add a real export, use a test calendar or obtain permission to share the
data. Remove names, addresses, email addresses, private URLs and tokens, then
add the file to the fixture list in [ics.test.ts](../ics.test.ts). Keep the
provider's component structure and parameters so the round-trip test exercises
the original format.
