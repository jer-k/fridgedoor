"""Synthetic training pages for crowded schedules, academic years and unfamiliar names."""

import calendar
import json
import random
from concurrent.futures import ProcessPoolExecutor
from datetime import date, timedelta
from functools import partial
from pathlib import Path
from tempfile import TemporaryDirectory

import documents as base
from PIL import Image, ImageDraw, ImageEnhance

ROOT = base.ROOT.parent / "dataset-dense"
COUNTS = {
    "dense": 2500,
    "school": 2000,
    "sports": 2000,
    "names": 1500,
    "columns": 1000,
    "photo": 1000,
}
FAMILIES = tuple(key for key, n in COUNTS.items() for _ in range(n))
DATES = (
    "%a, %b %-d",
    "%b %-d",
    "%-m/%-d",
    "%m/%d/%y",
    "%B %-d",
    "%a %-m/%-d",
    "%b %-d, %Y",
    "%m/%d/%Y",
)
SCHOOL_DATES = ("%b %-d, %Y", "%-m/%-d/%y", "%m/%d/%Y", "%a %-m/%-d/%y", "%B %-d, %Y")
SURNAMES = (
    "Okafor",
    "Márquez",
    "Kowalski",
    "Watts",
    "Alvarez",
    "Singh",
    "Nguyen",
    "Miyazaki",
    "O’Connell",
    "Bennett",
    "Desai",
    "Wong",
    "Hayes",
    "Rossi",
    "Baker",
    "Davis",
    "Chen",
    "Aziz",
    "Lin",
    "Sato",
    "López",
    "Nwosu",
    "El-Amin",
    "García",
    "Kapoor",
    "Schultz",
    "Park",
    "Keita",
    "Ortiz",
    "St. Clair",
)
SCHOOL = (
    (8, 8, "Registration", "New Family Welcome"),
    (8, 15, "Staff Training", "Teacher Workday"),
    (8, 22, "First Day of School", "Classes Begin"),
    (9, 10, "Back to School Night", "Curriculum Night"),
    (9, 22, "Picture Day", "Early Dismissal"),
    (10, 8, "No School", "Staff Development"),
    (10, 19, "Family Conferences", "Parent-Teacher Conferences"),
    (11, 6, "End of First Quarter", "Report Cards"),
    (11, 23, "Thanksgiving Break", "Fall Recess"),
    (12, 9, "Choir Concert", "Winter Program"),
    (12, 21, "Winter Break", "Holiday Recess"),
    (1, 5, "Classes Resume", "School Reopens"),
    (1, 23, "End of Semester", "Minimum Day"),
    (2, 13, "Midwinter Break", "Professional Development"),
    (3, 5, "Science Exhibition", "Open House"),
    (3, 23, "Spring Break", "Spring Recess"),
    (4, 9, "Staff Workday", "No Classes"),
    (4, 21, "Testing Begins", "Assessment Day"),
    (5, 6, "Spring Concert", "Arts Festival"),
    (5, 21, "Senior Awards", "Graduation"),
    (6, 5, "Last Day of School", "Last Day of Classes"),
)


def person(rng):
    return rng.choice(base.NAMES) + " " + rng.choice(SURNAMES)


def academic(rng, year):
    pairs = []
    for month, day, a, b in SCHOOL:
        if month not in (8, 12, 1, 6) and rng.random() < 0.27:
            continue
        start = date(year + (month < 8), month, day) + timedelta(
            days=rng.randrange(-2, 3)
        )
        if start.weekday() > 4:
            start += timedelta(days=7 - start.weekday())
        pairs.append((start, rng.choice((a, b))))
    return pairs


