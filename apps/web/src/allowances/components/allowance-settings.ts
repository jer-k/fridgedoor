import {
  AllowanceAccount,
  AllowanceCandidate,
  AllowanceChore,
  AllowanceEntry,
} from "@fridgedoor/domain/allowances";
import { Clock, Effect, Layer, Match, Predicate, Queue, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpClientError } from "effect/http";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Mount, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Checkbox } from "#components/ui/checkbox";
import { Dialog, type DialogPart } from "#components/ui/dialog";
import { Stack } from "#components/ui/stack";
import { Heading } from "#components/ui/heading";
import { Text } from "#components/ui/text";
import { Row } from "#components/ui/row";
import { pencil } from "#components/ui/icons/pencil";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { Field } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { DiscardQuestion } from "#components/discard-question";
import { Select } from "#components/ui/select";
import { allowanceAmount, parseAllowanceAmount } from "#domain/allowances/allowance-amount";
import { guardConfirmationPress } from "#components/confirmation-press";
import { AllowanceHistory } from "../queries/allowance-history.ts";
import { ListAllowances } from "../queries/list-allowances.ts";
import { ReviewAllowances } from "../queries/review-allowances.ts";
import { AllowancesApi } from "#api/services/api";
import { HouseholdChanges } from "#household-changes/services/household-changes";
import { chevronDown } from "#components/ui/icons/chevron-down";
import { chevronUp } from "#components/ui/icons/chevron-up";
import "./allowance-settings.css";

const Draft = UiSchema.TaggedEnum({
  Weekly: { account: AllowanceAccount },
  Chore: { chore: AllowanceChore },
  Approval: { account: AllowanceAccount, candidates: Schema.Array(AllowanceCandidate) },
  Decline: { account: AllowanceAccount, candidates: Schema.Array(AllowanceCandidate) },
  Payment: { account: AllowanceAccount },
  ClearCredit: { account: AllowanceAccount },
  Correction: { entry: AllowanceEntry, original: Schema.NullOr(AllowanceEntry) },
});

type Draft = typeof Draft.Type;

const ReviewRequired = Schema.TaggedStruct("ReviewRequired", { memberId: Schema.String });

const Outcome = Schema.Union([
  Schema.Literals(["saved", "changed", "rejected", "uncertain"]),
  ReviewRequired,
]);

const Message = UiSchema.TaggedEnum({
  Toggled: {},
  Refreshed: {},
  ChangedMembers: { ids: Schema.Array(Schema.String) },
  PickedMember: { id: Schema.String },
  ToggledCandidate: { candidate: AllowanceCandidate },
  Opened: { draft: Draft, triggerId: Schema.String },
  RequestedClose: { discard: Schema.Boolean },
  ClickedKeepEditing: {},
  LostTrigger: {},
  Edited: { value: Schema.String },
  Confirmed: {},
  IgnoredConfirmationPress: {},
  Finished: { outcome: Outcome, requestId: Schema.NullOr(Schema.String) },
});

type Message = typeof Message.Type;

const Model = Schema.Struct({
  open: Schema.Boolean,
  memberId: Schema.NullOr(Schema.String),
  selected: Schema.Array(AllowanceCandidate),
  draft: Schema.NullOr(Draft),
  triggerId: Schema.NullOr(Schema.String),
  value: Schema.String,
  busy: Schema.Boolean,
  asking: Schema.Boolean,
  outcome: Schema.NullOr(Outcome),
  requestId: Schema.NullOr(Schema.String),
  notice: Schema.String,
  ignoredPress: Schema.Boolean,
});

type Model = typeof Model.Type;

const cardTitle = Html.ref("AllowanceTitle", "h3");

const saveStatus = Html.ref("AllowanceSaveStatus", "p");

/**
 * Try the trigger first, then report whether the heading needs focus. The page
 * can still be inert when the dialog's content goes. After Discard, the
 * closing editor can briefly take focus back from the question. Wait for
 * the editor to leave before deciding whether focus has already moved.
 */
const returnFocus = (card: HTMLDivElement, triggerId: string) =>
  Effect.callback<boolean>((resume, signal) => {
    const doc = card.ownerDocument;

    const attempt = () => {
      if (signal.aborted) return;

      if (card.isConnected && card.querySelector("[role=dialog]") !== null) return;

      if (card.isConnected && doc.activeElement === doc.body) {
        const trigger = doc.getElementById(triggerId);

        if ((trigger ?? card).closest("[inert]") !== null) return;
        trigger?.focus();
      }

      observer.disconnect();
      resume(Effect.succeed(card.isConnected && doc.activeElement === doc.body));
    };

    const observer = new MutationObserver(attempt);
    observer.observe(doc, { subtree: true, attributes: true, attributeFilter: ["inert"] });
    observer.observe(card, { subtree: true, childList: true });
    signal.addEventListener("abort", () => observer.disconnect());
    queueMicrotask(attempt);
  });

/**
 * A peer can settle the review while its dialog is open, which removes the
 * trigger or replaces it with a new element that the dialog doesn't know.
 */
const RestoreAllowanceFocus = Mount.makeStream(
  "RestoreAllowanceFocus",
  { args: { open: Schema.Boolean, triggerId: Schema.NullOr(Schema.String) } },
  (card: HTMLDivElement, _, changes) =>
    changes.pipe(
      Stream.switchMap(({ open, triggerId }) =>
        open || triggerId === null ? Stream.empty : Stream.fromEffect(returnFocus(card, triggerId)),
      ),
      Stream.filter((lost) => lost),
      Stream.map(() => Message.LostTrigger()),
    ),
);

