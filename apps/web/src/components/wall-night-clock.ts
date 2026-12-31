import { FlipClock } from "@fridgedoor/components/flip-clock";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import type { ButtonElement } from "effect/ui/kit";

export function FinishedTimerCount<M>(h: Html.H<M>, finished: number) {
  return finished === 0
    ? h.text("")
    : h.strong
        .class("wall-night-finished-timers")
        .style({
          color: "var(--fd-orchard-accent-dark)",
          fontSize: "clamp(1rem, 2cqw, 1.5rem)",
          marginBlockStart: "min(1rem, 5cqh)",
          marginBlockEnd: "clamp(0rem, 15rem - 100cqh, 3rem)",
        })
        .children(finished === 1 ? "1 timer finished" : `${finished} timers finished`);
}

export function WallNightClock<M, R = never>(
  h: Html.H<M>,
  { timers, wake }: { readonly timers: View.Input<M, R>; readonly wake: ButtonElement<M> },
) {
  return h.div
    .class(
      "wall-night-clock fixed inset-0 z-10 grid content-center justify-items-center font-sans text-center scheme-dark",
    )
    .style({ containerType: "size", backgroundColor: "#141311", color: "#a39c8e" })
    .children(
      h.div.class("pointer-events-none z-10 grid min-w-0 justify-items-center px-4").children(
        FlipClock(h, {
          props: { label: "Local time" },
          view: (clock) =>
            clock
              .root(h.span.class("font-serif tabular-nums"))
              .style({ fontSize: "clamp(3rem, min(16cqw, 35cqh), 17rem)", lineHeight: "1.05" })
              .children(clock.text),
        }),
        timers,
      ),
      wake
        .attr("type", "button")
        .class(
          "wall-night-wake group absolute inset-0 grid cursor-pointer content-end justify-items-center border-0 bg-transparent text-inherit",
        )
        .style({ padding: "clamp(1.5rem, 7cqh, 5rem)", font: "inherit" })
        .children(
          h.span
            .class("group-focus-visible:outline-2 group-focus-visible:outline-current")
            .style({ outlineOffset: "0.4rem", borderRadius: "0.25rem" })
            .children("Wake display"),
        ),
    );
}
