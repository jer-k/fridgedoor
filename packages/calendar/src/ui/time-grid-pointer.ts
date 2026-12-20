import { Effect, Queue, Schema, Stream } from "effect";
import { Mount, UiSchema } from "effect/ui";
import { DateString } from "../model-entry.ts";
import {
  allDayChange,
  timedChange,
  TimeGridChange,
  TimeGridChangeDraft,
  TimeGridChangeSource,
} from "./time-grid-change.ts";

/** Browser interaction updates streamed into the time grid. */
export const TimeGridPointerResult = UiSchema.TaggedEnum({
  Previewed: { draft: Schema.NullOr(TimeGridChangeDraft) },
  Dropped: { draft: Schema.NullOr(TimeGridChangeDraft) },
  OpenedDenseGroup: { day: DateString },
});

/** Structural browser ports keep the calendar's ES-only model and server consumers free of DOM globals. */
interface GridInput {
  readonly target: unknown;
  readonly detail: number;
  readonly key: string;
  readonly defaultPrevented: boolean;
  readonly cancelable: boolean;
  composedPath(): readonly unknown[];
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation(): void;
}

interface PointerEvent extends GridInput {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly ctrlKey: boolean;
  readonly button: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly isPrimary: boolean;
}

interface InputTarget {
  addEventListener(
    name: string,
    listener: (event: PointerEvent) => void,
    options?: boolean | { signal: unknown; passive?: boolean; capture?: boolean; once?: boolean },
  ): void;
  removeEventListener(
    name: string,
    listener: (event: PointerEvent) => void,
    capture?: boolean,
  ): void;
}

interface GridBox {
  readonly dataset: Readonly<Record<string, string | undefined>>;
  scrollTop: number;
  scrollLeft: number;
  closest(selector: string): GridBox | null;
  querySelector(selector: string): GridBox | null;
  querySelectorAll(selector: string): ArrayLike<GridBox>;
  getBoundingClientRect(): {
    left: number;
    right: number;
    top: number;
    bottom: number;
    width: number;
    height: number;
  };
}

interface InputScope {
  abort(): void;
  readonly signal: unknown;
}

interface GridWindow extends InputTarget {
  readonly Element: new () => GridBox;
  readonly ShadowRoot: new () => PointLookup;
  readonly AbortController: new () => InputScope;
  getComputedStyle(node: GridBox): { minBlockSize: string };
  clearTimeout(timer?: number): void;
  setTimeout(callback: () => void, delay: number): number;
  requestAnimationFrame(callback: () => void): number;
  cancelAnimationFrame(frame: number): void;
}

interface PointLookup {
  elementFromPoint(x: number, y: number): GridBox | null;
}

interface GridRoot extends GridBox, InputTarget {
  readonly ownerDocument: PointLookup & {
    defaultView: GridWindow | null;
    getSelection(): { removeAllRanges(): void } | null;
  };
  readonly isConnected: boolean;
  getRootNode(): object;
  hasPointerCapture?(pointerId: number): boolean;
  setPointerCapture(pointerId: number): void;
  releasePointerCapture(pointerId: number): void;
}

interface Pickup {
  readonly id: number;
  readonly key: string;
  readonly item: typeof TimeGridChangeSource.Type;
  readonly operation: "move" | "resize";
  readonly touch: boolean;
  readonly origin: PointerEvent;
  readonly pickupDay: string;
  readonly pickupMinute: number;
  point: PointerEvent;
  active: boolean;
  cancelled: boolean;
}

const holdMilliseconds = 400;

const movementSlop = 5;

const edgeZone = 28;

const part = (name: string) => `[data-part="${name}"]`;

function minuteAt(y: number, column: GridBox) {
  const { height, top } = column.getBoundingClientRect();

  return ((y - top) * 1440) / height;
}

function edgeSpeed(point: number, start: number, end: number) {
  if (point < start || point > end) return 0;

  if (point < start + edgeZone) return -Math.ceil((start + edgeZone - point) / 3);

  if (point > end - edgeZone) return Math.ceil((point - end + edgeZone) / 3);

  return 0;
}