const GuardAllowancePress = Mount.makeStream("GuardAllowancePress", {}, (wrapper: HTMLDivElement) =>
  Stream.callback<Message>((queue) =>
    Effect.callback<never>((_, signal) => {
      const button = wrapper.querySelector("button");

      if (button !== null)
        guardConfirmationPress(
          button,
          performance.now() + 500,
          () => Queue.offerUnsafe(queue, Message.IgnoredConfirmationPress()),
          signal,
        );
    }),
  ),
);

const allowanceReads = () => [ListAllowances, ReviewAllowances, AllowanceHistory];

class RefreshAllowances extends Command.Service<RefreshAllowances>()("allowances/Refresh", {
  invalidates: allowanceReads,
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

class WriteAllowance extends Command.Service<WriteAllowance>()("allowances/Write", {
  args: {
    draft: Draft,
    value: Schema.String,
    amountMinor: Schema.Int,
    retryId: Schema.NullOr(Schema.String),
  },
  success: Message,
  invalidates: allowanceReads,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      AllowancesApi,
      ({ allowances }) =>
        ({ draft, value, amountMinor, retryId }) =>
          Effect.suspend(() => {
            const requestId = retryId ?? SecureRandom.uuidV4Unsafe();
            const confirmation = { requestId, confirmed: true } as const;

            const write = Draft.match(draft, {
              Weekly: ({ account }) =>
                allowances
                  .setWeekly({
                    params: { memberId: account.memberId },
                    payload: { amountMinor, version: account.weekly.version },
                  })
                  .pipe(Effect.asVoid),
              Chore: ({ chore }) =>
                allowances
                  .setChore({
                    params: { taskId: chore.taskId },
                    payload: { amountMinor, version: chore.version },
                  })
                  .pipe(Effect.asVoid),
              Approval: ({ account, candidates }) =>
                allowances
                  .approve({
                    payload: {
                      ...confirmation,
                      memberId: account.memberId,
                      selections: candidates.map(({ id, version }) => ({ id, version })),
                    },
                  })
                  .pipe(Effect.asVoid),
              Decline: ({ account, candidates }) =>
                allowances
                  .decline({
                    payload: {
                      ...confirmation,
                      memberId: account.memberId,
                      reason: value.trim(),
                      selections: candidates.map(({ id, version }) => ({ id, version })),
                    },
                  })
                  .pipe(Effect.asVoid),
              ClearCredit: ({ account }) =>
                allowances
                  .clearCredit({
                    payload: {
                      ...confirmation,
                      memberId: account.memberId,
                      balanceVersion: account.balanceVersion,
                      amountMinor: -account.balanceMinor,
                      reason: value.trim(),
                    },
                  })
                  .pipe(Effect.asVoid),
              Payment: ({ account }) =>
                allowances
                  .markPaid({
                    payload: {
                      ...confirmation,
                      memberId: account.memberId,
                      balanceVersion: account.balanceVersion,
                      amountMinor: account.balanceMinor,
                    },
                  })
                  .pipe(Effect.asVoid),
              Correction: ({ entry }) =>
                allowances
                  .correct({
                    payload: { ...confirmation, entryId: entry.id, reason: value.trim() },
                  })
                  .pipe(Effect.asVoid),
            });

            return write.pipe(
              Effect.timeout("8 seconds"),
              Effect.match({
                onSuccess: () => Message.Finished({ outcome: "saved", requestId: null }),
                onFailure: (error) => {
                  if (Predicate.isTagged(error, "AllowanceReviewRequired"))
                    return Message.Finished({
                      outcome: ReviewRequired.make({ memberId: error.memberId }),
                      requestId: null,
                    });

                  const changed =
                    Predicate.isTagged(error, "Conflict") || Predicate.isTagged(error, "NotFound");

                  const status = HttpClientError.isHttpClientError(error)
                    ? error.response?.status
                    : undefined;

                  const invalid =
                    retryId === null &&
                    status !== undefined &&
                    status >= 400 &&
                    status < 500 &&
                    status !== 408 &&
                    status !== 429;

                  const outcome = changed ? "changed" : invalid ? "rejected" : "uncertain";

                  return Message.Finished({
                    outcome,
                    requestId: outcome === "uncertain" && !isRate(draft) ? requestId : null,
                  });
                },
              }),
            );
          }),
    ),
  );
}

const current = <A, E>(result: AsyncResult.AsyncResult<A, E>) =>
  AsyncResult.isSuccess(result) ? result.value : undefined;

const isRate = (draft: Draft) => Draft.guards.Weekly(draft) || Draft.guards.Chore(draft);

const needsReason = (draft: Draft) =>
  Draft.guards.Correction(draft) || Draft.guards.Decline(draft) || Draft.guards.ClearCredit(draft);

const valid = (draft: Draft, value: string) => {
  if (isRate(draft)) {
    const amount = parseAllowanceAmount(value);

    return (
      amount !== undefined &&
      (!(Draft.guards.Chore(draft) && !draft.chore.eligible) || amount === 0)
    );
  }

  return !needsReason(draft) || (value.trim().length > 0 && value.trim().length <= 240);
};

const samePick = (a: AllowanceCandidate, b: AllowanceCandidate) =>
  a.id === b.id && a.version === b.version;

const selectedCandidates = (
  candidates: readonly AllowanceCandidate[],
  selected: readonly AllowanceCandidate[],
) => candidates.filter((candidate) => selected.some((pick) => samePick(candidate, pick)));

const initialValue = Draft.match({
  Weekly: ({ account }) => allowanceAmount(account.weekly.amountMinor),
  Chore: ({ chore }) => allowanceAmount(chore.amountMinor),
  Approval: () => "",
  Decline: () => "",
  ClearCredit: () => "",
  Payment: () => "",
  Correction: () => "",
});

function changed(draft: Draft, value: string) {
  if (Draft.guards.Weekly(draft))
    return parseAllowanceAmount(value) !== draft.account.weekly.amountMinor;

  if (Draft.guards.Chore(draft)) return parseAllowanceAmount(value) !== draft.chore.amountMinor;

  return needsReason(draft) && value !== "";
}

const savedNotice = Draft.match({
  Weekly: () => "Weekly allowance saved.",
  Chore: () => "Chore bonus saved.",
  Approval: () => "Selected earnings approved.",
  Decline: () => "Selected earnings declined.",
  ClearCredit: () => "Credit cleared.",
  Payment: () => "Payment recorded.",
  Correction: () => "Correction recorded.",
});

const errorNotice = (
  outcome: Model["outcome"],
  requestId: string | null,
  memberName: string | undefined,
) => {
  if (Predicate.isTagged(outcome, "ReviewRequired")) {
    const pending =
      memberName === undefined
        ? "A bonus for this chore is waiting for approval."
        : `${memberName} has a bonus for this chore waiting for approval.`;

    return `${pending} Approve or decline it before turning the bonus off.`;
  }

  if (outcome === "changed") return "This review changed. Close it and check the latest details.";

  if (outcome === "rejected")
    return "The server rejected this request. Check the details before trying again.";

  if (outcome === "uncertain") {
    return requestId === null
      ? "Couldn’t confirm this change. Close and check the saved rate before trying again."
      : "Couldn’t confirm the result. Retry this same request or check the ledger.";
  }

  return "";
};

const refreshOnMonday = (deadline: number) =>
  Stream.unwrap(
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      yield* Effect.sleep(deadline > now ? deadline - now : "30 seconds");

      return Stream.tick("30 seconds").pipe(Stream.as(Message.Refreshed()));
    }),
  );

