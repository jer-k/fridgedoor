# Member rewards

Households can name rewards and price them in whole stars. Each current
member can set one optional goal. Reaching a goal only updates progress.
Spend stars through a separate confirmation that names the member, the
reward and its current cost.

## Stars and spending

- **Earned** counts live, explicitly starred personal completions. Completing
  a chore, skipping it or completing a shared slot awards no stars on its own.
- **Spent** sums committed receipts for the current member incarnation.
- **Available** is earned minus spent, with a minimum of zero.
- **Shortfall** is spent minus earned, with a minimum of zero. Future credits
  cover the shortfall before they become available.

Removing a star, undoing a completion, deleting a chore or changing a chore
assignment follows the existing [recognition rules](task-recognition.md).
Spending never blocks any of those actions. A member keeps their balance and
goal through a rename. Deleting a member ends that account, and a new member
created with the same ID starts with a fresh account. Receipts retain the
original member and reward names, IDs and price. History can include receipts
for a deleted member, or multiple incarnations of the same member ID.

Archiving permanently retires a reward and reserves its ID. Archived rewards
stay visible in the catalog, along with any existing goals that point to
them. Members can clear the goal or choose an active reward. A price change
updates the progress of existing goals. A goal's `starsToGo` includes any
shortfall that must be covered before that reward is affordable. Spending
leaves the selected goal in place.

## Upgrade

Apply migration 28 for household time zones before migration 29. Migration 29
creates a reward account for every existing member. Upgrade all writers
together. Older servers cannot maintain accounts or invalidate balance reviews,
so mixed-version writes and rollback to an older writer are unsupported.

## HTTP API

These household endpoints are unauthenticated. Confirmation protects against
accidental spending and stale state. Anyone with access to the server can
submit a confirmation.

| Method and route                         | Input and result                                                                                                                                                                                    |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/rewards`                       | All rewards with `id`, `name`, `starCost`, `archived` and `version`.                                                                                                                                |
| `POST /api/rewards`                      | `{ id, name, starCost }`. Returns the new reward with HTTP 201. Choose a fresh ID.                                                                                                                  |
| `PUT /api/rewards/:rewardId`             | `{ name, starCost, version }`. Returns the edited active reward with a new version.                                                                                                                 |
| `PUT /api/rewards/:rewardId/archive`     | `{ version }`. Returns the archived reward with a new version.                                                                                                                                      |
| `GET /api/member-rewards/:memberId`      | Current `memberId`, `memberName`, `memberIncarnation`, `balance`, `goal` and `goalVersion`. Balance contains the four totals and its review `version`. A selected goal has `{ reward, starsToGo }`. |
| `PUT /api/member-rewards/:memberId/goal` | `{ goalVersion, reward: { id, version } }` or `{ goalVersion, reward: null }`. Returns the current account.                                                                                         |
| `GET /api/reward-redemptions`            | Receipts newest first. Optional `memberId` matches all incarnations for that ID.                                                                                                                    |
| `POST /api/reward-redemptions`           | `{ requestId, memberId, rewardId, rewardVersion, balanceVersion, confirmed: true }`. Returns the durable receipt.                                                                                   |

Names must contain 1 to 120 characters with no leading or trailing
whitespace. New and edited costs must be whole numbers from 1 to 999.
Older rewards keep their original prices until edited. The limit does not
change receipts, balances or the ability to redeem or archive an older reward.
Catalog edits, archiving and goal changes use the versions from their
corresponding reads. Reusing an existing catalog ID or editing a stale
version returns `Conflict`.

Read the active reward and the selected member's available balance, then
present the member, reward and cost for confirmation. Generate a new
household-wide lowercase UUID for `requestId` and send the exact reviewed versions.
A new request with changed versions or an unavailable reward or member
returns HTTP 409 `RewardReviewChanged`. This includes changes to which
stars count, even if the total is the same. Refresh and get a fresh
confirmation. A matching review with too few stars returns HTTP 409
`InsufficientRewardStars`, including `available` and `starCost`.

Retry an unknown outcome with the same UUID and every original argument.
A committed retry returns the original receipt even after server restart,
changes to the catalog or balance, and member deletion. The receipt contains
`requestId`, `memberId`, `memberName`, `memberIncarnation`, `rewardId`,
`rewardName`, `starCost`, `redeemedAt` (an instant), and the balance
immediately after the purchase. Different arguments with a committed UUID
return HTTP 409 `Conflict`. Read the account again for the latest balance
after replaying a receipt.
