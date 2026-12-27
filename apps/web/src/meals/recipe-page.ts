import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Grid } from "#components/ui/grid";
import { PageHeader } from "#components/ui/page-header";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { Meal } from "@fridgedoor/domain/dinners";
import { Effect, Option, Schema, Stream } from "effect";
import { Component, Mount, Router } from "effect/ui";
import { Html } from "effect/ui/html";
import { MealsMessage as Message } from "./meal-draft.ts";
import { mealEditorId, recipeEditorTriggerId } from "./recipe-library.ts";

const Anchor = Schema.Struct({ id: Schema.String, y: Schema.Finite });

const Entry = Schema.fromJsonString(
  Schema.Struct({
    index: Schema.Finite,
    url: Schema.String,
    anchor: Anchor,
  }),
);

/** Keep at most 32 recent return points in this tab. The Router starts a new
 * visit at index zero and preserves the index when an entry is reloaded. */
function recipeAnchor(
  browser: Window,
  location: Router.Location,
  pending: typeof Anchor.Type | undefined,
) {
  const { action, index, url } = location;

  if (index === 0) return undefined;
  const key = `fridgedoor.recipe-return.${index % 32}`;

  try {
    const storage = browser.sessionStorage;

    if (action === "push" || action === "replace") {
      if (pending) storage.setItem(key, Schema.encodeSync(Entry)({ index, url, anchor: pending }));
      else storage.removeItem(key);

      return pending;
    }

    const entry = Option.getOrUndefined(Schema.decodeUnknownOption(Entry)(storage.getItem(key)));

    return entry?.index === index && entry.url === url ? entry.anchor : undefined;
  } catch {
    return pending;
  }
}

/** The link back to the plan and browser Back both return to the initiating
 * dinner or library card. Don't put a device's scroll position in a shared URL. */
export const RecipeReturn = Mount.make(
  "RecipeReturn",
  { args: { recipe: Schema.NullOr(Schema.String), ready: Schema.Boolean } },
  (root: HTMLElement, _, changes) =>
    Effect.gen(function* () {
      const page = root.ownerDocument;
      const browser = page.defaultView;

      if (!browser) return Component.noop;
      const router = Option.getOrUndefined(yield* Effect.serviceOption(Router.Router));
      let origin: typeof Anchor.Type | undefined;
      let pending: typeof Anchor.Type | undefined;

      if (!router) return Component.noop;

      const remember = (event: MouseEvent) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        const link = event.target instanceof Element ? event.target.closest("a") : null;

        if (link?.id && new URL(link.href).searchParams.has("recipe"))
          pending = { id: link.id, y: browser.scrollY };
      };

      let ready = false;
      let settled: number | undefined;
      let returning: number | undefined;
      let waitingAt: number | undefined;

      /** BrowserRouter applies its own scroll and focus before emitting settled.
       * When the plan is still loading, stop if the user moves in the meantime. */
      const follow = Stream.runForEach(
        Stream.merge(
          changes,
          Stream.map(router.settled, ({ location }) => ({ settled: location.seq })),
        ),
        (update) =>
          Effect.sync(() => {
            const location = router.location();

            if ("settled" in update) {
              settled = update.settled;
            } else if (update.recipe !== null) {
              origin = recipeAnchor(browser, location, pending);
              pending = undefined;
              returning = undefined;
              waitingAt = undefined;

              return;
            } else {
              ready = update.ready;

              if (origin) returning ??= location.seq;
            }

            if (!origin || returning !== location.seq || settled !== returning) return;
            const saved = origin;
            const active = page.activeElement;

            if (
              (active !== page.body && active?.tagName !== "MAIN") ||
              (waitingAt !== undefined && waitingAt !== browser.scrollY)
            ) {
              origin = undefined;

              return;
            }

            if (!ready) {
              waitingAt = browser.scrollY;

              return;
            }

            origin = undefined;
            const target = page.getElementById(saved.id);

            if (!target || !root.contains(target)) return;
            target.focus({ preventScroll: true });
            browser.scrollTo(0, saved.y);
          }),
      );

      return yield* Effect.acquireRelease(
        Effect.sync(() => root.addEventListener("click", remember, true)),
        () => Effect.sync(() => root.removeEventListener("click", remember, true)),
      ).pipe(Effect.andThen(follow), Effect.as(Component.noop));
    }),
);

const Directions = Html.component({
  name: "RecipeDirections",
  props: Schema.Struct({ meal: Meal }),
  model: Meal.fields.version,
  message: Schema.Never,
}).make({
  init: ({ props }) => props.meal.version,
  update: {},
  view: (h, version) => {
    const { meal } = h.props;

    return Stack(h, {
      children: [
        version !== meal.version &&
          Text(h, {
            element: h.p.attr("role", "status"),
            children: ["Recipe updated."],
          }),
        Grid(h, {
          minColumn: "wide",
          children: [
            Card(h, {
              title: "Ingredients",
              children: [
                meal.ingredients.length === 0
                  ? Text(h, { tone: "muted", children: ["No ingredients saved."] })
                  : Stack(h, {
                      element: h.ul.attr("role", "list"),
                      children: meal.ingredients.map((line) =>
                        Text(h, { element: h.li, children: [line] }),
                      ),
                    }),
              ],
            }),
            Card(h, {
              title: "Cooking steps",
              children: [
                meal.instructions?.length
                  ? Stack(h, {
                      element: h.ol.attr("role", "list"),
                      children: meal.instructions.map((step, index) =>
                        Text(h, {
                          element: h.li,
                          children: [h.strong(`${index + 1}. `), h.span(step)],
                        }),
                      ),
                    })
                  : Text(h, { tone: "muted", children: ["No cooking steps saved."] }),
              ],
            }),
          ],
        }),
      ],
    });
  },
});

export function RecipePage(
  h: Html.H<typeof Message.Type>,
  meal: Meal | undefined,
  locale: string,
  heading: string,
) {
  if (meal === undefined)
    return Text(h, {
      element: h.p.attr("role", "status"),
      children: ["This recipe is unavailable. It may have been removed."],
    });
  const number = new Intl.NumberFormat(locale);
  const time = meal.prepMinutes === undefined ? "—" : `${number.format(meal.prepMinutes)} min`;
  const portions = meal.portions === undefined ? "—" : number.format(meal.portions);
  const triggerId = recipeEditorTriggerId(h, meal.id);

  const edit = Button(h, {
    id: triggerId,
    label: "Edit meal",
    variant: "primary",
    opensDialog: true,
    controls: mealEditorId(h),
    onPress: Message.OpenedMealEditor({ meal, triggerId }),
  });

  const header = PageHeader(h, {
    id: heading,
    title: meal.name,
    subtitle: `Prep time ${time} · Portions ${portions}`,
    actions: [edit],
  });

  return Stack(h, {
    element: h.div.key("recipe-detail"),
    gap: "large",
    children: [header, Directions(h, { key: meal.id, props: { meal } })],
  });
}
