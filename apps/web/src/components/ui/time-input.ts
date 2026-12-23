import { Effect, Schema, Stream } from "effect";
import { Mount, UiSchema, View, type Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { RadioGroup, TimeField, TimeOfDay } from "effect/ui/kit";
import { Button } from "./button.ts";
import type { FieldPopupControl } from "./field.ts";
import { clock as clockIcon } from "./icons/clock.ts";
import { PickerBox, PickerState } from "./internal/picker-box.ts";
import "./time-input.css";

/**
 * The kit's spelling of a stored "09:30" or "09:30:15", or `null` when the
 * text names no time.
 */
const readTime = (text: string | null): TimeOfDay | null => {
  if (text === null || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(text)) return null;

  return TimeOfDay.make(text.length === 8 && text.endsWith(":00") ? text.slice(0, 5) : text);
};

const pad = (value: number) => String(value).padStart(2, "0");

/** The words and clock a locale writes times with. */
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
  minute: Schema.NullOr(Schema.Int),
  pm: Schema.NullOr(Schema.Boolean),
  odd: Schema.NullOr(Schema.Int),
});

const Message = UiSchema.TaggedEnum({
  Closed: {},
  PickedHour: { hour: Schema.Int },
  PickedMinute: { minute: Schema.Int },
  PickedPeriod: { pm: Schema.Boolean },
  CommittedText: { time: Schema.NullOr(TimeOfDay) },
});

const Events = UiSchema.TaggedEnum({ Changed: { value: Schema.NullOr(Schema.String) } });

const partsOf = (value: string | null) => {
  const time = readTime(value);

  return time === null
    ? null
    : { hour: Number(time.slice(0, 2)), minute: Number(time.slice(3, 5)) };
};

/** The "HH:mm" to send, or `null` when the pick changes neither the hour nor the minute. */
const changed = (value: string | null, hour: number, minute: number) => {
  const current = partsOf(value);

  return current?.hour === hour && current.minute === minute ? null : `${pad(hour)}:${pad(minute)}`;
};

type Column = {
  readonly choices: ReadonlyArray<{ readonly value: string; readonly label: string }>;
  readonly picked: string | null;
};

/** What the popup's columns offer and which choice each shows as picked. */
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

/**
 * Holds what was picked for an empty box, and joins the picker box to the
 * kit's parts. It holds nothing while the popup is closed, so the columns open
 * on the value's time.
 */
const TimeInputState = Html.component({
  name: "TimeInputState",
  props: TimeProps,
  model: Model,
  message: Message,
  events: Events,
  restore: false,
}).make({
  init: () => ({ minute: null, pm: null, odd: null }),
  update: {
    Closed: ($) => $.evolve({ minute: null, pm: null, odd: null }),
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
    CommittedText: ($, { time }) =>
      $.evolve({ minute: null, pm: null }).emit(Events.Changed({ value: time })),
  },
  parts: (p, model) => {
    const { disabled, locale } = p.props;
    const value = readTime(p.props.value);
    const columns = columnsOf(p.props, model);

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

    return p.child(PickerState, {
      props: { disabled },
      onEmit: { Opened: () => undefined, Closed: () => Message.Closed() },
      parts: (picker) =>
        p.child(TimeField, {
          props: { value, locale, disabled, required: p.props.required },
          onEmit: { Committed: ({ time }) => Message.CommittedText({ time }) },
          parts: (field) =>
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
                      (period) => ({ picker, field, columns, hour, minute, period }),
                    ),
                ),
            ),
        }),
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
  /** The value a `Field` of `kind: "popup"` hands to `control`. */
  readonly field: FieldPopupControl<M>;
  /**
   * The time, or `null` for an empty box. Store what `onChange` sends and pass
   * it back. Seconds, as in "09:30:15", don't show and are kept until someone
   * edits the time. Text that names no time, such as "" or "25:00", shows an
   * empty box and sends nothing.
   */
  readonly value: string | null;
  /**
   * The message a change sends: a choice picked in the popup, sent at once, or
   * a time typed, sent on Enter or on leaving the box, so pressing Save at
   * once loses nothing. An emptied box sends `null`. Typed text that is no
   * time sends nothing and the box goes back.
   */
  readonly onChange: (value: string | null) => M;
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

const view = <M>(
  h: Html.H<M>,
  options: TimeInputOptions<M>,
  parts: Component.Headless.Parts<typeof TimeInputState>,
): View.Content<M> => {
  const { field } = options;
  const { columns, picker } = parts;

  const draw = (name: string, column: Column, group: typeof parts.hour, focus: boolean) =>
    group
      .root(h.div.class("fd-time-column"))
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
                ? picker.popover.initialFocus(node)
                : node,
            )
            .key(choice.value)
            .children(choice.label),
        ),
      );

  return PickerBox(h, {
    field,
    picker,
    input: (builder) => View.build(parts.field.input(picker.box(field.part(builder))), []),
    icon: clockIcon,
    buttonName: `Choose time for ${field.label}`,
    children: [
      h.div
        .class("fd-time-columns")
        .attr("dir", "ltr")
        .children(
          draw("Hour", columns.hour, parts.hour, true),
          draw("Minute", columns.minute, parts.minute, false),
          columns.twelve && draw("AM or PM", columns.period, parts.period, false),
        ),
      h.div.class("mt-1 grid grid-cols-1").children(
        Button(h, {
          label: "Done",
          variant: "quiet",
          part: (element) => element.forward((node) => picker.popover.close(node)),
        }),
      ),
    ],
  });
};

/**
 * A box for a time of day, such as when a chore is due or the display dims,
 * that can be typed or picked from columns of hours and minutes in steps of
 * five. The columns make it work with no keyboard. It has no seconds, limits,
 * durations or time zones. Draw it as a popup `Field`'s control:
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
