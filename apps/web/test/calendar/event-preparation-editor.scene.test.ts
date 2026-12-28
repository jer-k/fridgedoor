import { DepartureEvents, type DepartureChange } from "../../src/calendar/departure-drafts.ts";
import { TrackSelectInput } from "#components/ui/select";
import { SetPreparationCompletion } from "#components/preparation-items";
import { CalendarReadFailed } from "#queries/calendar";
import { GetDeparturePreparation, ListPreparationChoices } from "#queries/departure-preparation";
import { it } from "@effect/vitest";
import {
  PreparationAvailable,
  PreparationChoice,
  PreparationChoicesAvailable,
  PreparationLink,
  PreparationUnlink,
} from "@fridgedoor/domain/departure-preparation";
import { Effect, Layer, Queue } from "effect";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { Story } from "effect/ui/testing";
import {
  ChangeEventPreparation,
  EventPreparationEditorMessage as Message,
  EventPreparationEditorNoDeps,
  RefreshEventPreparation,
} from "../../src/calendar/event-preparation-editor.ts";

const departure = (state: DepartureChange["state"]) =>
  DepartureEvents.ChangedDeparture({ editor: "preparation", state });

const params = { calendarId: "home", uid: "practice" };

const timeZone = "UTC";

const robin = { id: "robin", name: "Robin", colour: "#27634c", version: "robin-version" };

const selected = PreparationChoice.make({
  title: "Pack bag",
  target: {
    taskId: "bag",
    occurrenceKey: "once",
    partOfDay: null,
    memberId: robin.id,
    taskVersion: "bag-version",
    memberVersion: robin.version,
  },
});

const linked = {
  title: "Pack towels",
  target: { ...selected.target, taskId: "towels", taskVersion: "towels-version" },
  linkId: "towels-link",
  status: "pending",
  slotVersion: null,
} as const;

const initial = { eventVersion: "event", travelVersion: "travel", version: "original" };

const confirmed = { ...initial, version: "confirmed-unlink" };

const props = { params, timeZone, members: [robin] };

const choice = HtmlLocator.role("combobox", { name: "Personal chore" });

const link = HtmlLocator.role("button", { name: "Link chore" });

const alert = HtmlLocator.role("alert");

const review = HtmlLocator.role("button", { name: "Review latest preparation" });

const selectedKey = JSON.stringify(["bag", "once", null, robin.id, "bag-version", robin.version]);

const checklist = (base: typeof initial, items: ReadonlyArray<typeof linked>) =>
  PreparationAvailable.make({
    ...base,
    canLink: true,
    departure: {
      ...params,
      recurrenceKey: "practice-once",
      title: "Practice",
      startInstant: "2026-12-12T18:00:00Z",
      departureInstant: "2026-12-12T17:45:00Z",
      travelMinutes: 15,
    },
    items,
    progress: { pending: items.length, done: 0, skipped: 0 },
  });

const choices = (base: typeof initial, offered: ReadonlyArray<typeof PreparationChoice.Type>) =>
  PreparationChoicesAvailable.make({ ...base, canLink: true, choices: offered });

const afterUnlink = Effect.fnUntraced(function* (
  latest: typeof initial,
  offered: ReadonlyArray<typeof PreparationChoice.Type> = [selected],
  beforeUnlink = initial,
) {
  const story = yield* Story.make(EventPreparationEditorNoDeps, props);

  const preparation = checklist(latest, []);
  const eligible = choices(latest, offered);

  story
    .loaded("preparation", checklist(initial, [linked]))
    .loaded("choices", choices(initial, [selected]))
    .send(Message.ChangedSlot({ key: selectedKey }))
    .emitted(departure("changed"))
    .loaded("preparation", checklist(beforeUnlink, [linked]))
    .loaded("choices", choices(beforeUnlink, [selected]))
    .send(Message.ClickedUnlink({ linkId: linked.linkId, base: beforeUnlink }))
    .emitted(departure("saving"))
    .expectExact(
      ChangeEventPreparation.make({
        params,
        payload: { ...beforeUnlink, change: PreparationUnlink.make({ linkId: linked.linkId }) },
      }),
    )
    .resolve(ChangeEventPreparation, Message.SucceededChange({ version: confirmed.version }))
    .loaded("preparation", preparation)
    .loaded("choices", eligible)
    .emitted(departure("changed"));

  const scene = yield* HtmlScene.make(EventPreparationEditorNoDeps, props);

  return scene
    .given(story.model, { preparation, choices: eligible })
    .expectMount(TrackSelectInput({}));
});

