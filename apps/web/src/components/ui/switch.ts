import { Effect, Stream } from "effect";
import { Mount, View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Switch as KitSwitch } from "effect/ui/kit";
import type { FieldControl } from "./field.ts";

/**
 * What a switch shows and does. There is no label, size or style option:
 * `Field` names it, and density tokens size it.
 */
export type SwitchOptions<M> = {
  /** What a `Field` of `kind: "switch"` hands to `control`. */
  readonly field: FieldControl;
  /** Whether the setting is on. The caller owns it. */
  readonly checked: boolean;
  /**
   * Maps a press to a message with the value it asks for. The switch moves only
   * when `checked` does, so keep `checked` to refuse.
   */
  readonly onToggle: (checked: boolean) => NoInfer<M>;
};

/**
 * Lets the track and thumb move for a press made here by pointer or touch. A
 * keyboard press, and a `checked` that changes on its own, such as from another
 * device, show at once. A scene test acknowledges it with
 * `expectMount(SlideOnPress({}))`.
 */
export const SlideOnPress = Mount.makeStream("SlideOnPress", {}, (button: HTMLButtonElement) =>
  Stream.callback<never>(() => {
    const view = button.ownerDocument.defaultView;
    let keyed = false;
    let frame = 0;

    const still = () => button.removeAttribute("data-slide");

    const pressedKey = (event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") keyed = true;
    };

    const left = () => {
      keyed = false;
    };

    const settled = () => {
      const moving = button
        .getAnimations({ subtree: true })
        .some((animation) => animation.playState === "running");

      if (!moving) still();
    };

    const clicked = () => {
      view?.cancelAnimationFrame(frame);

      if (keyed) {
        keyed = false;
        still();

        return;
      }

      button.setAttribute("data-slide", "");

      frame =
        view?.requestAnimationFrame(() => {
          frame = view.requestAnimationFrame(settled);
        }) ?? 0;
    };

    return Effect.acquireRelease(
      Effect.sync(() => {
        button.addEventListener("keydown", pressedKey);
        button.addEventListener("blur", left);
        button.addEventListener("click", clicked);
        button.addEventListener("transitionend", settled);
      }),
      () =>
        Effect.sync(() => {
          view?.cancelAnimationFrame(frame);
          button.removeEventListener("keydown", pressedKey);
          button.removeEventListener("blur", left);
          button.removeEventListener("click", clicked);
          button.removeEventListener("transitionend", settled);
        }),
    );
  }),
);

const track =
  "group relative m-0 box-border flex h-7 w-12 shrink-0 items-center rounded-pill border border-solid p-0 appearance-none touch-manipulation select-none tap-transparent data-slide:transition-colors data-slide:duration-press data-slide:ease-out aria-invalid:border-danger focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

const slider =
  "pointer-events-none ms-0.5 block size-5.5 motion-safe:group-data-slide:transition-transform motion-safe:group-data-slide:duration-press motion-safe:group-data-slide:ease-out";

const knob =
  "box-border block size-full rounded-pill border-2 border-solid border-transparent group-data-slide:transition-colors group-data-slide:duration-press group-data-slide:ease-out";

/**
 * An on or off setting that applies at once, such as "Remind me". Something
 * that is ticked and then saved is a checkbox instead.
 *
 * It only comes from a `Field` of `kind: "switch"`, which draws the label, hint
 * and error and makes the label toggle it:
 *
 * ```ts
 * Field(h, {
 *   key: "remind",
 *   label: "Remind me",
 *   kind: "switch",
 *   control: (field) => Switch(h, { field, checked, onToggle }),
 * });
 * ```
 */
export const Switch = <M>(h: Html.H<M>, options: SwitchOptions<M>): View.Element<M> => {
  const { checked, field, onToggle } = options;

  return KitSwitch(h, {
    props: { checked, disabled: field.disabled },
    onToggle: (event) => onToggle(event.checked),
    view: (parts) => {
      const button = h.button
        .class(track)
        .class(checked ? "border-accent bg-accent" : "border-control bg-transparent")
        .class(field.disabled ? "cursor-default opacity-50" : "cursor-pointer")
        .onMount(SlideOnPress());

      const thumb = parts.thumb(h.span.class(knob).class(checked ? "bg-on-accent" : "bg-control"));

      return View.build(parts.root(field.part(button)), [
        h.span
          .class(slider)
          .class(checked ? "translate-x-5 rtl:-translate-x-5" : "translate-x-0")
          .children(thumb),
      ]);
    },
  });
};
