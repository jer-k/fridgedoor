import { it } from "@effect/vitest";
import { fromCase } from "@fridgedoor/storybook-effect-ui";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { EventCardCases, EventCardExample } from "./event-card.cases.ts";

const article = HtmlLocator.role("article");

const time = (datetime: string) =>
  Locator.and(Locator.tag("time"), Locator.attr("datetime", datetime));

it.effect("shows the occurrence in the display zone and renders imported details as text", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(EventCardExample, fromCase(EventCardCases.timed).args);

    scene
      .expect(HtmlLocator.role("heading", { name: "Library volunteer night", level: 2 }))
      .toHaveAttribute("id", "example-event-title")
      .expect(time("2026-06-12"))
      .toHaveText("Jun 12, 2026")
      .expect(time("2026-06-13T00:30:00Z"))
      .toHaveText(/5:30\s*PM/u)
      .expect(time("2026-06-13T01:45:00Z"))
      .toHaveText(/6:45\s*PM\s+GMT-7/u)
      .expect(Locator.text("Cedar Library, west entrance", { exact: true }))
      .toExist()
      .expect(Locator.text("Celia Vale", { exact: true }))
      .toHaveCount(1)
      .expect(Locator.text("CV", { exact: true }))
      .toHaveAttribute("aria-hidden", "true")
      .expect(
        Locator.text('Bring the signed form.\n<img src="https://example.invalid/notice.png">'),
      )
      .toExist()
      .expect(Locator.tag("img"))
      .toBeAbsent()
      .expect(HtmlLocator.role("link"))
      .toBeAbsent();
  }),
);

it.effect("uses the selected locale in a second display zone", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(EventCardExample, {
      ...fromCase(EventCardCases.timed).args,
      locale: "en-GB",
      timeZone: "Asia/Tokyo",
    });

    scene
      .expect(time("2026-06-13"))
      .toHaveText("13 Jun 2026")
      .expect(time("2026-06-13T00:30:00Z"))
      .toHaveText(/^0?9:30$/u);
  }),
);

it.effect("keeps calendar dates and excludes the all-day end date", () =>
  Effect.gen(function* () {
    const single = yield* HtmlScene.make(
      EventCardExample,
      fromCase(EventCardCases["all-day-single"]).args,
    );

    const range = yield* HtmlScene.make(EventCardExample, fromCase(EventCardCases["all-day"]).args);

    single.expect(Locator.text("Jun 12, 2026", { exact: true })).toExist();
    range
      .expect(Locator.text("All day", { exact: true }))
      .toExist()
      .expect(article)
      .toHaveText(/Jun 12\s*–\s*14, 2026/u);
  }),
);

it.effect("shows the full local date at both ends of an overnight event", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(EventCardExample, fromCase(EventCardCases.overnight).args);

    scene
      .expect(time("2026-12-31T23:00:00Z"))
      .toHaveText(/Dec 31, 2026.*11:00\s*PM/u)
      .expect(time("2027-01-01T02:00:00Z"))
      .toHaveText(/Jan 1, 2027.*2:00\s*AM/u);
  }),
);

it.effect("distinguishes identical clocks on either side of a fall-back transition", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(
      EventCardExample,
      fromCase(EventCardCases["clock-change"]).args,
    );

    scene
      .expect(time("2026-11-01T08:30:00Z"))
      .toHaveText(/1:30\s*AM\s+GMT-7/u)
      .expect(time("2026-11-01T09:30:00Z"))
      .toHaveText(/1:30\s*AM\s+GMT-8/u);
  }),
);

it.effect("shows a zero-length event once and skips blank details", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(
      EventCardExample,
      fromCase(EventCardCases["single-instant"]).args,
    );

    const instant = time("2026-11-01T09:30:00Z");

    scene
      .expect(HtmlLocator.role("heading", { name: "Untitled event", level: 2 }))
      .toExist()
      .expect(instant)
      .toHaveCount(1)
      .expect(instant)
      .toHaveText(/1:30\s*AM\s+GMT-8/u)
      .expect(Locator.inside(article, Locator.tag("p")))
      .toHaveCount(1);
  }),
);