export const AllowanceSettingsNoDeps = Html.component({
  name: "AllowanceSettings",
  props: Schema.Struct({
    locale: Schema.String,
    timeZone: Schema.String,
    headingLevel: Schema.optionalKey(Schema.Literal(3)),
  }),
  model: Model,
  message: Message,
  restore: false,
  queries: {
    overview: {
      query: ListAllowances,
      args: ({ model }) => (model.open ? {} : undefined),
      onChange: (result) => {
        const overview = current(result);

        return overview === undefined || result.waiting
          ? undefined
          : Message.ChangedMembers({ ids: overview.accounts.map((row) => row.memberId) });
      },
    },
    review: {
      query: ReviewAllowances,
      dropPrevious: true,
      args: ({ model }) =>
        model.open && model.memberId !== null ? { memberId: model.memberId } : undefined,
    },
    history: { query: AllowanceHistory, args: ({ model }) => (model.open ? {} : undefined) },
  },
}).make({
  init: () => ({
    open: false,
    memberId: null,
    selected: [],
    draft: null,
    triggerId: null,
    value: "",
    busy: false,
    asking: false,
    outcome: null,
    requestId: null,
    notice: "",
    ignoredPress: false,
  }),
  subscriptions: ({ model, queries }) => {
    const weekly = AsyncResult.getOrElse(queries.review, () => null)?.account.weekly;

    return [
      model.open &&
        weekly !== undefined &&
        Subscription.make(
          "allowance-week",
          Temporal.PlainDate.from(weekly.nextEffectiveFrom).toZonedDateTime(weekly.timeZone)
            .epochMilliseconds,
          refreshOnMonday,
        ),
      model.open &&
        Subscription.make(
          "allowance-changes",
          Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.Refreshed())),
        ),
    ];
  },
  update: {
    Toggled: ($) => $.evolve({ open: !$.model.open, notice: "" }),
    Refreshed: ($) => $.run(RefreshAllowances.make({})),
    ChangedMembers: ($, { ids }) => {
      const { memberId } = $.model;

      return memberId !== null && ids.includes(memberId)
        ? $.model
        : $.evolve({ memberId: ids[0] ?? null, selected: [] });
    },
    PickedMember: ($, { id }) => $.evolve({ memberId: id, selected: [], notice: "" }),
    ToggledCandidate: ($, { candidate }) => {
      const selected = $.model.selected;
      const toggled = selected.some((pick) => samePick(candidate, pick));
      const remaining = selected.filter((pick) => pick.id !== candidate.id);

      return $.evolve({ selected: toggled ? remaining : [...remaining, candidate] });
    },
    Opened: ($, { draft, triggerId }) =>
      $.evolve({
        draft,
        triggerId,
        value: initialValue(draft),
        outcome: null,
        requestId: null,
        notice: "",
        ignoredPress: false,
      }),
    Edited: ($, { value }) => {
      const { busy, outcome } = $.model;

      return busy || outcome === "uncertain" || outcome === "changed"
        ? $.model
        : $.evolve({ value, outcome: null, ignoredPress: false });
    },
    IgnoredConfirmationPress: ($) => $.evolve({ ignoredPress: true }),
    RequestedClose: ($, { discard }) => {
      const { busy, draft, value, outcome } = $.model;

      if (busy || draft === null) return $.model;

      if (!discard && (outcome === "uncertain" || changed(draft, value)))
        return $.evolve({ asking: true });

      return $.evolve({ draft: null, outcome: null, requestId: null, asking: false });
    },
    LostTrigger: ($) =>
      $.model.draft === null ? $.run(HtmlCommand.focus(cardTitle, () => Component.noop)) : $.model,
    ClickedKeepEditing: ($) => $.evolve({ asking: false }),
    Confirmed: ($) => {
      const { draft, value, busy, requestId, outcome } = $.model;

      if (
        draft === null ||
        $.model.asking ||
        busy ||
        !valid(draft, value) ||
        (outcome !== null && requestId === null)
      )
        return $.model;

      return $.evolve({ busy: true, outcome: null, ignoredPress: false }).run(
        WriteAllowance.make({
          draft,
          value,
          amountMinor: parseAllowanceAmount(value) ?? 0,
          retryId: requestId,
        }).pipe(Command.afterRefetch("4 seconds")),
      );
    },
    Finished: ($, { outcome, requestId }) => {
      const { draft } = $.model;

      if (outcome !== "saved" || draft === null) {
        const next = $.evolve({ outcome, requestId, busy: false });

        return Predicate.isTagged(outcome, "ReviewRequired")
          ? next.run(HtmlCommand.focus(saveStatus, () => Component.noop))
          : next;
      }

      const next = $.evolve({
        draft: null,
        outcome: null,
        requestId: null,
        busy: false,
        selected:
          Draft.guards.Approval(draft) || Draft.guards.Decline(draft) ? [] : $.model.selected,
        notice: savedNotice(draft),
      });

      return Draft.guards.Weekly(draft) || (Draft.guards.Chore(draft) && draft.chore.eligible)
        ? next
        : next.run(HtmlCommand.focus(cardTitle, () => Component.noop));
    },
  },
  view: (h, model) => allowanceView(h, model),
});

