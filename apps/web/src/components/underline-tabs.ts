import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Tabs } from "effect/ui/kit";
import "./underline-tabs.css";

interface UnderlineTab<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly disabled?: boolean;
}

/** A labelled Orchard tab list with one active panel and manual keyboard activation. */
export function UnderlineTabs<
  Value extends string,
  Message,
  Requirements,
  ActionRequirements = never,
>(
  h: Html.H<Message>,
  options: {
    readonly key: string;
    readonly label: string;
    readonly value: Value;
    readonly items: ReadonlyArray<UnderlineTab<Value>>;
    readonly actions?: View.Content<Message, ActionRequirements> | null;
    readonly renderPanel: (value: Value) => View.Content<Message, Requirements>;
    readonly onSelect: (value: Value) => Message;
  },
) {
  return Tabs(h, {
    key: options.key,
    props: {
      value: options.value,
      keepMounted: true,
      tabs: options.items.map(({ value, disabled }) => ({ value, disabled })),
    },
    onEmit: {
      Selected: ({ value }) => {
        const item = options.items.find((item) => item.value === value);

        return item === undefined ? undefined : options.onSelect(item.value);
      },
    },
    view: (tabs) =>
      tabs.root(h.div.class("fd-underline-tabs")).children(
        h.div
          .class("fd-underline-tabs-header")
          .children(
            tabs
              .list(h.div.class("fd-underline-tabs-list").attr("aria-label", options.label))
              .children(
                options.items.map(({ value, label }) =>
                  tabs.tab({ element: h.button.class("fd-underline-tab"), value }).children(label),
                ),
              ),
            options.actions,
          ),
        options.items.map(({ value }) =>
          tabs
            .panel({ element: h.div.class("fd-underline-tab-panel"), value })
            ?.children(value === options.value ? options.renderPanel(value) : null),
        ),
      ),
  });
}
