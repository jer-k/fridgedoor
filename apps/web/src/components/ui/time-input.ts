import { Effect, Schema, Stream } from "effect";
import { Command, Mount, Subscription, UiSchema, View, type Component } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Popover, RadioGroup } from "effect/ui/kit";
import { Button } from "./button.ts";
import type { FieldPopupControl } from "./field.ts";
import { Icon } from "./icon.ts";
import { clock as clockIcon } from "./icons/clock.ts";
import { controlClasses } from "./internal/control-look.ts";
import { TrackPickerRoot } from "./internal/picker-box.ts";
import { pickerSurface, popupPositioner, popupRoot, popupSpacing } from "./internal/popup-look.ts";

const pad = (value: number) => String(value).padStart(2, "0");

const clockOf = (locale: string | undefined) => {
  const cycle = new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions().hourCycle;
  const twelve = cycle === "h11" || cycle === "h12";

  const format = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: twelve ? "h12" : "h23",
    timeZone: "UTC",
  });

  const word = (type: Intl.DateTimeFormatPartTypes, hour: number, minute: number) =>
    format
      .formatToParts(Date.UTC(1970, 0, 1, hour, minute))
      .find((part) => part.type === type)
      ?.value.replace(/[\u061c\u200e\u200f]/g, "")
      .trim() ?? "";

  return {
    twelve,
    time: (hour: number, minute: number) => format.format(Date.UTC(1970, 0, 1, hour, minute)),
    hour: (hour: number) => word("hour", hour, 0),
    minute: (minute: number) => word("minute", 0, minute),
    period: (pm: boolean) => word("dayPeriod", pm ? 13 : 1, 0),
  };
};

const TimeProps = Schema.Struct({
  value: Schema.NullOr(Schema.String),
  required: Schema.optional(Schema.Boolean),
  locale: Schema.optional(Schema.String),
  disabled: Schema.Boolean,
});

const Model = Schema.Struct({
  open: Schema.Boolean,
  minute: Schema.NullOr(Schema.Int),
  pm: Schema.NullOr(Schema.Boolean),
  odd: Schema.NullOr(Schema.Int),
  cleared: Schema.Boolean,
});

const Message = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
  Settled: { open: Schema.Boolean },
  RequestedFocus: {},
  PickedHour: { hour: Schema.Int },
  PickedMinute: { minute: Schema.Int },
  PickedPeriod: { pm: Schema.Boolean },
  ClickedClear: {},
});

const Events = UiSchema.TaggedEnum({ Changed: { value: Schema.NullOr(Schema.String) } });

/** The hour and minute of a stored "09:30" or "09:30:15", or `null` when the text names no time. */
const partsOf = (value: string | null) =>
  value === null || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value)
    ? null
    : { hour: Number(value.slice(0, 2)), minute: Number(value.slice(3, 5)) };

/** The "HH:mm" to send, or `null` when the pick changes neither the hour nor the minute. */
const changed = (value: string | null, hour: number, minute: number) => {
  const current = partsOf(value);

  return current?.hour === hour && current.minute === minute ? null : `${pad(hour)}:${pad(minute)}`;
};

type Column = {
  readonly choices: ReadonlyArray<{ readonly value: string; readonly label: string }>;
  readonly picked: string | null;
};

