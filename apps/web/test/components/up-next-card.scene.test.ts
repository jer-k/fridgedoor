import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { UpNextCardExample, upcomingCard } from "./up-next-card.cases.ts";

const text = (label: string) => Locator.text(label, { exact: true });

it.effect("shows the upcoming appointment with its resolved start and details", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(UpNextCardExample, upcomingCard);

    scene.expect(Locator.tag("h2")).toHaveText("Morning at the garden");
    scene.expect(text("Up next")).toExist();
    scene.expect(text("In 18 min")).toExist();
    scene.expect(Locator.attr("datetime", "2026-10-18T16:30:00Z")).toHaveText(/^9:30\s+AM$/u);
    scene.expect(text("Duration 45 min")).toExist();
    scene.expect(text("West entrance, Cedar Grove")).toExist();
    scene.expect(text("Calendar owner:")).toExist();
    scene.expect(text("Robin Chen")).toExist();
    const avatar = Locator.className("fd-ui-avatar");
    scene.expect(avatar).toHaveText("RC");
    scene.expect(avatar).toHaveAttributes({ "aria-hidden": "true" });
    scene.expect(Locator.attr("aria-live")).toHaveCount(0);
    scene.expect(Locator.attr("role", "status")).toHaveCount(0);
    scene.expect(Locator.tag("button")).toHaveCount(0);
  }),
);

it.effect("uses the parent clock at the start and end boundaries", () =>
  Effect.gen(function* () {
    const resumed = yield* HtmlScene.make(UpNextCardExample, {
      ...upcomingCard,
      minutesFromStart: -18.5,
    });

    resumed.expect(text("In 19 min")).toExist();

    const near = yield* HtmlScene.make(UpNextCardExample, {
      ...upcomingCard,
      minutesFromStart: -0.5,
    });

    near.expect(text("In under a minute")).toExist();

    const started = yield* HtmlScene.make(UpNextCardExample, {
      ...upcomingCard,
      minutesFromStart: 0,
    });

    started.expect(text("Happening now")).toExist();
    started.expect(Locator.attr("datetime", "2026-10-18T17:15:00Z")).toHaveText(/^10:15\s+AM$/u);
    started.expect(text("Duration 45 min")).toExist();

    const ended = yield* HtmlScene.make(UpNextCardExample, {
      ...upcomingCard,
      minutesFromStart: 45,
    });

    ended.expect(text("Ended")).toExist();
    ended.expect(text("Happening now")).toHaveCount(0);
    ended.expect(Locator.attr("datetime", "2026-10-18T17:15:00Z")).toHaveCount(0);
  }),
);

it.effect("formats an overnight end date and omits unavailable details", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(UpNextCardExample, {
      ...upcomingCard,
      event: "overnight",
      locale: "en-GB",
      minutesFromStart: 5,
      showOwner: false,
    });

    scene.expect(text("Happening now")).toExist();
    scene.expect(Locator.attr("datetime", "2026-10-19T06:45:00Z")).toHaveText("23:45");
    scene
      .expect(Locator.attr("datetime", "2026-10-19T08:15:00Z"))
      .toHaveText(/^19 Oct.*\b0?1:15$/u);
    scene.expect(text("Duration 1 hr 30 mins")).toExist();
    scene.expect(Locator.tag("bdi")).toHaveCount(0);
  }),
);

it.effect("distinguishes the start and end offsets across the fall clock change", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(UpNextCardExample, {
      ...upcomingCard,
      event: "fall-back",
      minutesFromStart: 15,
    });

    scene.expect(text("Happening now")).toExist();
    scene
      .expect(Locator.attr("datetime", "2026-11-01T08:50:00Z"))
      .toHaveText(/^1:50\s+AM\s+GMT-7$/u);
    scene
      .expect(Locator.attr("datetime", "2026-11-01T09:10:00Z"))
      .toHaveText(/^1:10\s+AM\s+GMT-8$/u);
    scene.expect(text("Duration 20 min")).toExist();
  }),
);

it.effect("uses the display zone and shows a point event without an invented duration", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(UpNextCardExample, {
      ...upcomingCard,
      event: "instant",
      minutesFromStart: 0,
      locale: "en-GB",
      timeZone: "UTC",
    });

    scene.expect(text("Starting now")).toExist();
    scene.expect(Locator.tag("time")).toHaveCount(1);
    scene.expect(Locator.attr("datetime", "2026-10-18T16:30:00Z")).toHaveText("16:30");
    scene.expect(Locator.text("Duration")).toBeAbsent();
  }),
);
