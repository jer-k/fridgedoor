import { join } from "node:path";
import type { Frame, Locator, Page } from "@playwright/test";
import { Schema } from "effect";
import { caseSegments, errorMessage, outputPath, readJson, root, writeJson } from "./common.ts";
import type { Check } from "./probe-page.ts";

const minimumTarget = 44;

const roles = [
  "button",
  "checkbox",
  "combobox",
  "grid",
  "gridcell",
  "link",
  "listbox",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "option",
  "radio",
  "scrollbar",
  "searchbox",
  "slider",
  "spinbutton",
  "switch",
  "tab",
  "textbox",
  "treeitem",
];

const native =
  "a[href], area[href], button, input:not([type=hidden]), select, textarea, summary, audio[controls], video[controls]";

const interactive = [
  native,
  "[tabindex]",
  "[contenteditable]",
  ...roles.map((role) => `[role~="${role}"]`),
].join(", ");

const allowlist = Schema.Array(
  Schema.Struct({
    frame: Schema.NonEmptyArray(Schema.NonEmptyString),
    target: Schema.NonEmptyString,
    reason: Schema.NonEmptyString,
  }),
);

async function frames(locator: Locator, path: string[], results: FrameInspection[]) {
  for (const [index, owner] of (await locator.all()).entries()) {
    if (!(await owner.isVisible())) continue;

    const details = await owner.evaluate((element) => ({
      selector: element.id ? "#" + CSS.escape(element.id) : undefined,
      sameOrigin:
        (element instanceof HTMLIFrameElement || element instanceof HTMLFrameElement) &&
        element.contentDocument !== null,
    }));

    const childPath = [...path, details.selector ?? `frame[${index + 1}]`];
    const handle = await owner.elementHandle();
    const child = details.sameOrigin ? await handle.contentFrame() : null;
    await handle.dispose();

    if (!child) {
      results.push({ path: childPath, reason: "cross-origin or inaccessible frame" });
      continue;
    }

    results.push({ path: childPath, frame: child });
    await frames(child.locator("iframe, frame"), childPath, results);
  }
}

type FrameInspection = { path: string[]; frame: Frame } | { path: string[]; reason: string };

