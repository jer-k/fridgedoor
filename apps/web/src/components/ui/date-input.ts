import { DateTime, Effect, Option, Schema, Stream } from "effect";
import { Mount, UiSchema, View, type Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { Calendar } from "effect/ui/kit";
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

/** The month to open on: the value's, else today's, moved inside the limits. */
const openingMonth = (props: typeof DateProps.Type) => {
  const min = readDate(props.min);
  const max = readDate(props.max);
  let date = readDate(props.value) ?? DateTime.makeUnsafe(`${props.today}T00:00:00Z`);

  if (min !== null && DateTime.isLessThan(date, min)) date = min;

  if (max !== null && DateTime.isGreaterThan(date, max)) date = max;

  return firstOfMonth(date);
};

const Events = UiSchema.TaggedEnum({ Changed: { value: Schema.NullOr(Schema.String) } });

/** Exact input stays separate from the ISO date used by household operations. */
export const DateDraft = Schema.Struct({
  text: Schema.NullOr(Schema.String),
  attempted: Schema.Boolean,
});

/** Start here for each new edit, and reset after committing or picking a day. */
export const emptyDateDraft: typeof DateDraft.Type = { text: null, attempted: false };

type DateEntry = {
  readonly draft: typeof DateDraft.Type;
  readonly value: string | null;
  readonly locale?: string | undefined;
  readonly min?: string | undefined;
  readonly max?: string | undefined;
  readonly required?: boolean | undefined;
};

const direction = /[\u061c\u200e\u200f]/gu;

/** Use Gregorian days and the same digit set and field order for reading and writing. */
const dateFormat = (locale: string | undefined) => {
  const format = new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    calendar: "gregory",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  const digits = new Intl.NumberFormat(locale, {
    useGrouping: false,
    numberingSystem: format.resolvedOptions().numberingSystem,
  });

  const year = new Intl.NumberFormat(locale, {
    useGrouping: false,
    numberingSystem: format.resolvedOptions().numberingSystem,
    minimumIntegerDigits: 4,
  });

  const toAscii = new Map(
    Array.from({ length: 10 }, (_, i) => [digits.format(i), String(i)] as const),
  );

  const parts = format.formatToParts(Date.UTC(2026, 10, 26));
  const order = parts.filter((p) => p.type !== "literal").map((p) => p.type);

  const labels: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {
    year: "YYYY",
    month: "MM",
    day: "DD",
  };

  /** Reserve hyphenated year-first input for ISO. Use slashes for mixed separators and spaces. */
  const separators = parts
    .slice(1, -1)
    .filter((p) => p.type === "literal")
    .map((p) => p.value.replace(direction, "").trim());

  const slashes =
    (order[0] === "year" && order[1] === "day") ||
    separators.length !== 2 ||
    separators[0] !== separators[1] ||
    !["-", ".", "/"].includes(separators[0] ?? "");

  const last = parts.at(-1);

  const suffix =
    !slashes && last?.type === "literal" ? last.value.replace(direction, "").trim() : "";

  const render = (fields: Array<Intl.DateTimeFormatPart>, replacement: typeof labels) =>
    (slashes ? fields.filter((p) => p.type !== "literal") : fields)
      .map(({ type, value }) => replacement[type] ?? value)
      .join(slashes ? "/" : "");

  const pattern = render(parts, labels).replace(direction, "");

  const show = (value: string | null | undefined) => {
    const date = readDate(value);

    if (date === null) return "";

    return render(format.formatToParts(DateTime.toDateUtc(date)), {
      year: year.format(DateTime.getPartUtc(date, "year")),
    });
  };

  const parse = (raw: string) => {
    const text = Array.from(raw.replace(direction, "").trim(), (c) => toAscii.get(c) ?? c).join("");

    if (/^\d{4}\s*-/u.test(text)) return readDate(text) === null ? null : text;

    const local =
      suffix !== "" && text.endsWith(suffix) ? text.slice(0, -suffix.length).trimEnd() : text;

    const numbers = local.match(/^(\d{1,4})\s*([./-])\s*(\d{1,4})\s*\2\s*(\d{1,4})(\.?)$/u);

    if (!numbers || (numbers[5] && numbers[2] !== ".")) return null;
    const tokens = [numbers[1], numbers[3], numbers[4]];
    const y = tokens[order.indexOf("year")];
    const m = tokens[order.indexOf("month")];
    const d = tokens[order.indexOf("day")];

    if (y?.length !== 4 || !m || m.length > 2 || !d || d.length > 2) return null;
    const iso = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;

    return readDate(iso) === null ? null : iso;
  };

  return { show, parse, pattern };
};

const formats = new Map<string | undefined, ReturnType<typeof dateFormat>>();

/** Resolve the current text even before blur. Undefined blocks submission, null is an allowed clear. */
export const checkDate = ({ draft, value, required, locale, min, max }: DateEntry) => {
  let format = formats.get(locale);

  if (format === undefined) {
    format = dateFormat(locale);
    formats.set(locale, format);
  }

  const saved = readDate(value) === null ? null : value;
  const text = draft.text ?? format.show(saved);
  const blank = text === "";
  const day = draft.text === null ? saved : blank ? null : format.parse(text);
  const missing = day === null && (required || !blank);

  const outside =
    day !== null && ((min !== undefined && day < min) || (max !== undefined && day > max));

  const valid = !missing && !outside;

  const range =
    min && max
      ? ` between ${format.show(min)} and ${format.show(max)}`
      : min
        ? ` on or after ${format.show(min)}`
        : max
          ? ` on or before ${format.show(max)}`
          : "";

  return {
    text,
    value: valid ? day : undefined,
    changed: draft.text !== null && (day !== saved || (!valid && text !== format.show(saved))),
    error:
      !valid && draft.attempted ? `Enter a valid date${range} (${format.pattern}).` : undefined,
  };
};

const MonthMessage = UiSchema.TaggedEnum({
  RequestedMonth: { month: Schema.DateTimeUtc },
  PickedDay: { date: Schema.DateTimeUtc },
});

/**
 * Holds which month shows. Draw it inside the popup, so each opening starts on
 * the value's month. The kit's Calendar takes a moment to follow a new month
 * and drops focus that lands meanwhile, so it must not wait behind a closed
 * popup while the value changes.
 */
const DateMonth = Html.component({
  name: "DateMonth",
  props: DateProps,
  model: Schema.Struct({ month: Schema.DateTimeUtc }),
  message: MonthMessage,
  events: Events,
  restore: false,
}).make({
  init: ({ props }) => ({ month: openingMonth(props) }),
  update: {
    RequestedMonth: ($, { month }) => $.evolve({ month }),
    PickedDay: ($, { date }) => {
      const value = DateTime.formatIsoDateUtc(date);

      return $.emit(Events.Changed({ value }));
    },
  },
  parts: (p, model) =>
    p.child(Calendar, {
      props: {
        value: readDate(p.props.value),
        month: model.month,
        today: DateTime.makeUnsafe(`${p.props.today}T00:00:00Z`),
        min: readDate(p.props.min) ?? undefined,
        max: readDate(p.props.max) ?? undefined,
        locale: p.props.locale,
        disabled: p.props.disabled,
      },
      onEmit: {
        Picked: ({ date }) => MonthMessage.PickedDay({ date }),
        RequestedMonth: ({ month }) => MonthMessage.RequestedMonth({ month }),
      },
      parts: (calendar) => calendar,
    }),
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
export type DateInputOptions<M> = DateEntry & {
  readonly onDraft: (draft: typeof DateDraft.Type) => M;
  /** The value a `Field` of `kind: "popup"` hands to `control`. */
  readonly field: FieldPopupControl<M>;
  /** Store the picked or committed day and reset the draft. Only an optional clear sends null. */
  readonly onChange: (value: string | null) => M;
  /** The household's current day. The component never reads the clock. */
  readonly today: string;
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

const monthView = <M>(
  h: Html.H<M>,
  options: DateInputOptions<M>,
  picker: Component.Headless.Parts<typeof PickerState>,
  calendar: Component.Headless.Parts<typeof DateMonth>,
): View.Content<M> => {
  const { locale, max, min, today, value } = options;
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

  return calendar.root(h.div.class("fd-date-calendar")).children(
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
};

/**
 * Keep one draft per field. Read checkDate(options) on submit as a tap can
 * submit without a blur. Pass its error to Field and mark the draft attempted
 * on rejection. Only a valid commit, explicit clear or picker replaces text.
 */
export const DateInput = <M>(h: Html.H<M>, options: DateInputOptions<M>): View.Node<M> => {
  const { field, locale, max, min, required, today, value, draft, onDraft, onChange } = options;
  const props = { value, today, min, max, required, locale, disabled: field.disabled };
  const current = checkDate(options);

  const commit = (enter: boolean) => {
    if (field.disabled) return undefined;

    if (current.value === undefined)
      return enter ? onDraft({ ...draft, attempted: true }) : undefined;

    if (draft.text === null) return undefined;

    return current.changed ? onChange(current.value) : onDraft(emptyDateDraft);
  };

  return PickerState(h, {
    props: { disabled: field.disabled },
    onEmit: { Closed: () => undefined },
    view: (picker) =>
      PickerBox(h, {
        field,
        picker,
        input: (builder) =>
          View.build(
            picker
              .box(field.part(builder))
              .attr("type", "text")
              .attr("required", required ? "" : undefined)
              .disabled(field.disabled)
              .value(current.text)
              .on("input", ({ value: text }) => onDraft({ text, attempted: false }))
              .on("blur", ({ disabled }) => (disabled ? undefined : commit(false)))
              .on("keydown", ({ key, composing, alt, ctrl, meta, shift }) =>
                key === "Enter" && !composing && !alt && !ctrl && !meta && !shift
                  ? commit(true)
                  : undefined,
              ),
            [],
          ),
        icon: calendarIcon,
        buttonName: `Choose date for ${field.label}`,
        children: [
          h.div.onMount(TrackMonthSteps()).children(
            DateMonth(h, {
              props,
              onEmit: {
                Changed: ({ value: day }) =>
                  day === value ? onDraft(emptyDateDraft) : onChange(day),
              },
              view: (calendar) => monthView(h, options, picker, calendar),
            }),
          ),
        ],
      }),
  });
};