const columnsOf = (props: typeof TimeProps.Type, model: typeof Model.Type) => {
  const clock = clockOf(props.locale);
  const current = partsOf(props.value);
  const pm = current === null ? model.pm : current.hour >= 12;
  const minute = current?.minute ?? model.minute;

  const hours = Array.from({ length: clock.twelve ? 12 : 24 }, (_, index) => {
    const hour = clock.twelve && index === 0 ? 12 : index;

    return { value: String(hour), label: clock.hour(hour) };
  });

  const odd = [model.odd, current?.minute ?? null].filter(
    (value): value is number => value !== null && value % 5 !== 0,
  );

  const minutes = [...new Set([...Array.from({ length: 12 }, (_, index) => index * 5), ...odd])]
    .sort((left, right) => left - right)
    .map((value) => ({ value: String(value), label: clock.minute(value) }));

  let hour: string | null = null;

  if (current !== null) {
    hour = String(clock.twelve ? current.hour % 12 || 12 : current.hour);
  }

  let period: string | null = null;

  if (pm !== null) period = pm ? "pm" : "am";

  return {
    twelve: clock.twelve,
    hour: { choices: hours, picked: hour },
    minute: { choices: minutes, picked: minute === null ? null : String(minute) },
    period: {
      choices: [
        { value: "am", label: clock.period(false) },
        { value: "pm", label: clock.period(true) },
      ],
      picked: period,
    },
  };
};

const BoxRef = Html.ref("TimeInputBox", "button");

const closeDisabled = Subscription.make("closeDisabled", Stream.make(Message.RequestedClose()));

/**
 * Whether the popup is open, what was picked for an empty box, and the parts
 * that join the label, the box, the popup and its columns. A minute or AM/PM
 * picked before any hour outlasts the popup, so closing it loses nothing.
 */
const TimeInputState = Html.component({
  name: "TimeInputState",
  props: TimeProps,
  model: Model,
  message: Message,
  events: Events,
  restore: false,
}).make({
  init: () => ({ open: false, minute: null, pm: null, odd: null, cleared: false }),
  update: {
    RequestedOpen: ($) => ($.props.disabled ? $.model : $.evolve({ open: true })),
    RequestedClose: ($) => $.evolve({ open: false }),
    Settled: ($, { open }) => {
      if (open) return $.model;

      return partsOf($.props.value) === null
        ? $.evolve({ odd: null, cleared: false })
        : $.evolve({ minute: null, pm: null, odd: null, cleared: false });
    },
    RequestedFocus: ($) => $.run(HtmlCommand.Focus.make({ ref: BoxRef }).pipe(Command.asNoop)),
    PickedHour: ($, { hour }) => {
      const current = partsOf($.props.value);
      const pm = current === null ? $.model.pm === true : current.hour >= 12;
      const { twelve } = clockOf($.props.locale);

      const value = changed(
        $.props.value,
        twelve ? (hour % 12) + (pm ? 12 : 0) : hour,
        current?.minute ?? $.model.minute ?? 0,
      );

      return value === null ? $.model : $.emit(Events.Changed({ value }));
    },
    PickedMinute: ($, { minute }) => {
      const current = partsOf($.props.value);

      if (current === null) return $.evolve({ minute });

      const value = changed($.props.value, current.hour, minute);
      const odd = current.minute % 5 === 0 ? $.model.odd : current.minute;

      return value === null ? $.model : $.evolve({ odd }).emit(Events.Changed({ value }));
    },
    PickedPeriod: ($, { pm }) => {
      const current = partsOf($.props.value);

      if (current === null) return $.evolve({ pm });

      const value = changed($.props.value, (current.hour % 12) + (pm ? 12 : 0), current.minute);

      return value === null ? $.model : $.emit(Events.Changed({ value }));
    },
    ClickedClear: ($) =>
      $.evolve({ open: false, minute: null, pm: null, cleared: true }).emit(
        Events.Changed({ value: null }),
      ),
  },
  subscriptions: ({ model, props }) => [model.open && props.disabled && closeDisabled],
  parts: (p, model) => {
    const { disabled, locale, required, value } = p.props;
    const columns = columnsOf(p.props, model);
    const current = partsOf(value);
    const labelId = p.id("label");
    const textId = p.id("text");
    const requiredId = p.id("required");
    const anchorId = p.id("anchor");

    const label = p.part("div", (builder) =>
      builder.attr("id", labelId).on("click", Message.RequestedFocus()),
    );

    const box = p.part("button", (builder) => {
      const named = builder
        .ref(BoxRef)
        .attr("aria-labelledby", `${labelId} ${textId}`)
        .on(
          "keydown",
          ({ key }) =>
            key === "ArrowDown" || key === "ArrowUp" ? Message.RequestedOpen() : undefined,
          { preventDefault: true },
        );

      return required === true ? named.attr("aria-describedby", requiredId) : named;
    });

    const formInput = p.part("input", (builder) =>
      builder.value(current === null ? "" : (value ?? "")).on("focus", Message.RequestedFocus()),
    );

    const clear = p.part("button", (builder) => builder.on("click", Message.ClickedClear()));

    const group = <Out>(
      key: string,
      column: Column,
      onPick: (value: string) => typeof Message.Type,
      parts: (group: Component.Headless.Parts<typeof RadioGroup>) => Out,
    ) =>
      p.child(RadioGroup, {
        key,
        props: { value: column.picked, items: column.choices, disabled },
        onEmit: { Picked: (event) => onPick(event.value) },
        parts,
      });

    return p.child(Popover, {
      props: {
        open: model.open && !disabled,
        modal: true,
        align: "end",
        anchor: anchorId,
        ...popupSpacing,
      },
      onEmit: {
        RequestedOpen: () => Message.RequestedOpen(),
        RequestedClose: () => Message.RequestedClose(),
        Settled: ({ open }) => Message.Settled({ open }),
      },
      parts: (popover) =>
        group(
          "hour",
          columns.hour,
          (hour) => Message.PickedHour({ hour: Number(hour) }),
          (hour) =>
            group(
              "minute",
              columns.minute,
              (minute) => Message.PickedMinute({ minute: Number(minute) }),
              (minute) =>
                group(
                  "period",
                  columns.period,
                  (period) => Message.PickedPeriod({ pm: period === "pm" }),
                  (period) => ({
                    popover,
                    label,
                    box,
                    formInput,
                    textId,
                    requiredId,
                    anchorId,
                    text:
                      current === null ? null : clockOf(locale).time(current.hour, current.minute),
                    clearable: required !== true && (current !== null || model.cleared),
                    clear,
                    columns,
                    hour,
                    minute,
                    period,
                  }),
                ),
            ),
        ),
    });
  },
});

