import { ListMembers } from "#members/queries/list-members";
import type { Member } from "@fridgedoor/domain/members";
import { Effect, Layer, Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import {
  HouseholdSettingsMessage as Message,
  HouseholdSettingsNoDeps,
  RemoveMember,
  SaveMember,
} from "#household/components/household-settings";
import { AppRoute } from "#routes";
import { FixtureAppShell } from "../../components/app-shell/fixture-app-shell.ts";

export const ada = { id: "ada", name: "Ada", colour: "#27634c", version: "1" };

const max = { id: "max", name: "Max", colour: "#ba5c46", version: "1" };

const fakeHousehold = (initial: ReadonlyArray<typeof Member.Type>) =>
  Layer.suspend(() => {
    let members = initial;

    return Layer.mergeAll(
      ListMembers.toLayer(() => Effect.sync(() => members)),
      SaveMember.toLayer(({ id, details }) =>
        Effect.sync(() => {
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

    return FixtureAppShell(h, {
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
