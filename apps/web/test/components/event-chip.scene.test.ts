import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { EventChipExample, eventChipFixtures } from "./event-chip.cases.ts";

const chip = Locator.attr("class", "fd-event-chip");

const marker = Locator.attr("class", "fd-event-chip-marker");

const time = Locator.attr("class", "fd-event-chip-time");

it.effect("lets a native button take its full name from the event text", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(EventChipExample, eventChipFixtures.timed);

    scene.expect(HtmlLocator.role("button")).toHaveAccessibleName("Music lesson 4:30 PM");
    scene.expect(time).toHaveText("4:30 PM");
    scene.expect(marker).toHaveAttributes({ "aria-hidden": "true" });
    scene.expect(marker).toHaveStyle({ "--fd-event-chip-colour": "#6756a6" });
  }),
);

it.effect("leaves the explicit name and activation with the host button", () =>
  Effect.gen(function* () {
    const { buttonLabel, title } = eventChipFixtures.long;
    const scene = yield* HtmlScene.make(EventChipExample, eventChipFixtures.long);
    const button = HtmlLocator.role("button", { name: buttonLabel });

    scene.expect(HtmlLocator.role("button")).toHaveCount(1);
    scene.expect(chip).toHaveAttributes({ "aria-label": false, role: false, tabindex: false });
    scene.expect(Locator.text(title)).toHaveCount(1);
    scene.click(button).expect(Locator.text("Event opened")).toHaveCount(1);
  }),
);

it.effect("renders an all-day overflow entry without adding a control or a time", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(EventChipExample, eventChipFixtures.allDay);

    scene.expect(HtmlLocator.role("listitem")).toHaveText("School holiday");
    scene.expect(HtmlLocator.role("button")).toBeAbsent();
    scene.expect(time).toBeAbsent();
    scene.expect(marker).toHaveStyle({ "--fd-event-chip-colour": false });
  }),
);

it.effect("renders event copy as text and drops invalid colour declarations", () =>
  Effect.gen(function* () {
    const title = "Potluck <b>and games</b>";

    const scene = yield* HtmlScene.make(EventChipExample, {
      ...eventChipFixtures.timed,
      title,
      colour: "#fff; background: red",
    });

    scene.expect(HtmlLocator.role("button")).toHaveAccessibleName(`${title} 4:30 PM`);
    scene.expect(Locator.tag("b")).toBeAbsent();
    scene.expect(marker).toHaveAttributes({ style: false });
  }),
);

it.effect("keeps a display title for blank text and lets the host omit the marker", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(EventChipExample, {
      ...eventChipFixtures.timed,
      title: " ",
      time: " ",
      marker: false,
    });

    scene.expect(HtmlLocator.role("button")).toHaveAccessibleName("Untitled event");
    scene.expect(time).toBeAbsent();
    scene.expect(marker).toBeAbsent();
  }),
);