/** Owns pointer capture and reports changes without persisting them. */
export const TrackTimeGridPointer = Mount.makeStream(
  "TrackTimeGridPointer",
  { args: { sources: Schema.Record(Schema.String, TimeGridChangeSource) } },
  (root: GridRoot, initial, changes) =>
    Stream.callback<typeof TimeGridPointerResult.Type>((queue) =>
      Effect.gen(function* () {
        const document = root.ownerDocument;
        const view = document.defaultView;

        if (view === null) return;

        const emit = (result: typeof TimeGridPointerResult.Type) =>
          Queue.offerUnsafe(queue, result);

        let sources = initial.sources;
        let pickup: Pickup | null = null;
        let listening: InputScope | undefined;
        let timer: number | undefined;
        let frame: number | undefined;
        let preview: typeof TimeGridChangeDraft.Type | null = null;
        let clickSuppression: (() => void) | undefined;

        const closest = (element: GridBox | null, selector: string) => {
          const match = element?.closest(selector);

          return match?.closest("[data-calendar-root]") === root ? match : undefined;
        };

        const atPoint = ({ clientX, clientY }: PointerEvent) => {
          const tree = root.getRootNode();

          return (tree instanceof view.ShadowRoot ? tree : document).elementFromPoint(
            clientX,
            clientY,
          );
        };

        const fitsTarget = (target: GridBox) => {
          const { width, height } = target.getBoundingClientRect();
          const header = root.querySelector(part("day-header"));

          const minimum =
            header === null ? 44 : parseFloat(view.getComputedStyle(header).minBlockSize) || 44;

          return width >= minimum - 0.5 && height >= minimum - 0.5;
        };

        const openedDenseGroup = (event: GridInput) => {
          const target = event.composedPath()[0];

          const button =
            target instanceof view.Element
              ? closest(target, "[data-calendar-density-day]")
              : undefined;

          const day = button?.dataset.calendarDensityDay;

          if (event.detail === 0 || button === undefined || day === undefined || fitsTarget(button))
            return;

          event.preventDefault();
          event.stopPropagation();
          emit(TimeGridPointerResult.OpenedDenseGroup({ day }));
        };

        const allDayColumn = (strip: GridBox, x: number) =>
          Array.from(strip.querySelectorAll(part("all-day-cell"))).find((column) => {
            const { left, right } = column.getBoundingClientRect();

            return left <= x && x < right;
          });

        const setPreview = (draft: typeof TimeGridChangeDraft.Type | null) => {
          const before = preview?.change;
          const after = draft?.change;

          if (
            before?._tag === after?._tag &&
            before?.day === after?.day &&
            (before && "minutes" in before ? before.minutes : undefined) ===
              (after && "minutes" in after ? after.minutes : undefined)
          )
            return;

          preview = draft;
          emit(TimeGridPointerResult.Previewed({ draft }));
        };

        const draftAt = (current: Pickup, point: PointerEvent) => {
          const underPointer = atPoint(point);
          const { item, operation } = current;
          const start = item[operation];

          if (start === undefined) return null;

          if (item.allDay) {
            const strip = closest(underPointer, part("all-day-strip"));
            const day = strip && allDayColumn(strip, point.clientX)?.dataset.calendarDay;

            const change =
              day === undefined ? null : allDayChange(start.day, current.pickupDay, day);

            return change && { source: item.source, revision: item.revision, change };
          }

          const column = closest(underPointer, part("day-column"));
          const day = column?.dataset.calendarDay;

          if (column === undefined || day === undefined) return null;

          const offset = minuteAt(point.clientY, column) - current.pickupMinute;
          const tolerance = (movementSlop * 1440) / column.getBoundingClientRect().height;

          const change = timedChange(
            operation,
            start,
            day,
            Math.abs(offset) < tolerance ? 0 : offset,
          );

          if (
            change &&
            operation === "resize" &&
            item.move !== undefined &&
            (day < item.move.day ||
              (day === item.move.day && "minutes" in change && change.minutes <= item.move.minutes))
          )
            return null;

          return change && { source: item.source, revision: item.revision, change };
        };

        const autoScroll = () => {
          if (pickup?.active !== true || pickup.cancelled) return;

          const { point, item } = pickup;
          const pane = root.querySelector(part(item.allDay ? "day-band" : "scroller"));
          const horizontal = root.querySelector(part("frame"));

          if (pane && horizontal) {
            const { top, bottom } = pane.getBoundingClientRect();
            const { left, right } = horizontal.getBoundingClientRect();

            if (
              point.clientX >= left &&
              point.clientX <= right &&
              point.clientY >= top &&
              point.clientY <= bottom
            ) {
              const scrollTop = pane.scrollTop;
              const scrollLeft = horizontal.scrollLeft;

              if (Math.abs(point.clientY - pickup.origin.clientY) >= movementSlop)
                pane.scrollTop += edgeSpeed(point.clientY, top, bottom);

              if (Math.abs(point.clientX - pickup.origin.clientX) >= movementSlop)
                horizontal.scrollLeft += edgeSpeed(point.clientX, left, right);

              if (pane.scrollTop !== scrollTop || horizontal.scrollLeft !== scrollLeft)
                setPreview(draftAt(pickup, point));
            }
          }

          frame = view.requestAnimationFrame(autoScroll);
        };

        const reset = () => {
          const current = pickup;
          pickup = null;
          view.clearTimeout(timer);

          if (frame !== undefined) view.cancelAnimationFrame(frame);
          frame = undefined;
          listening?.abort();

          if (current && root.hasPointerCapture?.(current.id))
            root.releasePointerCapture(current.id);
        };

        const cancel = () => {
          if (pickup?.active !== true) return reset();

          pickup.cancelled = true;
          setPreview(null);
        };

        const activate = (current: Pickup) => {
          if (!root.isConnected) return false;

          try {
            root.setPointerCapture(current.id);
          } catch {
            reset();

            return false;
          }

          current.active = true;
          document.getSelection()?.removeAllRanges();

          if (current.touch) {
            const { item, operation } = current;
            const start = item[operation];

            if (start !== undefined) {
              const change = item.allDay
                ? TimeGridChange.MoveAllDay({ day: start.day })
                : operation === "move"
                  ? TimeGridChange.MoveTimed(start)
                  : TimeGridChange.ResizeTimed(start);

              setPreview({ change, revision: item.revision, source: item.source });
            }
          }

          return true;
        };

        const moved = (event: PointerEvent) => {
          if (pickup === null || event.pointerId !== pickup.id) return;

          if (!pickup.active) {
            const dx = event.clientX - pickup.origin.clientX;
            const dy = event.clientY - pickup.origin.clientY;

            if (Math.max(Math.abs(dx), Math.abs(dy)) < movementSlop) return;

            if (pickup.touch) return reset();

            if (!activate(pickup)) return;
          }

          event.stopPropagation();

          if (event.cancelable) event.preventDefault();
          pickup.point = event;

          if (!pickup.cancelled) {
            setPreview(draftAt(pickup, event));

            if (frame === undefined) frame = view.requestAnimationFrame(autoScroll);
          }
        };

        const swallowClick = (id: number) => {
          clickSuppression?.();

          const stop = new view.AbortController();

          const clear = () => {
            stop.abort();
            view.clearTimeout(clickTimer);
            clickSuppression = undefined;
          };

          clickSuppression = clear;
          view.addEventListener("pointerdown", clear, {
            capture: true,
            once: true,
            signal: stop.signal,
          });
          view.addEventListener(
            "click",
            (event) => {
              if (event.detail === 0 || (event.pointerId > 0 && event.pointerId !== id)) return;

              event.preventDefault();
              event.stopImmediatePropagation();
              clear();
            },
            { capture: true, signal: stop.signal },
          );
          const clickTimer = view.setTimeout(clear, holdMilliseconds);
        };

        const released = (event: PointerEvent) => {
          if (pickup === null || event.pointerId !== pickup.id) return;

          if (!pickup.active) return reset();

          const draft = pickup.cancelled ? null : draftAt(pickup, event);
          swallowClick(pickup.id);
          reset();
          preview = null;
          emit(TimeGridPointerResult.Dropped({ draft }));
        };

        const pointerCancelled = (event: PointerEvent) => {
          if (event.pointerId !== pickup?.id) return;

          setPreview(null);
          reset();
        };

        const pressed = (event: PointerEvent) => {
          if (
            event.ctrlKey ||
            event.button !== 0 ||
            !event.isPrimary ||
            event.defaultPrevented ||
            pickup !== null
          )
            return;

          const target = event.composedPath()[0];

          const handle =
            target instanceof view.Element
              ? closest(target, "[data-calendar-change-key]")
              : undefined;

          const key = handle?.dataset.calendarChangeKey;

          if (handle === undefined || key === undefined) return;

          const operation = handle.dataset.part === "resize-handle" ? "resize" : "move";
          const item = sources[key];

          if (item === undefined || item[operation] === undefined) return;

          if (!fitsTarget(handle)) return;

          const strip = item.allDay ? closest(handle, part("all-day-strip")) : undefined;

          const column = item.allDay
            ? strip && allDayColumn(strip, event.clientX)
            : closest(handle, part("day-column"));

          const pickupDay = column?.dataset.calendarDay;

          if (column === undefined || pickupDay === undefined) return;

          const touch = event.pointerType === "touch";

          const current: Pickup = {
            id: event.pointerId,
            key,
            item,
            operation,
            touch,
            origin: event,
            point: event,
            pickupDay,
            pickupMinute: item.allDay ? 0 : minuteAt(event.clientY, column),
            active: false,
            cancelled: false,
          };

          pickup = current;
          listening = new view.AbortController();
          const { signal } = listening;

          view.addEventListener("pointermove", moved, { capture: true, passive: false, signal });
          view.addEventListener("pointerup", released, { capture: true, signal });
          view.addEventListener("pointercancel", pointerCancelled, { capture: true, signal });
          view.addEventListener(
            "pointerdown",
            (other) => {
              if (other.pointerId !== current.id) cancel();
            },
            { capture: true, signal },
          );
          root.addEventListener(
            "lostpointercapture",
            (event) => {
              if (event.target === root && event.pointerId === current.id) cancel();
            },
            { signal },
          );
          view.addEventListener(
            "blur",
            () => {
              setPreview(null);
              reset();
            },
            { signal },
          );
          view.addEventListener(
            "keydown",
            (event) => {
              if (event.key !== "Escape" || !current.active) return;

              event.preventDefault();
              event.stopPropagation();
              cancel();
            },
            { capture: true, signal },
          );
          root.addEventListener(
            "contextmenu",
            (event) => {
              if (touch) event.preventDefault();
            },
            { signal },
          );

          if (touch) timer = view.setTimeout(() => activate(current), holdMilliseconds);
        };

        const preventHeldScroll = (event: GridInput) => {
          if (pickup?.active && pickup.touch && !pickup.cancelled && event.cancelable)
            event.preventDefault();
        };

        yield* Effect.acquireRelease(
          Effect.sync(() => {
            const mounted = new view.AbortController();
            root.addEventListener("touchmove", preventHeldScroll, {
              capture: true,
              passive: false,
              signal: mounted.signal,
            });
            root.addEventListener("pointerdown", pressed);
            view.addEventListener("click", openedDenseGroup, true);

            return mounted;
          }),
          (mounted) =>
            Effect.sync(() => {
              mounted.abort();
              reset();
              clickSuppression?.();
              root.removeEventListener("pointerdown", pressed);
              view.removeEventListener("click", openedDenseGroup, true);
            }),
        );

        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            sources = next.sources;

            if (pickup !== null && sources[pickup.key]?.revision !== pickup.item.revision) cancel();
          }),
        ).pipe(Effect.forkScoped);
      }),
    ),
);
