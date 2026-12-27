import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { OpenColorChooser } from "../../../src/components/ui/color-picker.ts";
import {
  ColorPickerExample,
  ColorPickerShowcase,
  colorPickerExamples,
} from "./color-picker.cases.ts";

const radio = (name: string) => HtmlLocator.role("radio", { name });

describe("Color picker", () => {
  it.effect("names the palette and checks an existing color without regard to hex case", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ColorPickerExample, { value: "#27634C" });

      scene
        .expectMount(OpenColorChooser({}))
        .expect(HtmlLocator.role("radiogroup", { name: "Color" }))
        .toExist()
        .expect(HtmlLocator.role("radio"))
        .toHaveCount(11)
        .expect(radio("Forest"))
        .toHaveAttributes({ "aria-checked": "true", tabindex: "0" })
        .expect(radio("Teal"))
        .toHaveAttributes({ "aria-checked": "false", tabindex: "-1" });
    }),
  );

  it.effect("includes a selected custom swatch alongside all presets", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ColorPickerExample, colorPickerExamples.custom.props);

      scene
        .expectMount(OpenColorChooser({}))
        .expect(HtmlLocator.role("radio"))
        .toHaveCount(12)
        .expect(radio("Custom color"))
        .toHaveAttributes({ "aria-checked": "true", tabindex: "0" })
        .expect(radio("Forest"))
        .toHaveAttribute("aria-checked", "false");
    }),
  );

  it.effect("disables both the palette and device chooser", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ColorPickerExample, colorPickerExamples.disabled.props);

      scene
        .expectMount(OpenColorChooser({}))
        .expect(radio("Goldenrod"))
        .toBeDisabled()
        .expect(HtmlLocator.label("Choose another color"))
        .toBeDisabled();
    }),
  );

  it.effect("shows each state in the library", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ColorPickerShowcase, {});

      const spans = Locator.tag("span");

      for (const index of [0, 1, 2]) {
        const box = Locator.make(`chooser ${index}`, (root) =>
          spans
            .all(root)
            .filter((node) => node.children?.some((child) => child.tag === "input"))
            .slice(index, index + 1),
        );

        scene.expectMount(box, OpenColorChooser({}));
      }

      scene.expect(HtmlLocator.role("radiogroup")).toHaveCount(3);
    }),
  );
});