type AllowanceView = Html.H<Message> & {
  readonly props: {
    readonly headingLevel?: 3;
    readonly locale: string;
    readonly timeZone: string;
  };
  readonly queries: {
    readonly overview: AsyncResult.AsyncResult<
      {
        readonly accounts: readonly AllowanceAccount[];
        readonly chores: readonly AllowanceChore[];
      },
      unknown
    >;
    readonly review: AsyncResult.AsyncResult<
      {
        readonly account: AllowanceAccount;
        readonly candidates: readonly AllowanceCandidate[];
      },
      unknown
    >;
    readonly history: AsyncResult.AsyncResult<
      { readonly entries: readonly AllowanceEntry[] },
      unknown
    >;
  };
};

const reviewButton = <const Label extends string>(
  h: Html.H<Message>,
  id: string,
  label: Label,
  draft: Draft,
  options: {
    readonly disabled?: boolean;
    readonly accessibleLabel?: `${string}${NoInfer<Label>}${string}`;
    readonly describedBy?: string;
  } = {},
) => {
  const trigger = {
    id,
    opensDialog: true,
    onPress: Message.Opened({ draft, triggerId: id }),
    disabled: options.disabled,
    describedBy: options.describedBy,
  };

  if (Draft.guards.Weekly(draft) || Draft.guards.Chore(draft))
    return Button(h, {
      iconOnly: true,
      ...trigger,
      icon: pencil,
      label: options.accessibleLabel ?? label,
    });

  return Button(h, { ...trigger, label, accessibleLabel: options.accessibleLabel });
};

const choreContext = (chore: AllowanceChore) =>
  [chore.assigneeNames.join(", "), chore.partsOfDay.join(", ")].filter(Boolean).join(" · ");

const wrapLabel = (h: Html.H<Message>, label: string) =>
  h.span(label.split(/(?<=[/_])/u).flatMap((part, index) => [index > 0 && h.wbr, part]));

const sourceLabel = Match.type<AllowanceEntry["source"]>().pipe(
  Match.tagsExhaustive({
    Weekly: ({ weekStart, timeZone }) => `Week of ${weekStart} (${timeZone})`,
    Chore: ({ taskTitle, partOfDay }) =>
      partOfDay === null ? taskTitle : `${taskTitle} · ${partOfDay}`,
    Payment: () => "Payment",
    CreditCleared: ({ reason }) => `Credit cleared · ${reason}`,
    Correction: ({ reason }) => `Correction · ${reason}`,
  }),
);

const stamp = (locale: string, instant: string, timeZone: string) =>
  new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZone,
    timeZoneName: "shortOffset",
  })
    .formatToParts(new Date(instant))
    .map(({ type, value }, index, parts) => {
      if (type !== "literal" || !/^\s+$/u.test(value)) return value;
      const before = parts[index - 1]?.type;
      const after = parts[index + 1]?.type;

      const joinsClock =
        (before === "dayPeriod" && after === "hour") ||
        (before === "second" && after === "dayPeriod");

      return joinsClock ? "\u00a0" : value;
    })
    .join("");

const sourceDetails = (locale: string, source: AllowanceEntry["source"]) => {
  if (!Predicate.isTagged(source, "Chore")) return "";

  const zone = source.completionTimeZone;
  const occurrence = source.occurrenceKey === "once" ? "" : ` · Slot ${source.occurrenceKey}`;

  return `Completed ${stamp(locale, source.completedAt, zone ?? "UTC")} · ${zone === undefined ? "Board time zone unavailable" : zone} · Chore ${source.taskId}${occurrence}`;
};

const entryLabel = (entry: AllowanceEntry) => {
  if (entry.decline === undefined) return sourceLabel(entry.source);

  return entry.id === entry.decline.earningEntryId
    ? `Declined earning · ${sourceLabel(entry.source)}`
    : "Decline offset";
};

const entryDate = (locale: string, timeZone: string, entry: AllowanceEntry) =>
  stamp(locale, entry.recordedAt, timeZone);

function entryRoot(entry: AllowanceEntry, byId: ReadonlyMap<string, AllowanceEntry>) {
  let root = entry;
  const seen = new Set([entry.id]);

  while (Predicate.isTagged(root.source, "Correction")) {
    const parent = byId.get(root.source.entryId);

    if (parent === undefined || seen.has(parent.id)) break;

    seen.add(parent.id);
    root = parent;
  }

  return root;
}

const total = (candidates: readonly AllowanceCandidate[]) =>
  candidates.reduce((amount, candidate) => amount + candidate.amountMinor, 0);

type MemberIdentity = Pick<AllowanceAccount, "memberId" | "memberName">;

type MemberLabel = (member: MemberIdentity) => string;

