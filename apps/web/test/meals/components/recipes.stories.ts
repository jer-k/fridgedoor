import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { RecipeLibraryCases } from "./recipes.cases.ts";

const fixture = fromCase(RecipeLibraryCases.household);

const meta: Meta = {
  title: "App/Meals/Recipes",
  component: componentStory(fixture.component),
  args: fixture.args,
  parameters: { effect: { layer: fixture.layer } },
};

export default meta;

export const RecipeLibrary: StoryObj = { name: "Recipe library" };
