const base =
  "absolute inset-y-0 z-1 box-border m-0 flex w-target min-w-target cursor-pointer items-center justify-center rounded-control border border-solid border-transparent bg-transparent bg-clip-padding p-0 font-sans text-body text-accent appearance-none touch-manipulation select-none tap-transparent transition-press duration-press ease-out focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus focus-visible:duration-0 not-disabled:not-aria-disabled:hover:bg-fill motion-safe:not-disabled:not-aria-disabled:active:scale-97 disabled:cursor-default disabled:opacity-50 aria-disabled:cursor-default aria-disabled:opacity-50";

/**
 * The look of a button that sits inside a control box, at its start or end.
 * Put it and the control in a `relative` wrapper as tall as the control, and
 * pad the control by `ps-target` or `pe-target` so its text clears the button.
 */
export const controlButtonClasses = {
  start: `${base} start-0`,
  end: `${base} end-0`,
} as const;
