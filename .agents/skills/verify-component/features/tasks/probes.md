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
all three sizes. The board, task editor, conflict recovery and view editor
recipes also passed. In the recovery case, editing Take out recycling saved
on the first attempt, while Bring in the mail followed the conflict and
retry recipe.

`TaskBoardExample/portrait-phone` deliberately renders a narrow board with
horizontally scrolling person columns. `target-clipped` warnings were
recorded at the edges of the Max, Sam, Rosa and Up for Grabs columns at
each size. The title and box move into view as the user scrolls the board
horizontally. These warnings need no allowlist entry.

The batch's `summary.json` records the checks and evidence paths.

## Completion boxes and task titles

The completion control is the library `Checkbox`. Its box is smaller than
its press area, so a probe of the element's own rectangle reports less than
a touch target. `e2e/web/workbench/task-card-layout.spec.ts` measures the
press area by hit testing outwards from the center of the box.

## View filter labels

Run `node "$verify/probe.ts" targets TaskViewEditor/add-view`. In
`targets.json`, the filter checkbox has a 24 × 24 `controlRect` and an
`associatedLabel` identifying the row whose rectangle supplies the nine
samples. The corner taps in the task editor browser test toggle the
checkbox from opposite edges of that row.

To exercise both forms of association in the target probe, use a 24 px
checkbox and a 160 × 45 px flex label with an 8 px gap and a 40 px body
margin. Run `targets()` against a page with each of these label arrangements.

| Markup                                                                              | Expected checkbox result                                        |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `<label><input id="test" type="checkbox"><span>Filter</span></label>`               | All nine samples hit. A touch at the last point checks the box. |
| `<input id="test" type="checkbox"><label for="test"><span>Filter</span></label>`    | All nine samples hit. A touch at the last point checks the box. |
| `<input id="test" type="checkbox"><label for="other"><span>Filter</span></label>`   | The checkbox misses eight samples.                              |
| `<label><input id="test" type="checkbox"><a href="#other">Other action</a></label>` | Samples on the link miss the checkbox.                          |

## Scoped absence

With the instance running, the first expectation must exit nonzero with
`Expected exactly one scope for dialog "Add views"`. The second must
succeed because the dialog exists and has no alert.

```sh
node "$verify/browser.ts" open TaskViewEditor/add-view --bare
node "$verify/browser.ts" expect --role alert --name '' --absent \
  --within-role dialog --within-name 'Add views'
node "$verify/browser.ts" expect --role alert --name '' --absent \
  --within-role dialog --within-name 'Add view'
```
