import { LinkButton } from "#components/ui/link-button";
import { Badge } from "#components/ui/badge";
import { Card } from "#components/ui/card";
import { Grid } from "#components/ui/grid";
import { Heading } from "#components/ui/heading";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { Button, pressWithId } from "#components/ui/button";
import { Field } from "#components/ui/field";
import { Input } from "#components/ui/input";
import type { Meal } from "@fridgedoor/domain/dinners";
import { Component, Mount } from "effect/ui";
import { Effect, Schema, Stream } from "effect";
import type { Html } from "effect/ui/html";
import { MealsMessage as Message } from "./meal-draft.ts";

type Message = typeof Message.Type;

/**
 * Someone can search the library while the week above it loads. If that
 * week collapses to a retry or grows with long titles, hold the visible
 * field in place. On a short page, scrolling can stop at the top before
 * the field is back in place. Reserve just that shortfall until the next
 * read or until focus moves outside the library.
 */
export const KeepLibraryPosition = Mount.make(
  "KeepLibraryPosition",
  { args: { plan: Schema.Literals(["loading", "error", "retained", "ready"]) } },
  (library: HTMLElement, initial, changes) => {
    const page = library.ownerDocument;
    const browser = page.defaultView;

    if (!browser) return Effect.succeed(Component.noop);
    let plan = initial.plan;
    let anchor: { control: Element; top: number } | undefined;

    const remember = () => {
      anchor = undefined;

      if (plan !== "loading" && plan !== "error") return;
      const control = page.activeElement;

      if (!control || !library.contains(control)) return;
      const { top, bottom } = control.getBoundingClientRect();

      if (top >= 0 && bottom <= browser.innerHeight) anchor = { control, top };
    };

    const release = () => {
      library.style.removeProperty("margin-block-start");
    };

    /** WebKit can focus main on mouse-down. Keep the pressed control
     * under the pointer until the click has a target. */
    const leave = (event: FocusEvent) => {
      if (event.relatedTarget && library.matches(":active")) return;

      if (event.relatedTarget instanceof Node && library.contains(event.relatedTarget)) return;
      release();
    };

    const releaseIfOutside = () => {
      if (!library.contains(page.activeElement)) release();
    };

    const afterRead = () => {
      release();

      if (anchor && page.activeElement === anchor.control && library.contains(anchor.control)) {
        const shift = anchor.control.getBoundingClientRect().top - anchor.top;

        if (Math.abs(shift) >= 1) browser.scrollBy({ top: shift, behavior: "instant" });

        if (plan === "error") {
          const shortfall = anchor.top - anchor.control.getBoundingClientRect().top;

          if (shortfall >= 1) library.style.marginBlockStart = `${shortfall}px`;
        }
      }

      remember();
    };

    return Effect.acquireRelease(
      Effect.sync(() => {
        library.addEventListener("focusin", remember);
        library.addEventListener("focusout", leave);
        page.addEventListener("click", releaseIfOutside, true);
        page.addEventListener("pointercancel", releaseIfOutside, true);
        browser.addEventListener("scroll", remember);
      }),
      () =>
        Effect.sync(() => {
          library.removeEventListener("focusin", remember);
          library.removeEventListener("focusout", leave);
          page.removeEventListener("click", releaseIfOutside, true);
          page.removeEventListener("pointercancel", releaseIfOutside, true);
          release();
          browser.removeEventListener("scroll", remember);
        }),
    ).pipe(
      Effect.andThen(
        Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            plan = next.plan;
            afterRead();
          }),
        ),
      ),
      Effect.as(Component.noop),
    );
  },
);

export function mealLibraryTriggerId<M>(h: Html.H<M>) {
  return h.id("new-meal");
}

export function mealEditorId<M>(h: Html.H<M>) {
  return h.id("meal-editor");
}

function recipeReaderTriggerId<M>(h: Html.H<M>, mealId: string) {
  return h.id(`read-meal-${mealId}`);
}

export function recipeEditorTriggerId<M>(h: Html.H<M>, mealId: string) {
  return h.id(`edit-meal-${mealId}`);
}

function RecipeCard(h: Html.H<Message>, meal: Meal, number: Intl.NumberFormat, href: string) {
  const triggerId = recipeReaderTriggerId(h, meal.id);
  const editId = recipeEditorTriggerId(h, meal.id);
  const steps = meal.instructions?.length ?? 0;
  const count = meal.ingredients.length;

  const edit = Button(h, {
    label: "Edit meal",
    accessibleLabel: `Edit meal ${meal.name}`,
    id: editId,
    opensDialog: true,
    controls: mealEditorId(h),
    onPress: Message.OpenedMealEditor({ meal, triggerId: editId }),
  });

  const view = LinkButton(h, {
    label: "View recipe",
    accessibleLabel: `View recipe for ${meal.name}`,
    id: triggerId,
    href,
  });

  return h.li.key(meal.id).children(
    Card(h, {
      children: [
        Heading(h, { level: 3, children: [meal.name] }),
        (meal.prepMinutes !== undefined || meal.portions !== undefined) &&
          Row(h, {
            element: h.ul.attr("role", "list"),
            gap: "small",
            children: [
              meal.prepMinutes !== undefined &&
                h.li(
                  Badge(h, {
                    label: `${number.format(meal.prepMinutes)} min prep`,
                    tone: "accent",
                  }),
                ),
              meal.portions !== undefined &&
                h.li(
                  Badge(h, {
                    label: `${number.format(meal.portions)} ${meal.portions === 1 ? "portion" : "portions"}`,
                    tone: "accent",
                  }),
                ),
            ],
          }),
        Text(h, {
          tone: "muted",
          children: [
            `${number.format(count)} ${count === 1 ? "ingredient" : "ingredients"}`,
            steps > 0 && ` · ${number.format(steps)} ${steps === 1 ? "step" : "steps"}`,
          ],
        }),
        Row(h, { justify: "end", children: [Row(h, { children: [view, edit] })] }),
      ],
    }),
  );
}

