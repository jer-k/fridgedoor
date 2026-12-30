import { assert, describe, it } from "@effect/vitest";
import { UtcValue } from "@fridgedoor/calendar/model";
import { defaultTodayWidgets } from "@fridgedoor/domain/displays";
import {
  AllowanceReceipt,
  AllowanceCandidate,
  AllowanceAccount,
  AllowanceChore,
  AllowanceEntry,
} from "@fridgedoor/domain/allowances";
import { Member } from "@fridgedoor/domain/members";
import { Announcement } from "@fridgedoor/domain/announcements";
import { Meal, WeekGroceriesReceipt, WeekGroceriesReview } from "@fridgedoor/domain/dinners";
import { MemberRewards, Reward, RewardReceipt } from "@fridgedoor/domain/rewards";
import {
  defaultReminderOptions,
  ReminderAction,
  ReminderInbox,
} from "@fridgedoor/domain/reminders";
import { TaskRecognition } from "@fridgedoor/domain/task-recognition";
import { AfterCompletionSchedule, OnceSchedule, Task } from "@fridgedoor/domain/tasks";
import { mcpWebHandler, protocols, registrations } from "@fridgedoor/mcp";
import {
  Clock,
  ConfigProvider,
  Effect,
  JsonSchema,
  Layer,
  Schema,
  SchemaRepresentation,
} from "effect";
import { McpClient, type McpSchema, McpTest } from "effect/ai";
import { SecureRandom } from "effect/crypto";
import { FetchHttpClient, HttpRouter } from "effect/http";
import { TestClock } from "effect/testing";
import { apiLayer } from "../../src/api.ts";
import { IcsFeedPolicy } from "../../src/feeds/feed-policy.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { layerUrl } from "../../src/node/database.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const baseUrl = "https://household.example";

const mcpUrl = "https://mcp.example/mcp";

const idleScheduler = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

const icsSnapshot = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//fridgedoor//test//EN",
  "BEGIN:VEVENT",
  "UID:meeting",
  "DTSTART:20320101T090000Z",
  "SUMMARY:Meeting",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

const feedFetch: typeof fetch = () =>
  Promise.resolve(new Response(icsSnapshot, { headers: { "content-type": "text/calendar" } }));

const icsClient = FetchHttpClient.layer.pipe(
  Layer.provide(Layer.succeed(FetchHttpClient.Fetch, feedFetch)),
);

const apiTransport = Effect.fnUntraced(function* (
  pg: string | undefined,
  config: Readonly<Record<string, string>> = {},
) {
  const database = pg === undefined ? ":memory:" : yield* isolatedPostgresUrl(pg);
  const clock = yield* TestClock.make();

  const platform = Layer.mergeAll(
    layerUrl(database),
    idleScheduler,
    Layer.succeed(IcsFeedPolicy, { checkDestination: () => Effect.void }),
    icsClient,
  );

  const routes = apiLayer(platform).pipe(
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(config))),
  );

  const api = yield* Effect.acquireRelease(
    Effect.sync(() =>
      HttpRouter.toWebHandler(routes, {
        disableLogger: true,
        middleware: Effect.provideService(Clock.Clock, clock),
      }),
    ),
    (api) => Effect.promise(api.dispose),
  );

  const fetchApi: typeof fetch = (input, init) => api.handler(new Request(input, init));

  const layer = FetchHttpClient.layer.pipe(
    Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetchApi)),
  );

  return { clock, layer };
});

const pg = process.env["TEST_DATABASE_URL"];