const linkSelected = (base: typeof initial) =>
  ChangeEventPreparation.make({
    params,
    payload: { ...base, change: PreparationLink.make({ target: selected.target, timeZone }) },
  });

it.effect("keeps an eligible selection ready to link after a confirmed unlink", () =>
  Effect.gen(function* () {
    const scene = yield* afterUnlink(confirmed);

    scene.expect(choice).toHaveText("Pack bag · Robin");
    scene.expect(alert).toBeAbsent();
    scene.expect(link).toHaveAttribute("aria-disabled", false);
    scene
      .submit(link)
      .emitted(departure("saving"))
      .expectMount(TrackSelectInput({}))
      .expectExact(linkSelected(confirmed))
      .resolve(ChangeEventPreparation, Message.SucceededChange({ version: "confirmed-link" }))
      .waitExpired(ChangeEventPreparation)
      .emitted(departure("clean"))
      .expectMount(TrackSelectInput({}));
  }),
);

it.effect("requires review when the refetch sees a later checklist revision", () =>
  Effect.gen(function* () {
    const latest = { ...initial, version: "later-remote-change" };
    const scene = yield* afterUnlink(latest);

    scene.expect(choice).toHaveText("Pack bag · Robin");
    scene.expect(alert).toHaveText(/eligible chores changed/);
    scene.expect(link).toHaveAttribute("aria-disabled", "true");
    scene
      .click(review)
      .emitted(departure("changed"))
      .expectMount(TrackSelectInput({}))
      .expect(choice)
      .toHaveText("Pack bag · Robin");
    scene
      .submit(link)
      .emitted(departure("saving"))
      .expectMount(TrackSelectInput({}))
      .expectExact(linkSelected(latest))
      .resolve(ChangeEventPreparation, Message.SucceededChange({ version: "confirmed-link" }))
      .waitExpired(ChangeEventPreparation)
      .emitted(departure("clean"))
      .expectMount(TrackSelectInput({}));
  }),
);

it.effect("keeps the review requirement when the selection was stale before unlinking", () =>
  Effect.gen(function* () {
    const beforeUnlink = { ...initial, version: "changed-before-unlink" };
    const scene = yield* afterUnlink(confirmed, [selected], beforeUnlink);

    scene.expect(choice).toHaveText("Pack bag · Robin");
    scene.expect(alert).toHaveText(/eligible chores changed/);
    scene.expect(link).toHaveAttribute("aria-disabled", "true");
  }),
);

it.effect("requires review when the selected chore changes during an unlink", () =>
  Effect.gen(function* () {
    const changed = { ...selected, target: { ...selected.target, taskVersion: "changed-bag" } };
    const scene = yield* afterUnlink(confirmed, [changed]);

    scene.expect(choice).toHaveText("Pack bag · Robin");
    scene.expect(alert).toHaveText(/eligible chores changed/);
    scene.expect(link).toHaveAttribute("aria-disabled", "true");
    scene
      .click(review)
      .emitted(departure("clean"))
      .expectMount(TrackSelectInput({}))
      .expect(choice)
      .toHaveText("Choose a chore");
    scene.expect(alert).toBeAbsent();
  }),
);

it.effect(
  "keeps the selected chore in place while checking eligibility without describing a stale action",
  () =>
    Effect.gen(function* () {
      const scene = yield* afterUnlink(confirmed);
      const summary = Locator.inside(Locator.tag("form"), Locator.tag("p"));
      const eligible = choices(confirmed, [selected]);

      scene.expect(summary).toHaveText("Pack bag · Robin");
      scene.loaded("choices", eligible, { waiting: true }).expectMount(TrackSelectInput({}));
      scene.expect(summary).toHaveText("Pack bag · Robin");
      scene.expect(link).toHaveAttribute("aria-disabled", "true");
      scene.expect(link).toHaveAttribute("aria-describedby", false);
      scene.loaded("choices", eligible).expectMount(TrackSelectInput({}));
      scene.expect(link).toHaveAttribute("aria-disabled", false);
      scene.expect(summary).toHaveText("Pack bag · Robin");

      scene.loaded("choices", choices(confirmed, [])).expectMount(TrackSelectInput({}));
      scene.expect(summary).toBeAbsent();
      scene.expect(link).toHaveAttribute("aria-disabled", "true");
      scene.expect(link).toHaveAttribute("aria-describedby", false);
    }),
);

