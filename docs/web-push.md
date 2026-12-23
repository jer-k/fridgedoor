# Web Push for a paired browser

Use Web Push to receive [reminders](reminders.md) while Fridgedoor is closed.
A notification says a chore is due, a calendar reminder is ready, or there
are reminders to check. Names, titles, due times and links stay out of the
payload. Tapping opens Tasks, Calendar or Today on the same Fridgedoor server.

## Set up the server

Use a private Node or Docker installation with [household administration](admin.md)
enabled, a trusted HTTPS origin and a running server. Keep household access
private. The server only needs outbound HTTPS to the browser push services.
The device needs access to the household network to open Fridgedoor.
Push is disabled by default and unavailable on Workers, public Previews and
demo households.

1. Generate one VAPID key pair for the installation from the repository root
   with `pnpm --filter @fridgedoor/server exec web-push generate-vapid-keys --json`.
   Keep the output secret.
2. Set `FRIDGEDOOR_VAPID_PRIVATE_KEY` to the generated `privateKey` and
   `FRIDGEDOOR_VAPID_SUBJECT` to a contact such as `mailto:operator@example.org`
   in the server environment. Docker Compose forwards both settings. The
   server derives the public key. Keep the same key across restarts.
3. Restart the server. Missing half of the configuration or an invalid key
   prevents startup. To pause delivery, unset both and restart. To rotate
   the key, replace it and reconnect each browser.

Keep the database and its backups private. They contain subscription URLs
and key material in plain text. The VAPID private key stays on the server.
The Node sender uses the web-push library for encryption and delivery to
Google FCM, Mozilla or Apple Web Push. Other endpoint hosts are rejected.

## Turn on one device

1. On an iPhone or iPad, [add Fridgedoor to the Home Screen](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)
   and open it there before pairing. Use the browser profile that should
   receive notifications.
2. [Pair this display](display-pairing.md). In **Settings → Display pairing**,
   choose **Turn on notifications** and allow notifications when prompted.
3. Choose **Send a test**. Tests work even when reminders are off and are
   limited to one per minute per link. Acceptance by the push service does
   not guarantee delivery. Check device notification settings and Focus modes
   if the test never appears.
4. Enable **Settings → Reminders** on that device. Choose the categories,
   lead time and quiet hours. Each paired browser opts in independently.

If permission was denied, allow notifications in the browser or operating
system and choose **Check again**. Reopen Settings after a time zone change
to update the device fallback. A saved household time zone takes precedence.
Choose **Turn off notifications** to stop push without changing the inbox.
Unlinking removes the saved subscription and delivery history. Messages
already handed to the push service can still arrive.

## How delivery works

The server checks roughly every 30 seconds, using the same due items as the
inbox, including quiet-hour exceptions, dismissals and snoozes. Multiple new
items in one check produce a single notification. A snooze can notify again
when due. A notification never completes or dismisses anything. As with the
inbox, trusted household clients can change reminder settings.

The server claims each reminder and action version before sending, retries
failed sends at most twice at least a minute apart while still due, and keeps
delivery records for 90 days. A crash or lost response can cause a repeat.
Push services may retain messages for up to a minute, shortened to the
nearest item expiry. A 404 or 410 retires the subscription. Open Settings
to reconnect. Keep the server running, since short windows can be missed
during downtime.

## Browser API

All four operations are same-origin POSTs under `/api/web-push/`. Send
`X-Fridgedoor-Admin: 1` and a JSON body containing `id`, `linkId` and the
browser's secret pairing `token`. These credential operations are excluded
from MCP. Never log request bodies or put subscription data in URLs.

| Operation   | Additional input                                                                                                              | Result                                                                                                               |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `status`    | Browser `timeZone`                                                                                                            | Updates the fallback zone and returns `publicKey`, `revision` and `active`. A null public key means delivery is off. |
| `subscribe` | `timeZone`, current `publicKey`, reviewed `revision` (null on first use), `subscription` with `endpoint`, `p256dh` and `auth` | Active status with a fresh revision.                                                                                 |
| `disable`   | Current `revision`                                                                                                            | Inactive status with a null revision.                                                                                |
| `test`      | Current `revision`                                                                                                            | `result` is `accepted`, `limited`, `expired` or `failed`.                                                            |

After a conflict or a lost reply, read status again before retrying. An old
pairing proof cannot manage a replacement link.