describe.each([
  { dialect: "SQLite", pg: undefined },
  ...(pg === undefined ? [] : [{ dialect: "Postgres", pg }]),
])("MCP household HTTP integration on $dialect", ({ pg }) => {
  const email = "admin@example.test";
  const password = "synthetic-test-password";

  for (const { config, code, guidance } of [
    {
      config: { FRIDGEDOOR_ADMIN_EMAIL: email, FRIDGEDOOR_ADMIN_PASSWORD: password },
      code: "AdminRequired",
      guidance: "/admin",
    },
    {
      config: { FRIDGEDOOR_ADMIN_EMAIL: email, FRIDGEDOOR_ADMIN_DEMO: "true" },
      code: "AdminForbidden",
      guidance: "check the admin configuration",
    },
  ] as const) {
    it.effect(`reports ${code} without changing members or the household time zone`, () =>
      Effect.gen(function* () {
        const { layer } = yield* apiTransport(pg, config);
        const registry = registrations(baseUrl).pipe(Layer.provide(layer));
        const client = yield* McpTest.makeClient(registry, { protocols });

        const details = { name: "Sam", colour: "blue" };
        const identity = { memberId: "sam", version: "unavailable" };

        for (const request of [
          { name: "members_create", arguments: { id: "sam", ...details } },
          { name: "members_update", arguments: { ...identity, ...details } },
          { name: "members_delete", arguments: identity },
          { name: "household_time_zone_update", arguments: { timeZone: "UTC", version: 0 } },
        ]) {
          const result = yield* client.callTool(request);
          assert.isTrue(result.isError, request.name);
          assert.include(result.structuredContent, { code });
          assert.include(JSON.stringify(result.content), guidance);
          assert.include(JSON.stringify(result.structuredContent), "Never request credentials");
          assert.notInclude(JSON.stringify(result), email);
          assert.notInclude(JSON.stringify(result), password);
        }

        const members = yield* client.callTool({ name: "members_list" });
        assert.deepEqual(members.structuredContent, { members: [] });

        const zone = yield* client.callTool({ name: "household_time_zone_get" });
        assert.deepEqual(zone.structuredContent, { timeZone: null, version: 0 });
      }),
    );
  }

  it.effect("confirms and retries allowance decisions and guides blocked removals over MCP", () =>
    Effect.gen(function* () {
      const { layer } = yield* apiTransport(pg);

      const client = yield* McpTest.makeClient(registrations(baseUrl).pipe(Layer.provide(layer)), {
        protocols,
      });

      const call = Effect.fnUntraced(function* (
        name: string,
        args: NonNullable<(typeof McpSchema.CallTool.payloadSchema.Type)["arguments"]> = {},
      ) {
        const result = yield* client.callTool({ name, arguments: args });
        assert.isFalse(result.isError, JSON.stringify(result.content));

        return result.structuredContent;
      });

      const memberId = "ava";
      const confirm = () => ({ confirmed: true, requestId: SecureRandom.uuidV4Unsafe() });
      const identity = { memberId };

      const review = () =>
        call("allowances_review", identity).pipe(
          Effect.flatMap(
            Schema.decodeUnknownEffect(
              Schema.Struct({
                account: AllowanceAccount,
                candidates: Schema.Array(AllowanceCandidate),
              }),
            ),
          ),
        );

      const post = (
        name: string,
        args: NonNullable<(typeof McpSchema.CallTool.payloadSchema.Type)["arguments"]>,
      ) => call(name, args).pipe(Effect.flatMap(Schema.decodeUnknownEffect(AllowanceReceipt)));

      const member = yield* Schema.decodeUnknownEffect(Member)(
        yield* call("members_create", { id: memberId, name: "Ava", colour: "blue" }),
      );

      const initial = yield* review();
      yield* call("allowances_set_weekly", {
        memberId,
        version: initial.account.weekly.version,
        amountMinor: 500,
      });

      for (const id of ["front", "back"]) {
        const task = yield* Schema.decodeUnknownEffect(Task)(
          yield* call("tasks_create", {
            id,
            title: "Water basil",
            completion: "each",
            assignees: [memberId],
            partsOfDay: [],
            position: 0,
            schedule: OnceSchedule.make({}),
          }),
        );

        const { chores } = yield* Schema.decodeUnknownEffect(
          Schema.Struct({ chores: Schema.Array(AllowanceChore) }),
        )(yield* call("allowances_list"));

        const rule = chores.find((chore) => chore.taskId === id);
        assert.isDefined(rule);
        yield* call("allowances_set_chore", {
          taskId: id,
          version: rule.version,
          amountMinor: 250,
        });
        yield* call("tasks_complete", {
          taskId: id,
          memberId,
          occurrenceKey: "once",
          partOfDay: null,
          status: "done",
          timeZone: "UTC",
        });

        for (const request of [
          { name: "tasks_delete", arguments: { taskId: id, version: task.version } },
          { name: "members_delete", arguments: { memberId, version: member.version } },
        ]) {
          const blocked = yield* client.callTool(request);
          assert.isTrue(blocked.isError);
          assert.include(blocked.structuredContent, { code: "AllowanceReviewRequired", memberId });
          assert.include(JSON.stringify(blocked.structuredContent), "allowances_review");
        }
      }

      const { candidates } = yield* review();
      const [one, two] = candidates.map(({ id, version }) => ({ id, version }));
      assert.isDefined(one);
      assert.isDefined(two);
      const decline = { ...identity, ...confirm(), selections: [one], reason: "Already included" };
      const declined = yield* post("allowances_decline", decline);
      assert.equal(declined.balanceMinor, 0);
      assert.equal(declined.entries[0]?.decline?.reason, decline.reason);
      assert.deepEqual(yield* post("allowances_decline", decline), declined);

      const approved = yield* post("allowances_approve", {
        ...identity,
        ...confirm(),
        selections: [two],
      });

      assert.equal(approved.balanceMinor, 250);
      const [earning] = approved.entries;
      assert.isDefined(earning);

      const payment = {
        ...identity,
        ...confirm(),
        amountMinor: 250,
        balanceVersion: (yield* review()).account.balanceVersion,
      };

      const paid = yield* post("allowances_mark_paid", payment);
      assert.equal(paid.balanceMinor, 0);

      const corrected = yield* post("allowances_correct", {
        ...confirm(),
        entryId: earning.id,
        reason: "Already covered",
      });

      assert.equal(corrected.balanceMinor, -250);

      const clear = {
        ...identity,
        ...confirm(),
        amountMinor: 250,
        balanceVersion: (yield* review()).account.balanceVersion,
        reason: "Agreed to waive credit",
      };

      const cleared = yield* post("allowances_clear_credit", clear);
      assert.equal(cleared.balanceMinor, 0);
      assert.deepEqual(yield* post("allowances_mark_paid", payment), paid);

      const { entries } = yield* Schema.decodeUnknownEffect(
        Schema.Struct({ entries: Schema.Array(AllowanceEntry) }),
      )(yield* call("allowances_history", identity));

      assert.sameDeepMembers(
        [...entries],
        [
          ...declined.entries,
          ...approved.entries,
          ...paid.entries,
          ...corrected.entries,
          ...cleared.entries,
        ],
      );
    }),
  );

  it.effect(
    "reviews rewards, reports recoverable errors and replays confirmed spending over MCP",
    () =>
      Effect.gen(function* () {
        const { layer } = yield* apiTransport(pg);

        const client = yield* McpTest.makeClient(
          registrations(baseUrl).pipe(Layer.provide(layer)),
          {
            protocols,
          },
        );

        const call = Effect.fnUntraced(function* (
          name: string,
          args?: NonNullable<(typeof McpSchema.CallTool.payloadSchema.Type)["arguments"]>,
        ) {
          const result = yield* client.callTool({ name, arguments: args ?? {} });
          assert.isFalse(result.isError, JSON.stringify(result.content));

          return result.structuredContent;
        });

        const memberId = "ada";
        const taskId = "personal";
        yield* call("members_create", { id: memberId, name: "Ada", colour: "blue" });

        const overpriced = yield* client.callTool({
          name: "rewards_create",
          arguments: { id: "story", name: "Choose a story", starCost: 1000 },
        });

        assert.isTrue(overpriced.isError);

        const reward = yield* Schema.decodeUnknownEffect(Reward)(
          yield* call("rewards_create", { id: "story", name: "Choose a story", starCost: 1 }),
        );

        assert.deepEqual(yield* call("rewards_list"), { rewards: [reward] });

        const memberRewards = Effect.gen(function* () {
          return yield* Schema.decodeUnknownEffect(MemberRewards)(
            yield* call("rewards_get_member", { memberId }),
          );
        });

        const before = yield* memberRewards;

        const goal = yield* Schema.decodeUnknownEffect(MemberRewards)(
          yield* call("rewards_set_goal", {
            memberId,
            goalVersion: before.goalVersion,
            reward: { id: reward.id, version: reward.version },
          }),
        );

        assert.deepEqual(goal.goal, { reward, starsToGo: 1 });

        const request = {
          memberId,
          rewardId: reward.id,
          rewardVersion: reward.version,
          balanceVersion: before.balance.version,
          requestId: SecureRandom.uuidV4Unsafe(),
          confirmed: true,
        };

        const denied = yield* client.callTool({ name: "rewards_redeem", arguments: request });
        assert.isTrue(denied.isError);
        assert.include(denied.structuredContent, {
          code: "InsufficientRewardStars",
          memberId,
          rewardId: reward.id,
          available: 0,
          starCost: 1,
        });

        yield* call("tasks_create", {
          id: taskId,
          title: "Put dishes away",
          assignees: [memberId],
          partsOfDay: [],
          schedule: OnceSchedule.make({}),
          completion: "each",
          position: 0,
        });
        yield* call("tasks_complete", {
          taskId,
          memberId,
          occurrenceKey: "once",
          partOfDay: null,
          status: "done",
          timeZone: "UTC",
        });

        const range = { from: "2029-02-01T00:00:00Z", to: "2029-02-02T00:00:00Z", timeZone: "UTC" };
        yield* call("tasks_create", {
          id: "undated",
          title: "Someday",
          schedule: OnceSchedule.make({}),
          assignees: [],
          partsOfDay: [],
          completion: "any",
          position: 1,
        });
        assert.notDeepEqual(yield* call("tasks_occurrences", range), { occurrences: [] });
        assert.deepEqual(yield* call("tasks_occurrences", { ...range, projection: "calendar" }), {
          occurrences: [],
        });

        yield* call("tasks_create", {
          id: "morning",
          title: "Morning",
          schedule: OnceSchedule.make({ due: UtcValue.make({ value: "2029-02-01T10:00:00Z" }) }),
          assignees: [],
          partsOfDay: [],
          completion: "any",
          position: 2,
        });

        const result = yield* Schema.decodeUnknownEffect(
          Schema.Struct({ occurrences: Schema.Array(Schema.Struct({ taskId: Schema.String })) }),
        )(yield* call("tasks_occurrences", { ...range, projection: "calendar" }));

        assert.deepEqual(
          result.occurrences.map((row) => row.taskId),
          ["morning"],
        );

        const { recognition } = yield* Schema.decodeUnknownEffect(
          Schema.Struct({ recognition: Schema.Array(TaskRecognition) }),
        )(yield* call("task_recognition_list", { memberId }));

        const [review] = recognition;
        assert.isDefined(review);
        const { completedAt, starredAt, ...target } = review;
        assert.isString(completedAt);
        assert.isNull(starredAt);
        assert.deepEqual(yield* call("tasks_streaks", { memberId, timeZone: "UTC" }), {
          today: completedAt.slice(0, 10),
          streaks: [{ memberId, current: 1, best: 1, todayQualified: true }],
        });
        yield* call("task_recognition_set", { ...target, starred: true });

        const stale = yield* client.callTool({ name: "rewards_redeem", arguments: request });
        assert.isTrue(stale.isError);
        assert.include(stale.structuredContent, {
          code: "RewardReviewChanged",
          memberId,
          rewardId: reward.id,
        });
        assert.match(JSON.stringify(stale.content), /fresh confirmation/);

        const args = {
          ...request,
          requestId: SecureRandom.uuidV4Unsafe(),
          balanceVersion: (yield* memberRewards).balance.version,
        };

        const receipt = yield* Schema.decodeUnknownEffect(RewardReceipt)(
          yield* call("rewards_redeem", args),
        );

        assert.include(receipt, { memberName: "Ada", rewardName: reward.name, starCost: 1 });

        yield* call("rewards_archive", { rewardId: reward.id, version: reward.version });
        assert.deepEqual(yield* call("rewards_redeem", args), receipt);
        assert.deepEqual(yield* call("rewards_history", { memberId }), { redemptions: [receipt] });
      }),
  );

  it.effect("lets MCP clients discover, revise and clear the household board time zone", () =>
    Effect.gen(function* () {
      const { layer } = yield* apiTransport(pg);

      const client = yield* McpTest.makeClient(registrations(baseUrl).pipe(Layer.provide(layer)), {
        protocols,
      });

      const get = client.callTool({ name: "household_time_zone_get", arguments: {} });

      const update = (timeZone: string | null, version: number) =>
        client.callTool({ name: "household_time_zone_update", arguments: { timeZone, version } });

      const { tools } = yield* client.listTools();
      const descriptor = tools.find(({ name }) => name === "household_time_zone_update");
      assert.sameMembers([...(descriptor?.inputSchema.required ?? [])], ["timeZone", "version"]);
      assert.include(descriptor?.annotations, { destructiveHint: true, idempotentHint: true });

      assert.deepEqual((yield* get).structuredContent, { timeZone: null, version: 0 });
      const zone = "Pacific/Auckland";
      const saved = yield* update(zone, 0);
      assert.isFalse(saved.isError);
      assert.deepEqual(saved.structuredContent, { timeZone: zone, version: 1 });
      assert.deepEqual((yield* get).structuredContent, saved.structuredContent);
      assert.deepEqual((yield* update(zone, 0)).structuredContent, saved.structuredContent);
      const conflict = yield* update(null, 0);
      assert.isTrue(conflict.isError);
      assert.include(conflict.structuredContent, { code: "Conflict" });
      assert.include(JSON.stringify(conflict.structuredContent), "household_time_zone_get");

      const created = yield* client.callTool({
        name: "tasks_create",
        arguments: {
          id: "plants",
          title: "Water plants",
          completion: "any",
          position: 0,
          assignees: [],
          partsOfDay: [],
          schedule: OnceSchedule.make({}),
        },
      });

      assert.isFalse(created.isError);

      const rejected = yield* client.callTool({
        name: "tasks_complete",
        arguments: {
          taskId: "plants",
          occurrenceKey: "once",
          partOfDay: null,
          status: "done",
          timeZone: "UTC",
        },
      });

      assert.isTrue(rejected.isError);
      assert.include(rejected.structuredContent, {
        code: "HouseholdTimeZoneMismatch",
        timeZone: zone,
      });
      assert.include(JSON.stringify(rejected.structuredContent), "household_time_zone_get");

      assert.deepEqual((yield* update(null, 1)).structuredContent, { timeZone: null, version: 2 });
    }),
  );

  it.effect("lists public tools and validates successful results across household areas", () =>
    Effect.gen(function* () {
      const { layer, clock } = yield* apiTransport(pg);

      const client = yield* McpTest.makeClient(registrations(baseUrl).pipe(Layer.provide(layer)), {
        protocols,
      });

      const { tools } = yield* client.listTools();
      const names = tools.map(({ name }) => name);
      assert.notInclude(names, "google_calendars_list");
      assert.notInclude(names, "caldav_calendars_list");
      assert.isFalse(
        tools.some(({ name }) =>
          /admin|health|stream|authorization|connect|import|export|subscribe|accounts/.test(name),
        ),
      );

      const call = Effect.fnUntraced(function* (
        name: string,
        args?: NonNullable<(typeof McpSchema.CallTool.payloadSchema.Type)["arguments"]>,
      ) {
        const tool = tools.find((tool) => tool.name === name);
        assert.isDefined(tool?.outputSchema);

        const schema = SchemaRepresentation.fromJsonSchemaDocument(
          JsonSchema.fromSchemaDraft2020_12(tool.outputSchema),
          { patterns: "apply" },
        );

        const result = yield* client.callTool({ name, arguments: args ?? {} });
        assert.isFalse(result.isError, JSON.stringify(result.content));
        assert.isTrue(Schema.is(schema)(result.structuredContent), name);

        return result.structuredContent;
      });

      const date = { from: "2032-01-01", to: "2032-01-02" };
      const range = { from: "2032-01-01T00:00:00Z", to: "2032-01-02T00:00:00Z", timeZone: "UTC" };
      assert.deepEqual(yield* call("calendars_list"), { calendars: [] });
      yield* call("calendars_create", {
        value: { id: "home", name: "Home", colour: "blue", timeZone: "UTC" },
        source: "local",
        ownerId: null,
      });

      const meeting = yield* call("calendar_events_create", {
        calendarId: "home",
        event: {
          calendarId: "home",
          uid: "meeting",
          title: "Meeting",
          start: UtcValue.make({ value: "2032-01-01T09:00:00Z" }),
        },
        overrides: [],
      });

      yield* call("calendar_occurrences_list", { ...range, calendars: ["home"] });
      yield* call("departure_preparation_get", { calendarId: "home", uid: "meeting" });

      const replacement = {
        ...Schema.decodeUnknownSync(Schema.JsonObject)(meeting),
        calendarId: "home",
        uid: "meeting",
      };

      const outdated = yield* client.callTool({
        name: "calendar_events_update",
        arguments: { ...replacement, reviewedPreparationVersion: "stale" },
      });

      assert.include(outdated.structuredContent, { code: "Conflict" });
      assert.include(JSON.stringify(outdated.structuredContent), "departure_preparation_get");
      yield* call("calendar_events_update", { ...replacement, reviewedPreparationVersion: null });
      yield* call("members_create", { id: "sam", name: "Sam", colour: "blue" });
      yield* call("task_views_list");
      yield* call("task_recognition_list");
      yield* call("tasks_occurrences", { ...range, members: ["sam"] });
      yield* call("lists_create", { id: "shop", name: "Groceries" });
      assert.deepEqual(
        yield* call("lists_add_items", {
          listId: "shop",
          requestId: "batch-one",
          items: [{ id: "rice", text: "Rice" }],
          skipActiveDuplicates: true,
        }),
        { added: ["rice"], skipped: [] },
      );
      yield* call("list_templates_list");
      yield* call("dinners_list", date);
      yield* call("meals_create", {
        id: "soup",
        name: "Soup",
        ingredients: ["Rice", "Rice", "Rice", "Beans"],
      });
      yield* call("dinners_set", {
        date: date.from,
        dinner: { kind: "meal", mealId: "soup" },
        version: null,
      });
      const reviewArgs = { start: date.from, listId: "shop", pantryExcludedIds: [] };

      const review = yield* Schema.decodeUnknownEffect(WeekGroceriesReview)(
        yield* call("dinners_review_week_groceries", reviewArgs),
      );

      assert.deepEqual(
        review.ingredients.map(({ text, count, activeMatchCount }) => [
          text,
          count,
          activeMatchCount,
        ]),
        [
          ["Rice", 3, 1],
          ["Beans", 1, 0],
        ],
      );

      const riceSources = review.ingredients
        .filter(({ text }) => text === "Rice")
        .flatMap(({ sources }) => sources.map(({ id }) => id));

      const confirmedArgs = { ...reviewArgs, pantryExcludedIds: riceSources.slice(2) };

      const confirmed = yield* Schema.decodeUnknownEffect(WeekGroceriesReview)(
        yield* call("dinners_review_week_groceries", confirmedArgs),
      );

      assert.deepEqual(
        confirmed.ingredients.flatMap(({ sources }) =>
          sources.filter(({ pantryExcluded }) => pantryExcluded).map(({ id }) => id),
        ),
        confirmedArgs.pantryExcludedIds,
      );

      const groceryArgs = {
        ...confirmedArgs,
        reviewVersion: confirmed.reviewVersion,
        requestId: "week-one",
        selectedIds: riceSources.slice(0, 2),
      };

      const groceryReceipt = yield* call("dinners_commit_week_groceries", groceryArgs);
      assert.deepEqual(
        (yield* Schema.decodeUnknownEffect(WeekGroceriesReceipt)(groceryReceipt)).added.map(
          ({ ingredientId }) => ingredientId,
        ),
        groceryArgs.selectedIds,
      );
      assert.deepEqual(yield* call("dinners_commit_week_groceries", groceryArgs), groceryReceipt);

      const staleReview = yield* client.callTool({
        name: "dinners_commit_week_groceries",
        arguments: { ...groceryArgs, requestId: "week-two" },
      });

      assert.isTrue(staleReview.isError);
      assert.include(staleReview.structuredContent, { code: "WeekGroceriesChanged", id: "shop" });
      yield* call("displays_get", { id: crypto.randomUUID() });
      const displayId = crypto.randomUUID();

      const display = { id: displayId };
      const reminderQuery = { ...display, timeZone: "UTC" };
      const initial = { ...display, ...defaultReminderOptions, version: 0 };
      assert.deepEqual(yield* call("reminders_get_settings", display), initial);
      const enable = { ...initial, enabled: true };
      assert.deepEqual(yield* call("reminders_update_settings", enable), { ...enable, version: 1 });
      yield* clock.setTime(Date.parse("2032-01-01T08:50:00.127Z"));

      const inbox = yield* Schema.decodeUnknownEffect(ReminderInbox)(
        yield* call("reminders_list", reminderQuery),
      );

      const [item] = inbox.items;
      assert.isDefined(item);
      assert.equal(item.title, "Meeting");

      const snooze = {
        ...reminderQuery,
        reminderId: item.reminderId,
        version: item.version,
        action: "snooze",
        operationId: crypto.randomUUID(),
      };

      const snoozed = yield* Schema.decodeUnknownEffect(ReminderAction)(
        yield* call("reminders_act", snooze),
      );

      assert.equal(snoozed.snoozedUntil, "2032-01-01T09:00:00.127Z");
      assert.deepEqual(yield* call("reminders_act", snooze), snoozed);
      assert.deepEqual(yield* call("reminders_list", reminderQuery), { ...inbox, items: [] });

      const todayLayout = {
        id: displayId,
        version: 0,
        customized: false,
        widgets: defaultTodayWidgets,
      };

      assert.deepEqual(yield* call("displays_get_today_layout", { id: displayId }), todayLayout);

      const widgets = defaultTodayWidgets
        .toReversed()
        .map((widget) =>
          widget.id === "rewards-progress" ? { ...widget, visible: true } : widget,
        );

      const setLayout = { id: displayId, version: 0, widgets };
      const customized = { ...todayLayout, version: 1, customized: true, widgets };
      assert.deepEqual(yield* call("displays_set_today_layout", setLayout), customized);
      assert.deepEqual(yield* call("displays_set_today_layout", setLayout), customized);
      assert.deepEqual(yield* call("displays_get_today_layout", { id: displayId }), customized);
      assert.deepEqual(
        yield* call("displays_set_today_layout", {
          id: displayId,
          version: 1,
          widgets: widgets.filter(({ id }) => id !== "rewards-progress"),
        }),
        customized,
      );
      assert.deepEqual(
        yield* call("displays_set_today_layout", { id: displayId, version: 1, widgets: null }),
        { ...todayLayout, version: 2 },
      );

      const id = crypto.randomUUID();
      assert.deepEqual(yield* call("displays_get_appearance", { id }), {
        id,
        version: 0,
        colorScheme: "system",
        palette: "orchard",
      });
      const appearance = { id, version: 0, colorScheme: "dark", palette: "slate" };
      const saved = { ...appearance, version: 1 };
      assert.deepEqual(yield* call("displays_set_appearance", appearance), saved);
      assert.deepEqual(yield* call("displays_set_appearance", appearance), saved);
      assert.deepEqual(yield* call("displays_get_appearance", { id }), saved);
      assert.deepEqual(yield* call("displays_get_screensaver", { id }), {
        id,
        version: 0,
        enabled: false,
        idleSeconds: 300,
        slideSeconds: 30,
      });
      const capability = { id, version: 0, enabled: false, privatePhotosAllowed: false };
      assert.deepEqual(yield* call("displays_get_screensaver_capability", { id }), capability);
      const screensaver = { id, version: 0, enabled: true, idleSeconds: 420, slideSeconds: 45 };
      const savedScreensaver = { ...screensaver, version: 1 };
      assert.deepEqual(yield* call("displays_set_screensaver", screensaver), savedScreensaver);
      assert.deepEqual(yield* call("displays_set_screensaver", screensaver), savedScreensaver);
      assert.deepEqual(yield* call("displays_get_screensaver", { id }), savedScreensaver);
      assert.deepEqual(yield* call("displays_get_screensaver_capability", { id }), {
        ...capability,
        version: 1,
        enabled: true,
      });
      assert.deepEqual(yield* call("displays_get_screensaver_capability", { id: displayId }), {
        ...capability,
        id: displayId,
      });
      yield* call("ics_feed_aliases_list");
      yield* call("google_status");
      yield* call("weather_get");
      yield* call("countdowns_create", { id: "party", name: "Party", date: date.from });
      const decodeAnnouncement = Schema.decodeUnknownEffect(Announcement);
      const announcement = { id: "demo-pool", text: "Pool opens at 10\nBring towels!" };
      assert.deepEqual(yield* call("announcements_list"), { announcements: [] });
      const posted = yield* decodeAnnouncement(yield* call("announcements_create", announcement));
      assert.deepEqual(posted, { ...announcement, pinned: false, version: posted.version });
      const edit = { announcementId: posted.id, version: posted.version, text: "Pool opens at 11" };
      const edited = yield* decodeAnnouncement(yield* call("announcements_update", edit));

      const pinned = yield* decodeAnnouncement(
        yield* call("announcements_set_pinned", {
          announcementId: edited.id,
          version: edited.version,
          pinned: true,
        }),
      );

      assert.deepEqual(yield* call("announcements_list"), {
        announcements: [{ ...pinned, text: edit.text, pinned: true }],
      });
      assert.deepEqual(
        yield* call("announcements_delete", {
          announcementId: pinned.id,
          version: pinned.version,
        }),
        { ok: true },
      );
      yield* call("kitchen_timers_start", {
        id: crypto.randomUUID(),
        name: "Rice",
        durationMs: 20_000,
      });
    }),
  );

  it.effect("creates, edits and clears recipes through the typed meal tools", () =>
    Effect.gen(function* () {
      const { layer } = yield* apiTransport(pg);

      const client = yield* McpTest.makeClient(registrations(baseUrl).pipe(Layer.provide(layer)), {
        protocols,
      });

      const { tools } = yield* client.listTools();
      assert.deepInclude(tools.find(({ name }) => name === "meals_create")?.annotations, {
        destructiveHint: false,
        idempotentHint: true,
      });
      assert.deepInclude(tools.find(({ name }) => name === "meals_update")?.annotations, {
        destructiveHint: true,
        idempotentHint: true,
      });

      const save = Effect.fnUntraced(function* (
        name: "meals_create" | "meals_update",
        args: NonNullable<(typeof McpSchema.CallTool.payloadSchema.Type)["arguments"]>,
      ) {
        const result = yield* client.callTool({ name, arguments: args });
        assert.isFalse(result.isError, JSON.stringify(result.content));

        return yield* Schema.decodeUnknownEffect(Meal)(result.structuredContent);
      });

      const mealId = "soup";
      const details = { name: "Soup", ingredients: [" 1 cup rice", "2 cups stock"] };
      const recipe = { instructions: ["Simmer", "Serve"], prepMinutes: 15, portions: 2 };
      const create = { id: mealId, ...details, ...recipe };
      const meal = yield* save("meals_create", create);
      assert.deepEqual(meal, { ...create, version: meal.version });
      assert.deepEqual(yield* save("meals_create", create), meal);

      const rename = { mealId, ...details, name: "Rice soup", version: meal.version };
      const renamed = yield* save("meals_update", rename);
      assert.deepEqual(renamed, { ...meal, name: rename.name, version: renamed.version });
      assert.deepEqual(yield* save("meals_update", rename), renamed);

      const stale = yield* client.callTool({
        name: "meals_update",
        arguments: { ...rename, instructions: [] },
      });

      assert.isTrue(stale.isError);
      assert.deepInclude(stale.structuredContent, { code: "Conflict", id: mealId });
      assert.match(JSON.stringify(stale.structuredContent), /Refetch the meal with meals_get/);

      const invalid = yield* client.callTool({
        name: "meals_update",
        arguments: { ...rename, version: renamed.version, prepMinutes: -1 },
      });

      assert.isTrue(invalid.isError);
      assert.match(JSON.stringify(invalid.content), /prepMinutes/);

      const get = client.callTool({ name: "meals_get", arguments: { mealId } });
      assert.deepEqual((yield* get).structuredContent, renamed);

      const clear = {
        ...rename,
        version: renamed.version,
        instructions: [],
        prepMinutes: null,
        portions: null,
      };

      const cleared = yield* save("meals_update", clear);
      assert.deepEqual(cleared, {
        ...details,
        id: mealId,
        name: rename.name,
        version: cleared.version,
      });
      assert.deepEqual(yield* save("meals_update", clear), cleared);
      assert.deepEqual((yield* get).structuredContent, cleared);
      assert.deepEqual(
        (yield* client.callTool({ name: "meals_list", arguments: {} })).structuredContent,
        { meals: [cleared] },
      );
    }),
  );

  it.effect("returns domain errors as MCP tool errors with recovery messages", () =>
    Effect.gen(function* () {
      const { clock, layer } = yield* apiTransport(pg);

      const client = yield* McpTest.makeClient(registrations(baseUrl).pipe(Layer.provide(layer)), {
        protocols,
      });

      function* call(
        name: string,
        args: NonNullable<(typeof McpSchema.CallTool.payloadSchema.Type)["arguments"]>,
        error?: RegExp,
      ) {
        const result = yield* client.callTool({ name, arguments: args ?? {} });

        if (error) {
          assert.isTrue(result.isError);
          assert.match(JSON.stringify(result.content), error);
        } else {
          assert.isFalse(result.isError, JSON.stringify(result.content));
        }

        return result;
      }

      const posted = yield* call("announcements_create", { id: "demo-pool", text: "Bring towels" });
      const { version } = yield* Schema.decodeUnknownEffect(Announcement)(posted.structuredContent);
      const edit = { announcementId: "demo-pool", version, text: "Bring a beach towel" };
      yield* call("announcements_update", edit);

      const stale = yield* call(
        "announcements_set_pinned",
        { announcementId: "demo-pool", version, pinned: true },
        /Conflict:.*Call announcements_list and review/,
      );

      assert.deepInclude(stale.structuredContent, { code: "Conflict", id: "demo-pool" });

      const secretUrl = "https://feed.example/events?token=private-demo-value";

      const calendar = yield* call("calendars_create", {
        value: { id: "feed", name: "Feed", colour: "blue", timeZone: "UTC" },
        source: "ics",
        ownerId: null,
        url: secretUrl,
      });

      assert.notInclude(JSON.stringify(calendar), "private-demo-value");

      yield* call(
        "calendar_events_create",
        {
          calendarId: "feed",
          event: {
            calendarId: "feed",
            uid: "local",
            title: "Meeting",
            start: UtcValue.make({ value: "2032-01-01T09:00:00Z" }),
          },
          overrides: [],
        },
        /ReadOnlyCalendar:.*Use a local calendar/,
      );

      const missing = yield* call(
        "members_get",
        { memberId: "unknown" },
        /NotFound:.*unknown.*use a current ID/,
      );

      assert.deepInclude(missing.structuredContent, { code: "NotFound", id: "unknown" });

      const invalidSchedule = yield* call(
        "displays_set_night_schedule",
        {
          id: crypto.randomUUID(),
          version: 0,
          enabled: true,
          start: "22:00",
          end: "22:00",
        },
        /SchemaError:.*different start and end times/,
      );

      assert.deepInclude(invalidSchedule.structuredContent, {
        code: "SchemaError",
        issues: [{ path: [], message: "Expected different start and end times" }],
      });

      const id = crypto.randomUUID();
      const widgets = defaultTodayWidgets.toReversed();
      yield* call("displays_set_today_layout", { id, version: 0, widgets });

      const staleLayout = yield* call(
        "displays_set_today_layout",
        { id, version: 0, widgets: null },
        /Conflict:.*Call displays_get_today_layout.*Ask before resetting with widgets: null/,
      );

      assert.deepInclude(staleLayout.structuredContent, { code: "Conflict", id });
      yield* call(
        "displays_set_today_layout",
        { id, version: 1, widgets: [...widgets.slice(1), ...widgets.slice(1, 2)] },
        /unique Today widget IDs/,
      );

      const appearance = { id, version: 0, colorScheme: "light", palette: "cider" };
      yield* call(
        "displays_set_appearance",
        { ...appearance, palette: "custom" },
        /Invalid parameters.*palette/,
      );
      yield* call("displays_set_appearance", appearance);

      const conflict = yield* call(
        "displays_set_appearance",
        { ...appearance, colorScheme: "dark" },
        /Conflict:.*displays_get_appearance/,
      );

      assert.deepInclude(conflict.structuredContent, { code: "Conflict", id });

      const screensaver = { id, version: 0, enabled: true, idleSeconds: 300, slideSeconds: 30 };
      yield* call(
        "displays_set_screensaver",
        { ...screensaver, idleSeconds: 119, slideSeconds: 121 },
        /Invalid parameters.*idleSeconds.*slideSeconds/,
      );
      yield* call(
        "displays_set_screensaver",
        { ...screensaver, source: "private" },
        /Invalid parameters.*source/,
      );
      yield* call("displays_set_screensaver", screensaver);

      const staleScreensaver = yield* call(
        "displays_set_screensaver",
        { ...screensaver, enabled: false },
        /Conflict:.*displays_get_screensaver/,
      );

      assert.deepInclude(staleScreensaver.structuredContent, { code: "Conflict", id });

      yield* clock.setTime(Date.parse("2032-01-01T09:00:00Z"));
      yield* call("tasks_create", {
        id: "chore",
        title: "Water plants",
        schedule: AfterCompletionSchedule.make({ start: "2032-01-01", everyDays: 1 }),
        assignees: [],
        completion: "each",
        partsOfDay: [],
        position: 0,
      });

      const target = { taskId: "chore", timeZone: "UTC" };

      const invalidTask = yield* call(
        "tasks_complete",
        { ...target, occurrenceKey: "wrong-cycle", status: "done", partOfDay: null },
        /InvalidTaskRequest: The occurrence key does not identify a valid task cycle/,
      );

      assert.deepInclude(invalidTask.structuredContent, {
        code: "InvalidTaskRequest",
        detail: "The occurrence key does not identify a valid task cycle",
      });

      yield* call("tasks_complete", {
        ...target,
        occurrenceKey: "2032-01-01",
        status: "done",
        partOfDay: null,
      });
      yield* clock.setTime(Date.parse("2032-01-02T09:00:00Z"));
      yield* call("tasks_complete", {
        ...target,
        occurrenceKey: "2032-01-02",
        status: "done",
        partOfDay: null,
      });
      yield* call(
        "tasks_undo",
        { ...target, occurrenceKey: "2032-01-01" },
        /Conflict:.*later after-completion cycle/,
      );
    }),
  );

  it.effect("serves structured errors and skills over the real HTTP transport", () =>
    Effect.gen(function* () {
      const { layer } = yield* apiTransport(pg);

      const app = yield* Effect.acquireRelease(
        Effect.sync(() => mcpWebHandler(baseUrl, layer)),
        (app) => Effect.promise(app.dispose),
      );

      const fetchMcp: typeof fetch = (input, init) => app.handler(new Request(input, init));

      const clientLayer = McpClient.layerHttp({
        name: "fridgedoor-test",
        version: "0.0.0",
        protocol: protocols[0],
        url: mcpUrl,
        extensions: { skills: true },
      }).pipe(
        Layer.provide(FetchHttpClient.layer),
        Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetchMcp)),
      );

      yield* Effect.gen(function* () {
        const client = yield* McpClient.McpClient;
        const tool = (yield* client.listTools()).find(({ name }) => name === "members_get");
        assert.isDefined(tool);

        const result = yield* client.callTool({ tool, arguments: { memberId: "missing-member" } });
        assert.isTrue(result.isError);
        assert.deepInclude(result.structuredContent, {
          code: "NotFound",
          id: "missing-member",
        });

        const skills = yield* client.listSkills();
        assert.sameMembers(
          skills.map((skill) => skill.frontmatter.name),
          ["household-basics", "plan-dinners", "chores-check-in"],
        );
        const uri = "skill://plan-dinners/SKILL.md";
        const skill = yield* client.getSkill({ uri });
        assert.equal(skill.frontmatter.name, "plan-dinners");
        assert.match(JSON.stringify(skill), /sha256:[a-f0-9]{64}/);
        const resource = yield* client.readResource({ uri });
        assert.match(JSON.stringify(resource.contents), /lists_add_items/);
      }).pipe(Effect.provide(clientLayer));
    }),
  );
});