it.effect("keeps the selected chore and read-only checklist through failed retries", () =>
  Effect.gen(function* () {
    const starts = yield* Queue.unbounded<void>();
    let failing = false;

    const layer = Layer.mergeAll(
      GetDeparturePreparation.toLayer(() => Effect.succeed(checklist(initial, [linked]))),
      ListPreparationChoices.toLayer(() =>
        failing
          ? Queue.offer(starts, undefined).pipe(
              Effect.andThen(Effect.sleep("1 second")),
              Effect.andThen(Effect.fail(new CalendarReadFailed())),
            )
          : Effect.succeed(choices(initial, [selected])),
      ),
      RefreshEventPreparation.layer,
      ChangeEventPreparation.toLayer(() => Effect.die("The test does not write")),
      SetPreparationCompletion.toLayer(() => Effect.die("The test does not write")),
    );

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(EventPreparationEditorNoDeps, props);
      const retry = HtmlLocator.role("button", { name: "Retry preparation" });

      yield* play.expect(choice).toExist();
      yield* play.click(choice);
      yield* play.click(HtmlLocator.role("option", { name: "Pack bag · Robin" }));
      yield* play.expect(link).toHaveAttribute("aria-disabled", false);

      failing = true;
      play.root.send(Message.ClickedRetryLoad());
      yield* play.expect(link).toHaveAttribute("aria-disabled", "true");
      yield* Queue.take(starts);
      yield* TestClock.adjust("1 second");
      yield* play.expect(alert).toHaveText("Couldn’t load departure preparation.");
      yield* play.focus(retry);

      for (const next of [true, false]) {
        yield* TestClock.adjust("5 seconds");
        yield* Queue.take(starts);
        yield* play.expect(alert).toHaveText("Couldn’t load departure preparation.");
        yield* play.expect(retry).toHaveAttribute("disabled", false);
        yield* play.expect(retry).toBeFocused();
        yield* play.expect(choice).toHaveText("Pack bag · Robin");
        yield* play.expect(link).toHaveAttribute("aria-disabled", "true");
        yield* TestClock.adjust("1 second");
        failing = next;
      }

      yield* TestClock.adjust("5 seconds");
      yield* play.expect(alert).toBeAbsent();
      yield* play.expect(choice).toHaveText("Pack bag · Robin");
      yield* play.expect(link).toHaveAttribute("aria-disabled", false);
    }).pipe(Effect.provide(layer));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("ignores a removed option but accepts an explicit clear", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(EventPreparationEditorNoDeps, props);

    story
      .loaded("preparation", checklist(initial, []))
      .loaded("choices", choices(initial, [selected]))
      .send(Message.ChangedSlot({ key: selectedKey }))
      .emitted(departure("changed"))
      .send(Message.ChangedSlot({ key: "removed" }))
      .send(Message.SubmittedLink())
      .emitted(departure("saving"))
      .expectExact(linkSelected(initial))
      .resolve(ChangeEventPreparation, Message.SucceededChange({ version: "confirmed-link" }))
      .waitExpired(ChangeEventPreparation)
      .emitted(departure("clean"))
      .send(Message.ChangedSlot({ key: selectedKey }))
      .emitted(departure("changed"))
      .send(Message.ChangedSlot({ key: "" }))
      .emitted(departure("clean"))
      .send(Message.SubmittedLink())
      .expectNone();
  }),
);

it.effect("rejects a queued submission until the changed revision is reviewed", () =>
  Effect.gen(function* () {
    const latest = { ...initial, travelVersion: "changed-travel" };
    const story = yield* Story.make(EventPreparationEditorNoDeps, props);

    story
      .loaded("preparation", checklist(initial, []))
      .loaded("choices", choices(initial, [selected]))
      .send(Message.ChangedSlot({ key: selectedKey }))
      .emitted(departure("changed"))
      .loaded("preparation", checklist(latest, []))
      .loaded("choices", choices(latest, [selected]))
      .send(Message.SubmittedLink())
      .expectNone()
      .send(Message.ClickedReviewLatest())
      .emitted(departure("changed"))
      .send(Message.SubmittedLink())
      .emitted(departure("saving"))
      .expectExact(linkSelected(latest))
      .resolve(ChangeEventPreparation, Message.SucceededChange({ version: "confirmed-link" }))
      .waitExpired(ChangeEventPreparation)
      .emitted(departure("clean"));
  }),
);
