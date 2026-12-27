import {
  AllowanceReceipt,
  type AllowanceChore,
  type AllowanceApproval,
  type AllowancePayment,
  type AllowanceCreditClearance,
  type AllowanceCorrection,
} from "../../packages/domain/src/allowances.ts";
import { DateValue, UtcValue } from "../../packages/calendar/src/model-entry.ts";
import {
  PreparationCompletion,
  PreparationLink,
} from "../../packages/domain/src/departure-preparation.ts";
import type {
  WeekGroceriesReceipt,
  WeekGroceriesReview,
} from "../../packages/domain/src/dinners.ts";
import { defaultReminderOptions, ReminderInbox } from "../../packages/domain/src/reminders.ts";
import { defaultTodayWidgets } from "../../packages/domain/src/displays.ts";
import type { SharedListDetail } from "../../packages/domain/src/lists.ts";
import {
  OnceSchedule,
  RepeatingSchedule,
  type TaskOccurrence,
} from "../../packages/domain/src/tasks.ts";
import { expect, test } from "@playwright/test";
import { Effect, Layer, Schema } from "effect";
import { McpClient, McpProtocol } from "effect/ai";
import { FetchHttpClient } from "effect/http";
import { cloudflareMcpURL } from "../../playwright.config.ts";

test("keeps the optional rewards slot across legacy Today writes on workerd", async ({
  request,
}) => {
  const id = crypto.randomUUID();
  const path = `/api/displays/${id}/today-layout`;
  const legacy = defaultTodayWidgets.filter((widget) => widget.id !== "rewards-progress");
  const saved = { id, version: 0, customized: false, widgets: defaultTodayWidgets };
  expect(await (await request.get(path)).json()).toEqual(saved);
  const progress = { id: "rewards-progress", size: "wide", visible: true };
  const updated = await request.put(path, { data: { version: 0, widgets: [progress, ...legacy] } });
  expect(updated.status()).toBe(200);
  const edit = { data: { version: 1, widgets: legacy.toReversed() } };

  const expected = {
    ...saved,
    version: 2,
    customized: true,
    widgets: [progress, ...edit.data.widgets],
  };

  expect(await (await request.put(path, edit)).json()).toEqual(expected);
  expect(await (await request.put(path, edit)).json()).toEqual(expected);
  expect(await (await request.get(path)).json()).toEqual(expected);
});

test("requires the admin header for demo writes on workerd", async ({ request }) => {
  expect(await (await request.get("/api/admin/access")).json()).toEqual({ mode: "demo" });
  const { version } = await (await request.get("/api/admin")).json();
  const name = "Demo " + crypto.randomUUID();
  const data = { name, version };
  expect((await request.put("/api/admin", { data })).status()).toBe(403);
  const saved = await request.put("/api/admin", { headers: { "x-fridgedoor-admin": "1" }, data });
  await expect(saved).toBeOK();
  expect(await (await request.get("/api/admin")).json()).toEqual({ name, version: version + 1 });
});

test("serves and validates the household time zone without caching on workerd", async ({
  request,
}) => {
  const path = "/api/household/time-zone";
  const read = await request.get(path);
  expect(read.status()).toBe(200);
  expect(read.headers()["cache-control"]).toBe("no-store");
  const initial = await read.json();
  expect(initial).toEqual({ timeZone: null, version: expect.any(Number) });

  const noop = await request.put(path, { data: initial });
  expect(noop.status()).toBe(200);
  expect(noop.headers()["cache-control"]).toBe("no-store");
  expect(await noop.json()).toEqual(initial);

  const invalid = await request.put(path, { data: { ...initial, timeZone: "+05:00" } });
  expect(invalid.status()).toBe(400);
  expect(invalid.headers()["cache-control"]).toBe("no-store");

  const update = { data: { timeZone: "UTC", version: initial.version } };
  const saved = { timeZone: "UTC", version: initial.version + 1 };
  const result = await request.put(path, update);
  expect(result.status()).toBe(200);

  try {
    expect(await result.json()).toEqual(saved);
    expect(await (await request.put(path, update)).json()).toEqual(saved);
    const stale = await request.put(path, { data: { ...initial, timeZone: "Asia/Tokyo" } });
    expect(stale.status()).toBe(409);
    expect(await (await request.get(path)).json()).toEqual(saved);
  } finally {
    const reset = await request.put(path, { data: { timeZone: null, version: saved.version } });
    expect(await reset.json()).toEqual({ timeZone: null, version: saved.version + 1 });
  }
});

test("denies private photo permission on workerd", async ({ request }) => {
  const id = crypto.randomUUID();
  const capability = await request.get(`/api/displays/${id}/screensaver/capability`);

  expect(capability.status()).toBe(200);
  expect(capability.headers()["cache-control"]).toBe("no-store");
  expect(await capability.json()).toEqual({
    id,
    version: 0,
    enabled: false,
    privatePhotosAllowed: false,
  });
});

