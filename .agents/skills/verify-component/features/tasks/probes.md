# Task Workbench probe baseline

Run all three sweeps with the isolated Workbench instance. Each sweep runs
axe, target hit tests and log health at the named size. The viewport probe
also opens each case at all three sizes to check document and case-root
horizontal overflow.

```sh
verify=.agents/skills/verify-component/scripts
node "$verify/instance.ts" launch
node "$verify/instance.ts" doctor
for size in 'tablet portrait' 'tablet landscape' 'wall display'; do
  node "$verify/probe.ts" all --all-cases --viewport "$size" \
    --component TaskBoardExample --component TaskEditor --component TaskViewEditor
done
node "$verify/browser.ts" close
node "$verify/instance.ts" stop
ss -H -ltnp 'sport = :5180 or sport = :4776'
```

| Component        | Cases | Failures | Portrait warnings | Landscape warnings | Wall warnings |
| ---------------- | ----: | -------: | ----------------: | -----------------: | ------------: |
| TaskBoardExample |    11 |        0 |                 8 |                  8 |             8 |
| TaskEditor       |     3 |        0 |                 0 |                  0 |             0 |
| TaskViewEditor   |     2 |        0 |                 0 |                  0 |             0 |

Every case passed axe, log health and both horizontal-overflow checks at
all three sizes. The editable and recovery cases start with their editors closed.
Use the task recipes to inspect the modal and pending states after input.

`TaskBoardExample/portrait-phone` deliberately renders a narrow board with
horizontally scrolling person columns. `target-clipped` warnings were
recorded at the edges of the Max, Sam, Rosa and Up for Grabs columns at
each size. The title and ring move into view as the user scrolls the board
horizontally. These warnings need no allowlist entry.

The batch's `summary.json` records the checks and evidence paths.