def name(rng, layout):
    if layout == "sports":
        return base.place(rng) + rng.choice(
            (
                " HS",
                " Academy",
                " Prep",
                " High School",
                " Invitational",
                " JV",
                " Central",
                " East",
                " United",
                "",
            )
        )
    if layout == "names":
        return rng.choice(
            (
                person(rng) + " Quartet",
                "The " + rng.choice(base.NOUNS) + " of " + base.place(rng),
                person(rng) + " & " + rng.choice(base.NOUNS),
                rng.choice(SURNAMES) + "’s " + base.place(rng),
                "A Winter in " + base.place(rng),
                "Meet " + person(rng),
                person(rng) + " in Concert",
                "Studio " + str(rng.randrange(10, 99)) + ": " + person(rng),
            )
        )
    return rng.choice(
        (
            base.title(rng, rng.choice((0, 2, 5))),
            rng.choice(
                (
                    "Youth Theatre",
                    "Swim Lessons",
                    "Community Garden",
                    "Soccer Camp",
                    "Trail Run",
                    "Story Hour",
                    "Food Drive",
                    "Volunteer Day",
                    "Outdoor Movie",
                    "Craft Market",
                    "Dance Workshop",
                    "Farmers Market",
                    "Tree Lighting",
                    "Blood Drive",
                    "Park Cleanup",
                    "Family Bingo",
                    "Town Hall",
                    "Art Walk",
                    "Bus Trip",
                    "Board Meeting",
                    "Summer Camp",
                    "5K Fun Run",
                    "Registration Opens",
                )
            ),
            rng.choice(("Jazz", "Cooking", "Sketching", "Chess", "Yoga", "Birding"))
            + " with "
            + person(rng),
        )
    )


def schedule(index):
    rng = random.Random(490109 + index)
    family = FAMILIES[index]
    layout = (
        rng.choice(("sports", "school", "dense", "columns", "names"))
        if family == "photo"
        else family
    )
    year = rng.randint(2023, 2033)
    organization = base.place(rng)
    if layout == "school":
        heading = rng.choice(
            ("Academic Calendar", "District Calendar", "Important School Dates")
        )
        organization += rng.choice(
            (" Public Schools", " Unified School District", " Academy")
        )
        pairs = academic(rng, year)
        years = f"{year}–{year + 1}"
        fmt = rng.choice(SCHOOL_DATES)
    else:
        years = str(year)
        fmt = rng.choice(DATES)
        if layout == "sports":
            heading = (
                rng.choice(
                    (
                        "Varsity Soccer",
                        "Cross Country",
                        "Basketball",
                        "Girls Volleyball",
                        "Baseball",
                        "Track & Field",
                    )
                )
                + " Schedule"
            )
            organization += " High School"
            n = rng.randint(9, 20)
            start = date(year, rng.choice((1, 3, 8)), 1)
            span = 115
        else:
            start = date(year, 1, 1)
            span = (date(year + 1, 1, 1) - start).days
            if layout == "names":
                heading = rng.choice(
                    (
                        "Arts & Letters",
                        "Visiting Artists",
                        "Festival Lineup",
                        "Featured Programs",
                    )
                )
                n = rng.randint(7, 16)
            else:
                heading = rng.choice(
                    (
                        "Community Calendar",
                        "Programs & Events",
                        "Parks and Recreation",
                        "Upcoming Activities",
                    )
                )
                n = rng.randint(15, 30) if layout == "dense" else rng.randint(14, 26)
        offsets = sorted(rng.sample(range(span), n))
        if layout != "sports" and rng.random() < 0.4:
            i = rng.randrange(1, n)
            offsets[i] = offsets[i - 1]
        pairs = []
        used = set()
        for offset in offsets:
            title = name(rng, layout)
            while title in used:
                title = name(rng, layout)
            used.add(title)
            pairs.append((start + timedelta(days=offset), title))
    cancel = (
        rng.randrange(len(pairs))
        if layout != "school" and len(pairs) > 15 and rng.random() < 0.25
        else None
    )
    rows = []
    for i, (day, title) in enumerate(pairs):
        printed = day.strftime(fmt)
        if layout == "school" and title.endswith(("Break", "Recess")):
            end = day + timedelta(days=4)
            printed += " – " + end.strftime("%-m/%-d")
        rows.append(
            {
                "date": day.isoformat(),
                "printed": printed,
                "title": title,
                "canceled": cancel == i,
            }
        )
    return {
        "id": f"dense-{index + 1:05}",
        "family": family,
        "layout": layout,
        "years": years,
        "heading": heading,
        "organization": organization,
        "rows": rows,
        "events": [
            {"date": row["date"], "title": row["title"]}
            for row in rows
            if not row["canceled"]
        ],
    }