test("serves the SPA and allows task completion, undo and reordering without signing in on workerd", async ({
  request,
}) => {
  const health = await request.get("/api/health");
  const dialect = process.env["FRIDGEDOOR_STORE"] === "hyperdrive" ? "pg" : "sqlite";

  expect(health.ok()).toBe(true);
  expect(await health.json()).toEqual({ status: "ok", database: dialect });

  const root = await request.get("/");
  const deepLink = await request.get("/settings/calendars");

  expect(root.ok()).toBe(true);
  expect(await root.text()).toContain('id="app"');
  expect(await deepLink.text()).toBe(await root.text());
  expect((await request.get("/api/missing")).status()).toBe(404);

  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.headers()["content-type"]).toContain("application/manifest+json");
  expect(await manifest.json()).toMatchObject({ display: "standalone", start_url: "/" });

  for (const [path, type] of [
    ["/icons/fridgedoor.svg", "image/svg+xml"],
    ["/icons/fridgedoor-192.png", "image/png"],
    ["/icons/fridgedoor-512.png", "image/png"],
    ["/icons/fridgedoor-maskable.png", "image/png"],
  ] as const) {
    expect((await request.get(path)).headers()["content-type"]).toContain(type);
  }

  const id = crypto.randomUUID();

  const task = {
    id,
    title: "Water plants",
    assignees: [],
    partsOfDay: [],
    // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- send the API wire format directly
    schedule: { _tag: "Once" },
    completion: "each",
    position: 0,
  };

  const created = await request.post("/api/tasks", { data: task });

  expect(created.status()).toBe(201);

  let { version } = await created.json();

  try {
    const timeZone = "UTC";
    const target = { taskId: id, occurrenceKey: "once" };
    const payload = { ...target, partOfDay: null, status: "done" };

    const occurrenceParams = {
      timeZone,
      from: "2024-01-01T00:00:00Z",
      to: "2030-01-01T00:00:00Z",
    };

    const completion = await request.put("/api/task-completions", {
      params: { timeZone },
      data: payload,
    });

    expect(completion.ok()).toBe(true);
    expect(await completion.json()).toEqual(payload);

    const completed = await request.get("/api/task-occurrences", { params: occurrenceParams });

    expect(await completed.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          taskId: id,
          slots: [expect.objectContaining({ status: "done" })],
        }),
      ]),
    );

    const undone = await request.delete("/api/task-completions", {
      params: { ...target, timeZone },
    });

    expect(undone.status()).toBe(204);

    const active = await request.get("/api/task-occurrences", { params: occurrenceParams });

    expect(await active.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          taskId: id,
          slots: [expect.objectContaining({ status: "pending" })],
        }),
      ]),
    );

    const order = await request.put("/api/task-order", {
      data: [{ id, version, position: 4, partsOfDay: ["evening"] }],
    });

    expect(order.status()).toBe(204);

    const changed = await (await request.get(`/api/tasks/${id}`)).json();

    expect(changed.version).not.toBe(version);
    version = changed.version;
    expect(changed).toMatchObject({ position: 4, partsOfDay: ["evening"] });
  } finally {
    await request.delete(`/api/tasks/${id}`, { params: { version } });
  }
});

