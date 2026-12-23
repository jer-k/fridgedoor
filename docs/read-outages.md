# Read outages

Today, Calendar, Tasks, Meals and their widgets keep the last successful
result for the date, person and filters on screen when a refresh fails
temporarily. A section without saved content shows its load error.
Permanent errors show the load error even if an earlier read succeeded.
Reloading starts with an empty cache.

The page shows one notice. Its last-updated time comes from the oldest
failed read that is still on screen. The notice includes the date when
the update occurred on a different day in the household time zone.
Connection failures and timeouts say “Can’t reach the server.” An HTTP
error says “Couldn’t refresh.” Retry starts a refresh immediately.
Successful reads remove their share of the notice. Reads also retry
automatically after a transient failure.

Actions that need a current read stay disabled until it succeeds. The
app sends changes only when requested. Shared Lists keeps its own
reconnection notice.

The shell refreshes active household reads once after ten seconds of
continuous loss of the household change stream. A reconnect cancels the
pending refresh. The change stream can take 45 seconds to detect
silence. Calendar, roster, task definitions, saved task views, routine
and meal reads can take up to 30 more seconds to time out.