async function measure(control: Locator) {
  return control.evaluate(
    (element, { native, roles, minimumTarget }) => {
      function identify(element: Element): string {
        if (element.id) return "#" + CSS.escape(element.id);

        const parent = element.parentElement;
        const siblings = parent?.children ?? element.ownerDocument.children;

        const index =
          Array.from(siblings ?? [])
            .filter((sibling) => sibling.localName === element.localName)
            .indexOf(element) + 1;

        const part = element.localName + `:nth-of-type(${index})`;

        if (parent) return identify(parent) + " > " + part;
        const tree = element.getRootNode();

        return tree instanceof element.ownerDocument.defaultView!.ShadowRoot
          ? identify(tree.host) + " >> " + part
          : part;
      }

      const explicit = element.getAttribute("role")?.trim().split(/\s+/u)[0];

      const focusable =
        (element instanceof HTMLElement &&
          (element.tabIndex >= 0 ||
            (element.isContentEditable && element.hasAttribute("contenteditable")))) ||
        (element instanceof SVGElement && element.tabIndex >= 0);

      if (!element.matches(native) && !focusable && !roles.includes(explicit ?? "")) return null;

      if (
        element.matches(":disabled") ||
        !element.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
        }) ||
        getComputedStyle(element).pointerEvents === "none"
      )
        return null;

      const parent = (node: Element) => {
        const tree = node.getRootNode();

        return (
          node.assignedSlot ??
          node.parentElement ??
          (tree instanceof node.ownerDocument.defaultView!.ShadowRoot ? tree.host : null)
        );
      };

      for (let ancestor: Element | null = element; ancestor; ancestor = parent(ancestor)) {
        if (ancestor.matches('[inert], [aria-disabled="true"]')) return null;
      }

      const controlRect = element.getBoundingClientRect();

      const labels =
        "labels" in element && element.labels instanceof NodeList
          ? Array.from(element.labels).filter((node) => node instanceof HTMLLabelElement)
          : [];

      const label =
        controlRect.width < minimumTarget || controlRect.height < minimumTarget
          ? labels.find((node) => {
              const box = node.getBoundingClientRect();

              return box.width >= minimumTarget && box.height >= minimumTarget;
            })
          : undefined;

      const hitArea = label ?? element;
      const rect = hitArea.getBoundingClientRect();

      for (let ancestor: Element | null = hitArea; ancestor; ancestor = parent(ancestor)) {
        if (
          ancestor === hitArea ||
          ancestor === document.body ||
          ancestor === document.documentElement
        )
          continue;
        const style = getComputedStyle(ancestor);
        const box = ancestor.getBoundingClientRect();

        if (
          (["hidden", "clip"].includes(style.overflowX) &&
            (rect.right <= box.left || rect.left >= box.right)) ||
          (["hidden", "clip"].includes(style.overflowY) &&
            (rect.bottom <= box.top || rect.top >= box.bottom))
        )
          return null;
      }

      const target = identify(element);
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const half = minimumTarget / 2;
      const offsets = [-half + 0.5, 0, half - 0.5];
      const points = offsets.flatMap((dx) => offsets.map((dy) => ({ x: x + dx, y: y + dy })));

      const evidence = {
        target,
        rect: rect.toJSON(),
        associatedLabel: label ? identify(label) : undefined,
        controlRect: label ? controlRect.toJSON() : undefined,
        points,
        tag: element.localName,
        explicit,
        label: element.getAttribute("aria-label") ?? "",
      };

      if (!rect.width || !rect.height)
        return { ...evidence, indeterminate: "no measurable visual centre", misses: [] };

      const misses: {
        x: number;
        y: number;
        hit: string | null;
        at: { x: number; y: number; url: string };
      }[] = [];

      const pick = (doc: Document, x: number, y: number) => {
        let hit = doc.elementFromPoint(x, y);

        while (hit?.shadowRoot) {
          const next = hit.shadowRoot.elementFromPoint(x, y);

          if (!next || next === hit) break;
          hit = next;
        }

        return hit;
      };

      const surfaces: { doc: Document; expected: Element; left: number; top: number }[] = [
        { doc: document, expected: element, left: 0, top: 0 },
      ];

      for (;;) {
        const surface = surfaces.at(-1)!;
        const frame = surface.doc.defaultView?.frameElement;

        if (!frame) break;

        for (let ancestor: Element | null = frame; ancestor; ancestor = parent(ancestor)) {
          const style = ancestor.ownerDocument.defaultView?.getComputedStyle(ancestor);

          if (
            style &&
            (style.transform !== "none" ||
              style.rotate !== "none" ||
              style.scale !== "none" ||
              style.perspective !== "none" ||
              style.zoom !== "1")
          )
            return {
              ...evidence,
              indeterminate: "transformed frame coordinate mapping",
              misses: [],
            };
        }

        const box = frame.getBoundingClientRect();
        const style = frame.ownerDocument.defaultView!.getComputedStyle(frame);
        surfaces.push({
          doc: frame.ownerDocument,
          expected: frame,
          left: surface.left + box.left + frame.clientLeft + Number.parseFloat(style.paddingLeft),
          top: surface.top + box.top + frame.clientTop + Number.parseFloat(style.paddingTop),
        });
      }

      const belongsTo = (hit: Element | null, expected: Element) => {
        for (let owner = hit; owner; owner = parent(owner)) {
          if (owner === expected) return true;
        }

        return false;
      };

      const hitsTarget = (hit: Element | null, expected: Element) => {
        if (belongsTo(hit, expected)) return true;

        if (expected !== element || !labels.length) return false;

        for (let owner = hit; owner; owner = parent(owner)) {
          if (owner instanceof HTMLLabelElement) return owner.control === element;

          if (owner.matches(native)) return false;
        }

        return false;
      };

      /** Recheck the interior pixel when Chromium routes a fractional edge point to an adjacent box. */
      const hitsInteriorPixel = (
        doc: Document,
        hit: Element | null,
        expected: Element,
        x: number,
        y: number,
      ) => {
        if (!hit) return false;
        const box = (expected === element ? hitArea : expected).getBoundingClientRect();
        const neighbor = hit.getBoundingClientRect();

        const interior = (
          point: number,
          start: number,
          end: number,
          neighborStart: number,
          neighborEnd: number,
        ) => {
          if (point >= start && point - start < 1 && neighborEnd <= start) return Math.ceil(point);

          if (point < end && end - point < 1 && neighborStart >= end) return Math.floor(point);

          return point;
        };

        const px = interior(x, box.left, box.right, neighbor.left, neighbor.right);
        const py = interior(y, box.top, box.bottom, neighbor.top, neighbor.bottom);

        return (px !== x || py !== y) && hitsTarget(pick(doc, px, py), expected);
      };

      function nearestClip(target: Element) {
        const overflowClips = ["hidden", "clip", "auto", "scroll"];

        for (let ancestor = parent(target); ancestor; ancestor = parent(ancestor)) {
          const style = ancestor.ownerDocument.defaultView!.getComputedStyle(ancestor);
          const clipX = overflowClips.includes(style.overflowX);
          const clipY = overflowClips.includes(style.overflowY);
          const path = style.clipPath !== "none";

          if (!clipX && !clipY && !path) continue;

          const box = ancestor.getBoundingClientRect();
          const left = box.left + ancestor.clientLeft;
          const top = box.top + ancestor.clientTop;

          return {
            ancestor,
            path,
            clipX,
            clipY,
            left,
            top,
            right: left + ancestor.clientWidth,
            bottom: top + ancestor.clientHeight,
          };
        }
      }

      const clipped = (surface: (typeof surfaces)[number]) => {
        const clip = nearestClip(surface.expected === element ? hitArea : surface.expected);

        if (!clip) return undefined;

        const { ancestor, path, clipX, clipY, left, top, right, bottom } = clip;

        const outsideBox = (x: number, y: number) =>
          (clipX && (x < left || x >= right)) || (clipY && (y < top || y >= bottom));

        const onSurface = (point: { x: number; y: number }) => ({
          x: point.x + surface.left,
          y: point.y + surface.top,
        });

        const relevant = misses.map(onSurface);

        if (
          path &&
          (ancestor instanceof surface.doc.defaultView!.HTMLElement ||
            ancestor instanceof surface.doc.defaultView!.SVGElement)
        ) {
          const stackIncludes = ({ x, y }: { x: number; y: number }) =>
            surface.doc.elementsFromPoint(x, y).includes(ancestor);

          const grid = Array.from({ length: 12 }, (_, i) => ((i + 0.5) / 12 - 0.5) * minimumTarget);

          const areaSamples = grid.flatMap((dx) =>
            grid.map((dy) => onSurface({ x: x + dx, y: y + dy })),
          );

          const all = [...relevant, ...areaSamples];
          const withPath = all.map(stackIncludes);
          const originalStyle = ancestor.getAttribute("style");

          try {
            ancestor.style.setProperty("clip-path", "none", "important");
            const withoutPath = all.map(stackIncludes);

            const outside = (point: { x: number; y: number }, i: number) =>
              outsideBox(point.x, point.y) || (!withPath[i] && withoutPath[i]);

            if (!relevant.every(outside)) return undefined;

            const visible = areaSamples.filter((point, i) => !outside(point, relevant.length + i));

            return {
              ancestor: identify(ancestor),
              visibleFraction: visible.length / areaSamples.length,
              approximate: true,
            };
          } finally {
            if (originalStyle === null) ancestor.removeAttribute("style");
            else ancestor.setAttribute("style", originalStyle);
          }
        }

        if (!relevant.every(({ x, y }) => outsideBox(x, y))) return undefined;

        const center = onSurface({ x, y });

        const overlap = (center: number, min: number, max: number, clips: boolean) =>
          clips
            ? Math.max(0, Math.min(center + half, max) - Math.max(center - half, min))
            : minimumTarget;

        const visibleFraction =
          (overlap(center.x, left, right, clipX) * overlap(center.y, top, bottom, clipY)) /
          (minimumTarget * minimumTarget);

        return { ancestor: identify(ancestor), visibleFraction, approximate: false };
      };

      const own = getComputedStyle(hitArea);

      const untransformed =
        own.transform === "none" && own.rotate === "none" && own.scale === "none";

      const corners = [
        ["borderTopLeftRadius", rect.left, rect.top, 1, 1],
        ["borderTopRightRadius", rect.right, rect.top, -1, 1],
        ["borderBottomLeftRadius", rect.left, rect.bottom, 1, -1],
        ["borderBottomRightRadius", rect.right, rect.bottom, -1, -1],
      ] as const;

      const length = (value: string, size: number) =>
        value.endsWith("%") ? (Number.parseFloat(value) / 100) * size : Number.parseFloat(value);

      /** A point inside the target's border box but cut away by its own rounded corner. */
      const inRoundedCorner = (px: number, py: number) =>
        untransformed &&
        px >= rect.left &&
        px < rect.right &&
        py >= rect.top &&
        py < rect.bottom &&
        corners.some(([property, cornerX, cornerY, sx, sy]) => {
          const [first = "0px", second = first] = own[property].split(/\s+/u);
          const rx = Math.min(length(first, rect.width), rect.width / 2);
          const ry = Math.min(length(second, rect.height), rect.height / 2);

          if (!(rx > 0 && ry > 0)) return false;
          const cx = cornerX + sx * rx;
          const cy = cornerY + sy * ry;

          if ((px - cx) * sx >= 0 || (py - cy) * sy >= 0) return false;

          return ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2 > 1;
        });

      const missSurfaces = new Set<(typeof surfaces)[number]>();
      const missHits: (Element | null)[] = [];
      const roundedCorners: { x: number; y: number }[] = [];

      for (const point of points) {
        const mapped = surfaces.map((surface) => ({
          surface,
          x: surface.left + point.x,
          y: surface.top + point.y,
        }));

        if (
          mapped.some(
            ({ surface: { doc }, x, y }) =>
              x < 0 ||
              y < 0 ||
              x >= doc.documentElement.clientWidth ||
              y >= doc.documentElement.clientHeight,
          )
        )
          return {
            ...evidence,
            indeterminate: "sample square extends outside a viewport",
            misses: [],
          };

        for (const { surface, x, y } of mapped.toReversed()) {
          const { doc, expected } = surface;
          const hit = pick(doc, x, y);

          if (!hitsTarget(hit, expected) && !hitsInteriorPixel(doc, hit, expected, x, y)) {
            if (expected === element && hit && belongsTo(hitArea, hit) && inRoundedCorner(x, y)) {
              roundedCorners.push(point);
              break;
            }

            missSurfaces.add(surface);
            missHits.push(hit);
            misses.push({ ...point, hit: hit ? identify(hit) : null, at: { x, y, url: doc.URL } });
            break;
          }
        }
      }

      const matches = (node: Element, selector: string) => {
        try {
          return node.matches(selector);
        } catch {
          return false;
        }
      };

      const modalOf = (hit: Element | null) => {
        for (let owner = hit; owner; owner = parent(owner)) {
          if (
            owner.localName === "dialog" &&
            owner.getAttribute("aria-modal") !== "false" &&
            (owner.hasAttribute("open") ||
              matches(owner, ":popover-open") ||
              matches(owner, ":modal"))
          )
            return owner;
        }

        return null;
      };

      const blockers = missHits.map(modalOf);
      const [blocker] = blockers;

      if (
        misses.length === points.length &&
        blocker &&
        blockers.every((modal) => modal === blocker) &&
        !belongsTo(element, blocker)
      )
        return {
          ...evidence,
          misses: [],
          indeterminate: undefined,
          blockedBy: identify(blocker),
          roundedCorners,
        };

      const [surface] = missSurfaces;
      const clipping = surface && missSurfaces.size === 1 ? clipped(surface) : undefined;

      return { ...evidence, misses, indeterminate: undefined, clipping, roundedCorners };
    },
    { native, roles, minimumTarget },
  );
}

