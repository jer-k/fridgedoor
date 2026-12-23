/**
 * A popup removed with its row, such as by "Delete", would drop focus on the
 * page. This remembers where its `root` sat while it had focus. When the root
 * goes, it moves focus to the enabled `trigger` of the row now there, or else
 * to the list itself. Returns the cleanup, which must run as the root goes.
 */
export const rescuePopupFocus = (root: Element, trigger: string) => {
  const document = root.ownerDocument;
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  let places: Array<readonly [Element, number]> | undefined;

  const neighbor = (container: Element, index: number) =>
    container.children[Math.min(index, container.children.length - 1)]?.querySelector<HTMLElement>(
      `${trigger}:not(:disabled)`,
    );

  const remember = () => {
    places = [];

    for (let node = root; node.parentElement !== null; node = node.parentElement) {
      const container = node.parentElement;

      places.push([container, Array.from(container.children).indexOf(node)]);
    }
  };

  const forget = (event: Event) => {
    if (event.target instanceof Node && !root.contains(event.target)) places = undefined;
  };

  root.addEventListener("focusin", remember, options);
  document.addEventListener("focusin", forget, options);
  document.addEventListener("pointerdown", forget, options);

  return () => {
    listeners.abort();

    if (places === undefined) return;
    const remembered = places;

    document.defaultView?.requestAnimationFrame(() => {
      const active = document.activeElement;

      if (root.isConnected || (active !== null && active !== document.body)) return;
      const place = remembered.find(([container]) => container.isConnected);

      if (place === undefined) return;
      const [nearest, index] = place;
      const next = neighbor(nearest, index);

      if (next) return next.focus();

      if (!(nearest instanceof HTMLElement) || nearest === document.body) return;

      nearest.tabIndex = -1;
      nearest.addEventListener("blur", () => nearest.removeAttribute("tabindex"), { once: true });
      nearest.focus();
    });
  };
};