function memberLabels(
  accounts: readonly AllowanceAccount[],
  entries: readonly AllowanceEntry[],
): MemberLabel {
  const owners = new Map<string, string | null>();
  const key = (name: string) => name.normalize().toLowerCase().replace(/\s+/gu, " ").trim();

  for (const { memberName, memberId } of [...accounts, ...entries]) {
    const name = key(memberName);
    const owner = owners.get(name);
    owners.set(name, owner === undefined || owner === memberId ? memberId : null);
  }

  return ({ memberId, memberName }) => {
    const owner = owners.get(key(memberName));

    return owner === undefined || owner === memberId
      ? memberName
      : `${memberName} · Member ${memberId}`;
  };
}

function reviewView(
  h: Html.H<Message>,
  review: {
    readonly account: AllowanceAccount;
    readonly candidates: readonly AllowanceCandidate[];
  },
  model: Model,
  locale: string,
  memberLabel: MemberLabel,
  level: 2 | 3,
) {
  const { account, candidates } = review;
  const name = memberLabel(account);
  const selected = selectedCandidates(candidates, model.selected);
  const waiting = selected.length === 0 || selected.length > 50;
  const balance = allowanceAmount(Math.abs(account.balanceMinor));

  return Stack(h, {
    children: [
      h.div.class("allowance-row").children(
        Stack(h, {
          gap: "small",
          children: [
            name !== account.memberName && Text(h, { children: [h.strong(name)] }),
            Row(h, {
              justify: "end",
              grow: "first",
              gap: "small",
              children: [
                Text(h, {
                  children: [h.strong(balance), account.balanceMinor < 0 ? " credit" : " owed"],
                }),
                account.balanceMinor > 0 &&
                  reviewButton(h, "allowance-payment", "Mark paid", Draft.Payment({ account }), {
                    accessibleLabel: `Mark paid for ${name}`,
                  }),
                account.balanceMinor < 0 &&
                  reviewButton(
                    h,
                    "allowance-credit",
                    "Clear credit",
                    Draft.ClearCredit({ account }),
                    {
                      accessibleLabel: `Clear credit for ${name}`,
                    },
                  ),
              ],
            }),
            Row(h, {
              justify: "end",
              grow: "first",
              gap: "small",
              children: [
                Text(h, {
                  children: [
                    `Weekly rate ${allowanceAmount(account.weekly.amountMinor)}`,
                    account.weekly.effectiveFrom === null
                      ? null
                      : ` · From Monday ${account.weekly.effectiveFrom}`,
                    h.span.class("allowance-meta").children(wrapLabel(h, account.weekly.timeZone)),
                  ],
                }),
                reviewButton(h, "allowance-weekly", "Edit weekly rate", Draft.Weekly({ account }), {
                  accessibleLabel: `Edit weekly rate for ${name}`,
                }),
              ],
            }),
          ],
        }),
      ),
      Heading(h, { level: level === 3 ? 4 : 3, children: ["Review earnings"] }),
      candidates.length === 0
        ? Text(h, { children: ["No earnings are waiting for approval."] })
        : Stack(h, {
            children: [
              Stack(h, {
                element: h.ul,
                gap: "small",
                children: [
                  candidates.map((candidate) => {
                    const details = sourceDetails(locale, candidate.source);
                    const amount = allowanceAmount(candidate.amountMinor);

                    return h.li.key(candidate.id).children(
                      h.label.class("allowance-candidate").children(
                        Checkbox(h, {
                          key: candidate.id,
                          label: [sourceLabel(candidate.source), details, amount]
                            .filter(Boolean)
                            .join(" ")
                            .replaceAll("\u00a0", " "),
                          checked: selected.some((pick) => samePick(candidate, pick)),
                          onToggle: () => Message.ToggledCandidate({ candidate }),
                        }),
                        h.span.children(
                          wrapLabel(h, sourceLabel(candidate.source)),
                          details === ""
                            ? null
                            : h.span.class("allowance-meta").children(wrapLabel(h, details)),
                        ),
                        h.strong(amount),
                      ),
                    );
                  }),
                ],
              }),
              selected.length > 50 &&
                Text(h, { children: ["Select up to 50 earnings at a time."] }),
              h.p
                .class("allowance-status")
                .attr("role", "status")
                .children(`${selected.length} selected · ${allowanceAmount(total(selected))}`),
              Row(h, {
                justify: "end",
                gap: "small",
                children: [
                  reviewButton(
                    h,
                    "allowance-approval",
                    "Review",
                    Draft.Approval({ account, candidates: selected }),
                    { accessibleLabel: "Review selected earnings", disabled: waiting },
                  ),
                  reviewButton(
                    h,
                    "allowance-decline",
                    "Review decline",
                    Draft.Decline({ account, candidates: selected }),
                    {
                      disabled: waiting,
                    },
                  ),
                ],
              }),
            ],
          }),
    ],
  });
}

