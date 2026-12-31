const guides = new Map([
  ["foundations.md", "foundations"],
  ["agenda.md", "app-components-agenda"],
  ["calendar-details.md", "app-components-calendar-details"],
  ["calendar-pager.md", "app-components-calendar-pager"],
  ["chore-progress-card.md", "app-components-chore-progress-card"],
  ["dashboard-grid.md", "app-components-dashboard-grid"],
  ["date-navigator.md", "app-components-date-navigator"],
  ["discard-question.md", "app-components-discard-question"],
  ["event-card.md", "app-components-event-card"],
  ["first-run.md", "app-components-first-run"],
  ["member-picker.md", "app-components-member-picker"],
  ["mini-month.md", "app-components-mini-month"],
  ["month-grid.md", "app-components-month-grid"],
  ["preparation-items.md", "app-components-preparation-items"],
  ["read-outage-notice.md", "app-components-read-outage-notice"],
  ["time-grid.md", "app-components-time-grid"],
  ["up-next-card.md", "app-components-up-next-card"],
  ["wall-night-clock.md", "app-components-wall-night-clock"],
  ["alert.md", "app-components-ui-alert"],
  ["avatar.md", "app-components-ui-avatar"],
  ["badge.md", "app-components-ui-badge"],
  ["button.md", "app-components-ui-button"],
  ["card.md", "app-components-ui-card"],
  ["check-row.md", "app-components-ui-check-row"],
  ["checkbox.md", "app-components-ui-checkbox"],
  ["chips.md", "app-components-ui-chips"],
  ["color-picker.md", "app-components-ui-color-picker"],
  ["confirm-dialog.md", "app-components-ui-confirm-dialog"],
  ["date-input.md", "app-components-ui-date-input"],
  ["dialog.md", "app-components-ui-dialog"],
  ["empty-state.md", "app-components-ui-empty-state"],
  ["field.md", "app-components-ui-field"],
  ["grid.md", "app-components-ui-grid"],
  ["heading.md", "app-components-ui-heading"],
  ["hidden-text.md", "app-components-ui-hidden-text"],
  ["icon.md", "app-components-ui-icon"],
  ["input.md", "app-components-ui-input"],
  ["list-row.md", "app-components-ui-list-row"],
  ["menu.md", "app-components-ui-menu"],
  ["number-input.md", "app-components-ui-number-input"],
  ["page.md", "app-components-ui-page"],
  ["page-header.md", "app-components-ui-page-header"],
  ["popover.md", "app-components-ui-popover"],
  ["progress.md", "app-components-ui-progress"],
  ["radio-cards.md", "app-components-ui-radio-cards"],
  ["row.md", "app-components-ui-row"],
  ["section.md", "app-components-ui-section"],
  ["segmented-control.md", "app-components-ui-segmented-control"],
  ["select.md", "app-components-ui-select"],
  ["separator.md", "app-components-ui-separator"],
  ["skeleton.md", "app-components-ui-skeleton"],
  ["stack.md", "app-components-ui-stack"],
  ["switch.md", "app-components-ui-switch"],
  ["tabs.md", "app-components-ui-tabs"],
  ["text.md", "app-components-ui-text"],
  ["textarea.md", "app-components-ui-textarea"],
  ["time-input.md", "app-components-ui-time-input"],
  ["toast.md", "app-components-ui-toast"],
]);

const base = "https://github.com/jer-k/fridgedoor/blob/main/docs/design-system/";

/** Keep navigation in this Storybook build and resolve file links from the original guide. */
export const spec = (source: string, firstDetail = "Anatomy and spacing") => {
  const markdown = source.replace(/\]\(([^)]+)\)/gu, (_, href: string) => {
    const guide = guides.get(href);

    return guide === undefined
      ? `](${new URL(href, base).href})`
      : `](./?path=/docs/${guide}--guide)`;
  });

  const split = markdown.indexOf(`\n## ${firstDetail}\n`);

  if (split < 0) throw new Error(`Expected a guide section for ${firstDetail}`);

  return { intro: markdown.slice(0, split), details: markdown.slice(split) };
};