const ScrollArgs = Schema.Struct({ picked: Schema.NullOr(Schema.String) });

/**
 * Keeps the picked choice of a column in view: centred as the popup opens, and
 * scrolled to only when a later pick is out of sight. It scrolls nothing else.
 */
const keepInView = (column: HTMLElement, centre: boolean) => {
  const row = column.querySelector<HTMLElement>("[aria-checked='true']");

  if (row === null) return;

  const above = row.offsetTop - column.scrollTop;

  if (centre) {
    column.scrollTop = row.offsetTop - (column.clientHeight - row.offsetHeight) / 2;
  } else if (above < 0) {
    column.scrollTop += above;
  } else if (above + row.offsetHeight > column.clientHeight) {
    column.scrollTop += above + row.offsetHeight - column.clientHeight;
  }
};

/** Scrolls a column to its picked choice. Exported so scene tests can acknowledge it. */
export const TrackTimeColumn = Mount.makeStream(
  "TrackTimeColumn",
  { args: ScrollArgs },
  (column: HTMLElement, args, changes) =>
    Stream.callback<never>(() => {
      const view = column.ownerDocument.defaultView;
      let frame = 0;
      let shown = args.picked;

      const schedule = (centre: boolean) => {
        view?.cancelAnimationFrame(frame);
        frame = view?.requestAnimationFrame(() => keepInView(column, centre)) ?? 0;
      };

      return Effect.acquireRelease(
        Effect.sync(() => schedule(true)),
        () => Effect.sync(() => view?.cancelAnimationFrame(frame)),
      ).pipe(
        Effect.andThen(
          Effect.forkScoped(
            Stream.runForEach(changes, (next) =>
              Effect.sync(() => {
                if (next.picked === shown) return;

                shown = next.picked;
                schedule(false);
              }),
            ),
          ),
        ),
      );
    }),
);

