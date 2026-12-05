import { ListMembers } from "#queries/list-members";
import type { Member } from "@fridgedoor/domain/calendar";
import { Effect, Layer, Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { AppShell } from "../../src/components/app-shell.ts";
import {
  HouseholdSettingsMessage as Message,
  HouseholdSettingsNoDeps,
  RemoveMember,
  SaveMember,
} from "../../src/household/household-settings.ts";
import { AppRoute } from "../../src/routes.ts";

export const ada = { id: "ada", name: "Ada", colour: "#27634c", version: "1" };

const max = { id: "max", name: "Max", colour: "#ba5c46", version: "1" };

const fakeHousehold = (initial: ReadonlyArray<typeof Member.Type>) =>
  Layer.suspend(() => {
    let members = initial;
    let next = 0;

    return Layer.mergeAll(
      ListMembers.toLayer(() => Effect.sync(() => members)),
      SaveMember.toLayer(({ original, details }) =>
        Effect.sync(() => {
          const id = original?.id ?? `member-${++next}`;
          members = [
            ...members.filter((member) => member.id !== id),
            { id, ...details, version: "2" },
          ];

          return Message.SucceededSaveMember();
        }),
      ),
      RemoveMember.toLayer(({ member }) =>
        Effect.sync(() => {
          members = members.filter(({ id }) => id !== member.id);

          return Message.SucceededRemoveMember();
        }),
      ),
    );
  });

const HouseholdExample = Html.component({
  name: "HouseholdExample",
  props: Schema.Struct({ density: Schema.optional(Schema.Literal("wall")) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const content = h.div
      .class("settings-page")
      .children(h.h1("Settings"), HouseholdSettingsNoDeps(h, { props: { live: false } }));

    return AppShell<never, never, { content: typeof content }>(h, {
      props: { route: AppRoute.Settings({ search: { density: h.props.density } }) },
      slots: { content },
    });
  },
});

export const HouseholdCases = Case.make(HouseholdExample, {
  members: { props: {}, layer: fakeHousehold([ada, max]) },
  empty: { props: {}, layer: fakeHousehold([]) },
  wall: { props: { density: "wall" }, layer: fakeHousehold([ada, max]) },
});