function historyView(
  h: Html.H<Message>,
  entries: readonly AllowanceEntry[],
  accounts: readonly AllowanceAccount[] | undefined,
  locale: string,
  timeZone: string,
  memberLabel: MemberLabel,
) {
  const currentMembers = new Set(accounts?.map((account) => account.memberIncarnation));

  const reversed = new Set(
    entries.flatMap(({ source }) =>
      Predicate.isTagged(source, "Correction") ? [source.entryId] : [],
    ),
  );

  const byId = new Map(entries.map((entry) => [entry.id, entry]));

  return entries.length === 0
    ? Text(h, { children: ["No allowance entries have been posted."] })
    : Stack(h, {
        element: h.ol,
        gap: "small",
        children: [
          entries.map((entry) => {
            const linked = Predicate.isTagged(entry.source, "Correction")
              ? byId.get(entry.source.entryId)
              : undefined;

            const root = entryRoot(entry, byId);
            const previous = accounts !== undefined && !currentMembers.has(entry.memberIncarnation);
            const canCorrect = accounts !== undefined && !previous && !reversed.has(entry.id);
            const details = sourceDetails(locale, root.source);

            const original =
              root === entry
                ? ""
                : `${sourceLabel(root.source)} · ${entryDate(locale, timeZone, root)}`;

            return h.li
              .key(entry.id)
              .class("allowance-row")
              .children(
                Row(h, {
                  justify: "end",
                  grow: "first",
                  children: [
                    h.div.children(
                      h.strong(wrapLabel(h, entryLabel(entry))),
                      entry.decline &&
                        h.span.class("allowance-meta").children(`Reason: ${entry.decline.reason}`),
                      h.span
                        .class("allowance-meta")
                        .children(
                          memberLabel(entry),
                          previous ? " · Previous membership" : null,
                          " · Recorded ",
                          h.time
                            .attr("datetime", entry.recordedAt)
                            .children(entryDate(locale, timeZone, entry)),
                        ),
                      linked !== undefined &&
                        h.span
                          .class("allowance-meta")
                          .children(
                            wrapLabel(
                              h,
                              `Reverses ${entryLabel(linked)} · ${allowanceAmount(linked.amountMinor)} · ${entryDate(locale, timeZone, linked)}`,
                            ),
                          ),
                      root !== entry &&
                        h.span
                          .class("allowance-meta")
                          .children(wrapLabel(h, `Original entry: ${original}`)),
                      details !== "" &&
                        h.span.class("allowance-meta").children(wrapLabel(h, details)),
                    ),
                    Row(h, {
                      justify: "end",
                      gap: "small",
                      children: [
                        h.strong(allowanceAmount(entry.amountMinor)),
                        reversed.has(entry.id) && h.span("Reversed"),
                        canCorrect &&
                          reviewButton(
                            h,
                            `allowance-correct-${entry.id}`,
                            "Correct entry",
                            Draft.Correction({
                              entry,
                              original: root === entry ? null : root,
                            }),
                            {
                              accessibleLabel: `Correct entry ${[
                                `${entryLabel(entry)} for ${memberLabel(entry)}`,
                                entryDate(locale, timeZone, entry),
                                original,
                                details,
                              ]
                                .filter(Boolean)
                                .join(" · ")
                                .replaceAll("\u00a0", " ")}`,
                            },
                          ),
                      ],
                    }),
                  ],
                }),
              );
          }),
        ],
      });
}

function reviewedEarnings(
  h: Html.H<Message>,
  candidates: readonly AllowanceCandidate[],
  locale: string,
) {
  return Stack(h, {
    element: h.ul,
    gap: "small",
    children: [
      candidates.map((candidate) =>
        h.li
          .key(candidate.id)
          .class("allowance-row")
          .children(
            Row(h, {
              justify: "end",
              grow: "first",
              children: [
                h.div.children(
                  h.strong(wrapLabel(h, sourceLabel(candidate.source))),
                  h.span
                    .class("allowance-meta")
                    .children(wrapLabel(h, sourceDetails(locale, candidate.source))),
                ),
                h.strong(allowanceAmount(candidate.amountMinor)),
              ],
            }),
          ),
      ),
    ],
  });
}

function correctionReview(
  h: Html.H<Message>,
  entry: AllowanceEntry,
  original: AllowanceEntry | null,
  locale: string,
  timeZone: string,
) {
  const amount = allowanceAmount(Math.abs(entry.amountMinor));

  const direction =
    entry.amountMinor < 0
      ? `Add ${amount} to the balance. This can increase the amount owed.`
      : `Subtract ${amount} from the balance. This can create a credit.`;

  return Stack(h, {
    children: [
      Text(h, {
        children: [
          wrapLabel(
            h,
            `Reverse ${entryLabel(entry)} · ${allowanceAmount(entry.amountMinor)} · recorded ${entryDate(locale, timeZone, entry)}?`,
          ),
        ],
      }),
      original &&
        Text(h, {
          children: [
            wrapLabel(
              h,
              `Original entry: ${sourceLabel(original.source)} · recorded ${entryDate(locale, timeZone, original)}.`,
            ),
          ],
        }),
      Text(h, { children: [wrapLabel(h, sourceDetails(locale, (original ?? entry).source))] }),
      Text(h, { children: [direction] }),
    ],
  });
}

