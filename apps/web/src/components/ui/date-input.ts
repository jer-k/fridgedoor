import { DateTime, Effect, Option, Schema, Stream } from "effect";
import { Mount, UiSchema, View, type Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { Calendar, DateField } from "effect/ui/kit";
import type { FieldPopupControl } from "./field.ts";
import { Icon, type IconGlyph } from "./icon.ts";
import { calendar as calendarIcon } from "./icons/calendar.ts";
import { chevronLeft } from "./icons/chevron-left.ts";
import { chevronRight } from "./icons/chevron-right.ts";
import { PickerBox, PickerState } from "./internal/picker-box.ts";
import "./date-input.css";

/** The day a plain "2026-12-22" names, or `null` when it names none. */
const readDate = (text: string | null | undefined): DateTime.Utc | null => {
  if (text === null || text === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = Option.getOrNull(DateTime.make(`${text}T00:00:00Z`));

  return date !== null && DateTime.formatIsoDateUtc(date) === text ? date : null;
};

const firstOfMonth = (date: DateTime.Utc) =>
  DateTime.makeUnsafe(`${DateTime.formatIsoDateUtc(date).slice(0, 7)}-01T00:00:00Z`);

const DateProps = Schema.Struct({
  value: Schema.NullOr(Schema.String),
  today: Schema.String,
  min: Schema.optional(Schema.String),
  max: Schema.optional(Schema.String),
  required: Schema.optional(Schema.Boolean),
  locale: Schema.optional(Schema.String),
  disabled: Schema.Boolean,
});

const Model = Schema.Struct({ month: Schema.NullOr(Schema.DateTimeUtc) });

const Message = UiSchema.TaggedEnum({
  Opened: {},
  Closed: {},
  RequestedMonth: { month: Schema.DateTimeUtc },
  PickedDay: { date: Schema.DateTimeUtc },
  CommittedText: { date: Schema.NullOr(Schema.DateTimeUtc) },
});

const Events = UiSchema.TaggedEnum({ Changed: { value: Schema.NullOr(Schema.String) } });

/** The month to open on: the value's, else today's, moved inside the limits. */
const openingMonth = (props: typeof DateProps.Type) => {
  const min = readDate(props.min);
  const max = readDate(props.max);
  let date = readDate(props.value) ?? DateTime.makeUnsafe(`${props.today}T00:00:00Z`);

  if (min !== null && DateTime.isLessThan(date, min)) date = min;

  if (max !== null && DateTime.isGreaterThan(date, max)) date = max;

  return firstOfMonth(date);
};

/**
 * Holds which month shows, and joins the picker box to the kit's parts. The
 * month is `null` while the popup is closed, so it opens on the value's month.
 */
const DateInputState = Html.component({
  name: "DateInputState",
  props: DateProps,
  model: Model,
  message: Message,
  events: Events,
  restore: false,
}).make({
  init: () => ({ month: null }),
  update: {
    Opened: ($) => $.evolve({ month: $.model.month ?? openingMonth($.props) }),
    Closed: ($) => $.evolve({ month: null }),
    RequestedMonth: ($, { month }) => $.evolve({ month }),
    PickedDay: ($, { date }) => {
      const value = DateTime.formatIsoDateUtc(date);

      return value === $.props.value ? $.model : $.emit(Events.Changed({ value }));
    },
    CommittedText: ($, { date }) => {
      const value = date === null ? null : DateTime.formatIsoDateUtc(date);
      const min = readDate($.props.min);
      const max = readDate($.props.max);

      const outside =
        date !== null &&
        ((min !== null && DateTime.isLessThan(date, min)) ||
          (max !== null && DateTime.isGreaterThan(date, max)));

      return outside ? $.model : $.emit(Events.Changed({ value }));
    },
  },
  parts: (p, model) => {
    const { disabled, locale } = p.props;
    const value = readDate(p.props.value);

    return p.child(PickerState, {
      props: { disabled },
      onEmit: { Opened: () => Message.Opened(), Closed: () => Message.Closed() },
      parts: (picker) =>
        p.child(DateField, {
          props: { value, locale, disabled, required: p.props.required },
          onEmit: { Committed: ({ date }) => Message.CommittedText({ date }) },
          parts: (field) =>
            p.child(Calendar, {
              props: {
                value,
                month: model.month ?? openingMonth(p.props),
                today: DateTime.makeUnsafe(`${p.props.today}T00:00:00Z`),
                min: readDate(p.props.min) ?? undefined,
                max: readDate(p.props.max) ?? undefined,
                locale,
                disabled,
              },
              onEmit: {
                Picked: ({ date }) => Message.PickedDay({ date }),
                RequestedMonth: ({ month }) => Message.RequestedMonth({ month }),
              },
              parts: (calendar) => ({ picker, field, calendar }),
            }),
        }),
    });
  },
});

/**
 * A month button disables itself at `min` or `max`, which would drop focus on
 * the page. This moves it to the other month button.
 */
const keepStepFocus = (root: Element) => {
  const listeners = new AbortController();
  const document = root.ownerDocument;

  root.addEventListener(
    "click",
    (event) => {
      const button = event.target instanceof Element ? event.target.closest("button") : null;

      if (button === null) return;

      document.defaultView?.requestAnimationFrame(() => {
        const active = document.activeElement;

        if (!button.disabled || !button.isConnected) return;

        const stranded =
          active === button ||
          active === document.body ||
          active?.getAttribute("role") === "dialog";

        if (!stranded) return;

        root.querySelector<HTMLElement>('button[aria-label$="month"]:not(:disabled)')?.focus();
      });
    },
    { signal: listeners.signal },
  );

  return () => listeners.abort();
};

/** Keeps focus on the month buttons. Exported so tests can acknowledge it. */
export const TrackMonthSteps = Mount.makeStream("TrackMonthSteps", {}, (root: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => keepStepFocus(root)),
      (cleanup) => Effect.sync(cleanup),
    ),
  ),
);

