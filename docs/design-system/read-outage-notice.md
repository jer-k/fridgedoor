# Read Outage Notice

Tell people how current the page is when a refresh fails and the last
successful result is still useful.

## When to use

Today can keep showing tonight’s dinner while the server is unreachable.
Choose **Retry and recovery** and press **Try again** twice. The first
refresh fails. The second clears the notice and leaves dinner in place.

## When to avoid

If there’s no saved result for the current date, person or filters, show
an [Alert](alert.md) where the content belongs. Use an Alert for a failed
save too. Retrying a refresh only reads data.

## Anatomy and spacing

The app shell shows one notice above the page. Report affected reads from
each section so the shell can combine them. The notice uses a tinted
surface, a 1px border and the control radius. It has 4px of vertical
padding. Side padding and the gap below are 12px on phones and tablets
and 16px at wall density. Leave 8px between the message and **Try again**.
The button wraps to the right below the message when space runs out.

## Variants and states

- **Connection lost** shows when the oldest piece of saved content
  last refreshed successfully. Include the date for a previous day in the household time zone.
- **Couldn’t refresh** means at least one failed read was a server error.
  Explain when some actions need fresh data. Keep other actions available.
- **Up to date** leaves no visible notice or empty space.

## Interaction and accessibility

Keep the status region mounted so updates can be announced without moving
focus. **Try again** starts a refresh immediately. When the button disappears
while it has keyboard focus, return focus to the page’s main content.
The example uses the **Tonight** heading as its focus destination.

[Implementation](../../apps/web/src/components/read-outage-notice.ts) · [Cases](../../apps/web/test/components/read-outage-notice.cases.ts) · [Foundations](foundations.md)
