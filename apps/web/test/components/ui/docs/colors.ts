/** Each row names the role, its companion color and where they appear together. */
export const colorGroups = [
  {
    title: "Surfaces",
    rows: [
      ["canvas", "ink", "Page background"],
      ["surface", "ink", "Card or dialog"],
      ["tint", "ink", "Segmented track"],
      ["scrim", "surface", "Backdrop behind a dialog"],
    ],
  },
  {
    title: "Content",
    rows: [
      ["ink", "surface", "Body text"],
      ["muted", "surface", "Supporting text"],
      ["on-accent", "accent", "Primary label"],
    ],
  },
  {
    title: "Actions",
    rows: [
      ["accent", "on-accent", "Primary action"],
      ["accent-hover", "on-accent", "Primary hover"],
      ["accent-surface", "accent", "Selected item"],
      ["fill", "ink", "Secondary action"],
      ["fill-hover", "ink", "Secondary hover"],
    ],
  },
  {
    title: "Feedback",
    rows: [
      ["warning", "warning-surface", "Warning text"],
      ["warning-surface", "warning", "Warning panel"],
      ["danger", "danger-surface", "Destructive label"],
      ["danger-surface", "danger", "Destructive action"],
      ["danger-surface-hover", "danger", "Destructive hover"],
    ],
  },
  {
    title: "Boundaries",
    rows: [
      ["line", "surface", "Decorative divider"],
      ["control-border", "surface", "Input edge"],
      ["focus", "surface", "Keyboard outline"],
    ],
  },
] as const;