def render(doc):
    rng = random.Random(doc["id"])
    layout = doc["layout"]
    school = layout == "school"
    sports = layout == "sports"
    columns = layout == "columns"
    sidebar = school and rng.random() < 0.75
    rows = doc["rows"]
    w = (
        rng.choice((1480, 1580))
        if columns or sidebar
        else rng.choice((1180, 1280, 1380))
    )
    step = (
        rng.randint(65, 82)
        if columns
        else rng.randint(47, 58)
        if layout == "dense"
        else rng.randint(58, 76)
    )
    margin = rng.randint(43, 70)
    top = 229
    count = (len(rows) + 1) // 2 if columns else len(rows)
    h = max(
        top + step * count + 151,
        1460
        if sidebar
        else int(
            w * rng.uniform(0.65, 0.87) if columns else w * rng.uniform(0.93, 1.19)
        ),
    )
    ink, tint = rng.choice(base.PALETTES)
    page = Image.new(
        "RGB", (w, h), rng.choice(("white", "white", "#fffef7", "#f8f8f5"))
    )
    pen = ImageDraw.Draw(page)
    face = rng.choice(
        ("Georgia", "Arial", "Times New Roman", "Trebuchet MS", "Verdana")
    )

    def text(value, x, y, width, size=30, bold=False, color="#18181b"):
        style = base.font(face, size, bold)
        length = style.getlength(value)
        if length > width:
            style = base.font(face, int(size * width / length) - 1, bold)
        l, t, r, b = pen.textbbox((x, y), value, font=style, anchor="lm")
        if style.size < 10 or l < 0 or t < 0 or r > min(w, x + width + 5) or b > h:
            raise ValueError((doc["id"], value, style.size, l, t, r, b))
        pen.text((x, y), value, font=style, anchor="lm", fill=color)

    def months(left):
        year = int(doc["years"][:4])
        for j in range(12):
            x = left + 220 * (j % 2)
            y = 184 + (h - 308) // 6 * (j // 2)
            m = (j + 7) % 12 + 1
            text(
                calendar.month_name[m] + " " + str(year + (m < 8)),
                x,
                y,
                200,
                21,
                True,
                ink,
            )
            for k, weekday in enumerate("SMTWTFS"):
                text(weekday, x + 28 * k, y + 27, 25, 16, True)
            for a, week in enumerate(
                calendar.Calendar(6).monthdayscalendar(year + (m < 8), m)
            ):
                for k, day in enumerate(week):
                    if day:
                        text(str(day), x + 28 * k, y + 52 + 20 * a, 25, 16)

    full = w - 2 * margin
    banner = rng.choice((True, False))
    if banner:
        pen.rectangle((0, 0, w, 151), fill=ink)
    accent = "white" if banner else ink
    heading = doc["heading"]
    if rng.random() < 0.5:
        heading = heading.upper()
    text(doc["organization"], margin, 41, full, 34, True, accent)
    text(heading + "    " + doc["years"], margin, 103, full, 49, True, accent)
    left = margin
    if sidebar:
        if rng.choice((True, False)):
            months(margin)
            left += 460
        else:
            months(w - margin - 426)
        full -= 460
    width = (full - 36) // 2 if columns else full
    if sports:
        fields = [("Date", 23), ("Opponent", 35), ("Site", 24), ("Time", 18)]
    elif school:
        fields = [("Date", 42), ("Description", 58)]
    elif columns:
        fields = [("Date", 32), ("Event", 68)]
    elif layout == "names":
        fields = [("Date", 25), ("Program", 50), ("Host", 25)]
    else:
        fields = (
            [("Date", 26), ("Activity", 51), ("Location", 23)]
            if rng.random() < 0.65
            else [("Date", 34), ("Activity", 66)]
        )
    if rng.random() < 0.35:
        fields[0], fields[1] = fields[1], fields[0]
    if len(fields) > 2 and rng.random() < 0.33:
        fields.insert(1, fields.pop())
    inline = len(fields) == 2 and rng.random() < 0.42
    divider = rng.choice(("   •   ", "   —   ", "     ", "  /  "))
    grid = not inline and rng.random() < 0.55
    banded = rng.random() < 0.55
    bold_date = rng.choice((True, False))
    for group in range(2 if columns else 1):
        x = left + group * (width + 36)
        if not inline:
            pen.rectangle((x, top - 51, x + width, top), fill=ink)
        for key, percent in [] if inline else fields:
            span = width * percent // 100
            text(key.upper(), x + 10, top - 26, span - 20, 25, True, "white")
            x += span
        for i, row in enumerate(rows[group * count : (group + 1) * count]):
            x = left + group * (width + 36)
            y = top + step * i
            if inline:
                name = row["title"] + (" [Canceled]" if row["canceled"] else "")
                parts = (
                    (row["printed"], name)
                    if fields[0][0] == "Date"
                    else (name, row["printed"])
                )
                text(
                    divider.join(parts),
                    x + 10,
                    y + step // 2,
                    width - 20,
                    min(32, step // 2 + 2),
                    False,
                    ink,
                )
                if banded:
                    pen.line((x, y + step, x + width, y + step), fill=tint, width=2)
                continue
            if banded and i % 2 == 0:
                pen.rectangle((x, y, x + width, y + step), fill=tint)
            if grid:
                pen.rectangle((x, y, x + width, y + step), outline=ink, width=2)
            for key, percent in fields:
                span = width * percent // 100
                if key == "Date":
                    value = row["printed"]
                elif key == "Site":
                    value = (
                        rng.choice(("Home", "Away", "Neutral"))
                        + " / "
                        + rng.choice(("Gym", "Field 2", "Track", "Park", "Stadium"))
                    )
                elif key == "Time":
                    value = rng.choice(("3:30 PM", "4 PM", "7:00 PM", "10 AM", "TBA"))
                elif key == "Location":
                    value = rng.choice(base.PLACES) + rng.choice(
                        (" Park", " Center", " Hall", " Library", " Room")
                    )
                elif key == "Host":
                    value = person(rng)
                else:
                    value = row["title"] + (" [Canceled]" if row["canceled"] else "")
                if grid:
                    pen.line((x, y, x, y + step), fill=ink, width=1)
                text(
                    value,
                    x + 10,
                    y + step // 2,
                    span - 20,
                    min(32, step // 2 + 3),
                    bold_date and key == "Date",
                    ink if key == "Date" else "#17171a",
                )
                x += span
    pen.line((margin, h - 114, w - margin, h - 114), fill=ink, width=2)
    label = "Head Coach" if sports else "Program Contact"
    text(
        label
        + ": "
        + person(rng)
        + "     •     "
        + rng.choice(("Updated", "Approved", "Revised"))
        + " 12/10/"
        + str(int(doc["years"][:4]) - 1),
        margin,
        h - 78,
        w - 2 * margin,
        24,
        True,
        ink,
    )
    text(
        rng.choice(
            (
                "Times and locations are subject to change.",
                "For more information call the main office at (555) 010-2233.",
                "See the website for registration and accessibility information.",
            )
        ),
        margin,
        h - 37,
        w - 2 * margin,
        22,
    )
    if doc["family"] == "photo":
        page = base.photograph(page, rng)
        page = ImageEnhance.Contrast(page).enhance(rng.uniform(0.64, 0.91))
        page = ImageEnhance.Brightness(page).enhance(rng.uniform(0.70, 1.16))
    return page


def generate(index, root):
    doc = schedule(index)
    page = render(doc)
    image = "train/" + doc["id"] + ".jpg"
    quality = random.Random(index).randint(48 if doc["family"] == "photo" else 77, 92)
    page.save(root / image, quality=quality)
    return json.dumps(
        {**doc, "image": image, "width": page.width, "height": page.height}
    )


def main():
    ROOT.parent.mkdir(exist_ok=True)
    if ROOT.exists():
        raise FileExistsError(f"Move {ROOT} before regenerating")
    with TemporaryDirectory(dir=ROOT.parent) as tmp:
        root = Path(tmp) / ROOT.name
        (root / "train").mkdir(parents=True)
        with (
            ProcessPoolExecutor(max_workers=6) as pool,
            (root / "train.jsonl").open("w") as stream,
        ):
            for i, line in enumerate(
                pool.map(
                    partial(generate, root=root), range(len(FAMILIES)), chunksize=16
                ),
                1,
            ):
                print(line, file=stream)
                if i % 1000 == 0:
                    print(i, "images", flush=True)
        root.rename(ROOT)


if __name__ == "__main__":
    main()
