# Carousel and Pager probe baseline

Run the device and health probes with the isolated workbench instance.

```sh
node "$verify/probe.ts" all --all-cases \
  --component CarouselExample --component CarouselInPager \
  --component PagerExample --component NestedPagerExample
node "$verify/probe.ts" log-health CarouselExample/photo --gesture --role group --name Photos
```

The sweep covered 23 cases with all four probes. Axe and target checks ran
in tablet portrait. The viewport probe opened each case in tablet portrait,
tablet landscape and wall display.

| Component          | Cases | Failures | Warnings |
| ------------------ | ----: | -------: | -------: |
| CarouselExample    |    15 |        0 |        2 |
| CarouselInPager    |     1 |        0 |        0 |
| NestedPagerExample |     1 |        0 |        0 |
| PagerExample       |     6 |        0 |        0 |

The Canyon thumbnail in `CarouselExample/catch-settle` and
`CarouselExample/synced` warned with `target-clipped`. The clipping viewport
left 20.5% of the centred 44×44 CSS pixel square visible in each case.
`CarouselInPager/nested` passed the hit test for the outer Next page button.
Every case passed axe, log health and both horizontal-overflow checks.

The batch's `summary.json` lists the checks and their evidence paths.