test.describe("shared workerd roster", () => {
  test.describe.configure({ mode: "default" });

  test("matches the 200th member in task occurrences and rejects a 201st filter ID", async ({
    request,
  }) => {
    expect(await (await request.get("/api/members")).json()).toEqual([]);

    const memberId = crypto.randomUUID();
    const taskId = crypto.randomUUID();
    const memberPath = `/api/members/${memberId}`;
    const taskPath = `/api/tasks/${taskId}`;

    const member = await request.post("/api/members", {
      data: { id: memberId, name: "Ada", colour: "blue" },
    });

    expect(member.status()).toBe(201);
    const { version: memberVersion } = await member.json();

    const task = await request.post("/api/tasks", {
      data: {
        id: taskId,
        title: "Water plants",
        assignees: [memberId],
        partsOfDay: [],
        schedule: OnceSchedule.make({}),
        completion: "each",
        position: 0,
      },
    });

    expect(task.status()).toBe(201);
    const { version } = await task.json();

    try {
      const params = new URLSearchParams({
        from: "2026-01-01T00:00:00Z",
        to: "2026-01-02T00:00:00Z",
        timeZone: "UTC",
      });

      for (let i = 0; i < 199; i++) params.append("members", `member-${i}`);
      params.append("members", memberId);

      const filtered = await request.get("/api/task-occurrences", { params });
      expect(filtered.status()).toBe(200);
      const occurrences: ReadonlyArray<TaskOccurrence> = await filtered.json();
      expect(occurrences.find((item) => item.taskId === taskId)?.slots).toMatchObject([
        { memberId },
      ]);

      const over = new URLSearchParams([["members", "overflow"], ...params]);
      expect((await request.get("/api/task-occurrences", { params: over })).status()).toBe(400);
    } finally {
      await request.delete(taskPath, { params: { version } });
      await request.delete(memberPath, { params: { version: memberVersion } });
    }
  });

  test("serializes reminder actions and drops completed chores on workerd", async ({ request }) => {
    const taskId = crypto.randomUUID();
    const title = "Water herbs " + taskId;

    const createTask = () =>
      request.post("/api/tasks", {
        data: {
          id: taskId,
          title,
          assignees: [],
          partsOfDay: [],
          schedule: OnceSchedule.make({ due: DateValue.make({ value: "2020-01-01" }) }),
          completion: "each",
          position: 0,
        },
      });

    const task = await createTask();
    expect(task.status()).toBe(201);
    let { version } = await task.json();
    const params = { timeZone: "UTC" };

    try {
      const first = crypto.randomUUID();
      const other = crypto.randomUUID();
      const observer = crypto.randomUUID();
      const path = (id: string) => `/api/displays/${id}/reminders`;

      const inbox = async (id: string) => {
        const response = await request.get(path(id), { params });
        expect(response.status()).toBe(200);

        return Schema.decodeUnknownSync(ReminderInbox)(await response.json()).items;
      };

      for (const id of [first, other, observer]) {
        expect(await inbox(id)).toEqual([]);
        const data = { ...defaultReminderOptions, version: 0, enabled: true };
        expect((await request.put(path(id) + "/settings", { data })).status()).toBe(200);
      }

      const item = { kind: "chore", title, version: null, reminderId: expect.any(String) };
      const items = await inbox(first);
      expect(items).toContainEqual(expect.objectContaining(item));
      const reminder = items.find((entry) => entry.title === title);

      if (!reminder) throw new Error("Missing chore reminder");
      const action = path(first) + "/" + reminder.reminderId + "/action";

      const writes = ["snooze", "dismiss"].map((action) => ({
        action,
        version: null,
        operationId: crypto.randomUUID(),
      }));

      const responses = await Promise.all(
        writes.map((data) => request.post(action, { params, data })),
      );

      expect(responses.map((response) => response.status()).sort()).toEqual([200, 409]);
      const winner = responses.findIndex((response) => response.ok());
      const receipt = await responses[winner]?.json();
      expect(await inbox(first)).not.toContainEqual(expect.objectContaining({ title }));
      expect(await inbox(other)).toContainEqual(expect.objectContaining(item));
      const snooze = { action: "snooze", version: null, operationId: crypto.randomUUID() };
      const otherAction = path(other) + "/" + reminder.reminderId + "/action";
      const sendSnooze = () => request.post(otherAction, { params, data: snooze });
      const before = Date.now();
      const [original, duplicate] = await Promise.all([sendSnooze(), sendSnooze()]);
      expect(original.status()).toBe(200);
      expect(duplicate.status()).toBe(200);
      const accepted = await original.json();
      expect(accepted).toMatchObject({
        action: "snooze",
        version: snooze.operationId,
        reminderId: reminder.reminderId,
        snoozedUntil: expect.stringMatching(/T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u),
      });
      expect(await duplicate.json()).toEqual(accepted);
      expect(Date.parse(accepted.snoozedUntil)).toBeGreaterThanOrEqual(before + 599_000);
      expect(Date.parse(accepted.snoozedUntil)).toBeLessThanOrEqual(Date.now() + 601_000);
      expect(await inbox(observer)).toContainEqual(expect.objectContaining(item));
      const data = { taskId, occurrenceKey: "once", partOfDay: null, status: "done" };
      expect((await request.put("/api/task-completions", { params, data })).status()).toBe(200);
      expect(await inbox(observer)).not.toContainEqual(expect.objectContaining({ title }));
      expect(await (await sendSnooze()).json()).toEqual(accepted);
      expect(await (await request.post(action, { params, data: writes[winner] })).json()).toEqual(
        receipt,
      );
      expect((await request.delete(`/api/tasks/${taskId}`, { params: { version } })).ok()).toBe(
        true,
      );
      const replacement = await createTask();
      expect(replacement.status()).toBe(201);
      version = (await replacement.json()).version;
      const replacementItem = (await inbox(other)).find((entry) => entry.title === title);
      expect(replacementItem).toEqual(expect.objectContaining(item));
      expect(replacementItem?.reminderId).not.toBe(reminder.reminderId);
      expect(await (await sendSnooze()).json()).toEqual(accepted);

      const stale = await request.post(otherAction, {
        params,
        data: { ...snooze, operationId: crypto.randomUUID() },
      });

      expect(stale.status()).toBe(409);
      expect(await inbox(other)).toContainEqual(replacementItem);
    } finally {
      await request.delete(`/api/tasks/${taskId}`, { params: { version } });
    }
  });

  test("protects pending bonuses and replays ledger decisions across deletion on workerd", async ({
    request,
  }) => {
    const memberId = crypto.randomUUID();

    const member = await request.post("/api/members", {
      data: { id: memberId, name: "Robin", colour: "blue" },
    });

    expect(member.status()).toBe(201);
    const { version: memberVersion } = await member.json();

    const removeMember = () =>
      request.delete(`/api/members/${memberId}`, { params: { version: memberVersion } });

    const review = async () => (await request.get(`/api/allowances/${memberId}/review`)).json();
    const confirm = () => ({ confirmed: true, requestId: crypto.randomUUID() }) as const;

    const post = async (
      path: string,
      data:
        | typeof AllowanceApproval.Type
        | typeof AllowancePayment.Type
        | typeof AllowanceCreditClearance.Type
        | typeof AllowanceCorrection.Type,
    ) => {
      const response = await request.post("/api/allowance-" + path, { data });
      expect(response.status()).toBe(200);

      return Schema.decodeUnknownSync(AllowanceReceipt)(await response.json());
    };

    const taskId = crypto.randomUUID();

    const task = await request.post("/api/tasks", {
      data: {
        id: taskId,
        title: "Put away toys",
        assignees: [memberId],
        partsOfDay: [],
        schedule: OnceSchedule.make({}),
        completion: "each",
        position: 0,
      },
    });

    expect(task.status()).toBe(201);
    const { version } = await task.json();
    const removeTask = () => request.delete(`/api/tasks/${taskId}`, { params: { version } });

    const { chores }: { chores: ReadonlyArray<AllowanceChore> } = await (
      await request.get("/api/allowances")
    ).json();

    const chore = chores.find((entry) => entry.taskId === taskId);

    if (!chore) throw new Error("Missing chore");
    expect(
      (
        await request.put(`/api/allowance-chores/${taskId}`, {
          data: { version: chore.version, amountMinor: 250 },
        })
      ).status(),
    ).toBe(200);

    const complete = await request.put("/api/task-completions", {
      params: { timeZone: "UTC" },
      data: { taskId, memberId, occurrenceKey: "once", partOfDay: null, status: "done" },
    });

    expect(complete.status()).toBe(200);

    for (const response of await Promise.all([removeTask(), removeMember()])) {
      expect(response.status()).toBe(409);
      const blocked = await response.json();
      expect(blocked._tag).toBe("AllowanceReviewRequired");
      expect(blocked.memberId).toBe(memberId);
    }

    const {
      candidates: [candidate],
    } = await review();

    const approval = {
      ...confirm(),
      memberId,
      selections: [{ id: candidate.id, version: candidate.version }],
    };

    const [first, duplicate, remove] = await Promise.all([
      post("approvals", approval),
      post("approvals", approval),
      removeTask(),
    ]);

    expect(duplicate).toEqual(first);
    expect(first.balanceMinor).toBe(250);

    if (remove.status() === 409) expect((await removeTask()).status()).toBe(204);
    else expect(remove.status()).toBe(204);
    expect((await review()).candidates).toEqual([]);

    const payment = {
      ...confirm(),
      memberId,
      amountMinor: 250,
      balanceVersion: (await review()).account.balanceVersion,
    };

    const [paid, retry] = await Promise.all([post("payments", payment), post("payments", payment)]);
    expect(paid.balanceMinor).toBe(0);
    expect(retry).toEqual(paid);
    const [earning] = first.entries;

    if (!earning) throw new Error("Missing approved earning");
    const correction = { ...confirm(), entryId: earning.id, reason: "Extra bonus" };
    const credit = await post("corrections", correction);
    expect(credit.balanceMinor).toBe(-250);
    expect((await removeMember()).status()).toBe(409);

    const adjustment = {
      ...confirm(),
      memberId,
      amountMinor: 250,
      balanceVersion: (await review()).account.balanceVersion,
      reason: "Credit waived",
    };

    const cleared = await post("credit-clearances", adjustment);
    expect(cleared.balanceMinor).toBe(0);
    expect((await removeMember()).status()).toBe(204);
    expect(await post("approvals", approval)).toEqual(first);
    expect(await post("payments", payment)).toEqual(paid);
    expect(await post("credit-clearances", adjustment)).toEqual(cleared);
    const history = await request.get("/api/allowance-history", { params: { memberId } });
    expect((await history.json()).entries).toHaveLength(4);
  });

  test("spends one reviewed star across two workerd displays and replays after undo", async ({
    request,
  }) => {
    const memberId = crypto.randomUUID();
    const taskId = crypto.randomUUID();
    const rewardId = crypto.randomUUID();
    const memberPath = `/api/members/${memberId}`;
    const taskPath = `/api/tasks/${taskId}`;
    const accountPath = `/api/member-rewards/${memberId}`;
    const rewardPath = `/api/rewards/${rewardId}`;
    const redemptionPath = "/api/reward-redemptions";

    const member = await request.post("/api/members", {
      data: { id: memberId, name: "Ada", colour: "blue" },
    });

    expect(member.status()).toBe(201);
    const { version: memberVersion } = await member.json();

    let taskVersion: string | undefined;
    let rewardVersion: string | undefined;

    try {
      const task = await request.post("/api/tasks", {
        data: {
          id: taskId,
          title: "Water plants",
          assignees: [memberId],
          partsOfDay: [],
          schedule: OnceSchedule.make({}),
          completion: "each",
          position: 0,
        },
      });

      expect(task.status()).toBe(201);
      taskVersion = (await task.json()).version;

      const reward = await request.post("/api/rewards", {
        data: { id: rewardId, name: "Choose a story", starCost: 1 },
      });

      expect(reward.status()).toBe(201);
      rewardVersion = (await reward.json()).version;

      const slot = { taskId, memberId, occurrenceKey: "once" };
      const zone = { timeZone: "UTC" };
      expect(
        (
          await request.put("/api/task-completions", {
            params: zone,
            data: { ...slot, partOfDay: null, status: "done" },
          })
        ).ok(),
      ).toBe(true);

      const streaks = async () => {
        const response = await request.get("/api/task-streaks", { params: { ...zone, memberId } });
        expect(response.status()).toBe(200);

        return (await response.json()).streaks;
      };

      expect(await streaks()).toEqual([{ memberId, current: 1, best: 1, todayQualified: true }]);

      const [candidate] = await (
        await request.get("/api/task-recognition", { params: { taskId } })
      ).json();

      expect(
        (
          await request.put("/api/task-recognition", {
            data: { ...candidate, starred: true },
          })
        ).ok(),
      ).toBe(true);

      const { balance } = await (await request.get(accountPath)).json();

      const reviewed = {
        memberId,
        rewardId,
        rewardVersion,
        balanceVersion: balance.version,
        confirmed: true,
      };

      const redemptions = [
        { ...reviewed, requestId: crypto.randomUUID() },
        { ...reviewed, requestId: crypto.randomUUID() },
      ];

      const results = await Promise.all(
        redemptions.map((data) => request.post(redemptionPath, { data })),
      );

      expect(results.map((response) => response.status()).sort()).toEqual([200, 409]);
      const winner = results.findIndex((response) => response.ok());
      const receipt = await results[winner]?.json();
      expect(receipt).toMatchObject({ memberId, rewardId, starCost: 1 });

      const undone = await request.delete("/api/task-completions", {
        params: { ...zone, ...slot },
      });

      expect(undone.status()).toBe(204);
      expect(await streaks()).toEqual([{ memberId, current: 0, best: 0, todayQualified: false }]);
      expect(await (await request.get(accountPath)).json()).toMatchObject({
        balance: { earned: 0, spent: 1, available: 0, shortfall: 1 },
      });
      expect(
        await (await request.post(redemptionPath, { data: redemptions[winner] })).json(),
      ).toEqual(receipt);
      expect(await (await request.get(redemptionPath, { params: { memberId } })).json()).toEqual([
        receipt,
      ]);
    } finally {
      if (rewardVersion !== undefined) {
        await request.put(`${rewardPath}/archive`, { data: { version: rewardVersion } });
      }

      if (taskVersion !== undefined) {
        await request.delete(taskPath, { params: { version: taskVersion } });
      }

      await request.delete(memberPath, { params: { version: memberVersion } });
    }
  });

  test("checks off and undoes canonical departure preparation over HTTP on workerd", async ({
    request,
  }) => {
    const health = await request.get("/api/health");
    const dialect = process.env["FRIDGEDOOR_STORE"] === "hyperdrive" ? "pg" : "sqlite";

    expect(await health.json()).toEqual({ status: "ok", database: dialect });

    const calendarId = crypto.randomUUID();
    const taskId = crypto.randomUUID();
    const memberId = crypto.randomUUID();
    const calendarPath = `/api/calendars/${calendarId}`;
    const eventPath = `${calendarPath}/events/departure`;
    const preparationPath = `${eventPath}/preparation`;
    const timeZone = "UTC";

    const member = await request.post("/api/members", {
      data: { id: memberId, name: "Test member", colour: "blue" },
    });

    expect(member.status()).toBe(201);

    const calendar = await request.post("/api/calendars", {
      data: {
        value: { id: calendarId, name: "Test calendar", colour: "#808080", timeZone },
        source: "local",
        ownerId: memberId,
      },
    });

    expect(calendar.status()).toBe(201);

    const task = await request.post("/api/tasks", {
      data: {
        id: taskId,
        title: "Pack the bags",
        assignees: [memberId],
        partsOfDay: [],
        schedule: OnceSchedule.make({}),
        completion: "each",
        position: 0,
      },
    });

    expect(task.status()).toBe(201);

    try {
      const event = await request.post(`${calendarPath}/events`, {
        data: {
          event: {
            calendarId,
            uid: "departure",
            title: "Test departure",
            start: UtcValue.make({ value: "2099-03-01T09:00:00Z" }),
          },
          overrides: [],
        },
      });

      expect(event.status()).toBe(201);

      const travel = await request.put(`${eventPath}/travel`, {
        data: { travelMinutes: 20, version: null, eventVersion: (await event.json()).version },
      });

      expect(travel.ok()).toBe(true);

      const choices = await request.get(`${preparationPath}/choices`, {
        params: { timeZone, members: memberId },
      });

      expect(choices.ok()).toBe(true);

      const { eventVersion, travelVersion, version, choices: items } = await choices.json();

      const target = items.find(
        (item: { target: { taskId: string } }) => item.target.taskId === taskId,
      ).target;

      const linked = await request.put(preparationPath, {
        data: {
          eventVersion,
          travelVersion,
          version,
          change: PreparationLink.make({ target, timeZone }),
        },
      });

      expect(linked.ok()).toBe(true);
      const { linkId } = await linked.json();
      const replacement = { ...(await event.json()), reviewedPreparationVersion: null };
      expect((await request.put(eventPath, { data: replacement })).status()).toBe(409);
      const completionPath = `${preparationPath}/${linkId}/completion`;

      const pending = PreparationCompletion.make({
        eventVersion,
        travelVersion,
        target,
        observed: { status: "pending", slotVersion: null },
        status: "done",
        timeZone,
        operationId: crypto.randomUUID(),
      });

      const reordered = await request.put("/api/task-order", {
        data: [{ id: taskId, version: target.taskVersion, position: 1 }],
      });

      expect(reordered.status()).toBe(204);
      const taskVersion = (await (await request.get(`/api/tasks/${taskId}`)).json()).version;
      expect(taskVersion).not.toBe(target.taskVersion);
      expect((await request.put(completionPath, { data: pending })).status()).toBe(409);

      const complete = PreparationCompletion.make({
        ...pending,
        target: { ...target, taskVersion },
        operationId: crypto.randomUUID(),
      });

      const completed = await request.put(completionPath, { data: complete });
      expect(completed.ok()).toBe(true);
      const done = await completed.json();
      expect(done).toEqual({ linkId, status: "done", slotVersion: expect.any(String) });
      const replay = await request.put(completionPath, { data: complete });
      expect(await replay.json()).toEqual(done);

      const departures = await request.get("/api/departures", {
        params: {
          from: "2099-03-01T08:40:00Z",
          to: "2099-03-01T09:00:00Z",
          timeZone,
          calendars: calendarId,
        },
      });

      expect(departures.ok()).toBe(true);
      expect(await departures.json()).toMatchObject([{ eventVersion, travelVersion }]);

      const today = await request.get("/api/departure-preparation", {
        params: {
          from: "2099-03-01T08:40:00Z",
          to: "2099-03-01T09:00:00Z",
          timeZone,
          assignees: memberId,
        },
      });

      expect(today.ok()).toBe(true);
      expect(await today.json()).toMatchObject([
        {
          eventVersion,
          travelVersion,
          departure: {
            calendarId,
            departureInstant: "2099-03-01T08:40:00Z",
          },
          items: [
            {
              linkId,
              target: { taskId, memberId, partOfDay: null, taskVersion },
              status: "done",
              slotVersion: done.slotVersion,
            },
          ],
          progress: { pending: 0, done: 1, skipped: 0 },
        },
      ]);

      const undo = PreparationCompletion.make({
        ...complete,
        observed: { status: done.status, slotVersion: done.slotVersion },
        status: "pending",
        operationId: crypto.randomUUID(),
      });

      const undone = await request.put(completionPath, { data: undo });
      expect(undone.ok()).toBe(true);
      const state = await undone.json();
      expect(state).toEqual({ linkId, status: "pending", slotVersion: expect.any(String) });
      expect(state.slotVersion).not.toBe(done.slotVersion);
      expect((await request.put(completionPath, { data: complete })).status()).toBe(409);
      const recognition = await request.get("/api/task-recognition", { params: { taskId } });
      expect(await recognition.json()).toEqual([]);

      const cleared = await request.put(`${eventPath}/travel`, {
        data: { ...(await travel.json()), travelMinutes: null },
      });

      expect(cleared.ok()).toBe(true);
      expect(
        (
          await request.put(`${eventPath}/travel`, {
            data: { ...(await cleared.json()), travelMinutes: 20 },
          })
        ).ok(),
      ).toBe(true);
      expect(await (await request.get(preparationPath)).json()).toMatchObject({ items: [] });
      expect(await request.put(eventPath, { data: replacement })).toBeOK();
    } finally {
      const calendarVersion = (await (await request.get(calendarPath)).json()).version;
      await request.delete(calendarPath, { params: { version: calendarVersion } });
      const taskPath = `/api/tasks/${taskId}`;
      const version = (await (await request.get(taskPath)).json()).version;
      await request.delete(taskPath, { params: { version } });
      await request.delete(`/api/members/${memberId}`, {
        params: { version: (await member.json()).version },
      });
    }
  });
});

