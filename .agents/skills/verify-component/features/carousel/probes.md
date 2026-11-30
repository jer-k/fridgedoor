# Carousel, Pager and Lightbox probe baseline

Run the device and health probes with the isolated workbench instance.

```sh
node "$verify/probe.ts" all --all-cases \
  --component CarouselExample --component CarouselInPager \
  --component PagerExample --component NestedPagerExample \
  --component LightboxExample
node "$verify/probe.ts" log-health CarouselExample/photo --gesture --role group --name Photos
```

The sweep covered 36 cases with all four probes. Axe and target checks ran
in tablet portrait. The viewport probe opened each case in tablet portrait,
tablet landscape and wall display.

| Component          | Cases | Failures | Warnings |
| ------------------ | ----: | -------: | -------: |
| CarouselExample    |    23 |        0 |        2 |
| CarouselInPager    |     1 |        0 |        0 |
| LightboxExample    |     5 |        0 |        0 |
| NestedPagerExample |     1 |        0 |        0 |
| PagerExample       |     6 |        0 |        0 |

The Canyon thumbnail in `CarouselExample/catch-settle` and
`CarouselExample/synced` warned with `target-clipped`. The clipping viewport
left 20.5% of the centred 44×44 CSS pixel square visible in each case.
`CarouselInPager/nested` passed the hit test for the outer Next page button.
`LightboxExample/portrait-and-landscape` opens with the modal dialog shown,
so its thumbnail triggers are skipped as behind a modal, and its exactly
44×44 rounded toolbar buttons pass under the border-radius rule.
Every case passed axe, log health and both horizontal-overflow checks.

The batch's `summary.json` lists the checks and their evidence paths.

For resize regressions, also check the full slide bounds in
`CarouselExample/cards` at a 520 px root width. Dunes and Glacier should
fit before Next, and Pines and Headland should fit after it. At a 350 px
root width, Next from Dunes should show Glacier. In `CarouselExample/photo`
at a 360 px browser width, Dunes should fit within the carousel root. The
root clips overflowing descendants, so the horizontal-overflow probe can
pass even when the measured viewport extends beyond it.
