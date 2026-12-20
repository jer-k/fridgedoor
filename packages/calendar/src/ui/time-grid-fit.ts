import { Effect, Queue, Stream } from "effect";
import { Mount } from "effect/ui";

interface TimeColumn {
  readonly ownerDocument: {
    readonly defaultView: {
      readonly ResizeObserver?: new (report: () => void) => {
        observe(node: TimeColumn): void;
        disconnect(): void;
      };
      getComputedStyle(node: TimeColumn): { readonly fontSize: string };
    } | null;
  };
  getBoundingClientRect(): { readonly width: number };
  matches(selector: string): boolean;
}

/** Measure how many readable event lanes fit in a paged date column. */
export const MeasureTimeGridLanes = Mount.makeStream(
  "MeasureTimeGridLanes",
  { args: {} },
  (node: TimeColumn) =>
    Stream.callback<{ readonly lanes: number; readonly focused: boolean }>((queue) =>
      Effect.gen(function* () {
        const view = node.ownerDocument.defaultView;
        const Observer = view?.ResizeObserver;

        if (view == null || Observer === undefined) return;

        const measure = () => {
          const { width } = node.getBoundingClientRect();
          const font = Number.parseFloat(view.getComputedStyle(node).fontSize);

          if (width <= 1 || !Number.isFinite(font) || font <= 0) return;

          Queue.offerUnsafe(queue, {
            lanes: (width - 1) / Math.max(44, 3.5 * font + 14),
            focused: node.matches(":focus-within"),
          });
        };

        yield* Effect.acquireRelease(
          Effect.sync(() => {
            const observer = new Observer(measure);
            observer.observe(node);
            measure();

            return observer;
          }),
          (observer) => Effect.sync(() => observer.disconnect()),
        );
      }),
    ),
);
