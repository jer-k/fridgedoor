import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { Story } from "effect/ui/testing";
import {
  HouseholdSettingsMessage as Message,
  HouseholdSettingsNoDeps,
  RemoveMember,
  SaveMember,
} from "../../src/household/household-settings.ts";
import { ada } from "./household-settings.cases.ts";

it.effect("validates a name and preserves the revision when saving member details", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(HouseholdSettingsNoDeps, {});

    story
      .loaded("members", [ada])
      .send(Message.ClickedEditMember({ member: ada }))
      .send(Message.UpdatedName({ value: " " }))
      .send(Message.SubmittedMember())
      .expectNone()
      .check(({ model }) => expect(model.error).toBe("Enter a name."))
      .send(Message.UpdatedName({ value: "  Adeline " }))
      .send(Message.UpdatedColour({ value: "rebeccapurple" }))
      .send(Message.SubmittedMember())
      .expectExact(SaveMember)
      .check(({ pending }) =>
        expect(pending[0]?.command.args).toEqual({
          original: ada,
          details: { name: "Adeline", colour: "rebeccapurple" },
        }),
      )
      .resolve(SaveMember, Message.SucceededSaveMember())
      .loaded("members", [{ ...ada, name: "Adeline", colour: "rebeccapurple", version: "2" }])
      .check(({ model }) => expect(model.draft).toBeNull());
  }),
);

it.effect("waits for confirmation and sends the member revision", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(HouseholdSettingsNoDeps, {});

    story
      .loaded("members", [ada])
      .send(Message.ClickedEditMember({ member: ada }))
      .send(Message.RequestedOpenRemoveDialog())
      .expectNone()
      .check(({ model }) => expect(model.confirming).toBe(true))
      .send(Message.ConfirmedRemoveMember())
      .expectExact(RemoveMember)
      .check(({ pending }) => expect(pending[0]?.command.args).toEqual({ member: ada }))
      .resolve(RemoveMember, Message.SucceededRemoveMember())
      .loaded("members", [])
      .check(({ model }) => expect(model.confirming).toBe(false));
  }),
);
