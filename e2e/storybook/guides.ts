import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const guides = [
  ["foundations", "Foundations"],
  ["app-components-agenda", "Agenda"],
  ["app-components-calendar-details", "Calendar Details"],
  ["app-components-calendar-pager", "Calendar Pager"],
  ["app-components-chore-progress-card", "Chore Progress Card"],
  ["app-components-dashboard-grid", "Dashboard Grid"],
  ["app-components-date-navigator", "Date Navigator"],
  ["app-components-discard-question", "Discard Question"],
  ["app-components-event-card", "Event Card"],
  ["app-components-first-run", "First Run"],
  ["app-components-member-picker", "Member Picker"],
  ["app-components-mini-month", "Mini Month"],
  ["app-components-month-grid", "Month Grid"],
  ["app-components-preparation-items", "Preparation Items"],
  ["app-components-read-outage-notice", "Read Outage Notice"],
  ["app-components-time-grid", "Time Grid"],
  ["app-components-up-next-card", "Up Next Card"],
  ["app-components-wall-night-clock", "Wall Night Clock"],
  ["app-components-ui-alert", "Alert", "With action", "Try again"],
  ["app-components-ui-avatar", "Avatar", "Broken image fallback", "MW"],
  ["app-components-ui-badge", "Badge", "Count", "12 left"],
  ["app-components-ui-button", "Button", "Danger", "Delete"],
  ["app-components-ui-card", "Card"],
  ["app-components-ui-check-row", "Check Row", "Move button", "Milk"],
  ["app-components-ui-checkbox", "Checkbox", "Checked", "Remind me the night before"],
  ["app-components-ui-chips", "Chips", "Filtering a list", "Set the table"],
  ["app-components-ui-color-picker", "Color Picker"],
  ["app-components-ui-confirm-dialog", "Confirm Dialog"],
  ["app-components-ui-date-input", "Date Input"],
  ["app-components-ui-dialog", "Dialog"],
  ["app-components-ui-empty-state", "Empty State"],
  ["app-components-ui-field", "Field"],
  ["app-components-ui-grid", "Grid"],
  ["app-components-ui-heading", "Heading"],
  ["app-components-ui-hidden-text", "Hidden Text"],
  ["app-components-ui-icon", "Icon"],
  ["app-components-ui-input", "Input"],
  ["app-components-ui-list-row", "List Row"],
  ["app-components-ui-menu", "Menu"],
  ["app-components-ui-number-input", "Number Input"],
  ["app-components-ui-page", "Page"],
  ["app-components-ui-page-header", "Page Header"],
  ["app-components-ui-popover", "Popover"],
  ["app-components-ui-progress", "Progress"],
  ["app-components-ui-radio-cards", "Radio Cards"],
  ["app-components-ui-row", "Row"],
  ["app-components-ui-section", "Section"],
  ["app-components-ui-segmented-control", "Segmented Control"],
  ["app-components-ui-select", "Select"],
  ["app-components-ui-separator", "Separator"],
  ["app-components-ui-skeleton", "Skeleton"],
  ["app-components-ui-stack", "Stack"],
  ["app-components-ui-switch", "Switch"],
  ["app-components-ui-tabs", "Tabs"],
  ["app-components-ui-text", "Text"],
  ["app-components-ui-textarea", "Textarea"],
  ["app-components-ui-time-input", "Time Input"],
  ["app-components-ui-toast", "Toast", "Tones", "Plain toast"],
] as const;