/**
 * What a time box holds and reports. Times are "09:30" text on a 24-hour
 * clock, whatever the box shows. There is no way to add classes or styles, and
 * no way to draw one outside a `Field`.
 */
export type TimeInputOptions<M> = {
  readonly field: FieldPopupControl<M>;
  /**
   * The time, or `null` for an empty box. Store what `onChange` sends and pass
   * it back. Seconds, as in "09:30:15", don't show and are kept until someone
   * picks another time. Text that names no time, such as "" or "25:00", shows
   * an empty box and sends nothing.
   */
  readonly value: string | null;
  /**
   * The message a change sends: a time picked in the popup, sent at once, or
   * `null` from "Clear". Opening, closing and picking the time already shown
   * send nothing.
   */
  readonly onChange: (value: string | null) => M;
  /**
   * Says "Required" to screen readers, stops the surrounding form from
   * submitting while the box is empty, and leaves out "Clear".
   */
  readonly required?: boolean | undefined;
  /** Whether times read as AM and PM or on 24 hours. The runtime's locale by default. */
  readonly locale?: string | undefined;
};

const row =
  "m-0 box-border flex h-target w-full min-w-target shrink-0 cursor-pointer appearance-none items-center justify-center rounded-control border border-solid px-1 py-0 font-sans text-body whitespace-nowrap tabular-nums touch-manipulation select-none tap-transparent focus-visible:outline-3 focus-visible:outline-focus";

const picked =
  "border-accent bg-accent font-semibold text-on-accent focus-visible:outline-offset-1";

const unpicked =
  "border-transparent bg-transparent text-ink hover:bg-fill active:bg-fill-hover focus-visible:outline-offset-0";

const trigger = `block [--clock-slot:var(--fd-ui-control-hit)] @max-[8rem]/time:[--clock-slot:calc(var(--fd-ui-control-icon)+var(--fd-ui-spacing))] @max-[8rem]/time:ps-1 pe-(--clock-slot) tabular-nums enabled:cursor-pointer ${controlClasses}`;

const timeColumns = [
  "flex flex-[0_1_auto] gap-1",
  "[block-size:clamp(calc(var(--fd-orchard-target-size)*2),calc(var(--available-height)-var(--fd-orchard-target-size)-var(--fd-ui-spacing)*4),calc(var(--fd-orchard-target-size)*5.5))]",
  "[min-block-size:calc(var(--fd-orchard-target-size)*2)]",
].join(" ");

const scrollShadows = [
  "[--scroll-ink:color-mix(in_srgb,var(--fd-orchard-ink)_14%,transparent)]",
  "[--cover-top:linear-gradient(var(--fd-orchard-surface)_40%,transparent)_top/100%_3rem_no-repeat_local]",
  "[--cover-bottom:linear-gradient(transparent,var(--fd-orchard-surface)_60%)_bottom/100%_3rem_no-repeat_local]",
  "[--shade-top:radial-gradient(farthest-side_at_50%_0,var(--scroll-ink),transparent)_top/100%_0.75rem_no-repeat_scroll]",
  "[--shade-bottom:radial-gradient(farthest-side_at_50%_100%,var(--scroll-ink),transparent)_bottom/100%_0.75rem_no-repeat_scroll]",
  "[background:var(--cover-top),var(--cover-bottom),var(--shade-top),var(--shade-bottom),var(--fd-orchard-surface)]",
].join(" ");

const timeColumn = [
  "relative box-border flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-1 scroll-py-1",
  "[min-inline-size:calc(var(--fd-orchard-target-size)+var(--fd-ui-spacing)*2)]",
  scrollShadows,
].join(" ");

