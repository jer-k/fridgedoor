import type { Example } from "../benchmark/cases.ts";

export const splits = ["train", "validation", "test"] as const;

export type Split = (typeof splits)[number];

const sizes = { train: 800, validation: 100, test: 100, expanded: 10000 };

const familiar = ["list", "striped", "cards", "columns"] as const;

const novel = ["date-right", "grid"] as const;

const expanded = [
  ...familiar,
  "agenda",
  "reverse-cards",
  "tiles",
  "bulletin",
  "timeline",
  "triptych",
] as const;

const topics = [
  [
    "School news",
    "Open house",
    "Science night",
    "Early dismissal",
    "Parent meeting",
    "Art show",
    "Class photos",
    "Choir rehearsal",
    "Math night",
    "School play",
    "Staff workshop",
    "Sports day",
    "Bake sale",
  ],
  [
    "Team calendar",
    "Tryouts",
    "Away match",
    "Team dinner",
    "Skills clinic",
    "Uniform pickup",
    "Home match",
    "Scrimmage",
    "Awards night",
    "Team meeting",
    "Fundraiser",
    "Practice",
    "Photo day",
  ],
  [
    "Library programs",
    "Story time",
    "Book club",
    "Craft hour",
    "Chess club",
    "Poetry reading",
    "Book sale",
    "Author talk",
    "Movie night",
    "Puppet show",
    "Toddler songs",
    "Writing group",
    "Lego club",
  ],
  [
    "Around town",
    "Park cleanup",
    "Garden tour",
    "Street market",
    "Fun run",
    "Music festival",
    "Family swim",
    "Food drive",
    "Town meeting",
    "Trail walk",
    "Picnic",
    "Tree planting",
    "Repair cafe",
  ],
] as const;

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A separate deterministic stream per image keeps changes in one example local. */
function randomIndex(seed: number) {
  let state = seed;

  return (length: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;

    return Math.floor((state / 4294967296) * length);
  };
}

export interface Schedule extends Example {
  readonly layout:
    | (typeof expanded)[number]
    | (typeof novel)[number]
    | "roster"
    | "ledger"
    | "pairs"
    | "blocks";
  readonly heading: string;
  readonly printedDates: readonly string[];
  readonly font: string;
  readonly theme?: number;
  readonly angle: number;
  readonly shade: number;
  readonly quality: number;
}

export function schedules(split: Split | "expanded"): Schedule[] {
  const layouts = { train: familiar, validation: familiar, test: novel, expanded }[split];
  const stream = split === "expanded" ? 3 : splits.indexOf(split);

  return Array.from({ length: sizes[split] }, (_, index) => {
    const random = randomIndex(0x75a4b29 ^ Math.imul(1 + index + stream * 10000, 2654435761));

    const layout = layouts[index % layouts.length]!;
    const [heading, ...titles] = topics[random(topics.length)]!;
    const count = 3 + random(6);
    const start = Date.UTC(2026 + random(5), random(12), 1 + random(28));
    const repeat = random(3) === 0 ? 1 + random(count - 1) : -1;
    const numeric = random(2) === 0;
    const printedDates: string[] = [];
    let offset = 0;

    const rows = Array.from({ length: count }, (_, position) => {
      if (position && position !== repeat) offset += 1 + random(7);

      const day = new Date(start + offset * 86400000);
      const date = day.toISOString().slice(0, 10);
      const title = titles.splice(random(titles.length), 1)[0]!;

      printedDates.push(
        numeric
          ? date
          : months[day.getUTCMonth()] + " " + day.getUTCDate() + ", " + day.getUTCFullYear(),
      );

      return { date, title };
    });

    const cue = (["none", "none", "label", "ink"] as const)[random(4)]!;

    const schedule = {
      id: split + "-" + String(index + 1).padStart(split === "expanded" ? 5 : 4, "0"),
      heading,
      layout,
      rows,
      printedDates,
      cue,
      font: ["Arial", "Georgia", "Verdana", "Trebuchet MS"][random(4)]!,
      angle: random(2) ? (random(601) - 300) / 100 : 0,
      shade: random(55),
      quality: (70 + random(26)) / 100,
    };

    const result = cue === "none" ? schedule : { ...schedule, canceled: random(count) };

    if (split !== "expanded") return result;

    return { ...result, theme: random(4) };
  });
}

