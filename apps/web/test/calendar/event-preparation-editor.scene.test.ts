import { it } from "@effect/vitest";
import {
  PreparationAvailable,
  PreparationChoice,
  PreparationChoicesAvailable,
  PreparationLink,
  PreparationUnlink,
} from "@fridgedoor/domain/departure-preparation";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Story } from "effect/ui/testing";
import {
  ChangeEventPreparation,
  EventPreparationEditorMessage as Message,
  EventPreparationEditorNoDeps,
} from "../../src/calendar/event-preparation-editor.ts";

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
    .loaded("preparation", checklist(beforeUnlink, [linked]))
    .loaded("choices", choices(beforeUnlink, [selected]))
    .send(Message.ClickedUnlink({ linkId: linked.linkId, base: beforeUnlink }))
    .expectExact(
      ChangeEventPreparation.make({
        params,
        payload: { ...beforeUnlink, change: PreparationUnlink.make({ linkId: linked.linkId }) },
      }),
    )
    .resolve(ChangeEventPreparation, Message.SucceededChange({ version: confirmed.version }))
    .loaded("preparation", preparation)
    .loaded("choices", eligible);

  const scene = yield* HtmlScene.make(EventPreparationEditorNoDeps, props);

  return scene.given(story.model, { preparation, choices: eligible });
});

const linkSelected = (base: typeof initial) =>
  ChangeEventPreparation.make({
    params,
    payload: { ...base, change: PreparationLink.make({ target: selected.target, timeZone }) },
  });

it.effect("keeps an eligible selection ready to link after a confirmed unlink", () =>
  Effect.gen(function* () {
    const scene = yield* afterUnlink(confirmed);

    scene.expect(choice).toHaveValue(selectedKey);
    scene.expect(alert).toBeAbsent();
    scene.expect(link).toHaveAttribute("aria-disabled", false);
    scene
      .submit(link)
      .expectExact(linkSelected(confirmed))
      .resolve(ChangeEventPreparation, Message.SucceededChange({ version: "confirmed-link" }))
      .waitExpired(ChangeEventPreparation);
  }),
);

it.effect("requires review when the refetch sees a later checklist revision", () =>
  Effect.gen(function* () {
    const latest = { ...initial, version: "later-remote-change" };
    const scene = yield* afterUnlink(latest);

    scene.expect(choice).toHaveValue(selectedKey);
    scene.expect(alert).toHaveText(/eligible chores changed/);
    scene.expect(link).toHaveAttribute("aria-disabled", "true");
    scene.click(review).expect(choice).toHaveValue(selectedKey);
    scene
      .submit(link)
      .expectExact(linkSelected(latest))
      .resolve(ChangeEventPreparation, Message.SucceededChange({ version: "confirmed-link" }))
      .waitExpired(ChangeEventPreparation);
  }),
);

it.effect("keeps the review requirement when the selection was stale before unlinking", () =>
  Effect.gen(function* () {
    const beforeUnlink = { ...initial, version: "changed-before-unlink" };
    const scene = yield* afterUnlink(confirmed, [selected], beforeUnlink);

    scene.expect(choice).toHaveValue(selectedKey);
    scene.expect(alert).toHaveText(/eligible chores changed/);
    scene.expect(link).toHaveAttribute("aria-disabled", "true");
  }),
);

it.effect("requires review when the selected chore changes during an unlink", () =>
  Effect.gen(function* () {
    const changed = { ...selected, target: { ...selected.target, taskVersion: "changed-bag" } };
    const scene = yield* afterUnlink(confirmed, [changed]);

    scene.expect(choice).toHaveValue(selectedKey);
    scene.expect(alert).toHaveText(/eligible chores changed/);
    scene.expect(link).toHaveAttribute("aria-disabled", "true");
    scene.click(review).expect(choice).toHaveValue("");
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
      scene.loaded("choices", eligible, { waiting: true });
      scene.expect(summary).toHaveText("Pack bag · Robin");
      scene.expect(link).toHaveAttribute("aria-disabled", "true");
      scene.expect(link).toHaveAttribute("aria-describedby", false);
      scene.loaded("choices", eligible);
      scene.expect(link).toHaveAttribute("aria-disabled", false);
      scene.expect(summary).toHaveText("Pack bag · Robin");

      scene.loaded("choices", choices(confirmed, []));
      scene.expect(summary).toBeAbsent();
      scene.expect(link).toHaveAttribute("aria-disabled", "true");
      scene.expect(link).toHaveAttribute("aria-describedby", false);
    }),
);