/**
 * What a date box holds and reports. Dates are plain "2026-12-22" text. There
 * is no way to add classes or styles, and no way to draw one outside a `Field`.
 */
export type DateInputOptions<M> = {
  /** The value a `Field` of `kind: "popup"` hands to `control`. */
  readonly field: FieldPopupControl<M>;
  /**
   * The date, or `null` for an empty box. Store what `onChange` sends and pass
   * it back. Text that names no day, such as "" or "2026-02-30", shows an
   * empty box and sends nothing.
   */
  readonly value: string | null;
  /**
   * The message a change sends: a day picked from the calendar, or one typed,
   * sent on Enter or on leaving the box, so pressing Save at once loses
   * nothing. An emptied box sends `null`. Typed text that is no date, or one
   * outside `min` and `max`, sends nothing and the box goes back.
   */
  readonly onChange: (value: string | null) => M;
  /** The household's current day. The component never reads the clock. */
  readonly today: string;
  /** The first day that can be picked. Say the limit in the field's hint. */
  readonly min?: string | undefined;
  /** The last day that can be picked. */
  readonly max?: string | undefined;
  readonly required?: boolean | undefined;
  /** How dates are written and weeks start. The runtime's locale by default. */
  readonly locale?: string | undefined;
};

const step =
  "m-0 box-border flex size-target shrink-0 cursor-pointer appearance-none items-center justify-center rounded-control border border-solid border-transparent bg-transparent p-0 font-sans text-body text-accent touch-manipulation select-none tap-transparent focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus not-disabled:hover:bg-fill not-disabled:active:bg-fill-hover disabled:cursor-default disabled:opacity-50";

const day =
  "m-0 box-border flex h-target w-full appearance-none items-center justify-center rounded-control border border-solid p-0 font-sans text-body tabular-nums touch-manipulation select-none tap-transparent focus-visible:outline-3 focus-visible:outline-focus";

const dayLook = (state: {
  readonly selected: boolean;
  readonly today: boolean;
  readonly outside: boolean;
  readonly blocked: boolean;
}) => {
  const ring = state.today ? "border-accent" : "border-transparent";

  if (state.blocked) return `${ring} cursor-default bg-transparent text-muted opacity-40`;

  if (state.selected) {
    return "border-accent cursor-pointer bg-accent font-semibold text-on-accent focus-visible:outline-offset-1";
  }

  const ink = state.outside ? "text-muted" : "text-ink";

  return `${ring} cursor-pointer bg-transparent hover:bg-fill active:bg-fill-hover focus-visible:outline-offset-0 ${ink}`;
};

