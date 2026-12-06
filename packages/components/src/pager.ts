import { axisSign, neighbor } from "./internal/gesture.ts";
import { PagerDef, PagerMessage, directionOf, keyboardStep, pagerBehavior } from "./pager-state.ts";
import { TrackPager } from "./track-pager.ts";

export { PagerEvents, PagerProps } from "./pager-state.ts";

const flag = (set: boolean) => (set ? "" : undefined);

/** Headless, controlled swipe paging with consumer-rendered pages and native controls. */
export const PagerNoDeps = PagerDef.make({
  ...pagerBehavior,
  parts: (p, model) => {
    const { props } = p;
    const orientation = props.orientation ?? "horizontal";
    const direction = directionOf(props, p.reads.direction?.direction);
    const sign = axisSign(orientation, direction);
    const overscan = props.overscan ?? 1;
    const first = Math.max(props.index - overscan, props.min ?? Number.MIN_SAFE_INTEGER);
    const last = Math.min(props.index + overscan, props.max ?? Number.MAX_SAFE_INTEGER);
    const atStart = neighbor(props, -1) === null;
    const atEnd = neighbor(props, 1) === null;

    const control = (part: "previous" | "next", step: -1 | 1, disabled: boolean) =>
      p.part("button", (b) =>
        b
          .attr("data-part", part)
          .attr("type", "button")
          .disabled(disabled)
          .on("click", PagerMessage.PressedControl({ step, reason: "button" })),
      );

    return {
      root: p.part(["div", "section", "article"], (b) =>
        b
          .attrs({
            role: "region",
            "aria-label": props.label,
            "aria-roledescription": props.roleDescription,
            dir: direction,
            tabindex: props.keyboard ? "0" : undefined,
            "data-part": "root",
            "data-pager-root": "",
            "data-orientation": orientation,
            "data-swiping": flag(model.motion === "swiping"),
            "data-settling": flag(model.motion === "settling"),
            "data-at-start": flag(atStart),
            "data-at-end": flag(atEnd),
            "data-jump": flag(model.jumped),
          })
          .on(
            "keydown",
            ({ key, alt, ctrl, meta, shift, editable }) => {
              if (editable || ctrl || meta || shift) return;
              const step = keyboardStep(props, direction, key, alt);

              if (step === undefined) return;

              return PagerMessage.PressedControl({ step, reason: "keyboard" });
            },
            { preventDefault: true },
          ),
      ),
      viewport: p.part(["div", "section"], (b) =>
        b
          .attrs({
            "data-part": "viewport",
            "data-pager-viewport": "",
            "data-orientation": orientation,
          })
          .onMount(
            TrackPager({
              index: props.index,
              min: props.min,
              max: props.max,
              pagesBefore: props.index - first,
              pagesAfter: last - props.index,
              orientation,
              direction,
              mouse: props.mouse ?? false,
              wheel: props.wheel ?? true,
              revision: model.revision,
            }),
          ),
      ),
      track: p.part((b) => b.attr("data-part", "track")),
      pages: Array.from({ length: last - first + 1 }, (_, slot) => {
        const index = first + slot;
        const offset = index - props.index;

        return {
          index,
          page: p.part(["div", "section", "article", "li"], (b) =>
            b

              .attrs({
                "data-part": "page",
                "data-offset": String(offset),
                "data-current": flag(offset === 0),
                "aria-hidden": offset === 0 ? undefined : "true",
                inert: flag(offset !== 0),
              })
              .style({ "--pager-page-offset": `${offset * sign * 100}%` }),
          ),
        };
      }),
      previous: control("previous", -1, atStart),
      next: control("next", 1, atEnd),
      announcedIndex: model.announced === props.index ? model.announced : null,
      announcer: p.part(["div", "p", "section", "span"], (b) =>
        b.attrs({
          "data-part": "announcer",
          role: "status",
          "aria-live": "polite",
          "aria-atomic": "true",
        }),
      ),
    };
  },
});

/** Pager with no application Layers required. */
export const Pager = PagerNoDeps;