test("reads 120 days of daily task occurrences with a completion after the range on workerd", async ({
  request,
}) => {
  const taskId = crypto.randomUUID();
  const start = "1969-01-01";
  const lastKey = "date:1969-04-30";
  const timeZone = "UTC";
  const to = "1969-05-01T00:00:00Z";

  const task = await request.post("/api/tasks", {
    data: {
      id: taskId,
      title: "Water plants",
      assignees: [],
      partsOfDay: [],
      schedule: RepeatingSchedule.make({
        start: DateValue.make({ value: start }),
        rrule: { freq: "DAILY", count: 120 },
      }),
      completion: "each",
      position: 0,
    },
  });

  expect(task.status()).toBe(201);
  const { version } = await task.json();

  try {
    const completion = await request.put("/api/task-completions", {
      params: { timeZone },
      data: { taskId, occurrenceKey: lastKey, partOfDay: null, status: "done" },
    });

    expect(completion.ok()).toBe(true);

    const result = await request.get("/api/task-occurrences", {
      params: { from: `${start}T00:00:00Z`, to, timeZone },
    });

    expect(result.status()).toBe(200);
    const items: ReadonlyArray<TaskOccurrence> = await result.json();
    const occurrences = items.filter((item) => item.taskId === taskId);
    expect(occurrences).toHaveLength(120);
    expect(occurrences[0]?.occurrenceKey).toBe(`date:${start}`);
    const last = occurrences.at(-1);
    expect(last).toMatchObject({ occurrenceKey: lastKey, slots: [{ status: "done" }] });
    expect(Date.parse(last?.slots[0]?.at ?? "")).toBeGreaterThanOrEqual(Date.parse(to));
  } finally {
    await request.delete(`/api/tasks/${taskId}`, { params: { version } });
  }
});

