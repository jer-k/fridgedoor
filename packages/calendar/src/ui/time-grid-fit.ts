import { Effect, Queue, Stream } from "effect";
import { Mount } from "effect/ui";

interface ColumnElement {
  readonly clientWidth: number;
  readonly isConnected: boolean;
  readonly dataset: Readonly<Record<string, string | undefined>>;
  contains(node: ColumnElement | null): boolean;
  getRootNode(): { readonly activeElement?: ColumnElement | null };
  querySelector(selector: string): ColumnElement | null;
}

interface ColumnFocus {
  readonly target: ColumnElement | null;
  readonly relatedTarget: ColumnElement | null;
}

interface TimeColumn extends ColumnElement {
  readonly ownerDocument: {
    readonly body: ColumnElement;
    readonly defaultView: {
      readonly Element: new () => ColumnElement;
      readonly ResizeObserver?: new (report: () => void) => {
        observe(node: ColumnElement, options?: { box: "border-box" }): void;
        disconnect(): void;
      };
      readonly MutationObserver?: new (report: () => void) => {
        observe(node: ColumnElement, options: { childList: true; subtree: true }): void;
        disconnect(): void;
      };
      getComputedStyle(node: ColumnElement): {
        readonly display: string;
        readonly inlineSize: string;
        readonly paddingInlineStart: string;
      };
    } | null;
  };
  addEventListener(type: "focusin" | "focusout", listener: (event: ColumnFocus) => void): void;
  removeEventListener(type: "focusin" | "focusout", listener: (event: ColumnFocus) => void): void;
}

type ColumnObservation = { readonly lanes: number } | { readonly key: string };

/** Observe available lane width and detect when a focused timed button is removed. */
export const ObserveTimeGridColumn = Mount.makeStream(
  "ObserveTimeGridColumn",
  { args: {} },
  (node: TimeColumn) =>
    Stream.callback<ColumnObservation>((queue) =>
      Effect.gen(function* () {
        const { body, defaultView: view } = node.ownerDocument;

        if (view === null) return;

        const probe = node.querySelector('[data-part="lane-measure"]');
        const activeElement = () => node.getRootNode().activeElement;

        const focusedEvent = (element: ColumnElement | null | undefined) =>
          element instanceof view.Element &&
          node.contains(element) &&
          element.dataset.calendarTimedTarget
            ? element
            : undefined;

        let focused = focusedEvent(activeElement());

        const rememberFocus = ({ target }: ColumnFocus) => {
          focused = focusedEvent(target);
        };

        const forgetFocus = ({ relatedTarget }: ColumnFocus) => {
          if (relatedTarget !== null && relatedTarget !== body) focused = undefined;
        };

        const recoverFocus = () => {
          if (focused === undefined) return;

          if (
            node.contains(focused) &&
            (focused.dataset.part !== "resize-handle" ||
              view.getComputedStyle(focused).display !== "none")
          )
            return;

          const key = focused.dataset.calendarTimedTarget;
          const previous = focused;
          focused = undefined;
          const active = activeElement();

          if (
            node.isConnected &&
            key !== undefined &&
            (active == null || active === body || active === previous)
          )
            Queue.offerUnsafe(queue, { key });
        };

        const measure = () => {
          if (probe === null) return;

          const style = view.getComputedStyle(probe);
          const rail = Number.parseFloat(style.paddingInlineStart);
          const minimum = Number.parseFloat(style.inlineSize);

          if (Number.isFinite(rail) && minimum > 0 && node.clientWidth > 0)
            Queue.offerUnsafe(queue, { lanes: Math.max(0, node.clientWidth - rail) / minimum });
          recoverFocus();
        };

        yield* Effect.acquireRelease(
          Effect.sync(() => {
            const sizes =
              view.ResizeObserver === undefined ? undefined : new view.ResizeObserver(measure);

            const children =
              view.MutationObserver === undefined
                ? undefined
                : new view.MutationObserver(recoverFocus);

            if (probe !== null) {
              sizes?.observe(node);
              sizes?.observe(probe, { box: "border-box" });
              measure();
            }

            children?.observe(node, { childList: true, subtree: true });
            node.addEventListener("focusin", rememberFocus);
            node.addEventListener("focusout", forgetFocus);

            return { sizes, children };
          }),
          ({ sizes, children }) =>
            Effect.sync(() => {
              sizes?.disconnect();
              children?.disconnect();
              node.removeEventListener("focusin", rememberFocus);
              node.removeEventListener("focusout", forgetFocus);
            }),
        );
      }),
    ),
);
