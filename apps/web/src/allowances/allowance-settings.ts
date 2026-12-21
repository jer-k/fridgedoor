import {
  AllowanceAccount,
  AllowanceCandidate,
  AllowanceChore,
  AllowanceEntry,
} from "@fridgedoor/domain/allowances";
import { Effect, Layer, Match, Predicate, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema, View } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { EditorDialog } from "../components/editor-dialog.ts";
import { AllowanceHistory, ListAllowances, ReviewAllowances } from "../queries/allowances.ts";
import { AllowancesApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import "./allowance-settings.css";

const Draft = UiSchema.TaggedEnum({
  Weekly: { account: AllowanceAccount },
  Chore: { chore: AllowanceChore },
  Approval: { account: AllowanceAccount, candidates: Schema.Array(AllowanceCandidate) },
  Payment: { account: AllowanceAccount },
  Correction: { entry: AllowanceEntry },
});

type Draft = typeof Draft.Type;

const Outcome = Schema.Literals(["saved", "changed", "uncertain"]);

const Message = UiSchema.TaggedEnum({
  Toggled: {},
  Refreshed: {},
  ChangedMembers: { ids: Schema.Array(Schema.String) },
  PickedMember: { id: Schema.String },
  ToggledCandidate: { candidate: AllowanceCandidate },
  Opened: { draft: Draft, triggerId: Schema.String },
  Closed: {},
  Edited: { value: Schema.String },
  Confirmed: {},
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
  outcome: Schema.NullOr(Outcome),
  requestId: Schema.NullOr(Schema.String),
  notice: Schema.String,
});

type Model = typeof Model.Type;

const heading = Html.ref("AllowanceHeading", "h2");

const allowanceReads = () => [ListAllowances, ReviewAllowances, AllowanceHistory];

class RefreshAllowances extends Command.Service<RefreshAllowances>()("allowances/Refresh", {
  invalidates: allowanceReads,
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

class WriteAllowance extends Command.Service<WriteAllowance>()("allowances/Write", {
  args: { draft: Draft, value: Schema.String, retryId: Schema.NullOr(Schema.String) },
  success: Message,
  invalidates: allowanceReads,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      AllowancesApi,
      ({ allowances }) =>
        ({ draft, value, retryId }) =>
          Effect.suspend(() => {
            const requestId = retryId ?? SecureRandom.uuidV4Unsafe();
            const confirmation = { requestId, confirmed: true } as const;

            const write = Draft.match(draft, {
              Weekly: ({ account }) =>
                allowances
                  .setWeekly({
                    params: { memberId: account.memberId },
                    payload: { amountMinor: Number(value), version: account.weekly.version },
                  })
                  .pipe(Effect.asVoid),
              Chore: ({ chore }) =>
                allowances
                  .setChore({
                    params: { taskId: chore.taskId },
                    payload: { amountMinor: Number(value), version: chore.version },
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
                  const changed =
                    Predicate.isTagged(error, "Conflict") || Predicate.isTagged(error, "NotFound");

                  return Message.Finished({
                    outcome: changed ? "changed" : "uncertain",
                    requestId: changed || isRate(draft) ? null : requestId,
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

const valid = (draft: Draft, value: string) => {
  if (isRate(draft)) {
    const maximum = Draft.guards.Chore(draft) && !draft.chore.eligible ? 0 : 2_147_483_647;

    return /^\d{1,10}$/.test(value) && Number(value) <= maximum;
  }

  if (Draft.guards.Correction(draft)) return value.trim().length > 0 && value.trim().length <= 240;

  return true;
};

const samePick = (a: AllowanceCandidate, b: AllowanceCandidate) =>
  a.id === b.id && a.version === b.version;

const selectedCandidates = (
  candidates: readonly AllowanceCandidate[],
  selected: readonly AllowanceCandidate[],
) => candidates.filter((candidate) => selected.some((pick) => samePick(candidate, pick)));

const initialValue = Draft.match({
  Weekly: ({ account }) => String(account.weekly.amountMinor),
  Chore: ({ chore }) => String(chore.amountMinor),
  Approval: () => "",
  Payment: () => "",
  Correction: () => "",
});

const savedNotice = Draft.match({
  Weekly: () => "Weekly allowance saved.",
  Chore: () => "Chore bonus saved.",
  Approval: () => "Selected earnings approved.",
  Payment: () => "Payment recorded.",
  Correction: () => "Correction recorded.",
});

const errorNotice = (outcome: Model["outcome"], requestId: string | null) => {
  if (outcome === "changed") return "This review changed. Close it and check the latest details.";

  if (outcome === "uncertain") {
    return requestId === null
      ? "Couldn’t confirm this change. Close and check the saved rate before trying again."
      : "Couldn’t confirm the result. Retry this same request or check the ledger.";
  }

  return "";
};

export const AllowanceSettingsNoDeps = Html.component({
  name: "AllowanceSettings",
  props: Schema.Struct({ locale: Schema.String, wall: Schema.Boolean }),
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
    outcome: null,
    requestId: null,
    notice: "",
  }),
  subscriptions: ({ model }) => [
    model.open &&
      Subscription.make(
        "allowance-changes",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.Refreshed())),
      ),
  ],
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
      }),
    Edited: ($, { value }) => $.evolve({ value }),
    Closed: ($) =>
      $.model.busy
        ? $.model
        : $.evolve({
            draft: null,
            outcome: null,
            requestId: null,
          }),
    Confirmed: ($) => {
      const { draft, value, busy, requestId, outcome } = $.model;

      if (
        draft === null ||
        busy ||
        !valid(draft, value) ||
        (outcome !== null && requestId === null)
      )
        return $.model;

      return $.evolve({ busy: true, outcome: null }).run(
        WriteAllowance.make({ draft, value, retryId: requestId }).pipe(
          Command.afterRefetch("4 seconds"),
        ),
      );
    },
    Finished: ($, { outcome, requestId }) => {
      const { draft } = $.model;

      if (outcome !== "saved" || draft === null)
        return $.evolve({ outcome, requestId, busy: false });

      return $.evolve({
        draft: null,
        outcome: null,
        requestId: null,
        busy: false,
        selected: Draft.guards.Approval(draft) ? [] : $.model.selected,
        notice: savedNotice(draft),
      }).run(HtmlCommand.focus(heading, () => Component.noop));
    },
  },
  view: (h, model) => allowanceView(h, model),
});

type AllowanceView = Html.H<Message> & {
  readonly props: {
    readonly locale: string;
    readonly wall: boolean;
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

const button = (h: Html.H<Message>, id: string, label: string, draft: Draft, disabled = false) =>
  h.button
    .class("editor-button")
    .attrs({ id, type: "button" })
    .disabled(disabled)
    .on("click", Message.Opened({ draft, triggerId: id }))
    .children(label);

const sourceLabel = Match.type<AllowanceEntry["source"]>().pipe(
  Match.tagsExhaustive({
    Weekly: ({ weekStart, timeZone }) => `Week of ${weekStart} (${timeZone})`,
    Chore: ({ taskTitle, partOfDay }) =>
      partOfDay === null ? taskTitle : `${taskTitle} · ${partOfDay}`,
    Payment: () => "Payment",
    Correction: ({ reason }) => `Correction · ${reason}`,
  }),
);

const amountText = (locale: string, amount: number) => new Intl.NumberFormat(locale).format(amount);

const total = (candidates: readonly AllowanceCandidate[]) =>
  candidates.reduce((amount, candidate) => amount + candidate.amountMinor, 0);

function reviewView(
  h: Html.H<Message>,
  review: {
    readonly account: AllowanceAccount;
    readonly candidates: readonly AllowanceCandidate[];
  },
  model: Model,
  locale: string,
) {
  const { account, candidates } = review;
  const selected = selectedCandidates(candidates, model.selected);
  const waiting = selected.length === 0 || selected.length > 50;
  const balance = amountText(locale, Math.abs(account.balanceMinor));

  return h.div.class("allowance-stack").children(
    h.div
      .class("allowance-summary")
      .children(
        h.p.children(h.strong(balance), account.balanceMinor < 0 ? " credit" : " owed"),
        h.p.children(
          `Weekly rate ${amountText(locale, account.weekly.amountMinor)}`,
          account.weekly.effectiveFrom === null ? null : ` · From ${account.weekly.effectiveFrom}`,
          h.span.class("allowance-meta").children(account.weekly.timeZone),
        ),
        h.div
          .class("allowance-actions")
          .children(
            button(h, "allowance-weekly", "Edit weekly rate", Draft.Weekly({ account })),
            account.balanceMinor > 0 &&
              button(h, "allowance-payment", "Mark paid", Draft.Payment({ account })),
          ),
      ),
    h.h3("Review earnings"),
    candidates.length === 0
      ? h.p("No earnings are waiting for approval.")
      : h.div.class("allowance-stack").children(
          h.ul.class("allowance-list").children(
            candidates.map((candidate) =>
              h.li.key(candidate.id).children(
                h.label.class("allowance-candidate").children(
                  h.input
                    .attr("type", "checkbox")
                    .checked(selected.some((pick) => samePick(candidate, pick)))
                    .on("change", Message.ToggledCandidate({ candidate })),
                  h.span.children(
                    sourceLabel(candidate.source),
                    Predicate.isTagged(candidate.source, "Chore")
                      ? h.span
                          .class("allowance-meta")
                          .children(`Completed ${candidate.source.completedAt.slice(0, 10)} UTC`)
                      : null,
                  ),
                  h.strong(amountText(locale, candidate.amountMinor)),
                ),
              ),
            ),
          ),
          selected.length > 50 && h.p("Select up to 50 earnings at a time."),
          h.div
            .class("allowance-actions")
            .children(
              button(
                h,
                "allowance-approval",
                "Review selected earnings",
                Draft.Approval({ account, candidates: selected }),
                waiting,
              ),
              h.p
                .attr("role", "status")
                .children(`${selected.length} selected · ${amountText(locale, total(selected))}`),
            ),
        ),
  );
}

function historyView(
  h: Html.H<Message>,
  entries: readonly AllowanceEntry[],
  accounts: readonly AllowanceAccount[] | undefined,
  locale: string,
) {
  const currentMembers = new Set(accounts?.map((account) => account.memberIncarnation));

  const reversed = new Set(
    entries.flatMap(({ source }) =>
      Predicate.isTagged(source, "Correction") ? [source.entryId] : [],
    ),
  );

  const byId = new Map(entries.map((entry) => [entry.id, entry]));

  return entries.length === 0
    ? h.p("No allowance entries have been posted.")
    : h.ol.class("allowance-list").children(
        entries.map((entry) => {
          const original = Predicate.isTagged(entry.source, "Correction")
            ? byId.get(entry.source.entryId)
            : undefined;

          return h.li
            .key(entry.id)
            .class("allowance-row")
            .children(
              h.div.children(
                h.strong(sourceLabel(entry.source)),
                h.span
                  .class("allowance-meta")
                  .children(
                    entry.memberName,
                    accounts !== undefined && !currentMembers.has(entry.memberIncarnation)
                      ? " · Previous membership"
                      : null,
                    " · ",
                    h.time
                      .attr("datetime", entry.recordedAt)
                      .children(`${entry.recordedAt.slice(0, 10)} UTC`),
                    original === undefined ? null : ` · Reversed ${sourceLabel(original.source)}`,
                  ),
              ),
              h.div
                .class("allowance-actions")
                .children(
                  h.strong(amountText(locale, entry.amountMinor)),
                  reversed.has(entry.id)
                    ? h.span("Corrected")
                    : !Predicate.isTagged(entry.source, "Correction") &&
                        button(
                          h,
                          `allowance-correct-${entry.id}`,
                          "Correct entry",
                          Draft.Correction({ entry }),
                        ),
                ),
            );
        }),
      );
}

function confirmation(h: Html.H<Message>, model: Model, locale: string, wall: boolean) {
  const { draft, busy, value, outcome, requestId } = model;

  const label =
    draft === null
      ? ""
      : Draft.match(draft, {
          Weekly: () => "Edit weekly allowance",
          Chore: () => "Edit chore bonus",
          Approval: () => "Approve earnings",
          Payment: () => "Record payment",
          Correction: () => "Correct allowance entry",
        });

  return EditorDialog(h, {
    id: "allowance-confirmation",
    title: label,
    triggerId: model.triggerId ?? undefined,
    open: draft !== null,
    focusHeading: true,
    density: wall ? "wall" : undefined,
    panelClass: "allowance-dialog",
    onClose: () => Message.Closed(),
    content: (close) => {
      if (draft === null) return View.text("");

      const writeLabel = Draft.match(draft, {
        Weekly: () => "Save rate",
        Chore: () => "Save bonus",
        Approval: () => "Confirm approval",
        Payment: () => "Confirm paid",
        Correction: () => "Confirm correction",
      });

      const name = Draft.match(draft, {
        Weekly: ({ account }) => account.memberName,
        Chore: ({ chore }) => chore.taskTitle,
        Approval: ({ account }) => account.memberName,
        Payment: ({ account }) => account.memberName,
        Correction: ({ entry }) => entry.memberName,
      });

      return h.div.class("allowance-stack").children(
        h.p.children(h.strong(name)),
        Draft.match(draft, {
          Weekly: ({ account }) =>
            h.p(`The new rate starts next Monday in ${account.weekly.timeZone}.`),
          Chore: ({ chore }) =>
            h.p(
              chore.eligible
                ? "Applies to future personal completions. Enter 0 to turn the bonus off."
                : "This chore has no personal slots. Enter 0 to turn the bonus off.",
            ),
          Approval: ({ candidates }) =>
            h.div.class("allowance-stack").children(
              h.p(`Add ${amountText(locale, total(candidates))} minor units to the balance owed?`),
              h.ul.class("allowance-list").children(
                candidates.map((candidate) =>
                  h.li
                    .key(candidate.id)
                    .class("allowance-row")
                    .children(
                      h.span(sourceLabel(candidate.source)),
                      h.strong(amountText(locale, candidate.amountMinor)),
                    ),
                ),
              ),
            ),
          Payment: ({ account }) =>
            h.p(
              `Record ${amountText(locale, account.balanceMinor)} minor units already paid outside fridgedoor?`,
            ),
          Correction: ({ entry }) =>
            h.p(
              `Reverse ${sourceLabel(entry.source)} (${amountText(locale, entry.amountMinor)} minor units)?`,
            ),
        }),
        isRate(draft) &&
          h.label.class("editor-field").children(
            h.span("Amount in minor units"),
            h.input
              .attrs({ type: "text", inputmode: "numeric", maxlength: "10" })
              .value(value)
              .disabled(busy || outcome !== null)
              .on("input", ({ value }) => Message.Edited({ value })),
            !valid(draft, value) && h.span("Enter a whole number from 0 to 2,147,483,647."),
          ),
        Draft.guards.Correction(draft) &&
          h.label.class("editor-field").children(
            h.span("Reason"),
            h.input
              .attrs({ type: "text", maxlength: "240" })
              .value(value)
              .disabled(busy || outcome !== null)
              .on("input", ({ value }) => Message.Edited({ value })),
          ),
        h.p.attr("role", "status").children(busy ? "Saving…" : errorNotice(outcome, requestId)),
        h.div.class("allowance-actions").children(
          close("Close", busy),
          h.button
            .class("editor-button editor-primary")
            .attr("type", "button")
            .disabled(busy || !valid(draft, value) || (outcome !== null && requestId === null))
            .on("click", Message.Confirmed())
            .children(requestId === null ? writeLabel : "Retry same request"),
        ),
      );
    },
  });
}

function allowanceView(h: AllowanceView, model: Model) {
  const { locale, wall } = h.props;

  const queryError = (message: string, action: string) =>
    h.div
      .class("allowance-actions")
      .children(
        h.p.attr("role", "alert").children(message),
        h.button
          .class("editor-button")
          .attr("type", "button")
          .on("click", Message.Refreshed())
          .children(action),
      );

  return h.section
    .class("settings-panel allowance-settings")
    .attr("data-density", wall ? "wall" : undefined)
    .children(
      h.div.class("allowance-heading").children(
        h.h2.ref(heading).attr("tabindex", "-1").children("Allowances"),
        h.button
          .class("editor-button")
          .attrs({
            type: "button",
            "aria-expanded": model.open ? "true" : "false",
            "aria-controls": "allowance-content",
          })
          .on("click", Message.Toggled())
          .children(model.open ? "Hide allowances" : "Manage allowances"),
      ),
      h.div
        .attr("id", "allowance-content")
        .attr("hidden", model.open ? undefined : "")
        .class("allowance-stack")
        .children(
          model.open &&
            h.p(
              "Track household earnings and payments in minor units. For example, enter 250 for 2.50.",
            ),
          model.open && h.p.attr("role", "status").children(model.notice),
          model.open &&
            AsyncResult.match(h.queries.overview, {
              onInitial: () => h.p.attr("role", "status").children("Loading allowances…"),
              onFailure: () => queryError("Couldn’t load allowance settings.", "Reload allowances"),
              onSuccess: ({ value }) =>
                h.div.class("allowance-stack").children(
                  value.accounts.length === 0
                    ? h.p("Add a household member to set up allowances.")
                    : h.label.class("editor-field").children(
                        h.span("Member"),
                        h.select
                          .value(model.memberId ?? "")
                          .on("change", ({ value }) => Message.PickedMember({ id: value }))
                          .children(
                            value.accounts.map((account) =>
                              h.option
                                .key(account.memberIncarnation)
                                .attr("value", account.memberId)
                                .children(account.memberName),
                            ),
                          ),
                      ),
                  model.memberId !== null &&
                    AsyncResult.match(h.queries.review, {
                      onInitial: () => h.p.attr("role", "status").children("Loading earnings…"),
                      onFailure: () =>
                        queryError("Couldn’t load this member’s earnings.", "Reload earnings"),
                      onSuccess: ({ value }) => reviewView(h, value, model, locale),
                    }),
                  h.details.class("allowance-disclosure").children(
                    h.summary("Chore bonuses"),
                    value.chores.length === 0
                      ? h.p("Create a chore with a personal slot to set a bonus.")
                      : h.ul.class("allowance-list").children(
                          value.chores.map((chore) =>
                            h.li
                              .key(chore.taskId)
                              .class("allowance-row")
                              .children(
                                h.strong(chore.taskTitle),
                                h.div
                                  .class("allowance-actions")
                                  .children(
                                    h.span(
                                      chore.amountMinor === 0
                                        ? "Off"
                                        : amountText(locale, chore.amountMinor),
                                    ),
                                    button(
                                      h,
                                      `allowance-chore-${chore.taskId}`,
                                      "Edit bonus",
                                      Draft.Chore({ chore }),
                                    ),
                                  ),
                              ),
                          ),
                        ),
                  ),
                ),
            }),
          model.open &&
            h.details.class("allowance-disclosure").children(
              h.summary("Allowance history"),
              AsyncResult.match(h.queries.history, {
                onInitial: () => h.p.attr("role", "status").children("Loading history…"),
                onFailure: () => queryError("Couldn’t load allowance history.", "Reload history"),
                onSuccess: ({ value }) =>
                  historyView(h, value.entries, current(h.queries.overview)?.accounts, locale),
              }),
            ),
        ),
      confirmation(h, model, locale, wall),
    );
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