test("replays a shopping batch and preserves its checked item on workerd", async ({ request }) => {
  const id = crypto.randomUUID();
  const path = `/api/lists/${id}`;
  const list = await request.post("/api/lists", { data: { id, name: "Groceries" } });
  expect(list.status()).toBe(201);

  const { version } = await list.json();
  const line = { id: "rice", text: "2 cups rice" };
  const data = { requestId: "dinner", items: [line], skipActiveDuplicates: true };
  const add = () => request.post(`${path}/items/batch`, { data });
  const receipt = { added: [line.id], skipped: [] };

  expect(await (await add()).json()).toEqual(receipt);

  const { items } = await (await request.get(path)).json();
  const itemPath = `${path}/items/${line.id}`;

  const checked = await request.put(itemPath, {
    data: { text: line.text, checked: true, version: items[0].version },
  });

  expect(checked.ok()).toBe(true);

  const saved = await checked.json();
  expect(saved).toMatchObject({ ...line, checked: true });
  expect(await (await add()).json()).toEqual(receipt);
  expect(await (await request.get(path)).json()).toMatchObject({ items: [saved] });
  expect((await request.delete(path, { params: { version } })).status()).toBe(409);
  expect((await request.delete(itemPath, { params: { version: saved.version } })).status()).toBe(
    204,
  );
  expect((await request.delete(path, { params: { version } })).status()).toBe(204);
});

