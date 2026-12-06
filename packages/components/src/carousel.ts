import {
  CarouselDef,
  CarouselMessage,
  carouselBehavior,
  followsHeight,
  selectedIndex,
  stopsOf,
} from "./carousel-state.ts";
import { TrackCarousel } from "./track-carousel.ts";

export { CarouselEvents, CarouselProps, RotationHold } from "./carousel-state.ts";

const flag = (set: boolean) => (set ? "" : undefined);

/** Headless controlled carousel with measured slide stops and native controls. */
export const CarouselNoDeps = CarouselDef.make({
  ...carouselBehavior,
  parts: (p, model) => {
    const { props } = p;
    const direction = props.direction ?? p.reads.direction?.direction ?? "ltr";
    const orientation = props.orientation ?? "horizontal";
    const transition = props.transition ?? "slide";
    const playing = props.playing === true && !model.rotationBlocked;
    const index = selectedIndex(props);
    const { stops, bySlide, loop } = stopsOf(props, model);
    const slot = bySlide[index] ?? 0;
    const visible = new Set(transition === "fade" ? [index] : (model.visible ?? [index]));
    const anchors = new Set(visible);
    anchors.add(index);

    if (transition === "fade") {
      for (const outgoing of model.visible ?? []) anchors.add(outgoing);
    }

    const near = new Set(anchors);

    const preload = Math.min(props.preload ?? 1, props.slides.length);

    for (const shown of anchors) {
      for (let offset = -preload; offset <= preload; offset++) {
        const candidate = shown + offset;
        const length = props.slides.length;
        near.add(loop && length > 0 ? ((candidate % length) + length) % length : candidate);
      }
    }

    const atStart = stops.length < 2 || (!loop && slot === 0);
    const atEnd = stops.length < 2 || (!loop && slot >= stops.length - 1);
    const groups = stops.map((): string[] => []);
    const anchorsOfStops = new Set(stops);
    const slideId = (id: string) => p.id("slide", id);
    const tabId = (id: string) => p.id("indicator", id);
    props.slides.forEach(({ id }, index) => groups[bySlide[index] ?? 0]?.push(slideId(id)));

    const control = (part: "previous" | "next", step: -1 | 1, disabled: boolean) =>
      p.part("button", (b) =>
        b
          .attrs({ "data-part": part, type: "button" })
          .disabled(disabled)
          .on("click", CarouselMessage.PressedControl({ step })),
      );

    return {
      root: p.part(["div", "section", "article"], (b) =>
        b.attrs({
          role: "region",
          "aria-label": props.label,
          "aria-roledescription": props.roleDescription,
          dir: direction,
          tabindex: props.keyboard ? "0" : undefined,
          "data-carousel-root": "",
          "data-part": "root",
          "data-orientation": orientation,
          "data-transition": transition,
          "data-swiping": flag(model.motion === "swiping"),
          "data-settling": flag(model.motion === "settling"),
          "data-playing": flag(playing),
          "data-rotation-held": model.rotationHeld ?? undefined,
          "data-at-start": flag(atStart),
          "data-at-end": flag(atEnd),
          "data-loop": flag(loop),
        }),
      ),
      viewport: p.part(["div", "section"], (b) =>
        b
          .attrs({
            "data-part": "viewport",
            "data-carousel-viewport": "",
            "data-auto-height": flag(followsHeight(props)),
            "data-orientation": orientation,
            "data-transition": transition,
          })
          .onMount(
            TrackCarousel({
              props,
              direction,
              revision: model.revision,
              rotationBlocked: model.rotationBlocked,
              rotationHeld: model.rotationHeld,
              intent: model.intent,
            }),
          ),
      ),
      track: p.part((b) => b.attr("data-part", "track")),
      slides: props.slides.map(({ id }, slideIndex) => {
        const selected = slideIndex === index;
        const inView = visible.has(slideIndex);
        const nearby = near.has(slideIndex);
        const hasPanel = props.indicatorsLabel !== undefined && anchorsOfStops.has(slideIndex);

        return {
          id,
          index: slideIndex,
          selected,
          inView,
          near: nearby,
          slide: p.part(["div", "section"], (b) =>
            b.attrs({
              id: hasPanel ? undefined : slideId(id),
              role: "group",
              "aria-roledescription": props.slideRoleDescription,
              "aria-hidden": inView ? undefined : "true",
              inert: flag(!inView),
              "data-part": "slide",
              "data-selected": flag(selected),
              "data-in-view": flag(inView),
              "data-near": flag(nearby),
            }),
          ),
          panel: p.part(["div", "section"], (b) =>
            hasPanel
              ? b.attrs({
                  "data-part": "panel",
                  id: slideId(id),
                  role: "tabpanel",
                  "aria-labelledby": tabId(id),
                  tabindex: stops[slot] === slideIndex ? "0" : "-1",
                })
              : b,
          ),
        };
      }),
      previous: control("previous", -1, atStart),
      next: control("next", 1, atEnd),
      rotation: p.part("button", (b) =>
        b
          .attrs({
            "data-part": "rotation",
            type: "button",
            "aria-label": playing ? props.pauseLabel : props.playLabel,
          })
          .on("click", CarouselMessage.PressedRotation()),
      ),
      playing,
      rotationHeld: model.rotationHeld,
      indicators: p.part(["div", "nav"], (b) =>
        b
          .attrs({
            role: "tablist",
            "aria-label": props.indicatorsLabel,
            "aria-orientation": orientation,
            "data-part": "indicators",
          })
          .on("focusout", ({ within }) =>
            within ? undefined : CarouselMessage.BlurredIndicators(),
          ),
      ),
      tabs: stops.map((stop, tabIndex) => {
        const id = props.slides[stop]!.id;
        const selected = tabIndex === slot;

        const roving =
          model.focused !== null && stops.includes(model.focused)
            ? model.focused === stop
            : selected;

        return {
          index: stop,
          id,
          selected,
          indicator: p.part("button", (b) =>
            b
              .attrs({
                "data-part": "indicator",
                "data-carousel-index": String(stop),
                type: "button",
                role: "tab",
                id: tabId(id),
                "aria-selected": selected ? "true" : "false",
                "aria-controls": groups[tabIndex]?.join(" "),
                tabindex: roving ? "0" : "-1",
              })
              .on("focus", CarouselMessage.FocusedIndicator({ index: stop }))
              .on("click", CarouselMessage.ChoseIndicator({ index: stop })),
          ),
        };
      }),
      selectedIndex: index,
      announcer: p.part(["div", "p", "section", "span"], (b) =>
        b.attrs({
          "data-part": "announcer",
          role: "status",
          "aria-live": playing && model.rotationHeld === null ? "off" : "polite",
          "aria-atomic": "true",
        }),
      ),
    };
  },
});

/** Carousel with no application Layers required. */
export const Carousel = CarouselNoDeps;