function confirmation(
  h: AllowanceView,
  model: Model,
  locale: string,
  timeZone: string,
  memberLabel: MemberLabel,
) {
  const { draft, busy, value, outcome, requestId, ignoredPress } = model;

  const label =
    draft === null
      ? ""
      : Draft.match(draft, {
          Weekly: () => "Edit weekly allowance",
          Chore: () => "Edit chore bonus",
          Approval: () => "Approve earnings",
          Decline: () => "Decline earnings",
          Payment: () => "Record payment",
          ClearCredit: () => "Clear credit",
          Correction: () => "Correct allowance entry",
        });

  const review = (draft: Draft) => {
    const writeLabel = Draft.match(draft, {
      Weekly: () => "Save rate",
      Chore: () => "Save bonus",
      Approval: () => "Confirm approval",
      Decline: () => "Confirm decline",
      Payment: () => "Confirm paid",
      ClearCredit: () => "Confirm credit clearance",
      Correction: () => "Confirm correction",
    });

    const name = Draft.match(draft, {
      Weekly: ({ account }) => memberLabel(account),
      Chore: ({ chore }) => chore.taskTitle,
      Approval: ({ account }) => memberLabel(account),
      Decline: ({ account }) => memberLabel(account),
      Payment: ({ account }) => memberLabel(account),
      ClearCredit: ({ account }) => memberLabel(account),
      Correction: ({ entry }) => memberLabel(entry),
    });

    const reviewRequired = Predicate.isTagged(outcome, "ReviewRequired");

    const affectedMember = reviewRequired
      ? AsyncResult.getOrElse(h.queries.overview, () => null)?.accounts.find(
          ({ memberId }) => memberId === outcome.memberId,
        )
      : undefined;

    const editable = !busy && (outcome === null || outcome === "rejected" || reviewRequired);
    const disabled = busy || !valid(draft, value) || (outcome !== null && requestId === null);
    const action = requestId === null ? writeLabel : "Retry same request";
    const disableOnly = Draft.guards.Chore(draft) && !draft.chore.eligible;

    const hint = disableOnly
      ? "Enter 0.00 to turn this saved bonus off. Positive amounts require personal slots."
      : "Enter 0.00 to turn off the rate, or an amount up to 21474836.47 with up to two decimal places.";

    const invalid = !valid(draft, value);

    const amountField =
      isRate(draft) &&
      Field(h, {
        key: "allowance-amount",
        label: "Amount",
        hint,
        invalid,
        control: (field) =>
          Input(h, {
            field,
            kind: "decimal",
            value,
            readOnly: !editable,
            onInput: (value) => Message.Edited({ value }),
          }),
      });

    const reasonField =
      needsReason(draft) &&
      Field(h, {
        key: "allowance-reason",
        label: "Reason",
        hint: "Required. Enter a reason of up to 240 characters.",
        control: (field) =>
          Input(h, {
            field,
            value,
            maxLength: 240,
            readOnly: !editable,
            onInput: (value) => Message.Edited({ value }),
          }),
      });

    const content = Stack(h, {
      children: [
        Text(h, {
          children: [
            h.strong(name),
            Draft.guards.Chore(draft) &&
              h.span
                .class("allowance-meta")
                .children(
                  choreContext(draft.chore),
                  h.span.class("allowance-meta").children(`Chore ${draft.chore.taskId}`),
                ),
          ],
        }),
        Draft.match(draft, {
          Weekly: ({ account }) =>
            Stack(h, {
              children: [
                Text(h, {
                  children: [
                    wrapLabel(
                      h,
                      `A new rate starts Monday ${account.weekly.nextEffectiveFrom} in ${account.weekly.timeZone}.`,
                    ),
                  ],
                }),
                Text(h, {
                  children: [
                    `The first week at a positive rate is payable after approval starting Monday ${account.weekly.nextPayableFrom}.`,
                  ],
                }),
              ],
            }),
          Chore: ({ chore }) =>
            Text(h, {
              children: [
                chore.eligible
                  ? "The new rate applies to future personal completions."
                  : `The saved ${allowanceAmount(chore.amountMinor)} bonus is not earning. This chore has no personal slots.`,
              ],
            }),
          Approval: ({ candidates }) =>
            Stack(h, {
              children: [
                Text(h, {
                  children: [`Add ${allowanceAmount(total(candidates))} to the balance owed?`],
                }),
                reviewedEarnings(h, candidates, locale),
              ],
            }),
          Decline: ({ candidates }) =>
            Stack(h, {
              children: [
                Text(h, {
                  children: [
                    `Decline ${allowanceAmount(total(candidates))} in selected earnings? The ledger will keep the earnings and their offsets. The balance will stay the same.`,
                  ],
                }),
                reviewedEarnings(h, candidates, locale),
              ],
            }),
          Payment: ({ account }) =>
            Text(h, {
              children: [
                `Record ${allowanceAmount(account.balanceMinor)} already paid outside fridgedoor?`,
              ],
            }),
          ClearCredit: ({ account }) =>
            Text(h, {
              children: [
                `Clear the ${allowanceAmount(-account.balanceMinor)} credit? The balance will become 0.00. This records a ledger adjustment.`,
              ],
            }),
          Correction: ({ entry, original }) =>
            correctionReview(h, entry, original, locale, timeZone),
        }),
        amountField,
        reasonField,
        h.div.class("allowance-messages").children(
          h.p
            .ref(saveStatus)
            .class("allowance-status")
            .attrs({ role: "status", tabindex: reviewRequired ? "-1" : undefined })
            .children(
              busy
                ? "Saving…"
                : errorNotice(outcome, requestId, affectedMember && memberLabel(affectedMember)),
            ),
          h.p
            .class("allowance-status")
            .attr("role", "status")
            .children(ignoredPress && !disabled ? `Press ${action} again to continue.` : ""),
        ),
      ],
    });

    const confirm = Button(h, {
      label: action,
      variant: "primary",
      disabled: disabled && !busy,
      pending: busy,
      onPress: Message.Confirmed(),
    });

    const guarded = h.div
      .key(requestId === null ? "confirm" : "retry")
      .class("allowance-confirm")
      .onMount(GuardAllowancePress({}))
      .children(confirm);

    return { content, guarded };
  };

  const shown = draft === null ? null : review(draft);

  const dismiss = (close: DialogPart<Message>) =>
    Button(h, { key: "dismiss", label: "Close", part: close, disabled: busy });

  return Dialog(h, {
    open: draft !== null,
    title: label,
    focusTitle: true,
    triggerId: model.triggerId,
    onClose: Message.RequestedClose({ discard: false }),
    children:
      shown === null
        ? []
        : [
            shown.content,
            DiscardQuestion(h, {
              open: model.asking,
              unconfirmed: outcome === "uncertain",
              onKeep: Message.ClickedKeepEditing(),
              onDiscard: Message.RequestedClose({ discard: true }),
            }),
          ],
    actions: (close) => (shown === null ? [] : [dismiss(close), shown.guarded]),
  });
}