const view = <M>(
  h: Html.H<M>,
  options: TimeInputOptions<M>,
  parts: Component.Headless.Parts<typeof TimeInputState>,
): View.Content<M> => {
  const { field, required } = options;
  const { columns, popover, text } = parts;

  const draw = (name: string, column: Column, group: typeof parts.hour, focus: boolean) =>
    group
      .root(h.div.class(timeColumn))
      .attr("aria-label", name)
      .onMount(TrackTimeColumn({ picked: column.picked }))
      .children(
        column.choices.map((choice, index) =>
          group
            .radio({
              element: h.button
                .class(row)
                .class(choice.value === column.picked ? picked : unpicked),
              value: choice.value,
            })
            .forward((node) =>
              focus && (column.picked === null ? index === 0 : choice.value === column.picked)
                ? popover.initialFocus(node)
                : node,
            )
            .key(choice.value)
            .children(choice.label),
        ),
      );

  return field.labelled(parts.label, () => [
    h.div
      .class(popupRoot)
      .onMount(TrackPickerRoot())
      .children(
        h.div.class("@container/time relative grid w-full min-w-0 grid-cols-1").children(
          popover
            .trigger({
              element: parts.box(field.part(h.button.class(trigger))),
              disabled: field.disabled,
            })
            .children(
              h.span
                .id(parts.textId)
                .class("block min-w-0")
                .class(text === null ? "text-muted" : "whitespace-normal")
                .children(
                  h.span
                    .attr("dir", "auto")
                    .children(text?.replace(/[\u00a0\u202f]/g, " ") ?? "Choose time"),
                ),
              h.span
                .id(parts.anchorId)
                .class(
                  "absolute inset-y-0 end-0 flex w-(--clock-slot) items-center justify-center text-muted",
                )
                .children(Icon(h, { icon: clockIcon, size: "control" })),
            ),
          required === true &&
            parts
              .formInput(h.input.class("sr-only"))
              .attr("type", "text")
              .attr("required", "")
              .attr("tabindex", "-1")
              .attr("aria-hidden", "true")
              .disabled(field.disabled),
          required === true && h.span.id(parts.requiredId).attr("hidden", "").children("Required"),
        ),
        popover.portal(h.div)?.children(
          popover.positioner(h.div.class(popupPositioner)).children(
            popover
              .popup(h.div.class(`${pickerSurface} flex flex-col`))
              .attr("aria-label", field.label)
              .attr("data-swipe-ignore", "")
              .children(
                h.div
                  .class(timeColumns)
                  .attr("dir", "ltr")
                  .children(
                    draw("Hour", columns.hour, parts.hour, true),
                    draw("Minute", columns.minute, parts.minute, false),
                    columns.twelve && draw("AM or PM", columns.period, parts.period, false),
                  ),
                h.div.class("mt-1 flex shrink-0 flex-wrap gap-1").children(
                  parts.clearable &&
                    h.div
                      .key("clear")
                      .class("grid flex-auto")
                      .children(
                        Button(h, {
                          label: "Clear",
                          variant: "quiet",
                          part: (element) => parts.clear(element),
                        }),
                      ),
                  h.div
                    .key("done")
                    .class("grid flex-auto")
                    .children(
                      Button(h, {
                        label: "Done",
                        variant: "quiet",
                        part: (element) => element.forward((node) => popover.close(node)),
                      }),
                    ),
                ),
              ),
          ),
        ),
      ),
  ]);
};

/**
 * A box for a time of day, such as when a chore is due or the display dims.
 * The box is a button that shows the time and opens columns of hours and
 * minutes in steps of five to pick from. It takes no typing, and has no
 * seconds, limits, durations or time zones. Draw it as a popup `Field`'s
 * control:
 * `Field(h, { key, label, kind: "popup", control: (field) => TimeInput(h, { field, value, onChange }) })`.
 */
export const TimeInput = <M>(h: Html.H<M>, options: TimeInputOptions<M>): View.Node<M> => {
  const { field, locale, required, value } = options;

  return TimeInputState(h, {
    props: { value, required, locale, disabled: field.disabled },
    onEmit: { Changed: (event) => options.onChange(event.value) },
    view: (parts) => view(h, options, parts),
  });
};
