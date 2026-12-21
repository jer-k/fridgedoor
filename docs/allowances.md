# Household allowances

Allowances track what the household owes and what it has already paid in
person or elsewhere. Use one household bookkeeping unit. A displayed amount
of 2.50 is stored and sent to the HTTP API and MCP tools as 250 integer
hundredths. Task stars and rewards retain their own balances.

Set a weekly rate for each member. A new rate starts next Monday in the
member's allowance schedule zone. The first positive rate saves the current
household time zone, with UTC as the fallback. Subsequent device or household
zone changes leave that schedule in its saved zone. Weeks run Monday to Sunday
and appear in review at the start of the following Monday.
The API shows the next rate’s start and first payable dates in
`weekly.nextEffectiveFrom` and `weekly.nextPayableFrom`. If the reviewed
start date rolls over before a save, read the new dates and try again. A zero rate stops creating future
weekly earnings. Each closed week keeps the rate that applied to it.

Select a bonus for a chore with named personal slots. The first eligible
done completion captures the title and amount. Each completion records its
board time zone along with the instant and slot. Older bonus entries can lack
the board zone, in which case UTC is the available display zone. Shared slots, skips and
completions made before a bonus was configured earn no bonus. Undo removes
the candidate from review. Completing the same slot again with bonuses
enabled can restore an unposted candidate at its original rate. Each member
can receive the bonus only once for that task slot. Rate changes and later
completion edits leave posted earnings intact. Newly created members and
tasks get independent identities even when their public IDs are reused.

Review and select earnings to approve. Approval posts the reviewed entries
and increases the balance owed. After paying the member outside fridgedoor,
separately confirm **Mark paid** to record the reviewed positive balance.
A correction appends the opposite amount with a reason and links to the
original entry. A corrected earning keeps its original slot claimed. A
correction can leave a negative balance, which is a credit against future
earnings. History keeps original names, chore titles, periods and amounts
even after rates, names or member IDs change.

The web app, HTTP API and MCP tools are available to anyone who can reach the
server, including people who can read and change the ledger. Use a trusted
household network for real bookkeeping and demo data for public deployments.
The app has no identities for approvers or payment accounts.

## HTTP contract

| Method and path                         | Operation                                                                                      |
| --------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `GET /api/allowances`                   | List current accounts and chore settings.                                                      |
| `GET /api/allowances/:memberId/review`  | Read the account and unposted earnings with review versions.                                   |
| `GET /api/allowance-history?memberId=…` | Read durable history for every incarnation of the optional member ID. Omit it for all members. |
| `PUT /api/allowances/:memberId/weekly`  | Save `amountMinor` with the account's `weekly.version`.                                        |
| `PUT /api/allowance-chores/:taskId`     | Save `amountMinor` with the chore's current `version`.                                         |
| `POST /api/allowance-approvals`         | Confirm `memberId` and 1–50 distinct candidate `selections` by `id` and `version`.             |
| `POST /api/allowance-payments`          | Separately confirm `memberId`, the exact positive `amountMinor` owed and `balanceVersion`.     |
| `POST /api/allowance-corrections`       | Confirm an original `entryId` and a nonempty `reason` of up to 240 characters.                 |

Each confirmed POST requires `confirmed: true` and a new lowercase UUID
`requestId`. A successful response contains the original entries and the
balance immediately after posting. On a timeout or dropped response, send
the same action with the same arguments and request ID to retrieve that
receipt. A reused request ID with different arguments, a stale review and an
already reversed entry return HTTP 409. Read the current state and confirm
the new action before submitting a new request ID.
