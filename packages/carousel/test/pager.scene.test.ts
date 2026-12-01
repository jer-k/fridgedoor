import { Html } from "@effect/ui/html";
import { HtmlScene } from "@effect/ui/html/testing";
import { Locator } from "@effect/ui/testing";
import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { PagerMarkup, dayProps } from "./pager.cases.ts";
import { PagerEvents, PagerNoDeps } from "../src/pager.ts";
import { TrackPager } from "../src/track-pager.ts";

const options = {
  elements: Html.vocabulary,
  view: (pager: Parameters<typeof PagerMarkup>[1], h: Html.Tags<never>) => PagerMarkup(h, pager),
};

const part = (name: string) => Locator.attr("data-part", name);

describe("Pager parts", () => {
  it.effect("renders all parts and only exposes the current page to assistive technology", () =>
    Effect.gen(function* () {
      const props = { ...dayProps, index: -1, direction: "rtl" as const, mouse: true };
      const s = yield* HtmlScene.make(PagerNoDeps, props, options);
      s.expectMount(
        TrackPager({
          index: -1,
          min: undefined,
          max: undefined,
          pagesBefore: 1,
          pagesAfter: 1,
          orientation: "horizontal",
          direction: "rtl",
          mouse: true,
          wheel: true,
          revision: 0,
        }),
      );
      s.expect(part("root")).toHaveAttributes({
        role: "region",
        "aria-label": "Day calendar",
        "aria-roledescription": "pager",
        dir: "rtl",
        "data-orientation": "horizontal",
        "data-swiping": false,
        "data-settling": false,
        "data-at-start": false,
        "data-at-end": false,
        "data-jump": false,
      });
      s.expect(part("viewport")).toHaveCount(1);
      s.expect(part("track")).toHaveCount(1);
      s.expect(part("previous")).toHaveAttributes({ type: "button", disabled: false });
      s.expect(part("next")).toHaveAttributes({ type: "button", disabled: false });
      s.expect(part("page")).toHaveCount(3);
      s.expect(Locator.attr("data-offset", "-1")).toHaveAttributes({
        inert: "",
        "aria-hidden": "true",
        "data-current": false,
      });
      s.expect(Locator.attr("data-offset", "0")).toHaveAttributes({
        inert: false,
        "aria-hidden": false,
        "data-current": "",
      });
      s.expect(Locator.attr("data-offset", "1")).toHaveAttributes({
        inert: "",
        "aria-hidden": "true",
      });
      s.expect(part("announcer")).toHaveAttributes({
        role: "status",
        "aria-live": "polite",
        "aria-atomic": "true",
      });
      s.expect(part("announcer")).toHaveText("");
    }),
  );

  it.effect("exposes bound flags and maps opt-in RTL keyboard navigation", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(
        PagerNoDeps,
        { ...dayProps, min: 0, max: 4, direction: "rtl" },
        options,
      );

      s.expectMount(
        TrackPager({
          index: 0,
          min: 0,
          max: 4,
          pagesBefore: 0,
          pagesAfter: 1,
          orientation: "horizontal",
          direction: "rtl",
          mouse: false,
          wheel: true,
          revision: 0,
        }),
      );
      s.expect(part("root")).toHaveAttributes({ "data-at-start": "", "data-at-end": false });
      s.expect(part("previous")).toHaveAttributes({ disabled: "" });
      s.expect(part("page")).toHaveCount(2);
      s.keydown(part("root"), "ArrowLeft", { alt: true })
        .emitted(PagerEvents.RequestedPage({ index: 1, reason: "keyboard" }))
        .expectMount(
          TrackPager({
            index: 0,
            min: 0,
            max: 4,
            pagesBefore: 0,
            pagesAfter: 1,
            orientation: "horizontal",
            direction: "rtl",
            mouse: false,
            wheel: true,
            revision: 1,
          }),
        );
    }),
  );
});