export async function targets(page: Page, runDir: string, caseId: string): Promise<Check[]> {
  const evidence = outputPath("targets.json", runDir);

  const accepted = Schema.decodeUnknownSync(allowlist)(
    readJson<unknown>(
      join(root, ".agents/skills/verify-component/features/allowlists", ...caseSegments(caseId)) +
        ".targets.json",
    ) ?? [],
  );

  const inspections: FrameInspection[] = [{ frame: page.mainFrame(), path: ["top"] }];
  await frames(
    page.locator("#root[data-workbench-ready]").locator("iframe, frame"),
    ["top"],
    inspections,
  );
  const checks: Check[] = [];
  const candidates = [];

  const indeterminate = (frame: string[], target: string, reason: string) => {
    const waiver = accepted.find(
      (entry) => entry.target === target && entry.frame.join("\n") === frame.join("\n"),
    );

    checks.push({
      rule: "target-indeterminate",
      status: waiver ? "WARN" : "FAIL",
      expected: "determinable 44×44 CSS px hit area",
      found: `INDETERMINATE ${target} in ${frame.join(" / ")}: ${reason}${waiver ? " (accepted: " + waiver.reason + ")" : ""}`,
      evidence,
    });
  };

  for (const inspection of inspections) {
    const { path } = inspection;

    if ("reason" in inspection) {
      indeterminate(path, path.at(-1) ?? "iframe", inspection.reason);
      continue;
    }

    const controls = await inspection.frame.locator(interactive).all();

    for (const control of controls) {
      let sample = await measure(control);

      if (!sample) continue;

      if (sample.indeterminate) {
        try {
          await control.evaluate((element) =>
            element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }),
          );
          sample = (await measure(control)) ?? sample;
        } catch (error) {
          sample.indeterminate += "; " + errorMessage(error);
        }
      }

      candidates.push({ frame: path, url: inspection.frame.url(), ...sample });

      if (sample.indeterminate) {
        indeterminate(path, sample.target, sample.indeterminate);
        continue;
      }

      if ("blockedBy" in sample && sample.blockedBy) continue;

      if (!sample.misses.length) continue;

      const snapshot: { role?: string; name?: string }[] = await control
        .ariaSnapshotJSON({ timeout: 2000 })
        .catch(() => []);

      const role = snapshot[0]?.role ?? sample.explicit ?? sample.tag;
      const name = snapshot[0]?.name ?? sample.label;
      const screenshot = outputPath(`target-${candidates.length}.png`, runDir);

      const capture = await control.screenshot({ path: screenshot, timeout: 3000 }).then(
        () => ({ screenshot }),
        (error) => ({ screenshotError: errorMessage(error) }),
      );

      Object.assign(candidates.at(-1)!, capture);

      const clipping = "clipping" in sample ? sample.clipping : undefined;

      const clippedDetail = clipping
        ? ` — ${clipping.approximate ? "about " : ""}${(clipping.visibleFraction * 100).toFixed(1)}% visible within ${clipping.ancestor}`
        : "";

      checks.push({
        rule: clipping ? "target-clipped" : "target-size",
        status: clipping ? "WARN" : "FAIL",
        expected: "all nine points hit within a centred 44×44 CSS px square",
        found: `${role} ${JSON.stringify(name)} ${sample.target} in ${path.join(" / ")} missed ${sample.misses.length}/9 samples${clippedDetail}: ${sample.misses.map(({ x, y, hit }) => `(${x.toFixed(1)}, ${y.toFixed(1)}) → ${hit ?? "no element"}`).join(", ")}`,
        evidence,
      });
    }
  }

  const blocked = candidates.filter((sample) => "blockedBy" in sample && sample.blockedBy).length;

  if (!checks.some(({ status }) => status === "FAIL"))
    checks.unshift({
      rule: "target-size",
      status: "PASS",
      expected: "no unaccepted hit-test failures",
      found: `${candidates.filter((sample) => sample.indeterminate === undefined && !sample.misses.length && !("blockedBy" in sample && sample.blockedBy)).length} conforming targets${blocked ? `, ${blocked} skipped behind a modal dialog` : ""}`,
      evidence,
    });

  writeJson(evidence, { minimumTarget, candidates, checks });

  return checks;
}
