import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Grid } from "#components/ui/grid";
import { PageHeader } from "#components/ui/page-header";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { CalendarDate } from "#domain/day-range";
import { Meal } from "@fridgedoor/domain/dinners";
import { Effect, Option, Schema, Stream } from "effect";
import { Component, Mount, Router } from "effect/ui";
import { Html } from "effect/ui/html";
import { MealsMessage as Message } from "./meal-draft.ts";
import { mealEditorId, recipeEditorTriggerId } from "./recipe-library.ts";

const Anchor = Schema.Struct({
  id: Schema.String,
  y: Schema.Finite,
  search: Schema.String,
  library: Schema.Boolean,
  week: Schema.NullOr(CalendarDate),
});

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
 * dinner or library card. Keep filters and position local to the tab.
 * Wait for BrowserRouter to settle its scroll and focus. If the plan is
 * still loading, leave subsequent user focus and scroll changes alone.
 * A rename can move the link. Check both edges at the saved position so
 * the fixed navigation cannot hide the newly focused link. A recipe that
 * no longer matches a search returns to the filter instead. */
export const RecipeReturn = Mount.makeStream(
  "RecipeReturn",
  {
    args: {
      recipe: Schema.NullOr(Schema.String),
      ready: Schema.Boolean,
      week: Anchor.fields.week,
      search: Anchor.fields.search,
    },
  },
  (root: HTMLElement, initial, changes) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const page = root.ownerDocument;
        const browser = page.defaultView;

        if (!browser) return Stream.empty;
        const router = Option.getOrUndefined(yield* Effect.serviceOption(Router.Router));
        let origin: typeof Anchor.Type | undefined;
        let pending: typeof Anchor.Type | undefined;

        if (!router) return Stream.empty;
        let plan = initial;
        let reading: string | undefined;

        const remember = (event: MouseEvent) => {
          if (
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          const link = event.target instanceof Element ? event.target.closest("a") : null;

          if (link?.id && new URL(link.href).searchParams.has("recipe"))
            pending = {
              id: link.id,
              y: browser.scrollY,
              search: plan.search,
              week: plan.week,
              library: link.closest(".meals-library-panel") !== null,
            };
        };

        yield* Effect.acquireRelease(
          Effect.sync(() => root.addEventListener("click", remember, true)),
          () => Effect.sync(() => root.removeEventListener("click", remember, true)),
        );

        let settled: number | undefined;
        let returning: number | undefined;
        let waitingAt: number | undefined;

        return Stream.mapEffect(
          Stream.merge(
            changes,
            Stream.map(router.settled, ({ location }) => ({ settled: location.seq })),
          ),
          (update) =>
            Effect.gen(function* () {
              const location = router.location();

              if ("settled" in update) {
                settled = update.settled;
              } else if (update.recipe !== null) {
                if (reading === update.recipe) return Component.noop;
                reading = update.recipe;
                origin = recipeAnchor(browser, location, pending);
                pending = undefined;
                returning = undefined;
                waitingAt = undefined;

                const search = origin?.search ?? "";

                return update.search === search
                  ? Component.noop
                  : Message.SearchedRecipes({ search });
              } else {
                reading = undefined;
                plan = update;

                if (origin) returning ??= location.seq;
              }

              if (!origin || returning !== location.seq || settled !== returning)
                return Component.noop;
              const saved = origin;
              const active = page.activeElement;

              if (
                (active !== page.body && active?.tagName !== "MAIN") ||
                (waitingAt !== undefined && waitingAt !== browser.scrollY)
              ) {
                origin = undefined;

                return Component.noop;
              }

              if (plan.week && saved.week && plan.week !== saved.week) {
                returning = undefined;
                waitingAt = undefined;
                yield* router.patchSearch(location.route, { date: saved.week });

                return Component.noop;
              }

              if (!plan.ready || plan.week === null) {
                waitingAt = browser.scrollY;

                return Component.noop;
              }

              origin = undefined;
              const target = page.getElementById(saved.id);

              if (!target && saved.library && saved.search.trim()) {
                const search = root.querySelector<HTMLInputElement>('input[type="search"]');

                search?.focus({ preventScroll: true });
                search?.scrollIntoView({ block: "center", inline: "nearest" });

                return Component.noop;
              }

              if (!target || !root.contains(target)) return Component.noop;
              target.focus({ preventScroll: true });
              browser.scrollTo(0, saved.y);

              const { left, width, top, bottom } = target.getBoundingClientRect();

              const visibleAt = (y: number) =>
                target.contains(page.elementFromPoint(left + width / 2, y));

              if (!visibleAt(top + 1) || !visibleAt(bottom - 1))
                target.scrollIntoView({ block: "center", inline: "nearest" });

              return Component.noop;
            }),
        );
      }),
    ),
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
