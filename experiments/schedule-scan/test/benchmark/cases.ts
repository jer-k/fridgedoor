export interface Entry {
  readonly date: string;
  readonly title: string;
}

export interface Example {
  readonly id: string;
  readonly rows: readonly Entry[];
  readonly cue: "none" | "ink" | "label" | "strike" | "highlight";
  readonly canceledRows?: readonly number[];
  readonly canceled?: number;
  readonly columns?: boolean;
  readonly printedDates?: readonly string[];
}

const school = [
  { date: "2027-05-03", title: "Book fair" },
  { date: "2027-05-07", title: "Field trip" },
  { date: "2027-05-12", title: "Spring concert" },
];

const club = [
  { date: "2027-09-08", title: "Team photos" },
  { date: "2027-09-08", title: "First practice" },
  { date: "2027-09-15", title: "Home game" },
  { date: "2027-09-21", title: "Away game" },
];

/** Fixed evaluation examples. Only the ink changes between the two cancellation cards. */
export const examples: readonly Example[] = [
  { id: "01", rows: school, cue: "none" },
  { id: "02", rows: club, cue: "none" },
  { id: "03", rows: school, cue: "label", canceled: 1 },
  { id: "04", rows: school, cue: "ink", canceled: 1 },
  { id: "05", rows: school, cue: "ink", canceled: 2 },
  { id: "06", rows: club, cue: "none", columns: true },
];

export function expected(example: Example) {
  return example.rows.filter(
    (_, index) => index !== example.canceled && !example.canceledRows?.includes(index),
  );
}

/** Runs inside the browser. Only the rendered pixels go to the scanner. */
export function render(example: Example) {
  const canvas = document.createElement("canvas");
  const columns = example.columns === true;

  canvas.width = 1000;
  canvas.height = 510;

  const pen = canvas.getContext("2d");

  if (!pen) throw new Error("Canvas unavailable");

  pen.fillStyle = "white";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = "#152a40";
  pen.font = "bold 44px Arial";
  pen.fillText("Upcoming events", 36, 67);
  pen.font = "30px Arial";
  pen.fillText(example.cue === "ink" ? "Red events are canceled" : "Community calendar", 36, 118);
  pen.fillRect(36, 145, 928, 2);

  for (const [index, row] of example.rows.entries()) {
    const x = columns && index >= 2 ? 530 : 36;
    const y = columns ? 220 + (index % 2) * 150 : 218 + index * 80;
    const canceled = index === example.canceled;

    pen.fillStyle = canceled && example.cue === "ink" ? "#c00016" : "#152a40";
    pen.font = columns ? "34px Arial" : "44px Arial";
    pen.fillText(row.date, x, y);
    pen.fillText(row.title, columns ? x : x + 310, columns ? y + 46 : y);

    if (canceled && example.cue === "label") pen.fillText("CANCELED", 700, y);
  }

  return canvas.toDataURL("image/png").split(",")[1] ?? "";
}
