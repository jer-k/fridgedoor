# Check Google Calendar in both directions

Use the synthetic test for development. It uses the real Fridgedoor HTTP
handlers, SQLite, a fake Google service and the built Day, Week and Agenda views. It never needs
a Google account.

```sh
E2E_SUITE=calendar pnpm verify roundtrip --workers=1
```

## Optional supervised Google run

This command **creates, edits and deletes a real appointment** on a dedicated
test calendar. Use it only after approving that change. It creates one
60-minute event through Fridgedoor and changes its title and time. A browser
then drags the end handle in Day to extend the event to 90 minutes and
moves it 30 minutes later in Week. Each gesture is cancelled once before
saving. Undo restores the previous time after the move. The browser can
submit just the expected update after each review.
The runner reads the event directly from Google
after each change and checks its ID, time, title, location and description.

It then shortens the event to 45 minutes and renames it directly at Google,
refreshes Fridgedoor, checks the resolved start and end, verifies the title
and start in Agenda and removes the generated event through Fridgedoor.
The original fixture is read throughout. The command never sends an event mutation for its UID.

1. Use a private test account and an unshared secondary calendar owned by
   that account. Before each run, confirm independently in Google that the
   test account is the actual data owner and the calendar is unshared.
   The runner checks the pinned destination, secondary status and the
   [Google CalendarList](https://developers.google.com/workspace/calendar/api/v3/reference/calendarList)
   `owner` role. That role allows management and can belong to someone
   other than the data owner. Fridgedoor discards the owner email and
   does not inspect sharing permissions. Stop if either check is uncertain.
   Follow [Google setup](google-setup.md) for write consent.
   In a dedicated SQLite household, link only that calendar, turn off polling
   and stop the app. Use a link that exposes a Google link ID. Keep the
   database exclusive for the entire check. Never use a real household,
   shared server, public Preview or CI.
2. Prepare a [reviewed release archive](calendar-private-verification.md)
   with the approved full commit ID. From the extracted release install
   the pinned dependencies, build the web app and install Chromium. The
   command reads the archive marker and refuses an ordinary checkout.
   It runs the app in process without an HTTP listener or scheduled polls.
3. Outside the checkout create a private directory (0700). Place the stopped
   household's database there as `household.db`, including any required
   SQLite side files. Use an exclusive, consistent SQLite backup if copying.
   All three inputs must belong to your user and be regular files with
   mode 0600 and no other links. The database contains the refresh token.
4. Use the [pin format](calendar-private-verification.md#pin-the-job) for
   `config.json` with only the verify-google job. The loopback origin field
   is required by the shared schema and unused by this command. Confirm
   the account revision, both calendar IDs, build, time zone and original
   fixture independently. Choose a day with exactly one timed fixture
   outside 9:00–11:15 local time. That whole window must be in the past.
   Keep the calendar free of concurrent edits for the duration of the run.
5. Privately provision `write-approval.json` in that directory. Use the
   current `googleLinkId` from the reviewed calendar and the matching OAuth
   client. Keep credentials out of prompts, logs, shell history and Git.
   These are example values.

```json
{
  "action": "create-edit-delete-one-test-event",
  "linkId": "reviewed-google-link-id",
  "clientId": "example.apps.googleusercontent.com",
  "clientSecret": "example-only"
}
```

From the approved archive, with no other app process using the database, run

```sh
FRIDGEDOOR_GOOGLE_TRIAL="$HOME/private-calendar-trial" node e2e/calendar-verification/verify-google-writes.ts
```

Remove the approval file after the trial. A successful result reports
`finished` and leaves only the original fixture on that day. Both public
and private read-only verification commands keep their existing behavior.

## Interrupted or conflicting writes

If the process stops or cannot confirm a write, the next attempt stops at
`run.lock`. First confirm the previous process and outstanding requests have
settled. Inspect the dedicated calendar and the private `run.lock/request-id`.
The generated Google ID is `fd` followed by that UUID without hyphens. Its
initial title starts with `FD round trip` and the first eight UUID characters.
Never rely on title alone. Check the organizer, event ID, edit history and
other changes. If there is a competing edit or any doubt, leave the event
and lock in place for the owner. Once the owner has reconciled that exact
event, verified the original and confirmed cleanup, remove only the marker
and empty lock directory. Review the destination again before another run.
