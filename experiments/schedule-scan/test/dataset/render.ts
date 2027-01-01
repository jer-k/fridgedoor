import type { Schedule } from "./schedules.ts";

/** Playwright runs this function in isolation. Record pixel bounds after the page rotation. */
export function renderSchedule(schedule: Schedule) {
  const { layout, rows, font, cue } = schedule;
  const canvas = document.createElement("canvas");

  const columns = {
    roster: 1,
    ledger: 1,
    pairs: 2,
    blocks: 3,
    grid: 3,
    columns: 2,
    cards: 1,
    list: 1,
    striped: 1,
    "date-right": 1,
    agenda: 1,
    "reverse-cards": 1,
    tiles: 2,
    bulletin: 2,
    timeline: 1,
    triptych: 3,
  }[layout];

  const titleFirst = ["reverse-cards", "bulletin", "triptych"].includes(layout);
  const stacked = columns > 1 || layout === "cards" || titleFirst;
  const ruled = layout === "timeline" || layout === "agenda";
  const theme = schedule.theme ?? 0;
  const hard = schedule.canceledRows !== undefined;
  const rowHeight = hard ? (columns > 1 ? 126 : 62) : columns > 1 ? 168 : stacked ? 115 : 90;
  const rowCount = Math.ceil(rows.length / columns);
  const cellWidth = 960 / columns;

  canvas.width = 1080;
  canvas.height = 226 + rowHeight * rowCount;

  const ctx = canvas.getContext("2d");

  if (!ctx) throw new Error("Canvas unavailable");

  const pen = ctx;
  const background = pen.createLinearGradient(0, 0, canvas.width, canvas.height);

  const shade = 255 - schedule.shade;

  background.addColorStop(0, "white");
  background.addColorStop(1, `rgb(${shade} ${shade} ${shade})`);
  pen.fillStyle = background;
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.translate(canvas.width / 2, canvas.height / 2);
  pen.rotate((schedule.angle * Math.PI) / 180);
  pen.translate(-canvas.width / 2, -canvas.height / 2);

  function text(value: string, x: number, y: number, size: number, limit: number, bold = false) {
    pen.font = (bold ? "bold " : "") + size + "px " + font;

    const metrics = pen.measureText(value);
    const width = Math.min(limit, metrics.width);

    pen.fillText(value, x, y, limit);

    const transform = pen.getTransform();

    const points = [x - 3, x + width + 3].flatMap((left) =>
      [y - metrics.actualBoundingBoxAscent - 3, y + metrics.actualBoundingBoxDescent + 3].map(
        (top) => transform.transformPoint({ x: left, y: top }),
      ),
    );

    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);

    const bounds = {
      left: Math.floor(Math.min(...xs)),
      top: Math.floor(Math.min(...ys)),
      right: Math.ceil(Math.max(...xs)),
      bottom: Math.ceil(Math.max(...ys)),
    };

    if (
      bounds.left < 0 ||
      bounds.top < 0 ||
      bounds.right > canvas.width ||
      bounds.bottom > canvas.height
    ) {
      throw new Error("Clipped text in " + schedule.id + " " + value);
    }

    return bounds;
  }

  const ink = ["#152839", "#164336", "#37204a", "#25262b"][theme]!;
  const tint = ["rgba(188,212,226,0.55)", "#d4eadd", "#e9def6", "#ede9df"][theme]!;

  if (theme === 1 || theme === 2) {
    pen.fillStyle = ink;
    pen.fillRect(60, 40, 960, 78);
  }

  pen.fillStyle = theme === 1 || theme === 2 ? "white" : ink;
  text(schedule.heading, theme ? 80 : 64, 99, 52, 930, true);
  pen.fillStyle = ink;

  const legend = {
    none: "Upcoming dates",
    label: "Upcoming dates",
    ink: "Red events are canceled",
    strike: "Crossed out events are canceled",
    highlight: "Yellow highlight means canceled",
  }[cue];

  text(legend, 66, 147, 30, 920);
  pen.fillRect(64, 164, 952, 3);

  const regions = rows.map((row, index) => {
    const down = layout === "columns" || layout === "bulletin";
    const col = down ? Math.floor(index / rowCount) : index % columns;
    const line = down ? index % rowCount : Math.floor(index / columns);
    const x = 60 + cellWidth * col;
    const y = 180 + rowHeight * line;

    const canceled =
      index === schedule.canceled || (schedule.canceledRows?.includes(index) ?? false);

    const dateText = schedule.printedDates[index]!;

    if (hard) {
      const right = layout === "ledger";
      const multi = columns > 1;
      const titleX = x + (multi || right ? 16 : 320);
      const titleY = y + (multi ? 73 : 42);
      const limit = multi ? cellWidth - 32 : 422;

      if (multi || line % 2 === 0) {
        pen.fillStyle = tint;
        pen.fillRect(x + 3, y + 2, cellWidth - 6, rowHeight - 4);
      }

      pen.fillStyle = ink;

      const date = dateText
        ? text(dateText, x + (right ? 654 : 16), y + (multi ? 35 : 42), 30, 280, true)
        : null;

      if (canceled && cue === "highlight") {
        pen.fillStyle = "#ffe344";
        pen.fillRect(titleX - 4, titleY - 30, limit + 8, 38);
      }

      pen.fillStyle = canceled && cue === "ink" ? "#b50020" : ink;
      const title = text(row.title, titleX, titleY, multi ? 30 : 34, limit);

      if (canceled && cue === "strike")
        pen.fillRect(titleX, titleY - 11, Math.min(limit, pen.measureText(row.title).width), 3);

      if (canceled && cue === "label") {
        const labelX = right ? 454 : 756;
        text("CANCELED", x + (multi ? 16 : labelX), y + (multi ? 108 : 42), 24, 178, true);
      }

      return { date, title, dateText, canceled };
    }

    if (stacked || (layout === "striped" && line % 2 === 0)) {
      pen.fillStyle = tint;
      pen.fillRect(x + 4, y + 3, cellWidth - 8, rowHeight - 8);
    }

    if (ruled) {
      pen.fillStyle = ink;
      pen.fillRect(x, y + rowHeight - 2, cellWidth, 2);
      pen.fillStyle = tint;
      pen.fillRect(x + (layout === "agenda" ? 635 : 4), y + 4, 318, rowHeight - 10);
    }

    pen.fillStyle = canceled && cue === "ink" ? "#b50020" : ink;

    const dateRight = layout === "date-right" || layout === "agenda";
    const dateX = layout === "agenda" ? 652 : 636;
    const dateY = titleFirst ? 87 : 43;
    const titleY = titleFirst ? 43 : 87;

    const date = text(
      dateText,
      x + (dateRight ? dateX : 20),
      y + (stacked ? dateY : 57),
      columns > 1 ? 29 : 36,
      Math.min(290, cellWidth - 40),
      true,
    );

    const title = text(
      row.title,
      x + (stacked || dateRight ? 20 : 330),
      y + (stacked ? titleY : 57),
      columns > 1 ? 32 : 39,
      stacked ? cellWidth - 40 : 390,
    );

    if (canceled && cue === "label") {
      if (columns > 1) text("CANCELED", x + 20, y + 134, 25, cellWidth - 40, true);
      else text("CANCELED", x + (dateRight ? 420 : 738), y + 57, 27, 195, true);
    }

    return { date, title, dateText, canceled };
  });

  return {
    jpeg: canvas.toDataURL("image/jpeg", schedule.quality).split(",")[1]!,
    width: canvas.width,
    height: canvas.height,
    regions,
  };
}
