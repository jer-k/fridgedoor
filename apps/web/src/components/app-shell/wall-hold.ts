import { AppRoute } from "#routes";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button } from "../ui/button.ts";
import { pin } from "../ui/icons/pin.ts";
import { pinFilled } from "../ui/icons/pin-filled.ts";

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