const activities = [
  "Ceramics",
  "Volleyball",
  "Robotics",
  "Basketball",
  "Kayaking",
  "Soccer",
  "Painting",
  "Tennis",
  "Cooking",
  "Swimming",
  "Coding",
  "Knitting",
  "Reading",
  "Running",
  "Dance",
  "Climbing",
  "Drama",
  "Gardening",
  "Drawing",
  "Writing",
  "Sailing",
  "Sewing",
  "Karate",
  "Music",
  "Cycling",
  "Yoga",
  "Piano",
  "Golf",
  "Hockey",
  "Ballet",
  "Photography",
  "Baseball",
];

const occasions = [
  "workshop",
  "lessons",
  "practice",
  "camp",
  "class",
  "meetup",
  "demo",
  "session",
  "open house",
  "registration",
  "showcase",
  "orientation",
  "social",
  "signups",
  "clinic",
  "group",
];

function titlePool(subjects: readonly string[]) {
  return subjects.flatMap((subject) => occasions.map((occasion) => subject + " " + occasion));
}

const trainingTitles = titlePool(activities);

const challengeTitles = titlePool([
  "Archery",
  "Fencing",
  "Pottery",
  "Lacrosse",
  "Singing",
  "Skating",
]);

/** A single month guarantees that dates printed without a year have an unambiguous heading. */
export function hardSchedules(split: "train" | "challenge"): Schedule[] {
  const train = split === "train";
  const layouts = ["roster", "ledger", "pairs", "blocks"] as const;
  const cues = ["none", "ink", "strike", "label", "highlight"] as const;

  return Array.from({ length: train ? 10000 : 100 }, (_, index) => {
    const random = randomIndex(
      0x197a620 ^ Math.imul(1 + index + (train ? 40000 : 50000), 2654435761),
    );

    const layout = layouts[index % layouts.length]!;
    const cue = cues[index % cues.length]!;
    const count = random(2) ? 10 + random(11) : 5 + random(5);
    const shared = (layout === "roster" || layout === "ledger") && random(3) !== 0;
    const format = random(4);
    const year = 2026 + random(5);
    const month = random(12);
    const monthName = months[month]!;

    const heading =
      ["Community classes", "Club events", "Youth programs", "Activities"][random(4)]! +
      "   " +
      monthName +
      " " +
      year;

    const pool = [...(train ? trainingTitles : challengeTitles)];
    const days = Array.from({ length: 28 }, (_, i) => i + 1);
    const selected: number[] = [];
    const printedDates: string[] = [];

    while (selected.length < count) {
      const day = days.splice(random(days.length), 1)[0]!;
      const copies = shared ? 2 + random(2) : 1 + random(2) * random(2);

      for (let j = 0; j < copies && selected.length < count; j++) selected.push(day);
    }

    selected.sort((a, b) => a - b);

    const rows = selected.map((day, i) => {
      const date = new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
      const short = monthName + " " + day;
      const printed = [date, short + ", " + year, short, String(day)][format]!;
      printedDates.push(shared && day === selected[i - 1] ? "" : printed);

      return { date, title: pool.splice(random(pool.length), 1)[0]! };
    });

    const canceledRows: number[] = [];
    const total = cue === "none" ? 0 : 1 + random(Math.min(4, count - 2));
    const indices = rows.map((_, i) => i);

    while (canceledRows.length < total)
      canceledRows.push(indices.splice(random(indices.length), 1)[0]!);

    return {
      id: "hard-" + split + "-" + String(index + 1).padStart(5, "0"),
      heading,
      rows,
      printedDates,
      canceledRows,
      layout,
      cue,
      theme: random(4),
      font: ["Arial", "Georgia", "Verdana", "Trebuchet MS"][random(4)]!,
      angle: random(2) ? (random(401) - 200) / 100 : 0,
      shade: random(45),
      quality: (75 + random(21)) / 100,
    };
  });
}