test("replaces a dated dinner with a reusable meal and replays the change on workerd", async ({
  request,
}) => {
  const meal = { id: crypto.randomUUID(), name: "Tacos", ingredients: ["2 limes"] };
  const created = await request.post("/api/meals", { data: meal });
  expect(created.status()).toBe(201);

  const root = await request.get("/");
  const recipe = await request.get(`/meals?recipe=${meal.id}`);
  expect(root.status()).toBe(200);
  expect(await root.text()).toContain('id="app"');
  expect(recipe.status()).toBe(200);
  expect(await recipe.text()).toBe(await root.text());

  const slot = "/api/dinners/2026-12-10";
  const initial = await (await request.get(slot)).json();

  const planned = await request.put(slot, {
    data: { version: initial.version, dinner: { kind: "text", text: "Leftovers" } },
  });

  expect(planned.ok()).toBe(true);

  const data = {
    version: (await planned.json()).version,
    dinner: { kind: "meal", mealId: meal.id },
  };

  const updated = await request.put(slot, { data });
  expect(updated.ok()).toBe(true);
  const saved = await updated.json();
  expect(saved).toMatchObject({ date: "2026-12-10", dinner: { kind: "meal", meal } });
  expect(await (await request.put(slot, { data })).json()).toEqual(saved);
});