const view = <M>(
  h: Html.H<M>,
  options: DateInputOptions<M>,
  parts: Component.Headless.Parts<typeof DateInputState>,
): View.Content<M> => {
  const { field, locale, max, min, today, value } = options;
  const { calendar, picker } = parts;
  const [month] = calendar.months;
  const shown = DateTime.formatIsoDateUtc(month.month).slice(0, 7);
  const number = new Intl.NumberFormat(locale);
  const narrow = new Intl.DateTimeFormat(locale, { weekday: "narrow", timeZone: "UTC" });
  const floor = readDate(min) === null ? undefined : min;
  const ceiling = readDate(max) === null ? undefined : max;

  const stepper = (part: typeof calendar.next, label: string, icon: IconGlyph) =>
    part(h.button.class(step))
      .attr("aria-label", label)
      .children(h.span.class("flex rtl:-scale-x-100").children(Icon(h, { icon, size: 1.25 })));

  const grid = calendar.root(h.div.class("fd-date-calendar")).children(
    h.div
      .class("flex items-center justify-between gap-1")
      .children(
        stepper(calendar.previous, "Previous month", chevronLeft),
        month
          .heading(h.div.class("min-w-0 text-center text-body font-semibold"))
          .children(month.title),
        stepper(calendar.next, "Next month", chevronRight),
      ),
    h.div.class("fd-date-weeks").children(
      month.grid(h.table.class("m-0 w-full table-fixed border-collapse")).children(
        h.thead.children(
          h.tr.children(
            month.weeks[0]?.map((date, index) =>
              calendar
                .weekday({
                  element: h.th.class("h-8 p-0 text-center text-caption font-normal text-muted"),
                  index,
                })
                .children(DateTime.formatIntl(date, narrow)),
            ),
          ),
        ),
        h.tbody.children(
          month.weeks.map((week) =>
            h.tr.key(DateTime.formatIsoDateUtc(week[0] ?? month.month)).children(
              week.map((date) => {
                const iso = DateTime.formatIsoDateUtc(date);

                const look = dayLook({
                  selected: iso === value,
                  today: iso === today,
                  outside: !iso.startsWith(shown),
                  blocked:
                    (floor !== undefined && iso < floor) ||
                    (ceiling !== undefined && iso > ceiling),
                });

                return month.cell({ element: h.td.class("p-0"), date }).children(
                  month
                    .day({ element: h.button.class(`${day} ${look}`), date })
                    .forward((node) => picker.popover.close(node))
                    .forward((node) =>
                      node.elementAttrs.tabindex === "0" ? picker.popover.initialFocus(node) : node,
                    )
                    .children(number.format(DateTime.getPartUtc(date, "day"))),
                );
              }),
            ),
          ),
        ),
      ),
    ),
  );

  return PickerBox(h, {
    field,
    picker,
    input: (builder) => View.build(parts.field.input(picker.box(field.part(builder))), []),
    icon: calendarIcon,
    buttonName: `Choose date for ${field.label}`,
    children: [h.div.onMount(TrackMonthSteps()).children(grid)],
  });
};

/**
 * A box for one calendar date, such as when an event starts, that can be typed
 * or picked from a month. The month makes it work with no keyboard. It has no
 * ranges, times or presets. Draw it as a popup `Field`'s control:
 * `Field(h, { key, label, kind: "popup", control: (field) => DateInput(h, { field, value, today, onChange }) })`.
 */
export const DateInput = <M>(h: Html.H<M>, options: DateInputOptions<M>): View.Node<M> => {
  const { field, locale, max, min, required, today, value } = options;

  return DateInputState(h, {
    props: { value, today, min, max, required, locale, disabled: field.disabled },
    onEmit: { Changed: (event) => options.onChange(event.value) },
    view: (parts) => view(h, options, parts),
  });
};
