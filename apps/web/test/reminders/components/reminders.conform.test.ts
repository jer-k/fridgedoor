// @vitest-environment happy-dom
import { assert, expect, it } from "@effect/vitest";
import { DisplayId } from "@fridgedoor/domain/displays";
import { ReminderActionWrite } from "@fridgedoor/domain/reminders";
import { Deferred, Effect, Predicate, Scheduler, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { BrowserHost, Html } from "effect/ui/html";
import { conform, init, type Observation } from "everystate";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setImmediate } from "node:timers/promises";
import { ReminderInbox } from "#reminders/components/reminder-inbox";
import { AppRoute } from "#routes";
import { AppShell } from "#components/app-shell/app-shell";
import { activeInbox, inboxProps, reminderItems } from "./reminder-inbox.cases.ts";
import { overnightSettings } from "./reminder-settings.cases.ts";

const other = "42181081-e714-4740-9ec5-12f16550bf95";

const observed = "06ca3a35-d075-4eaa-83ee-f63e14a9f392";

const settle = Effect.promise(() => setImmediate());

const Shell = Html.component({
  name: "ReminderReplayShell",
  props: Schema.Struct({ id: DisplayId }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div(
      AppShell(h, {
        props: {
          route: AppRoute.Settings({ search: {} }),
          displayId: h.props.id,
          deviceTimeZone: inboxProps.timeZone,
        },
        slots: { content: h.h1("Household") },
      }),
    ),
});

const first = { ...reminderItems[1]!, version: observed };

const second = reminderItems[0]!;

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(ReminderActionWrite));

const browser = Effect.gen(function* () {
  const root = document.createElement("div");
  document.body.append(root);
  yield* Effect.addFinalizer(() => Effect.sync(() => root.remove()));

  const release = yield* Deferred.make<void>();

  const writes: {
    id: string;
    item: string;
    zone: string | null;
    payload: typeof ReminderActionWrite.Type;
  }[] = [];

  let reads = 0;
  let items = [first, second];

  const client = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      const id = url.pathname.split("/")[3] ?? "";

      const json = (value: Schema.Json) =>
        HttpClientResponse.fromWeb(request, Response.json(value));

      if (url.pathname.endsWith("/reminders/settings")) return json({ ...overnightSettings, id });

      if (url.pathname.endsWith("/reminders")) {
        reads += 1;

        return json({ ...activeInbox, items });
      }

      if (!url.pathname.endsWith("/action")) return yield* Effect.never;

      const { body } = request;

      if (!Predicate.isTagged(body, "Uint8Array"))
        return yield* Effect.die(new Error("Expected JSON action body"));
      const payload = decode(new TextDecoder().decode(body.body));
      const item = url.pathname.split("/")[5] ?? "";
      writes.push({ id, item, zone: url.searchParams.get("timeZone"), payload });

      if (writes.length === 1) {
        yield* Deferred.await(release);

        return yield* Effect.never;
      }

      return json({
        reminderId: item,
        version: payload.operationId,
        action: payload.action,
        snoozedUntil: null,
      });
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  const click = (selector: string) => {
    const button = root.querySelector<HTMLButtonElement>(selector);
    assert.isNotNull(button);
    button.click();

    return settle;
  };

  return {
    root,
    reads: () => reads,
    release,
    writes,
    click,
    replaceRow: () => {
      items = [second];
    },
    provide: Effect.provideService(HttpClient.HttpClient, client),
  };
});

const dismiss = 'button[aria-label="Dismiss Feed the cat"]';

const otherAction = 'button[aria-label="Snooze 10 min for Feed the cat"]';

const retry = '[aria-label="Reminder recovery"] button:nth-of-type(2)';

