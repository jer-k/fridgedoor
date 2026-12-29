import { AppRoute } from "../routes.ts";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button } from "#components/ui/button";
import { pin } from "#components/ui/icons/pin";
import { pinFilled } from "#components/ui/icons/pin-filled";

const Message = UiSchema.TaggedEnum({ ToggledHold: {} });

export function wallHoldKey(route: typeof AppRoute.Type) {
  return AppRoute.guards.Meals(route) && route.search.recipe !== undefined
    ? `recipe:${route.search.recipe}`
    : route._tag;
}

export const WallHold = Html.component({
  name: "WallHold",
  model: Schema.Boolean,
  message: Message,
  restore: false,
}).make({
  init: () => false,
  update: { ToggledHold: ($) => !$.model },
  view: (h, held) =>
    h.div.attr("data-prevent-idle", held ? "wall-hold" : undefined).children(
      Button(h, {
        iconOnly: true,
        label: held ? "Release page hold" : "Hold this page",
        icon: held ? pinFilled : pin,
        variant: held ? "primary" : "secondary",
        onPress: Message.ToggledHold(),
      }),
    ),
});