test("reviews, commits and replays weekly groceries across insert groups on workerd", async ({
  request,
}) => {
  const start = "2035-01-01";
  const listId = crypto.randomUUID();
  const mealId = crypto.randomUUID();
  const ingredients = Array.from({ length: 17 }, (_, index) => `Ingredient ${index + 1}`);
  const list = await request.post("/api/lists", { data: { id: listId, name: "Groceries" } });

  const meal = await request.post("/api/meals", {
    data: { id: mealId, name: "Stew", ingredients },
  });

  await expect(list).toBeOK();
  await expect(meal).toBeOK();

  const slot = `/api/dinners/${start}`;
  const { version } = await (await request.get(slot)).json();
  const planned = await request.put(slot, { data: { version, dinner: { kind: "meal", mealId } } });
  await expect(planned).toBeOK();

  const reviewRequest = { start, listId, pantryExcludedIds: [] };

  const reviewResponse = await request.post("/api/dinner-groceries/review", {
    data: reviewRequest,
  });

  await expect(reviewResponse).toBeOK();
  const review: WeekGroceriesReview = await reviewResponse.json();

  const sources = review.ingredients.flatMap(({ text, sources }) =>
    sources.map(({ id }) => ({ id, text })),
  );

  expect(sources.map(({ text }) => text)).toEqual(ingredients);
  const selected = sources.toReversed();

  const data = {
    ...reviewRequest,
    requestId: crypto.randomUUID(),
    reviewVersion: review.reviewVersion,
    selectedIds: selected.map(({ id }) => id),
  };

  const commit = () => request.post("/api/dinner-groceries/commit", { data });
  const committed = await commit();
  await expect(committed).toBeOK();
  const receipt: WeekGroceriesReceipt = await committed.json();
  expect(receipt.listId).toBe(listId);
  expect(receipt.added.map(({ ingredientId }) => ingredientId)).toEqual(data.selectedIds);

  const replay = await commit();
  await expect(replay).toBeOK();
  expect(await replay.json()).toEqual(receipt);

  const saved = await request.get(`/api/lists/${listId}`);
  await expect(saved).toBeOK();
  const { items }: typeof SharedListDetail.Type = await saved.json();
  expect(items.map(({ id }) => id)).toEqual(receipt.added.map(({ itemId }) => itemId));
  expect(items.map(({ text }) => text)).toEqual(selected.map(({ text }) => text));
});

test("guards countdown edits and replays deletes on workerd", async ({ request }) => {
  const collection = "/api/countdowns";
  const original = { id: crypto.randomUUID(), name: "School break", date: "2032-03-19" };
  const path = `${collection}/${original.id}`;
  const created = await request.post(collection, { data: original });

  expect(created.status()).toBe(201);

  const { version } = await created.json();
  const data = { name: original.name, date: "2032-03-20", version };
  const updated = await request.put(path, { data });

  expect(updated.status()).toBe(200);

  const saved = await updated.json();
  expect(saved).toMatchObject({ ...original, date: data.date });
  expect(saved.version).not.toBe(version);
  expect(await (await request.put(path, { data })).json()).toEqual(saved);
  expect(await (await request.post(collection, { data: original })).json()).toEqual(saved);
  expect((await request.delete(path, { params: { version } })).status()).toBe(409);

  const remove = () => request.delete(path, { params: { version: saved.version } });
  expect((await remove()).status()).toBe(204);
  expect((await remove()).status()).toBe(204);
  expect((await request.get(path)).status()).toBe(404);
  expect((await request.post(collection, { data: original })).status()).toBe(409);
});

test("persists pinned announcements and guards retries on workerd", async ({ request }) => {
  const collection = "/api/announcements";
  const note = { id: crypto.randomUUID(), text: "Pool opens at 10\nBring towels." };
  const path = `${collection}/${note.id}`;
  const response = await request.post(collection, { data: note });

  expect(response.status()).toBe(201);
  const created = await response.json();
  expect(created).toMatchObject({ ...note, pinned: false });

  const pin = { pinned: true, version: created.version };
  const pinned = await request.put(`${path}/pin`, { data: pin });
  expect(pinned.status()).toBe(200);
  const saved = await pinned.json();
  expect(saved).toMatchObject({ ...note, pinned: true });
  expect(saved.version).not.toBe(created.version);
  expect(await (await request.put(`${path}/pin`, { data: pin })).json()).toEqual(saved);
  expect(await (await request.get(collection)).json()).toContainEqual(saved);

  const stale = await request.put(path, { data: { version: created.version, text: note.text } });
  expect(stale.status()).toBe(409);

  const remove = () => request.delete(path, { params: { version: saved.version } });
  expect((await remove()).status()).toBe(204);
  expect((await remove()).status()).toBe(204);
  expect((await request.post(collection, { data: note })).status()).toBe(409);
  expect(await (await request.get(collection)).json()).not.toContainEqual(saved);
});

