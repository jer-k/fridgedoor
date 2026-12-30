# Member rewards

## My routine and Today

Open **My routine** in Tasks and choose a person to see their available
stars, reward goal and any shortfall. **Show** in Rewards progress lists active
rewards and their current prices. An archived goal stays visible and is
marked unavailable. If the routine is open while a person reaches their
current goal, the star animates once and the goal is announced. With reduced
motion, the star stays still. A goal that is already reached on opening or
reconnecting shows its reached status.

On Today, enable **Rewards progress** in **Customize Today** and select one
person in the Today filter. The widget starts hidden on every display,
including displays with an existing layout. The widget shows the selected
person’s balance and goal status. Both views load current progress from the
server and hide the numbers when they cannot confirm them.

While a refresh is in progress, the balance and open catalog stay on screen,
and the latest stars and prices replace them in place. A refresh that takes
more than a second hides them behind **Checking your stars…** or **Loading
rewards…**, in the same space, until it finishes. A celebration can finish
during that refresh. Routine steps can finish saving while rewards update.
If a read fails, use **Refresh rewards** for the balance or **Retry rewards
catalog** for the open catalog.

## Settings

Open **Manage rewards** under **Member rewards**, just below **Household
stars**. Award or remove stars through the existing **Review stars** panel.

- Use **Member** to see that person’s earned, spent, available and shortfall
  totals. Available stars are the ones they can spend. If spent stars exceed
  earned stars, future stars first cover the shortfall.
- Pick a **Reward goal** and choose **Set goal**, or use **Clear goal**.
  Reaching a goal leaves the stars available until someone confirms a
  redemption. An archived goal stays visible until it is changed or cleared.
  If the goal or selected reward changes while you edit, choose **Discard
  goal change**, then review the latest details.
- Use **Add reward**, **Edit reward** or **Archive reward** in **Reward
  catalog**. Prices range from 1 to 999 whole stars. When editing an older reward
  above the limit, enter a new price before saving. If the reward changes while you edit it,
  **Use latest version** keeps your entered name and cost for another review.
  Archiving keeps the reward visible in the catalog and in past receipts.
- Choose **Review redemption** to check the member, reward and cost. Choose
  **Spend stars** in the separate confirmation to commit. If those details
  change, close the review and check them again. A celebration appears when
  the server confirms the receipt. It is static with reduced motion enabled.
- **Redemption history** keeps the names and prices recorded at purchase.
  It identifies archived rewards, former members and prior memberships.
  Receipt times use the time zone supplied by Settings.

If the connection drops during spending, use **Retry redemption**, or
choose **Retry later** to close the dialog. **Resume redemption** in
**Member rewards** reopens the original request, even with the rewards
panel collapsed. New redemptions are paused until this request is resolved.
Retrying resends the original confirmation and spends the stars if the
first request never reached the server. The same request ID and reviewed
versions return the original receipt if the stars were already spent.

The same tab can recover a pending request after leaving Settings or
reloading when session storage is available. If your browser blocks session
storage, resolve the request before leaving Settings. If you have already
left, check redemption history before starting a new request.

See [Member rewards API and spending rules](rewards.md).