function allowanceView(h: AllowanceView, model: Model) {
  const { locale, timeZone } = h.props;
  const panelId = h.id("allowance-content");

  const memberLabel = memberLabels(
    AsyncResult.getOrElse(h.queries.overview, () => null)?.accounts ?? [],
    AsyncResult.getOrElse(h.queries.history, () => null)?.entries ?? [],
  );

  const titleCounts = new Map<string, number>();

  for (const { taskTitle } of current(h.queries.overview)?.chores ?? []) {
    titleCounts.set(taskTitle, (titleCounts.get(taskTitle) ?? 0) + 1);
  }

  const queryError = (message: string, action: string) =>
    Alert(h, {
      tone: "danger",
      live: true,
      message,
      action: Button(h, {
        iconOnly: true,
        label: action,
        icon: refreshCw,
        onPress: Message.Refreshed(),
      }),
    });

  const loading = (message: string) =>
    Text(h, { tone: "muted", element: h.p.attr("role", "status"), children: [message] });

  const memberPicker = (accounts: readonly AllowanceAccount[]) =>
    Field(h, {
      key: "allowance-member",
      label: "Member",
      kind: "popup",
      control: (field) =>
        Select(h, {
          field,
          value: model.memberId,
          options: accounts.map((account) => ({
            value: account.memberId,
            label: memberLabel(account),
          })),
          onSelect: (id) => Message.PickedMember({ id }),
        }),
    });

  const toggle = Button(h, {
    iconOnly: true,
    label: "Manage allowances",
    icon: model.open ? chevronUp : chevronDown,
    variant: "quiet",
    expanded: model.open,
    controls: panelId,
    onPress: Message.Toggled(),
  });

  const body = Stack(h, {
    element: h.div.attr("id", panelId).attr("hidden", model.open ? undefined : ""),
    children: [
      model.open &&
        Text(h, {
          tone: "muted",
          children: [
            "Use one household unit for all allowances. Enter 2.50 or 2,50. Both display as 2.50. Payments are recorded here and made separately.",
          ],
        }),
      model.open &&
        Text(h, {
          tone: "muted",
          children: [
            "Anyone who can reach this server can read and change the ledger. Use a trusted household network.",
          ],
        }),
      model.open && h.p.class("allowance-status").attr("role", "status").children(model.notice),
      model.open &&
        AsyncResult.match(h.queries.overview, {
          onInitial: () => loading("Loading allowances…"),
          onFailure: () => queryError("Couldn’t load allowance settings.", "Reload allowances"),
          onSuccess: ({ value }) =>
            Stack(h, {
              children: [
                value.accounts.length === 0
                  ? Text(h, { children: ["Add a household member to set up allowances."] })
                  : memberPicker(value.accounts),
                model.memberId !== null &&
                  AsyncResult.match(h.queries.review, {
                    onInitial: () => loading("Loading earnings…"),
                    onFailure: () =>
                      queryError("Couldn’t load this member’s earnings.", "Reload earnings"),
                    onSuccess: ({ value }) =>
                      reviewView(h, value, model, locale, memberLabel, h.props.headingLevel ?? 2),
                  }),
                h.details.class("allowance-disclosure").children(
                  h.summary("Chore bonuses"),
                  value.chores.length === 0
                    ? Text(h, { children: ["Create a chore with a personal slot to set a bonus."] })
                    : Stack(h, {
                        element: h.ul,
                        gap: "small",
                        children: [
                          value.chores.map((chore, index) =>
                            h.li
                              .key(chore.taskId)
                              .class("allowance-row")
                              .children(
                                Row(h, {
                                  justify: "end",
                                  grow: "first",
                                  children: [
                                    h.div.children(
                                      h.strong(chore.taskTitle),
                                      h.span
                                        .id(`allowance-assignees-${index}`)
                                        .class("allowance-meta")
                                        .children(choreContext(chore)),
                                      (titleCounts.get(chore.taskTitle) ?? 0) > 1 &&
                                        h.span
                                          .class("allowance-meta")
                                          .children(`Chore ${chore.taskId}`),
                                    ),
                                    Row(h, {
                                      justify: "end",
                                      gap: "small",
                                      children: [
                                        h.span(
                                          chore.amountMinor === 0
                                            ? "Off"
                                            : chore.eligible
                                              ? allowanceAmount(chore.amountMinor)
                                              : `${allowanceAmount(chore.amountMinor)} saved · Not earning`,
                                        ),
                                        reviewButton(
                                          h,
                                          `allowance-chore-${encodeURIComponent(chore.taskId)}`,
                                          "Edit bonus",
                                          Draft.Chore({ chore }),
                                          {
                                            describedBy: `allowance-assignees-${index}`,
                                            accessibleLabel: `Edit bonus for ${chore.taskTitle} · Chore ${chore.taskId}`,
                                          },
                                        ),
                                      ],
                                    }),
                                  ],
                                }),
                              ),
                          ),
                        ],
                      }),
                ),
              ],
            }),
        }),
      model.open &&
        h.details.class("allowance-disclosure").children(
          h.summary("Allowance history"),
          AsyncResult.match(h.queries.history, {
            onInitial: () => loading("Loading history…"),
            onFailure: () => queryError("Couldn’t load allowance history.", "Reload history"),
            onSuccess: ({ value }) =>
              historyView(
                h,
                value.entries,
                current(h.queries.overview)?.accounts,
                locale,
                timeZone,
                memberLabel,
              ),
          }),
        ),
    ],
  });

  const card = Card(h, {
    title: "Allowances",
    titleRef: cardTitle,
    headingLevel: h.props.headingLevel,
    action: toggle,
    children: [body],
  });

  return h.div
    .onMount(RestoreAllowanceFocus({ open: model.draft !== null, triggerId: model.triggerId }))
    .children(card, confirmation(h, model, locale, timeZone, memberLabel));
}

export const AllowanceSettings = AllowanceSettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListAllowances.layer,
      ReviewAllowances.layer,
      AllowanceHistory.layer,
      RefreshAllowances.layer,
      WriteAllowance.layer,
      HouseholdChanges.layer,
    ).pipe(Layer.provide(AllowancesApi.layer)),
  ),
);