test("filters travel departures at the calendar and member ID limits", async ({ request }) => {
  const calendarId = crypto.randomUUID();
  const value = { id: calendarId, name: "Pool", colour: "blue", timeZone: "UTC" };
  const url = `/api/calendars/${calendarId}`;

  const created = await request.post("/api/calendars", {
    data: { value, source: "local", ownerId: null },
  });

  expect(created.ok()).toBe(true);

  try {
    const event = {
      calendarId,
      uid: "swim",
      title: "Swim",
      start: UtcValue.make({ value: "2032-01-02T00:10:00Z" }),
      duration: "PT1H",
    };

    const saved = await request.post(`${url}/events`, { data: { event, overrides: [] } });
    expect(saved.ok()).toBe(true);

    const travel = await request.put(`${url}/events/swim/travel`, {
      data: { travelMinutes: 30, version: null, eventVersion: (await saved.json()).version },
    });

    expect(travel.ok()).toBe(true);

    const params = new URLSearchParams({
      from: "2032-01-01T00:00:00Z",
      to: "2032-01-02T00:00:00Z",
      timeZone: "UTC",
    });

    for (let i = 0; i < 199; i++) params.append("calendars", String(i));
    params.append("calendars", calendarId);

    const departures = await request.get("/api/departures", { params });
    expect(departures.ok()).toBe(true);
    expect(await departures.json()).toMatchObject([
      { departureInstant: "2032-01-01T23:40:00Z", occurrence: { uid: "swim" } },
    ]);

    for (let i = 0; i < 200; i++) params.append("members", String(i));
    const filtered = await request.get("/api/departures", { params });
    expect(filtered.ok()).toBe(true);
    expect(await filtered.json()).toEqual([]);
  } finally {
    const calendar = await request.get(url);

    const removed = await request.delete(url, {
      params: { version: (await calendar.json()).version },
    });

    expect(removed.ok()).toBe(true);
  }
});

test("lists and calls MCP tools on workerd against the stage app API", async ({ request }) => {
  const layer = McpClient.layerHttp({
    name: "fridgedoor-workerd-smoke",
    version: "0.0.0",
    url: cloudflareMcpURL,
    protocol: McpProtocol.v2026_07_28,
  }).pipe(Layer.provide(FetchHttpClient.layer));

  const id = crypto.randomUUID();

  const member = await Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* McpClient.McpClient;
      const tools = yield* client.listTools();
      const list = tools.find(({ name }) => name === "members_list");
      const create = tools.find(({ name }) => name === "members_create");

      if (!list || !create) return yield* Effect.die("Missing member tools");

      const result = yield* client.callTool({ tool: list });
      expect(result.structuredContent).toEqual({ members: expect.any(Array) });

      return yield* client.callTool({
        tool: create,
        schema: Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          colour: Schema.String,
          version: Schema.String,
        }),
        arguments: { id, name: "MCP smoke member", colour: "blue" },
      });
    }).pipe(Effect.provide(layer)),
  );

  const path = `/api/members/${id}`;

  try {
    const saved = await request.get(path);
    expect(saved.status()).toBe(200);
    expect(await saved.json()).toEqual(member);

    const browserRequest = await request.get(cloudflareMcpURL, {
      headers: { Origin: "https://browser.example" },
    });

    expect(browserRequest.status()).toBe(403);
  } finally {
    expect((await request.delete(path, { params: { version: member.version } })).status()).toBe(
      204,
    );
  }
});

test("consumes the display code once on workerd and preserves preferences on unlink", async ({
  request,
}) => {
  const headers = { "x-fridgedoor-admin": "1" };
  const id = crypto.randomUUID();

  const proof = {
    id,
    token: crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", ""),
  };

  const start = await request.post("/api/display-pairing/start", {
    headers,
    data: { ...proof, rotate: false },
  });

  expect(start.status()).toBe(200);
  const { code } = await start.json();
  const endpoint = "/api/admin/displays";
  const name = "Garden";

  const approve = (value: string) =>
    request.post(endpoint + "/approve", { headers, data: { code: value, name } });

  expect((await approve("INVALID1")).status()).toBe(409);
  const approved = await approve(code);
  expect(approved.status()).toBe(200);
  const { linkId, revision } = await approved.json();
  expect((await approve(code)).status()).toBe(409);

  const status = async () =>
    (await request.post("/api/display-pairing/status", { headers, data: proof })).json();

  expect(await status()).toEqual({ state: "linked", linkId, name });
  const preferences = { version: 0, density: "wall", launch: "today", wallIdleReturn: true };

  const saved = await request.put(endpoint, {
    headers,
    data: { linkId, revision, name, preferences },
  });

  expect(saved.status()).toBe(200);
  expect(await (await request.get(endpoint)).json()).toContainEqual(await saved.json());
  expect(
    (
      await request.post("/api/display-pairing/unlink", { headers, data: { ...proof, linkId } })
    ).ok(),
  ).toBe(true);
  expect(await status()).toEqual({ state: "unlinked" });
  expect(await (await request.get("/api/displays/" + id)).json()).toEqual({
    ...preferences,
    id,
    version: 1,
  });
});
