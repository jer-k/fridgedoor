import { Effect, Stream } from "effect";
import { Mount, type View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { RadioGroup } from "effect/ui/kit";
import { Field } from "./field.ts";
import { IconButton } from "./icon-button.ts";
import { Icon } from "./icon.ts";
import { check } from "./icons/check.ts";
import { plus } from "./icons/plus.ts";

const palette = [
  { label: "Forest", value: "#27634c" },
  { label: "Ocean", value: "#3979a8" },
  { label: "Plum", value: "#76508e" },
  { label: "Clay", value: "#ba5c46" },
  { label: "Goldenrod", value: "#d7a235" },
  { label: "Mint", value: "#8acfb2" },
  { label: "Teal", value: "#2f8f8b" },
  { label: "Rose", value: "#c2557b" },
  { label: "Orange", value: "#d97a3a" },
  { label: "Brown", value: "#85583d" },
  { label: "Slate", value: "#5f6b76" },
];

const target =
  "relative m-0 box-border grid size-target shrink-0 place-items-center rounded-full font-sans text-body text-ink touch-manipulation tap-transparent";

const swatch =
  "appearance-none border-2 border-solid bg-transparent p-1 outline-0 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** A controlled color field. Keep the stored string until the user picks a new color. */
export interface ColorPickerOptions<M> {
  readonly key: string;
  readonly value: string;
  readonly onSelect: (value: string) => M;
  readonly disabled?: boolean | undefined;
}

/** Expand short hex for the browser's native color input without changing the saved value. */
function nativeColor(value: string) {
  const hex = value.trim().toLowerCase();

  if (/^#[\da-f]{3}$/u.test(hex)) return hex.replace(/[\da-f]/gu, (digit) => digit + digit);

  return /^#[\da-f]{6}$/u.test(hex) ? hex : undefined;
}

/** When no custom swatch is drawn, wrap the chooser as if both targets were present. */
const chooserWithRoom = "max-w-full gap-2 after:w-target";

/** WebKit skips native color inputs when tabbing. Keep the trigger a real button. */
export const OpenColorChooser = Mount.makeStream("OpenColorChooser", {}, (root: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const open = () => root.querySelector("input")?.click();
        const button = root.querySelector("button");

        button?.addEventListener("click", open);

        return () => button?.removeEventListener("click", open);
      }),
      (remove) => Effect.sync(remove),
    ),
  ),
);

/** Named color swatches with a single Tab stop and arrow navigation, plus a native chooser. */
export const ColorPicker = <M>(h: Html.H<M>, options: ColorPickerOptions<M>): View.Node<M> => {
  const { value, onSelect } = options;
  const hex = nativeColor(value);
  const selected = palette.find((color) => color.value === hex);
  const items = selected === undefined ? [...palette, { label: "Custom color", value }] : palette;
  const current = selected?.value ?? value;

  return Field(h, {
    key: options.key,
    label: "Color",
    kind: "group",
    disabled: options.disabled,
    control: (field) =>
      h.div.class("m-0 flex min-w-0 flex-wrap gap-2", field.disabled && "opacity-50").children(
        RadioGroup(h, {
          props: { items, value: current, disabled: field.disabled },
          onEmit: { Picked: (event) => onSelect(event.value) },
          view: (group) =>
            group.root(field.group(h.div.class("contents"))).children(
              items.map((item) => {
                const checked = item.value === current;

                const button = h.button
                  .class(
                    target,
                    swatch,
                    checked ? "border-ink" : "border-transparent",
                    !field.disabled && "cursor-pointer",
                  )
                  .attr("aria-label", item.label);

                return group
                  .radio({ element: field.part(button), value: item.value })
                  .key(item.value)
                  .children(
                    h.span
                      .class(
                        "grid size-full grid-cols-1 grid-rows-1 place-items-center rounded-full bg-accent forced-color-adjust-none",
                      )
                      .style({ backgroundColor: item.value })
                      .children(
                        checked &&
                          h.span
                            .class(
                              "grid size-2/3 grid-cols-1 grid-rows-1 place-items-center rounded-full bg-surface text-caption text-ink",
                            )
                            .children(Icon(h, { icon: check, size: 0.9 })),
                      ),
                  );
              }),
            ),
        }),
        h.span
          .class("inline-flex", selected !== undefined && chooserWithRoom)
          .onMount(OpenColorChooser())
          .children(
            IconButton(h, { icon: plus, label: "Choose another color", disabled: field.disabled }),
            field
              .part(h.input)
              .attrs({ type: "color", hidden: "" })
              .value(hex ?? "#000000")
              .on("change", ({ value }) => onSelect(value)),
          ),
      ),
  });
};
