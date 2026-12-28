import { assert, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { MemberPickerEvents, MemberPickerNoDeps } from "../../src/components/member-picker.ts";
import { sampleMembers } from "./member-picker.cases.ts";

const everyone = HtmlLocator.role("radio", { name: "Everyone" });

const ari = HtmlLocator.role("radio", { name: /^Ari Soto$/ });

const sam = HtmlLocator.role("radio", { name: /^Sam Okafor$/ });

it.layer(TestHost.layer())("MemberPicker", (it) => {
  it.effect("emits a member ID on arrow selection and waits for the caller to apply it", () =>
    Effect.gen(function* () {
      const props = { members: sampleMembers, value: null, label: "Who is on the board?" };
      const play = yield* HtmlPlay.make(MemberPickerNoDeps, props);

      yield* play.expect(HtmlLocator.role("radiogroup", { name: props.label })).toExist();
      yield* play.expect(everyone).toHaveAttribute("aria-checked", "true");
      yield* play.expect(ari).toHaveAttribute("tabindex", "-1");
      const dot = Locator.attr("class", "fd-ui-chip-dot");

      yield* play.expect(Locator.inside(ari, dot)).toHaveStyle({ "--fd-ui-chip-dot": "#b77d50" });
      yield* play.expect(Locator.inside(everyone, dot)).toBeAbsent();

      yield* play.keydown(everyone, "ArrowRight");
      yield* play.expect(ari).toBeFocused();
      assert.deepStrictEqual(play.root.emitted, [
        MemberPickerEvents.PickedMember({ memberId: "ari" }),
      ]);
      yield* play.expect(ari).toHaveAttribute("aria-checked", "false");

      play.root.setProps({ ...props, value: "ari" });
      yield* play.expect(ari).toHaveAttribute("aria-checked", "true");
      yield* play.expect(everyone).toHaveAttribute("aria-checked", "false");

      yield* play.click(ari);
      yield* play.click(everyone);
      assert.deepStrictEqual(play.root.emitted, [
        MemberPickerEvents.PickedMember({ memberId: "ari" }),
        MemberPickerEvents.PickedMember({ memberId: null }),
      ]);
    }),
  );

  it.effect(
    "keeps Everyone reachable when the selected member and then the whole roster disappear",
    () =>
      Effect.gen(function* () {
        const props = { members: sampleMembers, value: "sam" };
        const play = yield* HtmlPlay.make(MemberPickerNoDeps, props);

        yield* play.expect(sam).toHaveAttribute("tabindex", "0");
        yield* play.focus(sam);

        play.root.setProps({ ...props, members: sampleMembers.filter(({ id }) => id !== "sam") });
        yield* play.expect(sam).toBeAbsent();
        yield* play.expect(everyone).toHaveAttribute("tabindex", "0");
        yield* play.expect(everyone).toHaveAttribute("aria-checked", "false");
        assert.deepStrictEqual(play.root.emitted, []);

        play.root.setProps({ ...props, members: [] });
        yield* play.click(everyone);
        assert.deepStrictEqual(play.root.emitted, [
          MemberPickerEvents.PickedMember({ memberId: null }),
        ]);

        play.root.setProps({ members: [], value: null });
        yield* play.expect(everyone).toHaveAttribute("aria-checked", "true");
      }),
  );
});