export function RecipeLibraryHeader(h: Html.H<Message>) {
  const triggerId = mealLibraryTriggerId(h);

  const add = Button(h, {
    label: "New meal",
    id: triggerId,
    opensDialog: true,
    controls: mealEditorId(h),
    part: pressWithId((id) => Message.OpenedNewMeal({ mealId: `meal-${id}`, triggerId })),
  });

  return Row(h, {
    justify: "between",
    children: [
      Heading(h, { level: 2, id: h.id("meals-library-heading"), children: ["Saved meals"] }),
      add,
    ],
  });
}

export function searchRecipes(meals: ReadonlyArray<Meal>, search: string, locale: string) {
  const terms = search.trim().toLocaleLowerCase(locale).split(/\s+/u).filter(Boolean);

  if (terms.length === 0) return meals;

  return meals.filter((meal) => {
    const text = [meal.name, ...meal.ingredients].join("\n").toLocaleLowerCase(locale);

    return terms.every((term) => text.includes(term));
  });
}

export function RecipeLibrary(
  h: Html.H<Message>,
  matches: ReadonlyArray<Meal>,
  count: number,
  locale: string,
  recipeHref: (id: string) => string,
) {
  if (count === 0) {
    return Text(h, {
      tone: "muted",
      children: ["No saved meals yet. Add a meal to start your recipe library."],
    });
  }

  const number = new Intl.NumberFormat(locale);

  return Stack(h, {
    children: [
      Text(h, {
        tone: "muted",
        element: h.p.attr("role", "status"),
        children: [
          matches.length === 0
            ? "No recipes match your search."
            : matches.length !== count
              ? `${number.format(matches.length)} of ${number.format(count)} saved meals`
              : `${number.format(count)} ${count === 1 ? "saved meal" : "saved meals"}`,
        ],
      }),
      matches.length > 0 &&
        Grid(h, {
          element: h.ul.attr("role", "list"),
          minColumn: "wide",
          children: matches.map((meal) => RecipeCard(h, meal, number, recipeHref(meal.id))),
        }),
    ],
  });
}

export function RecipeSearch(h: Html.H<Message>, search: string) {
  return h.div
    .key("recipe-search")
    .class("recipe-search")
    .children(
      Field(h, {
        key: "recipe-search",
        label: "Search recipes",
        control: (field) =>
          Input(h, {
            field,
            kind: "search",
            value: search,
            placeholder: "Name or ingredient",
            onInput: (search) => Message.SearchedRecipes({ search }),
          }),
      }),
    );
}

/** Keep the same ingredients and numbered steps in the reader and the editor's peer review. */
export function RecipeSections<M>(h: Html.H<M>, meal: Meal, headingLevel: 2 | 4) {
  return Grid(h, {
    minColumn: "wide",
    children: [
      Card(h, {
        title: "Ingredients",
        headingLevel,
        children: [
          meal.ingredients.length === 0
            ? Text(h, { tone: "muted", children: ["No ingredients saved."] })
            : Stack(h, {
                element: h.ul.attr("role", "list"),
                children: meal.ingredients.map((line) =>
                  Text(h, {
                    element: h.li,
                    children: [h.span.class("recipe-line").children(line)],
                  }),
                ),
              }),
        ],
      }),
      Card(h, {
        title: "Cooking steps",
        headingLevel,
        children: [
          meal.instructions?.length
            ? Stack(h, {
                element: h.ol.attr("role", "list"),
                children: meal.instructions.map((step, index) =>
                  Text(h, {
                    element: h.li,
                    children: [
                      h.strong(`${index + 1}. `),
                      h.span.class("recipe-line").children(step),
                    ],
                  }),
                ),
              })
            : Text(h, { tone: "muted", children: ["No cooking steps saved."] }),
        ],
      }),
    ],
  });
}

export function RecipeContent(h: Html.H<Message>, meal: Meal, locale: string) {
  const number = new Intl.NumberFormat(locale);

  const fact = (name: string, value: string) =>
    Stack(h, {
      gap: "xsmall",
      children: [
        Text(h, { element: h.dt, size: "caption", tone: "muted", children: [name] }),
        Text(h, { element: h.dd, strong: true, numbers: true, children: [value] }),
      ],
    });

  return Stack(h, {
    children: [
      Row(h, {
        element: h.dl,
        gap: "large",
        children: [
          fact(
            "Prep time",
            meal.prepMinutes === undefined ? "—" : `${number.format(meal.prepMinutes)} min`,
          ),
          fact("Portions", meal.portions === undefined ? "—" : number.format(meal.portions)),
        ],
      }),
      RecipeSections(h, meal, 4),
    ],
  });
}