it.effect("conforms to an exact wire retry through a pending action, poll, pause and wake", () =>
  Effect.gen(function* () {
    const b = yield* browser;

    const mounted = yield* BrowserHost.mountEffect(ReminderInbox, inboxProps, b.root, {
      head: false,
    }).pipe(
      b.provide,
      Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
    );

    yield* settle;

    const trace: Observation[] = [{ state: { mode: "ready" } }];
    const operations: string[] = [];

    const wire = (index: number) => {
      const sent = b.writes[index];
      assert.isDefined(sent);
      assert.equal(sent.zone, inboxProps.timeZone);

      if (!operations.includes(sent.payload.operationId)) operations.push(sent.payload.operationId);

      return {
        display: sent.id === inboxProps.id ? 1 : sent.id === other ? 2 : 0,
        item: sent.item === first.reminderId ? 1 : sent.item === second.reminderId ? 2 : 0,
        version: sent.payload.version === observed ? 1 : sent.payload.version === null ? 2 : 0,
        action: sent.payload.action,
        operation: operations.indexOf(sent.payload.operationId) + 1,
      };
    };

    yield* b.click(dismiss);
    trace.push({ action: "Click", params: ["dismiss"], state: { sent: wire(0) } });
    yield* b.click(otherAction);
    expect(b.writes).toHaveLength(1);
    yield* Deferred.succeed(b.release, undefined);
    yield* TestClock.adjust("2 seconds");
    yield* settle;
    expect(b.root.querySelector(retry)?.textContent).toBe("Retry action");
    trace.push({ action: "Lost", state: { mode: "uncertain" } });
    yield* b.click(otherAction);
    expect(b.writes).toHaveLength(1);

    b.replaceRow();
    const beforePoll = b.reads();
    yield* TestClock.adjust("19 seconds");
    yield* settle;
    expect(b.reads()).toBe(beforePoll);
    expect(b.root.querySelector(dismiss)).not.toBeNull();
    yield* TestClock.adjust("1 second");
    yield* settle;
    expect(b.reads()).toBeGreaterThan(beforePoll);
    expect(b.root.querySelector(dismiss)).toBeNull();
    trace.push({ action: "Poll", params: [2, 2] });

    mounted.setProps({ ...inboxProps, active: false });
    yield* settle;
    expect(b.root.querySelector("aside")).toBeNull();
    trace.push({ action: "Pause", state: { active: false } });
    const beforeWake = b.reads();
    yield* TestClock.adjust("21 seconds");
    yield* settle;
    expect(b.reads()).toBe(beforeWake);
    mounted.setProps(inboxProps);
    yield* settle;
    expect(b.reads()).toBeGreaterThan(beforeWake);
    trace.push({ action: "Wake", state: { active: true } });

    yield* b.click(retry);
    expect(b.writes).toHaveLength(2);
    const last = wire(1);
    trace.push({ action: "Retry", state: { sent: last } });
    expect(b.root.querySelector(retry)).toBeNull();
    trace.push({ action: "Resolve", state: { mode: "ready" } });

    if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
    yield* Effect.promise(() => init());

    const directory = resolve(
      import.meta.dirname,
      "../../../../../.agents/skills/verify-reminders",
    );

    const spec = {
      root: "ReminderInbox",
      modules: { ReminderInbox: readFileSync(resolve(directory, "ReminderInbox.tla"), "utf8") },
      config: readFileSync(resolve(directory, "Inbox.cfg"), "utf8"),
    };

    const result = conform({ ...spec, trace });
    expect(result.status, JSON.stringify({ result, trace })).toBe("conforms");
    expect(result.matched).toBe(trace.length);

    const corrupted = trace.map((entry) =>
      entry.action === "Retry" ? { ...entry, state: { sent: { ...last, operation: 99 } } } : entry,
    );

    const mismatch = conform({ ...spec, trace: corrupted });
    expect(mismatch.status, JSON.stringify(mismatch)).toBe("mismatch");
    expect(mismatch.line).toBe(trace.length - 1);
  }),
);

it.effect("drops the old display retry when AppShell changes ID in the same zone", () =>
  Effect.gen(function* () {
    const b = yield* browser;

    const mounted = yield* BrowserHost.mountEffect(Shell, { id: inboxProps.id }, b.root, {
      head: false,
    }).pipe(
      b.provide,
      Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
    );

    yield* settle;
    yield* b.click(dismiss);
    yield* Deferred.succeed(b.release, undefined);
    yield* TestClock.adjust("2 seconds");
    yield* settle;
    expect(b.root.querySelector(retry)?.textContent).toBe("Retry action");
    mounted.setProps({ id: other });
    yield* settle;
    expect(b.root.querySelector(retry)).toBeNull();
    yield* b.click(dismiss);
    expect(b.writes.map(({ id }) => id)).toEqual([inboxProps.id, other]);
    expect(b.writes[1]?.payload.operationId).not.toBe(b.writes[0]?.payload.operationId);
  }),
);