for (const [id, title, preset, result] of guides) {
  test(`${title} guide renders its interactive examples`, async ({ page }, info) => {
    const wall = info.project.name === "wall";
    const globals = wall ? "theme:dark;density:wall" : "theme:light;density:standard";

    if (wall && title === "Foundations") {
      await page.goto("/");
      await expect(page).toHaveURL(/\?path=\/docs\/foundations--guide/);
      const roots = page.getByRole("row", { level: 1 });
      const firstRow = roots.first();

      await expect(firstRow).toHaveAccessibleName(/^Foundations/);
      await expect(roots.nth(1)).toHaveAccessibleName(/^App\b/);
      const components = page.getByRole("row", { level: 2 }).first();
      await expect(components).toHaveAccessibleName(/^Components\b/);
      await components.click();
      const ui = page.getByRole("row", { level: 3 }).first();
      await expect(ui).toHaveAccessibleName(/^UI\b/);
      await ui.click();
      const alert = page.getByRole("row", { level: 4, name: /^Alert\b/ });
      await expect(alert).toBeVisible();
      const frame = page.frameLocator("#storybook-preview-iframe");

      await frame.getByRole("link", { name: "Typography" }).click();
      await expect(frame.getByRole("heading", { name: "Typography" })).toBeInViewport();
      await expect(firstRow).toBeVisible();

      await alert.click();
      await expect(page.getByRole("row", { level: 5, name: /^Guide\b/ })).toBeVisible();
      await page.getByRole("row", { level: 5, name: /^Alert\b/ }).click();
      const infoIcon = frame.getByRole("img", { name: "Info" }).first();
      const successIcon = frame.getByRole("img", { name: "Success" }).first();
      await expect(infoIcon).toBeVisible();
      await expect(successIcon).toBeVisible();
      const first = await infoIcon.boundingBox();
      const second = await successIcon.boundingBox();

      if (!first || !second) throw new Error("Missing Alert examples");
      expect(second.y).toBeCloseTo(first.y, 0);
      expect(second.x).toBeGreaterThan(first.x + first.width);
    }

    if (!wall) await page.setViewportSize({ width: 320, height: 800 });

    await page.goto(`/iframe.html?viewMode=docs&id=${id}--guide&globals=${globals}`);
    const guide = page.locator(".orchard-guide");
    const canvas = guide.locator(".sbdocs-preview");
    const example = canvas.locator(".effect-story");
    const control = guide.getByRole("combobox", { name: "preset" });

    await expect(guide.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await expect(example).toHaveAttribute("data-density", wall ? "wall" : "standard");
    await expect(example).toHaveAttribute("data-theme", wall ? "dark" : "light");

    if (title === "Foundations") {
      await expect(control).toHaveCount(0);
      await expect(example.getByRole("heading", { level: 2 })).toHaveText([
        "Choosing a component",
        "Spacing",
        "Layout",
        "Borders",
        "Touch targets",
        "Typography",
        "Colors",
        "Corners",
        "Elevation",
        "Motion",
        "Interaction states",
        "Accessibility",
        "Icons",
      ]);
      await expect(example.getByText("Adjacent actions", { exact: false })).toBeVisible();
      await expect(example.getByText("Tonight", { exact: true })).toBeVisible();
      await expect(example.getByText(/text-title · Fraunces/)).toContainText(
        wall ? "61px" : "36px",
      );
      await expect(example.getByText(/text-body · Figtree/)).toContainText(wall ? "28px" : "16px");
      await expect(example.getByText(/text-label · Figtree 600/)).toContainText(
        wall ? "23px" : "14px",
      );
      await expect(example.getByText(/text-metadata · Figtree 400/)).toContainText(
        wall ? "20px" : "12px",
      );
      await expect(example.getByText(/Independent page regions/)).toContainText("48px");
      await example.getByRole("button", { name: "Show measurements" }).click();
      await expect(
        example.getByText(wall ? "56px square" : "44px square", { exact: true }),
      ).toBeVisible();
      const readings = example.locator("#layout .fd-readings");
      await expect(readings).toContainText(wall ? "Padding24px" : "Padding16px");
      await expect(readings).toContainText(wall ? "Button face56px" : "Button face36px");
      await example.getByRole("radio", { name: "Compact" }).click();
      await expect(readings).toContainText(wall ? "Padding24px" : "Padding12px");
      await expect(readings).toContainText(wall ? "Hit area56px square" : "Hit area44px square");
      await example.getByRole("button", { name: "Change dinner" }).click();
      await expect(example.getByText("Bean tacos")).toBeVisible();
      await example.getByRole("button", { name: "Hide measurements" }).click();
      const box = example.getByRole("checkbox");
      await box.scrollIntoViewIfNeeded();
      const bounds = await box.boundingBox();

      if (!bounds) throw new Error("Missing checkbox");
      await page.mouse.click(bounds.x - 3, bounds.y + bounds.height / 2);
      await expect(box).toBeChecked();
      await expect(
        example.getByText(wall ? /#f4efe4 · .*∶1 with surface/ : /#292921 · .*∶1 with surface/),
      ).toBeVisible();

      if (!wall) {
        await page.context().grantPermissions(["clipboard-write", "clipboard-read"]);
        await example.getByRole("button", { name: "Copy accent", exact: true }).click();
        await expect(example.getByText("Copied", { exact: true })).toBeVisible();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
          "--fd-orchard-accent",
        );
      }

      await example.getByRole("button", { name: "Open dialog" }).click();
      await example
        .getByRole("dialog")
        .getByRole("button", { name: "Close", exact: true })
        .last()
        .click();
      await expect(example.getByRole("dialog")).toHaveCount(0);
      await example.getByRole("button", { name: "Press me" }).click();
      await expect(example.getByText("Presses · 1")).toBeVisible();
      await expect(example.getByRole("button", { name: "Disabled", exact: true })).toHaveJSProperty(
        "disabled",
        true,
      );
      await expect(example.getByRole("button", { name: "Saving" })).toHaveAttribute(
        "aria-busy",
        "true",
      );
      await example.getByRole("link", { name: "Icons", exact: true }).click();
      await expect(example.getByRole("heading", { name: "Icons" })).toBeInViewport();
      await expect(example.getByText("calendar", { exact: true })).toBeVisible();
      const chooser = example.getByRole("table");

      for (const [guideId, name] of guides.slice(1)) {
        await expect(chooser.getByRole("link", { name, exact: true })).toHaveAttribute(
          "href",
          `./?path=/docs/${guideId}--guide`,
        );
      }
    } else if (title === "Textarea") {
      const selectPreset = async (label: string) => {
        await control.selectOption({ label });
        await page.waitForFunction(
          (name) =>
            window.__STORYBOOK_ADDONS_CHANNEL__?.last("storyArgsUpdated")?.[0].args.preset === name,
          label,
        );
      };

      await selectPreset("One row");
      const oneRow = example.getByRole("textbox", { name: "Cooking step" });
      await expect(oneRow).toBeVisible();
      const oneRowHeight = await oneRow.evaluate((node) => node.clientHeight);

      await selectPreset("Grown");
      const grown = example.getByRole("textbox", { name: "Add items" });
      await expect
        .poll(() => grown.evaluate((node) => node.clientHeight))
        .toBeGreaterThan(oneRowHeight);

      await selectPreset("Pasted list");
      const capped = example.getByRole("textbox", { name: "Pasted items" });

      await expect(capped).toBeVisible();
      await expect
        .poll(() => capped.evaluate((node) => node.scrollHeight - node.clientHeight))
        .toBeGreaterThan(0);

      await capped.click();
      await expect(capped).toBeFocused();
      await capped.press(process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End");
      await expect(capped).toHaveJSProperty("selectionEnd", (await capped.inputValue()).length);
      await expect.poll(() => capped.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    } else if (title === "Time Input") {
      await control.selectOption({ label: "Odd minute" });
      const trigger = example.getByRole("button", { name: /School bus/ });
      const popup = page.getByRole("dialog", { name: "School bus" });

      await trigger.press("Enter");
      const minute = popup.getByRole("radiogroup", { name: "Minute" });

      await expect(minute.getByRole("radio", { name: "42", exact: true })).toBeChecked();
      await minute.getByRole("radio", { name: "45", exact: true }).click();
      await expect(trigger).toHaveAccessibleName(/7:45 AM/);
      await page.keyboard.press("Escape");
      await expect(popup).toBeHidden();
      await expect(trigger).toBeFocused();
    } else if (title === "Wall Night Clock") {
      await control.selectOption({ label: "Several finished timers" });
      const wake = example.getByRole("button", { name: "Wake display" });
      const clock = example.getByRole("timer", { name: /Local time/ });
      await expect(clock).toBeVisible();
      await expect(example.getByText(/timers finished/)).toBeVisible();
      await wake.press("Enter");
      await expect(clock).toHaveCount(0);
      await example.getByRole("button", { name: "Show clock" }).click();
      await expect(wake).toBeVisible();
    } else if (title === "Up Next Card") {
      const details = example.getByRole("button", { name: "View event details" });
      await details.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Morning at the garden" });
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(details).toBeFocused();
      await control.selectOption({ label: "Under a minute" });
      await expect(example.getByText("In under a minute")).toBeVisible();
      await expect(example.getByRole("article")).toHaveCount(1);
    } else if (title === "Time Grid") {
      const week = example.getByRole("region", { name: "Calendar week", exact: true });
      await expect(week.locator('[data-part="day-header"]')).toHaveCount(wall ? 7 : 3);
      await week.getByRole("button", { name: "Chores" }).click();
      await expect(week.locator("..").getByRole("status", { name: "Last action" })).toHaveText(
        "Chores requested",
      );
      await control.selectOption({ label: "Spring forward" });

      const slot = example.getByRole("button", {
        name: "2:30 AM, Sunday, March 8, 2026",
        exact: true,
      });

      await slot.press("Enter");
      await expect(slot).toHaveAttribute("aria-pressed", "true");
      await expect(example.locator("output")).toHaveText("2026-03-08T10:00:00Z");
    } else if (title === "Read Outage Notice") {
      await expect(example.getByRole("heading", { name: "Connection lost" })).toBeVisible();
      await control.selectOption({ label: "Retry and recovery" });
      const retry = example.getByRole("button", { name: "Try again to refresh this page" });
      const status = example.getByRole("status");

      await expect(status).toContainText("Can’t reach the server.");
      await retry.press("Enter");
      await expect(status).toContainText("Couldn’t refresh.");
      await expect(retry).toBeFocused();
      await retry.press("Space");
      await expect(status).toBeEmpty();
      await expect(retry).toHaveCount(0);
      await expect(example.getByRole("heading", { name: "Tonight" })).toBeFocused();
      await expect(example.getByText("Vegetable soup")).toBeVisible();
    } else if (title === "Preparation Items") {
      await expect(example.getByRole("heading", { name: "Calendar inline" })).toBeVisible();
      await control.selectOption({ label: "Today dialog" });
      const trigger = example.getByRole("button", { name: /Prep: 1\/3 done/ });
      const dialog = page.getByRole("dialog", { name: "Departure preparation" });

      await trigger.press("Enter");
      await expect(dialog.getByText("Swim lesson")).toBeVisible();
      await dialog.getByRole("checkbox", { name: /Pack swim bag/ }).click();
      await expect(dialog.getByRole("checkbox", { name: /Pack swim bag/ })).toBeChecked();
      await dialog.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toBeHidden();
      await expect(example.getByRole("button", { name: /Prep: 2\/3 done/ })).toBeFocused();
    } else if (title === "Month Grid") {
      await expect(example.getByRole("grid").nth(1)).toBeVisible();
      await control.selectOption({ label: "Busy overflow" });
      const grid = example.getByRole("grid", { name: "April 2026" });

      const day = grid.getByRole("button", { name: "Wednesday, April 8, 2026, 4 events" });

      await expect(grid.getByRole("button", { name: /2 more events/ })).toBeHidden();
      await expect(day.getByText("4", { exact: true })).toBeVisible();
      await day.click();
      await expect(grid.getByRole("gridcell", { selected: true })).toContainText("8");
      await expect(day.getByText("8", { exact: true })).toHaveCSS("box-shadow", "none");
    } else if (title === "Mini Month") {
      await expect(example.getByRole("grid").nth(1)).toBeVisible();
      await control.selectOption({ label: "Scheduled days" });
      await expect(example.getByRole("grid")).toHaveCount(1);
      await example.getByRole("button", { name: "Next month" }).click();
      const busyDay = example.getByRole("button", { name: "Wednesday, December 2, 2026" });

      await expect(busyDay).toHaveAccessibleDescription("Has events");
      await busyDay.click();
      await expect(example.getByRole("gridcell", { selected: true })).toContainText("2");
    } else if (title === "Member Picker") {
      const first = example.getByRole("radiogroup", { name: "Everyone filter" });
      const selected = example.getByRole("radiogroup", { name: "Selected member filter" });

      await first.getByRole("radio", { name: "Ari Soto" }).click();
      await expect(first.getByRole("radio", { name: "Ari Soto" })).toBeChecked();
      await expect(selected.getByRole("radio", { name: "Sam Okafor" })).toBeChecked();
      await expect
        .poll(() => example.evaluate((node) => node.scrollWidth - node.clientWidth))
        .toBe(0);

      await control.selectOption({ label: "Missing selection" });
      const group = example.getByRole("radiogroup", { name: "Filter by person" });
      const everyone = group.getByRole("radio", { name: "Everyone" });
      await expect(everyone).toBeVisible();
      await expect(group.getByRole("radio", { checked: true })).toHaveCount(0);
      await everyone.click();
      await expect(everyone).toBeChecked();
      await control.selectOption({ label: "Selected member" });
      await expect(group.getByRole("radio", { name: "Sam Okafor" })).toBeChecked();
    } else if (title === "First Run") {
      const card = example.getByRole("region", { name: "Who lives here?" });
      const link = card.getByRole("link", { name: "Add household members" });

      const rightInset = async () => {
        const bounds = await card.boundingBox();
        const target = await link.boundingBox();

        if (!bounds || !target) throw new Error("Missing First Run card or action");

        return bounds.x + bounds.width - target.x - target.width;
      };

      await expect(link).toHaveAttribute("href", "/settings");
      expect(await rightInset()).toBeCloseTo(wall ? 25 : 17, 0);
      const primary = await link.evaluate((node) => getComputedStyle(node).backgroundColor);
      await control.selectOption({ label: "Alongside tasks" });
      await expect(link).not.toHaveCSS("background-color", primary);
      expect(await rightInset()).toBeCloseTo(wall ? 25 : 17, 0);
      await expect(link).toHaveAttribute("href", "/settings");
      await control.selectOption({ label: "Empty household" });
      await expect(link).toHaveCSS("background-color", primary);
    } else if (title === "Event Card") {
      const events = example.getByRole("article");

      await expect(example.getByText("Unowned", { exact: true })).toBeVisible();
      await expect(example.getByText("Owner unknown", { exact: true })).toBeVisible();
      await control.selectOption({ label: "Clock change" });
      await expect(events).toHaveCount(1);
      await expect(events).toContainText(/1:30\s*AM\s+GMT-7.*1:30\s*AM\s+GMT-8/u);
      await expect(events).not.toContainText("Cedar Library");
    } else if (title === "Discard Question") {
      await control.selectOption({ label: "Save unconfirmed" });
      const open = example.getByRole("button", { name: "Review unconfirmed save" });
      const name = page.getByRole("textbox", { name: "List name" });
      const question = page.getByRole("alertdialog", { name: "Close without retrying?" });
      const keep = question.getByRole("button", { name: "Keep editing" });

      await open.press("Enter");
      await name.press("Escape");
      await expect(keep).toBeFocused();
      await expect(question).toContainText("Your changes may already be saved.");
      await keep.press("Enter");
      await expect(name).toBeFocused();
      await expect(name).toHaveValue("Saturday errands");
      await name.press("Escape");
      await expect(question.getByRole("button")).toHaveText(["Close anyway", "Keep editing"]);
      await question.getByRole("button", { name: "Close anyway" }).click();
      await expect(open).toBeFocused();
    } else if (title === "Date Navigator") {
      await expect(example.getByRole("heading", { name: "December 7–13, 2026" })).toBeVisible();
      await control.selectOption({ label: "Calendar · month" });
      const jump = example.getByRole("button", { name: "Jump to date" });
      const picker = page.getByRole("dialog", { name: "Jump to date" });

      await jump.click();
      await picker.getByRole("button", { name: "January 2027" }).click();
      await expect(picker).toBeHidden();
      await expect(jump).toBeFocused();
      await expect(example.getByRole("heading", { name: "January 2027" })).toBeVisible();
      await expect(example.getByRole("button", { name: "Next month" })).toBeDisabled();
      await example.getByRole("button", { name: "Today" }).click();
      await expect(example.getByRole("heading", { name: "December 2026" })).toBeVisible();
    } else if (title === "Dashboard Grid") {
      await control.selectOption({ label: "Single column" });
      const toggle = example.getByRole("switch", { name: "Show meal plan" });
      const dinner = example.getByRole("region", { name: "Dinner" });
      const calendar = example.getByRole("region", { name: "Today’s calendar" });
      const departure = example.getByRole("region", { name: "Before you leave" });

      await expect(dinner).toBeVisible();
      await toggle.press("Space");
      await expect(dinner).toHaveCount(0);
      await expect(toggle).toBeFocused();
      await expect
        .poll(async () => {
          const above = await calendar.boundingBox();
          const below = await departure.boundingBox();

          return above && below && Math.round(below.y - above.y - above.height);
        })
        .toBe(16);
      await toggle.press("Space");
      await expect(dinner).toBeVisible();
    } else if (title === "Chore Progress Card") {
      const mixed = example.getByRole("region", { name: "Mixed chores" });
      const heading = await mixed.getByRole("heading", { name: "Chores" }).boundingBox();
      const bar = await mixed.getByRole("progressbar", { includeHidden: true }).boundingBox();

      if (!heading || !bar) throw new Error("Missing chore heading or progress bar");

      if (wall) expect(bar.x).toBeGreaterThan(heading.x + heading.width);
      else expect(bar.y).toBeGreaterThanOrEqual(heading.y + heading.height);

      await expect(example.getByText("No chores to show.")).toBeVisible();
      await control.selectOption({ label: "Read-only with feedback" });
      const retry = example.getByRole("button", { name: "Retry chores" });
      const chore = example.getByRole("checkbox").first();

      await expect(chore).toBeDisabled();
      await retry.click();
      await expect(example.getByRole("alert")).toHaveCount(0);
      await expect(chore).toBeEnabled();
      await chore.press("Space");
      await expect(example.getByRole("status")).toHaveText("0 of 2 done");
    } else if (title === "Calendar Pager") {
      const months = example.getByRole("region", { name: "Months", exact: true });
      const rtl = example.getByRole("region", { name: "Right to left" });
      await months.press("PageDown");
      await expect(months.getByRole("heading", { name: "January 2027" })).toBeVisible();
      await expect(rtl.getByRole("heading", { name: "December 2026" })).toBeVisible();
      await control.selectOption({ label: "Right to left" });
      const pager = example.getByRole("region", { name: "Household calendar" });

      await pager.press("Alt+ArrowLeft");
      await expect(pager.getByRole("status")).toHaveText("January 2027");
      await expect(pager).toBeFocused();
    } else if (title === "Calendar Details") {
      await expect(example.getByRole("button", { name: "Wednesday schedule" })).toBeVisible();
      await control.selectOption({ label: "Populated day" });
      const schedule = example.getByRole("button", { name: "Sunday schedule" });

      await schedule.press("Enter");
      const day = page.getByRole("dialog", { name: /Schedule for Sunday/ });

      await expect(day.getByRole("heading")).toBeFocused();
      await day.getByRole("button", { name: "Pottery workshop" }).press("Enter");
      const event = page.getByRole("dialog", { name: "Pottery workshop" });

      await expect(event.getByText("Community arts center")).toBeVisible();
      await expect(event.getByRole("button", { name: "Close" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(event).toBeHidden();
      await expect(schedule).toBeFocused();
    } else if (title === "Agenda") {
      const timetable = example.getByRole("region", { name: "Timetable" });
      const standard = example.getByRole("region", { name: "Standard list" });
      const event = { name: /Pottery workshop/ };

      await timetable.getByRole("button", event).click();
      await expect(timetable.getByRole("button", event)).toHaveAttribute("aria-pressed", "true");
      await expect(standard.getByRole("button", event)).toHaveAttribute("aria-pressed", "false");
      await control.selectOption({ label: "Embedded" });
      await expect(example.getByRole("heading", { name: "On the calendar" })).toBeVisible();
      const embedded = example.getByRole("region", { name: "Agenda" });

      await expect(embedded).toHaveCSS("padding-inline-start", "0px");
      await expect(embedded).toHaveCSS("border-top-width", "0px");
      await expect(embedded.getByRole("button", { name: /Sunday, .*Today/ })).toBeVisible();
      await expect(embedded.getByText("Today", { exact: true })).toHaveCount(0);
      await control.selectOption({ label: "Two-day timetable" });
      await expect(example.getByRole("button", event)).toHaveAttribute("aria-pressed", "false");
      await expect(example.getByRole("button", { name: /Overnight train/ })).toHaveCount(2);
      await control.selectOption({ label: "Empty" });
      await expect(example.getByRole("region", { name: "Agenda" })).toHaveText(
        "No events scheduled.",
      );
      await expect(example.getByRole("button")).toHaveCount(0);
    } else if (preset !== undefined) {
      await control.selectOption({ label: preset });
      await expect(example.getByText(result, { exact: true })).toBeVisible();
    } else if (title === "Color Picker") {
      await control.selectOption({ label: "Custom color" });
      await expect(example.getByRole("radiogroup")).toHaveCount(1);
      const custom = example.getByRole("radio", { name: "Custom color" });

      await expect(custom).toBeChecked();
      await custom.press("ArrowRight");
      await expect(example.getByRole("radio", { name: "Forest" })).toBeChecked();
      await expect(custom).toHaveCount(0);
    } else if (title === "Confirm Dialog") {
      const list = example.getByRole("list", { name: "Recipes to remove" });

      await list.getByRole("button", { name: "Remove Tacos" }).press("Enter");
      const removal = page.getByRole("alertdialog", { name: "Remove Tacos?" });

      await expect(removal.getByRole("button")).toHaveText(["Remove recipe", "Cancel"]);
      await expect(removal.getByRole("button", { name: "Cancel" })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(removal.getByRole("button", { name: "Remove recipe" })).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(removal).toBeHidden();
      await expect(list.getByRole("button", { name: "Remove Tacos" })).toHaveCount(0);
      await expect(list).toBeFocused();
      await expect(list).toHaveCSS("outline-style", "solid");
      await page.keyboard.press("Tab");
      await expect(list.getByRole("button", { name: "Remove Mushroom risotto" })).toBeFocused();
      await expect(list).not.toHaveAttribute("tabindex");

      await control.selectOption({ label: "Danger action" });
      await expect(example.getByRole("button")).toHaveCount(1);
      const trigger = example.getByRole("button", { name: "Delete recipe" });
      const question = page.getByRole("alertdialog", { name: "Delete this recipe?" });

      await trigger.press("Enter");
      await expect(question.getByRole("button", { name: "Cancel" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(question).toBeHidden();
      await expect(trigger).toBeFocused();
      await expect(example.getByRole("status")).toHaveText("Confirmed: 0, cancelled: 1");
    } else if (title === "Date Input") {
      await expect(example.getByRole("textbox", { name: "Visit date" })).toBeVisible();
      await control.selectOption({ label: "Six-week month" });
      await expect(example.getByRole("textbox")).toHaveValue("08/15/2026");
      const trigger = example.getByRole("button", { name: "Choose date for Camp date" });
      const popup = page.getByRole("dialog", { name: "Camp date" });

      await trigger.press("Enter");
      await expect(popup.getByRole("button", { name: /August 15, 2026/ })).toBeFocused();
      const height = await popup.evaluate((node) => node.clientHeight);
      const next = popup.getByRole("button", { name: "Next month" });
      await popup.getByRole("button", { name: "Previous month" }).press("Enter");
      await expect(popup.getByRole("grid", { name: "July 2026" })).toBeVisible();
      await expect(popup).toHaveJSProperty("clientHeight", height);
      await next.press("Enter");
      await expect(popup.getByRole("grid", { name: "August 2026" })).toBeVisible();
      await next.press("Enter");
      await expect(popup.getByRole("grid", { name: "September 2026" })).toBeVisible();
      await expect(popup).toHaveJSProperty("clientHeight", height);
      const day = popup.getByRole("button", { name: /September 8, 2026/ });

      if (wall) await expect(day).toHaveCSS("width", "56px");
      await day.click();
      await expect(example.getByRole("textbox")).toHaveValue("09/08/2026");
      await expect(trigger).toBeFocused();
    } else if (title === "Empty State") {
      const clear = example.getByRole("button", { name: "Clear search" });

      await clear.press("Enter");
      await expect(example.getByRole("status")).toHaveText("Presses: 1");
      await control.selectOption({ label: "Title only" });
      await expect(example.getByText("No reminders due")).toBeVisible();
      await expect(example.getByRole("button")).toHaveCount(0);
    } else if (title === "Field") {
      await expect(example.getByRole("textbox", { name: "Cooking notes Optional" })).toBeVisible();
      await control.selectOption({ label: "Hint and error" });
      const dinner = example.getByRole("textbox", { name: "Dinner name" });

      await expect(dinner).toHaveAccessibleDescription(/Shown on the wall.*Give the dinner a name/);
      await expect(dinner).toHaveAttribute("aria-invalid", "true");
      await example.getByText("Dinner name", { exact: true }).click();
      await expect(dinner).toBeFocused();
      await control.selectOption({ label: "Switch" });
      const reminder = example.getByRole("switch", { name: "Remind me" });

      await expect(reminder).toBeChecked();
      await example.getByText("Remind me", { exact: true }).click();
      await expect(reminder).not.toBeChecked();
    } else if (title === "Grid") {
      await expect(example.getByRole("heading", { level: 2 })).toHaveText([
        "Minimum column width",
        "Gap scale",
        "Content and direction",
      ]);
      await control.selectOption({ label: "One item" });
      await expect(example.getByText("Tonight · Vegetable curry")).toBeVisible();
      await control.selectOption({ label: "Long content" });
      await expect(example.getByText("Pasta primavera")).toBeVisible();
    } else if (title === "Heading") {
      const dinners = example.getByRole("heading", { name: "This week’s dinners" });

      await expect(dinners).toHaveCount(2);

      const sizes = await dinners.evaluateAll((nodes) =>
        nodes.map((node) => getComputedStyle(node).fontSize),
      );

      expect(sizes).toEqual(wall ? ["36px", "43px"] : ["20px", "24px"]);

      const heading = example.getByRole("heading", { name: "Groceries", exact: true });

      await example.getByRole("link", { name: "Jump to Groceries" }).press("Enter");
      await expect(heading).toBeFocused();
      await expect(heading).toHaveAttribute("tabindex", "-1");
      await expect(heading).toHaveCSS("outline-style", "solid");
      await control.selectOption({ label: "Long wrapping" });
      await expect(example.getByRole("heading", { level: 2 })).toBeVisible();
    } else if (title === "Input") {
      await control.selectOption({ label: "Search" });
      const search = example.getByRole("searchbox", { name: "Search recipes" });
      const clear = example.getByRole("button", { name: "Clear search" });

      await expect(clear).toHaveCount(0);
      await search.fill("tacos");
      await expect(search).toHaveValue("tacos");
      await clear.click();
      await expect(search).toBeFocused();
      await expect(search).toHaveValue("");
      await expect(clear).toHaveCount(0);
      await control.selectOption({ label: "Read only" });
      const link = example.getByRole("textbox", { name: "Recipe link" });

      await expect(link).toHaveValue("https://example.com/tacos");
      await expect(link).toBeEnabled();
      await expect(link).not.toBeEditable();
    } else if (title === "List Row") {
      await control.selectOption({ label: "Wide trailing content" });
      const status = example.getByRole("status");
      const badge = example.getByText("Waiting for a grown-up to check it");

      await badge.evaluate((node) => node.scrollIntoView({ block: "center" }));
      const bounds = await badge.boundingBox();

      if (!bounds) throw new Error("The row badge is missing");
      await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      await expect(status).toHaveText("Sent: open bins");
      const move = example.getByRole("button", { name: "Move to tomorrow evening" });
      const row = example.getByRole("listitem").filter({ hasText: "Water the plants" });
      const actionBounds = await move.boundingBox();
      const rowBounds = await row.boundingBox();

      if (!actionBounds || !rowBounds) throw new Error("The move action or its row is missing");
      expect(actionBounds.x).toBeCloseTo(rowBounds.x);
      await move.click();
      await expect(status).toHaveText("Sent: open bins, move plants");
    } else if (title === "Page") {
      await expect(example.getByText("Reading width", { exact: true })).toBeVisible();
      await control.selectOption({ label: "Reading width" });
      const pageTitle = example.getByRole("heading", { level: 1 });

      await expect(pageTitle).toHaveText("Meals");
      const header = example.locator("header");
      const frame = example.getByRole("article");

      expect(await header.evaluate((node) => node.getBoundingClientRect().top)).toBe(
        await frame.evaluate((node) => node.getBoundingClientRect().top),
      );
      await example.getByRole("button", { name: "Add dinner" }).click();
      await expect(example.getByRole("status")).toHaveText("Last action: Add dinner");
      await control.selectOption({ label: "Wide schedule" });
      const schedule = example.getByRole("region", { name: "Meals by day" });

      await expect(schedule).toBeVisible();
      const left = await pageTitle.evaluate((node) => node.getBoundingClientRect().left);

      await schedule.scrollIntoViewIfNeeded();
      await schedule.focus();
      await expect(schedule).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect.poll(() => schedule.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
      expect(await pageTitle.evaluate((node) => node.getBoundingClientRect().left)).toBe(left);
    } else if (title === "Page Header") {
      await expect(example.getByRole("heading", { name: "Two actions" })).toBeVisible();
      await control.selectOption({ label: "Two actions" });
      await expect(example.getByRole("heading", { name: "Meals", level: 1 })).toBeVisible();
      await example.getByRole("button", { name: "Add dinner" }).click();
      await expect(example.getByRole("status")).toHaveText("Last pressed: Add dinner");
      await control.selectOption({ label: "Focusable" });
      const heading = example.getByRole("heading", { name: "Meals", level: 1 });

      await expect(heading).toHaveAttribute("tabindex", "-1");
      await heading.focus();
      await expect(heading).toBeFocused();
    } else if (title === "Number Input") {
      await expect(example.getByRole("heading", { name: "Five-second steps" })).toBeVisible();
      await control.selectOption({ label: "Five-second steps" });
      const seconds = example.getByRole("textbox", { name: "Screensaver seconds" });

      await expect(seconds).toHaveValue("30");
      await example.getByRole("button", { name: "Increase Screensaver seconds" }).click();
      await expect(seconds).toHaveValue("35");
      await seconds.press("End");
      await expect(seconds).toHaveValue("600");
      await expect(
        example.getByRole("button", { name: "Increase Screensaver seconds" }),
      ).toBeDisabled();
    } else if (title === "Radio Cards") {
      await expect(example.getByRole("radiogroup", { name: "Chore schedule" })).toBeVisible();
      await control.selectOption({ label: "Playground" });
      const group = example.getByRole("radiogroup", { name: "Who completes it" });
      const anyone = group.getByRole("radio", { name: "Anyone" });
      const everyone = group.getByRole("radio", { name: "Everyone" });

      await expect(anyone).toBeChecked();
      await anyone.press("ArrowRight");
      await expect(everyone).toBeFocused();
      await expect(everyone).toBeChecked();
      await expect(everyone).toHaveAccessibleDescription("Each person ticks it off");

      const rows = await group
        .getByRole("radio")
        .evaluateAll(
          (cards) => new Set(cards.map((card) => card.getBoundingClientRect().top)).size,
        );

      expect(rows).toBe(wall ? 1 : 3);
    } else if (title === "Section") {
      await expect(example.getByRole("region", { name: "Leftovers" })).toBeVisible();
      const completed = example.getByRole("button", { name: "Completed chores" });
      await completed.press("Enter");
      await expect(
        example.getByRole("region", { name: "Chores", exact: true }).getByText("Water the herbs"),
      ).toBeVisible();
      await expect(example.getByRole("button", { name: "المهام المكتملة" })).toHaveAttribute(
        "aria-expanded",
        "false",
      );
      await completed.press("Space");
      await expect(completed).toBeFocused();
      await control.selectOption({ label: "Long title" });
      const heading = example.getByRole("heading", { name: /Chores for the long holiday/ });
      const add = example.getByRole("button", { name: "Add chore" });

      await expect(add).toBeVisible();
      const titleBox = await heading.boundingBox();
      const actionBox = await add.boundingBox();

      if (!titleBox || !actionBox) throw new Error("Missing section heading or action");
      expect(actionBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
      await control.selectOption({ label: "Playground" });
      const recipes = example.getByRole("region", { name: "Recipes", exact: true });

      await expect(recipes.getByRole("heading", { level: 2, name: "Recipes" })).toBeVisible();
      await expect(recipes.getByText("24 saved")).toBeVisible();
      await recipes.getByRole("button", { name: "Add recipe" }).click();
      await expect(example.getByRole("status")).toHaveText("Presses: 1");
    } else if (title === "Row") {
      const remove = example.getByRole("button", { name: "Remove from this week" });

      await expect(remove).toBeVisible();

      const wrapped = await remove.evaluate((button) => {
        const label = button.previousElementSibling;

        return (
          label !== null &&
          button.getBoundingClientRect().top >= label.getBoundingClientRect().bottom
        );
      });

      expect(wrapped).toBe(true);
      await control.selectOption({ label: "Playground" });
      const edit = example.getByRole("button", { name: "Edit", exact: true });

      await expect(example.getByText("Sheet-pan chicken and greens")).toBeVisible();
      await edit.click();
      await expect(example.getByRole("status")).toHaveText("Presses: 1");

      await control.selectOption({ label: "Grouped controls" });
      const calendar = example.getByRole("group", { name: "Calendar view" });

      await calendar.getByRole("button", { name: "Today" }).click();
      await calendar.getByRole("radio", { name: "Week" }).press("ArrowRight");
      await expect(example.getByRole("status")).toHaveText("Pressed: Today. View: Month.");
      await calendar.getByRole("button", { name: "Add event" }).click();
      await expect(example.getByRole("status")).toHaveText("Pressed: Add event. View: Month.");
    } else if (title === "Progress") {
      const goal = example.getByRole("progressbar", { name: "Stars toward the zoo trip" });
      await expect(goal).toHaveAttribute("aria-valuetext", "4 of 10");
      await example.getByRole("button", { name: "Add stars" }).click();
      await expect(goal).toHaveAttribute("aria-valuetext", "6 of 10");
      await expect(goal).toHaveAttribute("aria-valuenow", "6");

      const bounds = (captions: Element[]) =>
        captions.map((caption) => {
          const { top, bottom } = caption.getBoundingClientRect();

          return { top, bottom };
        });

      const long = example.getByRole("progressbar", { name: /^Stars Alexandria/ });

      const [label, value] = await long
        .getByText(/^Stars Alexandria|^1,250 of 2,000 stars$/)
        .evaluateAll(bounds);

      if (!label || !value) throw new Error("Missing long progress captions");
      expect(value.top).toBeGreaterThanOrEqual(label.bottom);

      await control.selectOption({ label: "Playground" });
      const short = example.getByRole("progressbar", { name: "Chores done" });
      await expect(short).toHaveAttribute("aria-valuetext", "3 of 5");

      const [chores, count] = await short.getByText(/^(Chores done|3 of 5)$/).evaluateAll(bounds);

      if (!chores || !count) throw new Error("Missing short progress captions");
      expect(count.top).toBeCloseTo(chores.top, 0);
    } else if (title === "Popover") {
      await expect(example.getByText("Inside a dialog", { exact: true })).toBeVisible();
      await expect(example.getByText("Inside a sheet", { exact: true })).toHaveCount(0);
      await control.selectOption({ label: "Checkboxes" });
      const trigger = example.getByRole("button", { name: "Who’s shown" });
      const panel = page.getByRole("dialog", { name: "Who’s shown" });
      const kit = panel.getByRole("checkbox", { name: "Kit" });

      await trigger.press("Enter");
      await expect(kit).toBeChecked();
      await kit.click();
      await expect(kit).not.toBeChecked();
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      await expect(trigger).toBeFocused();
      await trigger.click();
      await expect(kit).not.toBeChecked();
      await trigger.click();
      await expect(panel).toBeHidden();
    } else if (title === "Menu") {
      await expect(example.getByRole("heading", { name: "In context" })).toBeVisible();
      await control.selectOption({ label: "Current choice" });
      const trigger = example.getByRole("button", { name: "More for Tasks" });
      const choice = page.getByRole("menuitemradio", { name: "By time of day" });

      await trigger.press("ArrowDown");
      await expect(choice).toHaveAttribute("aria-checked", "false");
      await choice.click();
      await expect(example.getByRole("status")).toHaveText("Sent: By time of day, closed");
      await trigger.click();
      await expect(choice).toHaveAttribute("aria-checked", "true");
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();

      if (wall) {
        await control.selectOption({ label: "Actions and choices" });
        await example.getByRole("button", { name: "More for Board" }).click();
        const menu = page.getByRole("menu");
        const longLabel = menu.getByText(/^Everything/);

        await expect(longLabel).toBeVisible();

        const lines = await longLabel.evaluate((node) =>
          Math.round(
            node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight),
          ),
        );

        expect(lines).toBeLessThanOrEqual(2);
        const selected = menu.getByRole("menuitemradio", { checked: true });

        const gap = await selected.evaluate((node) => {
          const check = node.querySelector("svg")!.getBoundingClientRect();
          const label = node.querySelector("[dir=auto]")!.getBoundingClientRect();

          return label.left - check.right;
        });

        expect(gap).toBeCloseTo(12, 0);
        await page.keyboard.press("Escape");
      }
    } else if (title === "Icon") {
      await expect(example.getByText("calendar", { exact: true })).toBeVisible();
      await expect(example.getByText("shopping-cart", { exact: true })).toBeVisible();
      await control.selectOption({ label: "Decorative with text" });
      await expect(example.getByText("Family calendar")).toBeVisible();
      await expect(example.getByRole("img")).toHaveCount(0);

      await control.selectOption({ label: "Standalone labelled" });
      await expect(example.getByRole("img", { name: "Warning" })).toBeVisible();

      await control.selectOption({ label: "Control size" });
      const glyph = example.getByRole("img");
      await expect(glyph).toHaveCSS("width", wall ? "28px" : "20px");
      await expect(glyph).toHaveCSS("height", wall ? "28px" : "20px");
    } else if (title === "Hidden Text") {
      const add = example.getByRole("button", { name: "Add milk" });
      const status = example.getByRole("status");

      await expect(status).toHaveText("");
      await add.press("Enter");
      await expect(status).toHaveText("Added milk. 1 on the list.");
      await add.press("Space");
      await expect(add).toBeFocused();
      await expect(status).toHaveText("Added milk. 2 on the list.");
      const snapshot = await example.ariaSnapshot();
      expect(snapshot.match(/Added milk\./gu)).toHaveLength(1);
      expect(snapshot.match(/Tonight’s dinner/gu)).toHaveLength(1);
      await control.selectOption({ label: "Inline context" });
      await expect(example.getByRole("status")).toHaveCount(0);
      await expect(example.getByText("Duration 30 min", { exact: true })).toBeVisible();
      expect((await example.ariaSnapshot()).match(/Duration 30 min/gu)).toHaveLength(1);
    } else if (title === "Dialog") {
      await expect(example.getByRole("button", { name: "Rename list" })).toBeVisible();
      await control.selectOption({ label: "Nested dialog" });
      await expect(example.getByRole("button")).toHaveCount(1);
      const trigger = example.getByRole("button", { name: "Edit dinner" });
      const editor = page.getByRole("dialog", { name: "Edit dinner" });
      const dinner = editor.getByRole("textbox", { name: "Dinner name" });
      const add = editor.getByRole("button", { name: "Add recipe" });

      await trigger.press("Enter");
      await expect(dinner).toBeFocused();
      await dinner.fill("Vegetable tacos");
      await add.press("Enter");
      const recipe = page.getByRole("dialog", { name: "Add recipe" });

      await expect(recipe.getByRole("textbox", { name: "Recipe name" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(recipe).toBeHidden();
      await expect(add).toBeFocused();
      await expect(dinner).toHaveValue("Vegetable tacos");
      await page.mouse.click(4, 4);
      await expect(editor).toBeHidden();
      await expect(trigger).toBeFocused();
      await expect(example.getByRole("status")).toHaveText("Saved: 0, recipes: 0");
    } else if (title === "Card") {
      await example
        .getByRole("region", { name: "Tonight", exact: true })
        .getByRole("button", { name: "Edit", exact: true })
        .click();
      await expect(example.getByRole("status")).toHaveText("Presses: 1");
      await example
        .getByRole("region", { name: "Tomorrow", exact: true })
        .getByRole("button", { name: "Edit chores" })
        .click();
      await expect(example.getByRole("status")).toHaveText("Presses: 2");

      const focusCard = example.getByRole("region", { name: "Before school" });
      const heading = focusCard.getByRole("heading", { name: "Before school" });

      await focusCard.getByRole("button", { name: "Focus title" }).press("Enter");
      await expect(heading).toBeFocused();
      await expect(heading).toHaveAttribute("tabindex", "-1");
      await expect(heading).toHaveCSS("outline-style", "solid");

      await control.selectOption({ label: "Wide action" });
      await expect(
        example.getByRole("button", { name: "Add something to tonight’s list" }),
      ).toBeVisible();
      await expect(example.getByRole("status")).toHaveText("Presses: 0");
    } else if (title === "Segmented Control") {
      const calendar = example.getByRole("radiogroup", { name: "Calendar view", exact: true });

      await expect(calendar.getByRole("radio", { name: "Week" })).toBeChecked();
      await calendar.getByRole("radio", { name: "Day" }).click();
      await expect(calendar.getByRole("radio", { name: "Day" })).toBeChecked();

      await control.selectOption({ label: "Narrow" });
      await expect(example.getByRole("radio")).toHaveCount(5);
      await example.getByRole("radio", { name: "Week" }).press("ArrowRight");
      await expect(example.getByRole("radio", { name: "Month" })).toBeChecked();

      await control.selectOption({ label: "With tabs" });
      const groceries = example.getByRole("tab", { name: "Groceries" });
      const errands = example.getByRole("tab", { name: "Errands" });
      const list = example.getByRole("radio", { name: "List" });
      const byAisle = example.getByRole("radio", { name: "By aisle" });
      const items = example.getByRole("listitem");

      await expect(items).toHaveText(["Milk", "Apples", "Yogurt", "Carrots"]);

      const inset = await list.evaluate((button) => {
        const target = button.getBoundingClientRect();
        const highlight = button.firstElementChild?.getBoundingClientRect();

        if (!highlight) throw new Error("Missing selection highlight");

        return [target.height, highlight.top - target.top, target.bottom - highlight.bottom];
      });

      expect(inset).toEqual([wall ? 56 : 44, 4, 4]);

      await list.press("ArrowRight");
      await expect(byAisle).toBeChecked();
      await expect(items).toHaveText(["Milk", "Yogurt", "Apples", "Carrots"]);
      await groceries.press("ArrowRight");
      await expect(errands).toBeFocused();
      await expect(groceries).toHaveAttribute("aria-selected", "true");
      await errands.press("Enter");
      await expect(items).toHaveText(["Return library books", "Pick up dry cleaning"]);
      await expect(byAisle).toBeHidden();
      await groceries.click();
      await expect(byAisle).toBeChecked();
    } else if (title === "Select") {
      await expect(example.getByRole("combobox", { name: "Repeat" }).first()).toBeVisible();
      await control.selectOption({ label: "Reward details" });
      const goal = example.getByRole("combobox", { name: "Goal" });
      const list = page.getByRole("listbox", { name: "Goal" });
      const film = list.getByRole("option", { name: "Film night" });

      await expect(goal).toHaveText("Choose a reward");
      await goal.click();
      await expect(film).toHaveAccessibleDescription("12 stars");
      await expect(list.getByRole("option", { name: "Bake a cake" })).toBeDisabled();
      await film.click();
      await expect(goal).toHaveText("Film night");
      await goal.press("Enter");
      await expect(film).toHaveAttribute("aria-selected", "true");
      await page.keyboard.press("Escape");
      await expect(goal).toBeFocused();

      await control.selectOption({ label: "Long labels" });
      const turns = example.getByRole("combobox", { name: "How turns work" });
      const value = turns.getByText(/^Take turns,/);

      await expect(value).toBeVisible();
      expect(
        await value.evaluate((node) => node.scrollWidth - node.clientWidth),
      ).toBeLessThanOrEqual(1);
      await turns.click();
      const choices = page.getByRole("listbox", { name: "How turns work" });
      await expect(choices).toBeInViewport({ ratio: 1 });

      if (wall) {
        const field = await turns.boundingBox();
        const popup = await choices.boundingBox();

        if (!field || !popup) throw new Error("Missing Select field or popup");
        expect(popup.width).toBeGreaterThan(field.width);
      }

      await choices.getByRole("option", { name: "Anyone" }).click();
      await expect(turns).toHaveText("Anyone");

      if (!wall) {
        await control.selectOption({ label: "Screen edges" });
        const top = example.getByRole("combobox", { name: "Top start" });
        const bottom = example.getByRole("combobox", { name: "Bottom start" });

        await expect(top).toBeVisible();
        await expect(bottom).toBeVisible();
        const upper = await top.boundingBox();
        const lower = await bottom.boundingBox();

        if (!upper || !lower) throw new Error("Missing corner controls");
        expect(upper.y + upper.height).toBeLessThan(lower.y);
      }
    } else if (title === "Separator") {
      await expect(example.getByText("or", { exact: true })).toBeVisible();
      await control.selectOption({ label: "Between buttons" });
      const divider = example.getByRole("separator");

      await expect(divider).toHaveAttribute("aria-orientation", "vertical");
      await control.selectOption({ label: "With a label" });
      await expect(example.getByText("or", { exact: true })).toBeVisible();
      await expect(divider).toHaveCount(0);
    } else if (title === "Skeleton") {
      await expect(example.getByRole("heading", { name: "Shapes" })).toBeVisible();
      await control.selectOption({ label: "Swap to loaded text" });
      const status = example.getByRole("status");

      await expect(status).toHaveText("Loading announcements");
      await example.getByRole("button", { name: "Finish loading" }).click();
      await expect(status).toHaveCount(0);
      await expect(example.getByText("Bins go out tonight.")).toBeVisible();
      await example.getByRole("button", { name: "Load again" }).click();
      await expect(status).toHaveText("Loading announcements");
      await control.selectOption({ label: "Swap to loaded rows" });
      await expect(status).toHaveText("Loading chores");
      const rows = example.getByTestId("swap-rows");
      const height = await rows.evaluate((node) => node.clientHeight);
      await example.getByRole("button", { name: "Finish loading" }).click();
      await expect(rows.getByText("Pack school bag")).toBeVisible();
      await expect(rows).toHaveJSProperty("clientHeight", height);
    } else if (title === "Stack") {
      await expect(example.getByRole("heading", { name: "Gap scale" })).toBeVisible();
      await expect(example.getByRole("list", { name: "Errands" })).toBeVisible();
      await control.selectOption({ label: "Form" });
      const form = example.getByRole("form", { name: "New errand" });

      await expect(form).toHaveCSS("row-gap", "12px");
      await form.getByRole("button", { name: "Save errands" }).click();
      await expect(example.getByRole("status")).toHaveText("Saved: 1");
    } else if (title === "Switch") {
      const bins = example.getByRole("switch", { name: "Bin night" });

      await expect(bins).not.toBeChecked();
      await example.getByText("Bin night", { exact: true }).click();
      await expect(bins).toBeChecked();
      await control.selectOption({ label: "Refused update" });
      const setting = example.getByRole("switch", { name: "Remind me" });

      await expect(setting).toHaveAccessibleDescription("Only a parent can change this");
      await setting.press("Space");
      await expect(example.getByRole("status")).toHaveText("Off. Presses: 1");
      await expect(setting).not.toBeChecked();
    } else if (title === "Tabs") {
      await expect(example.getByRole("heading", { name: "Core states" })).toBeVisible();
      await control.selectOption({ label: "Disabled tab" });
      const board = example.getByRole("tab", { name: "Board" });
      const routine = example.getByRole("tab", { name: "My routine" });

      await board.press("ArrowRight");
      await expect(routine).toBeFocused();
      await expect(example.getByRole("tabpanel", { name: "Board" })).toBeVisible();
      await routine.press("Enter");
      await expect(example.getByRole("tabpanel", { name: "My routine" })).toBeVisible();
      await routine.press("ArrowRight");
      const streaks = example.getByRole("tab", { name: "Streaks" });

      await expect(streaks).toBeFocused();
      await expect(streaks).toBeDisabled();
      await page.keyboard.press("Space");
      await expect(routine).toHaveAttribute("aria-selected", "true");
    } else if (title === "Text") {
      await expect(example.getByText("metadata", { exact: true })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);

      for (const name of ["metadata", "warning"]) {
        const lines = await example.getByText(name, { exact: true }).evaluate((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);

          return range.getClientRects().length;
        });

        expect(lines, name).toBe(1);
      }

      const widths = await example.getByText(/^\$(111\.11|488\.88)$/u).evaluateAll((nodes) =>
        nodes.map((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);

          return range.getBoundingClientRect().width;
        }),
      );

      expect(widths).toHaveLength(4);
      expect(widths[0]).toBeLessThan(widths[1] ?? 0);
      expect(widths[2]).toBe(widths[3]);
      await control.selectOption({ label: "Time" });
      await expect(example.getByText("5:30 PM", { exact: true })).toHaveJSProperty(
        "tagName",
        "TIME",
      );
    }

    if (title !== "Foundations") {
      await expect(guide.locator(".orchard-prose").getByRole("heading", { level: 2 })).toHaveText([
        "When to use",
        "When to avoid",
        "Anatomy and spacing",
        "Variants and states",
        "Interaction and accessibility",
      ]);
      await expect(guide.getByRole("link", { name: "Foundations" })).toHaveAttribute(
        "href",
        "./?path=/docs/foundations--guide",
      );
    }

    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
    expect(
      await example.evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(1);
    expect(
      await canvas.evaluate((element) => element.scrollHeight - element.clientHeight),
    ).toBeLessThanOrEqual(1);
    const audit = await new AxeBuilder({ page }).include(".orchard-guide").analyze();

    expect(audit.violations).toEqual([]);

    if (title === "Radio Cards" && !wall) {
      await control.selectOption({ label: "Inside a card" });
      const group = example.getByRole("radiogroup", { name: "Who does the bins" });

      await expect(group).toBeVisible();
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";

        return document.fonts.ready;
      });

      for (const name of ["Anyone", "Everyone"]) {
        const label = group.getByText(name, { exact: true });

        const lines = await label.evaluate((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);

          return range.getClientRects().length;
        });

        expect(lines, name).toBe(1);
      }

      expect(
        await group.evaluate((node) => node.scrollWidth - node.clientWidth),
      ).toBeLessThanOrEqual(1);
      const everyone = group.getByRole("radio", { name: "Everyone" });
      await everyone.click();
      await expect(everyone).toBeChecked();
    }

    if (title === "Card" && !wall) {
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";

        return document.fonts.ready;
      });

      const card = example.getByRole("region", { name: "Tonight" });
      const heading = card.getByRole("heading", { name: "Tonight" });
      const action = card.getByRole("button", { name: "Add something to tonight’s list" });
      const headingBounds = await heading.boundingBox();
      const actionBounds = await action.boundingBox();

      if (!headingBounds || !actionBounds) throw new Error("Missing Card heading or action");
      expect(actionBounds.y).toBeGreaterThanOrEqual(headingBounds.y + headingBounds.height);
      expect(
        await card.evaluate((node) => node.scrollWidth - node.clientWidth),
      ).toBeLessThanOrEqual(1);
      await action.click();
      await expect(example.getByRole("status")).toHaveText("Presses: 1");
    }

    if (title === "Foundations") {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";

        return document.fonts.ready;
      });
      const action = example.getByRole("button", { name: "Change dinner" });
      const target = await action.boundingBox();

      if (!target) throw new Error("Missing dinner action");
      expect(target.width).toBe(target.height);
      expect(target.width).toBeGreaterThanOrEqual(wall ? 56 : 44);
      await example.getByRole("button", { name: "Show measurements" }).click();
      await expect(example.locator(".fd-hit")).toHaveCSS("width", `${target.width}px`);
      expect(
        await example.locator("#colors").evaluate((node) => node.scrollWidth - node.clientWidth),
      ).toBeLessThanOrEqual(1);
    }
  });
}
