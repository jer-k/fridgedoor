// @vitest-environment happy-dom
import { GetReminderSettings } from "#reminders/queries/get-reminder-settings";
import { ReminderReadFailed } from "#reminders/queries/reminder-read";
import { ListReminders } from "#reminders/queries/list-reminders";
import { assert, expect, it } from "@effect/vitest";
import { DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Deferred, Effect, Layer, Queue, Scheduler, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { Component } from "effect/ui";
import { BrowserHost } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import {
  ActOnReminder,
  ReminderInboxMessage,
  ReminderInboxNoDeps,
  RefreshReminderInbox,
} from "#reminders/components/reminder-inbox";
import { ReminderCenterNoDeps } from "#reminders/components/reminder-center";
import {
  ReminderSettingsNoDeps,
  SaveReminderSettings,
} from "#reminders/components/reminder-settings";
import { RemindersApi } from "#api/services/api";
import { HouseholdChanges } from "#household-changes/services/household-changes";
import { activeInbox, inboxProps } from "./reminder-inbox.cases.ts";

import { overnightSettings } from "./reminder-settings.cases.ts";

const settle = Effect.promise(() => setImmediate());

it.effect("keeps focus in the inbox when a peer removes the focused reminder", () =>
  Effect.gen(function* () {
    const changes = yield* Queue.unbounded<"changed">();
    const root = document.createElement("div");
    let inbox = activeInbox;

    document.body.append(root);
    yield* Effect.addFinalizer(() => Effect.sync(() => root.remove()));

    const Inbox = ReminderInboxNoDeps.pipe(
      Component.provide(
        Layer.mergeAll(
          ListReminders.toLayer(() => Effect.sync(() => inbox)),
          ActOnReminder.toLayer(() => Effect.never),
          RefreshReminderInbox.layer,
          Layer.succeed(HouseholdChanges, Stream.fromQueue(changes)),
        ),
      ),
    );

    yield* BrowserHost.mountEffect(Inbox, inboxProps, root, { head: false }).pipe(
      Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
    );

    yield* settle;

    const dismiss = root.querySelector<HTMLButtonElement>(
      'button[aria-label="Dismiss Feed the cat"]',
    );

    assert.isNotNull(dismiss);
    dismiss.focus();
    expect(document.activeElement).toBe(dismiss);

    inbox = { ...inbox, items: inbox.items.filter(({ kind }) => kind !== "chore") };
    yield* Queue.offer(changes, "changed");
    yield* settle;

    expect(dismiss.isConnected).toBe(false);
    expect(document.activeElement).toBe(root.querySelector("aside"));
    expect(root.querySelector(".reminder-row")).not.toBeNull();
  }),
);

it.effect("preserves an exact retry through a pause and can recover with a read alone", () =>
  Effect.gen(function* () {
    const root = document.createElement("div");
    const operationId = "42181081-e714-4740-9ec5-12f16550bf95";
    let reads = 0;
    let writes = 0;

    document.body.append(root);
    yield* Effect.addFinalizer(() => Effect.sync(() => root.remove()));

    const Inbox = ReminderInboxNoDeps.pipe(
      Component.provide(
        Layer.mergeAll(
          ListReminders.toLayer(() =>
            Effect.sync(() => {
              reads += 1;

              return activeInbox;
            }),
          ),
          ActOnReminder.toLayer(({ reminderId, action, version }) =>
            Effect.sync(() => {
              writes += 1;

              return ReminderInboxMessage.FinishedAction({
                retry: { reminderId, payload: { action, version, operationId } },
                notice: "unconfirmed",
              });
            }),
          ),
          RefreshReminderInbox.layer,
          Layer.succeed(HouseholdChanges, Stream.empty),
        ),
      ),
    );

    const mounted = yield* BrowserHost.mountEffect(Inbox, inboxProps, root, { head: false }).pipe(
      Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
    );

    yield* settle;

    const dismiss = root.querySelector<HTMLButtonElement>(
      'button[aria-label="Dismiss Feed the cat"]',
    );

    assert.isNotNull(dismiss);
    dismiss.click();
    yield* settle;
    expect(writes).toBe(1);
    expect(mounted.model()?.retry?.payload.operationId).toBe(operationId);

    mounted.setProps({ ...inboxProps, active: false });
    yield* settle;
    expect(root.querySelector("aside")).toBeNull();
    expect(mounted.model()?.retry?.payload.operationId).toBe(operationId);
    const pausedReads = reads;
    yield* TestClock.adjust("30 seconds");
    yield* settle;
    expect(reads).toBe(pausedReads);
    expect(writes).toBe(1);

    mounted.setProps(inboxProps);
    yield* settle;

    const refresh = root.querySelector<HTMLButtonElement>('button[aria-label="Refresh reminders"]');

    assert.isNotNull(refresh);
    expect(mounted.model()?.retry?.payload.operationId).toBe(operationId);
    refresh.click();
    yield* settle;
    expect(reads).toBeGreaterThan(pausedReads);
    expect(writes).toBe(1);
    expect(mounted.model()?.retry).toBeNull();
    mounted.send(ReminderInboxMessage.FinishedAction({ retry: null, notice: "dismissed" }));
    yield* settle;
    expect(root.querySelector("[data-reminder-status]")?.textContent).toBe("Reminder dismissed.");
    expect(root.querySelector("[data-reminder-announcement]")?.textContent).toContain(
      "Time to leave",
    );
    yield* TestClock.adjust("3 seconds");
    yield* settle;
    expect(root.querySelector("[data-reminder-status]")?.textContent).toBe("");
    mounted.send(ReminderInboxMessage.FinishedAction({ retry: null, notice: "stale" }));
    yield* settle;
    yield* TestClock.adjust("3 seconds");
    yield* settle;
    expect(root.querySelector("[data-reminder-status]")?.textContent).toContain("expired");
    yield* TestClock.adjust("7 seconds");
    yield* settle;
    expect(root.querySelector("[data-reminder-status]")?.textContent).toBe("");
    expect(
      root
        .querySelector<HTMLButtonElement>('button[aria-label="Dismiss Feed the cat"]')
        ?.getAttribute("aria-disabled"),
    ).toBeNull();
  }),
);

it.effect("recovers automatically from first and later settings read failures", () =>
  Effect.gen(function* () {
    const root = document.createElement("div");
    const changes = yield* Queue.unbounded<"changed">();
    let settings = overnightSettings;
    let settingsAvailable = false;

    document.body.append(root);
    yield* Effect.addFinalizer(() => Effect.sync(() => root.remove()));

    const http = HttpClient.make((request, url) =>
      Effect.sync(() => {
        if (url.pathname.endsWith("/reminders/settings")) {
          const response = settingsAvailable
            ? Response.json(settings)
            : Response.json(new DatabaseUnavailable(), { status: 503 });

          return HttpClientResponse.fromWeb(request, response);
        }

        return HttpClientResponse.fromWeb(request, Response.json(activeInbox));
      }),
    ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

    const Center = ReminderCenterNoDeps.pipe(
      Component.provide(
        Layer.mergeAll(
          GetReminderSettings.layer.pipe(Layer.provideMerge(RemindersApi.layer)),
          Layer.succeed(HouseholdChanges, Stream.fromQueue(changes)),
        ),
      ),
    );

    const { id, wall, timeZone } = inboxProps;

    yield* BrowserHost.mountEffect(
      Center,
      { id, wall, timeZone, paused: false, coveredSince: null },
      root,
      {
        head: false,
      },
    ).pipe(
      Effect.provideService(HttpClient.HttpClient, http),
      Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
    );

    yield* settle;
    expect(root.querySelector(".reminder-row")).toBeNull();
    settingsAvailable = true;
    yield* TestClock.adjust("5 seconds");
    yield* settle;
    expect(root.querySelector(".reminder-row")).not.toBeNull();

    settingsAvailable = false;
    yield* Queue.offer(changes, "changed");
    yield* settle;
    expect(root.querySelector(".reminder-row")).not.toBeNull();

    settings = { ...settings, version: 2, enabled: false };
    settingsAvailable = true;
    yield* TestClock.adjust("5 seconds");
    yield* settle;
    expect(root.querySelector(".reminder-row")).toBeNull();
  }),
);

it.effect("keeps settings retry focused and ignores another activation while loading", () =>
  Effect.gen(function* () {
    const root = document.createElement("div");
    const result = yield* Deferred.make<typeof overnightSettings>();
    let attempts = 0;

    document.body.append(root);
    yield* Effect.addFinalizer(() => Effect.sync(() => root.remove()));

    const Settings = ReminderSettingsNoDeps.pipe(
      Component.provide(
        Layer.mergeAll(
          GetReminderSettings.toLayer(() =>
            Effect.suspend(() => {
              attempts += 1;

              return attempts === 1
                ? Effect.fail(new ReminderReadFailed())
                : Deferred.await(result);
            }),
          ),
          SaveReminderSettings.toLayer(() => Effect.never),
        ),
      ),
    );

    yield* BrowserHost.mountEffect(Settings, { id: inboxProps.id, unavailable: false }, root, {
      head: false,
    }).pipe(Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")));

    yield* settle;

    const retry = root.querySelector<HTMLButtonElement>("button");

    assert.isNotNull(retry);
    expect(retry.getAttribute("aria-label")).toBe("Try again to load reminders");
    expect(retry.textContent).toBe("Try again");
    retry.focus();
    retry.click();
    yield* settle;
    expect(retry.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(retry);
    retry.click();
    yield* settle;
    expect(attempts).toBe(2);

    yield* Deferred.succeed(result, overnightSettings);
    yield* settle;
    expect(root.querySelector('[role="checkbox"]')?.getAttribute("aria-checked")).toBe("true");
  }),
);
