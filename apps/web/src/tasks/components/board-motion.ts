import { Effect, Schema, Stream } from "effect";
import { Mount } from "effect/ui";

export const AnimateSettling = Mount.make(
  "AnimateTaskSettling",
  { args: { revision: Schema.Int, layout: Schema.Array(Schema.String) } },
  (board: HTMLDivElement, initial, changes) =>
    Effect.gen(function* () {
      const view = board.ownerDocument.defaultView;

      if (view === null) return;

      const reducedMotion = view.matchMedia("(prefers-reduced-motion: reduce)");
      const animations = new Map<HTMLElement, Animation>();
      let previous = new Map<string, number>();
      let revision = initial.revision;

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          for (const animation of animations.values()) animation.cancel();
        }),
      );

      yield* Stream.runForEach(changes, (args) =>
        Effect.sync(() => {
          const shouldAnimate = args.revision !== revision && !reducedMotion.matches;
          const positions = new Map<string, number>();

          for (const row of board.querySelectorAll<HTMLElement>("[data-task-row-id]")) {
            const key = JSON.stringify([
              row.closest<HTMLElement>("[data-task-section-id]")?.dataset["taskSectionId"],
              row.dataset["taskRowId"],
            ]);

            const animation = animations.get(row);
            const visualTop = row.getBoundingClientRect().top;

            if (shouldAnimate) animation?.cancel();
            const layoutTop = row.getBoundingClientRect().top;
            const top = layoutTop + view.scrollY;
            positions.set(
              key,
              animation === undefined || shouldAnimate ? top : (previous.get(key) ?? top),
            );

            const old = previous.get(key);

            if (!shouldAnimate || old === undefined) continue;
            const offset = old - top + visualTop - layoutTop;

            if (Math.abs(offset) < 1) continue;

            const next = row.animate(
              [{ transform: `translateY(${offset}px)` }, { transform: "translateY(0)" }],
              { duration: 220, easing: "cubic-bezier(.2,.75,.3,1)" },
            );

            animations.set(row, next);

            const clean = () => {
              if (animations.get(row) === next) animations.delete(row);
            };

            next.onfinish = clean;
            next.oncancel = clean;
          }

          previous = positions;
          revision = args.revision;
        }),
      );
    }),
);
