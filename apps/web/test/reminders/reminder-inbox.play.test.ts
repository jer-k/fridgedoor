// @vitest-environment happy-dom
import { ListReminders } from "#queries/list-reminders";
import { assert, expect, it } from "@effect/vitest";
import { Effect, Layer, Queue, Scheduler, Stream } from "effect";
import { Component } from "effect/ui";
import { BrowserHost } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { ActOnReminder, ReminderInboxNoDeps } from "../../src/reminders/reminder-inbox.ts";
import { HouseholdChanges } from "../../src/services/household-changes.ts";
import { activeInbox, inboxProps } from "./reminder-inbox.cases.ts";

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
    expect(root.querySelector(".reminder-card")).not.toBeNull();
  }),
);
